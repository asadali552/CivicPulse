from __future__ import annotations

import asyncio
from copy import deepcopy
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import logging
import secrets
import time

from app.core.config import settings
from app.db.phase71 import UNIQUE_KEYS, ensure_indexes, matches

try:
    from motor.motor_asyncio import AsyncIOMotorClient
except ImportError:
    AsyncIOMotorClient = None

logger = logging.getLogger(__name__)


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def public_id(prefix: str, length: int = 10) -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return f"{prefix}-" + "".join(secrets.choice(alphabet) for _ in range(length))


def clean_mongo_doc(doc: dict | None) -> dict | None:
    if not doc:
        return None
    item = dict(doc)
    item.pop("_id", None)
    return item


class CivicRepository:
    def __init__(self) -> None:
        self.client = None
        self.db = None
        self.use_memory = True
        self.connection_error = None
        self.memory_lock = None
        self.memory_loop = None
        self.storage_checked_at = float("-inf")
        self.memory = {
            "complaints": [],
            "contractors": [],
            "offers": [],
            "discussions": [],
            "repair_requests": [],
            "geocoding_cache": [],
            "users": [],
            "sessions": [],
            "audit_events": [],
            "idempotency_keys": [],
            "webhook_events": [],
            "report_owners": [],
            "discussion_votes": [],
            "rate_buckets": [],
            **{name: [] for name in UNIQUE_KEYS},
        }

    async def connect(self) -> None:
        allow_memory_fallback = settings.allow_memory_fallback and settings.environment != "production"
        if AsyncIOMotorClient is None:
            self.connection_error = "MongoDB driver is unavailable"
            self.use_memory = True
            if not allow_memory_fallback:
                raise RuntimeError(self.connection_error)
            return
        try:
            self.client = AsyncIOMotorClient(
                settings.mongo_uri,
                serverSelectionTimeoutMS=10000,
                connectTimeoutMS=5000,
                socketTimeoutMS=15000,
                maxPoolSize=30,
                waitQueueTimeoutMS=3000,
                tz_aware=True,
            )
            await self.client.admin.command("ping")
            if settings.environment == "production":
                topology = await self.client.admin.command("hello")
                if not topology.get("setName") and topology.get("msg") != "isdbgrid":
                    raise RuntimeError("A transaction-capable MongoDB deployment is required")
            self.db = self.client[settings.mongo_db_name]
            await self.db.users.create_index("email", unique=True)
            await self.db.sessions.create_index("token_hash", unique=True)
            await self.db.sessions.create_index("expires_at", expireAfterSeconds=0)
            await self.db.repair_requests.create_index([("applicant_user_id", 1), ("created_at", -1)])
            await self.db.complaints.create_index("complaint_id", unique=True)
            await self.db.offers.create_index("offer_id", unique=True)
            await self.db.repair_requests.create_index("request_id", unique=True)
            await self.db.audit_events.create_index("event_id", unique=True)
            await self.db.complaints.create_index([("status", 1), ("priority_score", -1), ("created_at", -1)])
            await self.db.complaints.create_index([("category", 1), ("severity", 1), ("created_at", -1)])
            await self.db.complaints.create_index([("location.latitude", 1), ("location.longitude", 1)])
            await self.db.complaints.create_index([("location_geo", "2dsphere")])
            await self.db.audit_events.create_index([("entity_type", 1), ("entity_id", 1), ("created_at", -1)])
            await self.db.idempotency_keys.create_index("key", unique=True)
            await self.db.idempotency_keys.create_index("expires_at", expireAfterSeconds=0)
            await self.db.webhook_events.create_index("provider_event_id", unique=True)
            await self.db.report_owners.create_index("token_hash", unique=True)
            await self.db.report_owners.create_index("expires_at", expireAfterSeconds=0)
            await self.db.discussion_votes.create_index([("post_id", 1), ("user_id", 1)], unique=True)
            await ensure_indexes(self.db)
            self.use_memory = False
            self.connection_error = None
        except Exception as exc:
            if self.client:
                self.client.close()
            self.client = None
            self.db = None
            self.use_memory = True
            self.connection_error = type(exc).__name__
            if not allow_memory_fallback:
                logger.error("MongoDB unavailable and fallback is disabled: %s", self.connection_error)
                raise RuntimeError(
                    "MongoDB connection failed. Check Atlas network access and DNS resolution, "
                    "or enable ALLOW_MEMORY_FALLBACK for local development."
                ) from exc
            logger.warning(
                "MongoDB is temporarily unavailable; UrbanFix started in non-persistent local mode: %s",
                self.connection_error,
            )

    async def close(self) -> None:
        if self.client:
            self.client.close()

    @asynccontextmanager
    async def transaction(self):
        """Atomic unit for related domain and audit writes.

        Memory mode snapshots state for deterministic tests. MongoDB uses a
        session transaction and therefore requires a replica set/Atlas.
        """
        if self.use_memory or self.client is None:
            loop = asyncio.get_running_loop()
            if self.memory_loop is not loop:
                self.memory_lock = asyncio.Lock()
                self.memory_loop = loop
            async with self.memory_lock:
                snapshot = deepcopy(self.memory)
                try:
                    yield None
                except BaseException:
                    self.memory = snapshot
                    raise
            return
        async with await self.client.start_session() as session:
            async with session.start_transaction():
                yield session

    async def storage_status(self) -> dict:
        if self.use_memory or self.db is None:
            return {"mode": "memory", "used_mb": 0, "threshold_mb": settings.mongo_cleanup_threshold_mb}
        stats = await self.db.command("dbStats", scale=1024 * 1024)
        return {
            "mode": "mongodb",
            "used_mb": round(float(stats.get("dataSize", 0)), 2),
            "storage_mb": round(float(stats.get("storageSize", 0)), 2),
            "threshold_mb": settings.mongo_cleanup_threshold_mb,
        }

    async def enforce_storage_budget(self) -> int:
        """Report storage pressure without silently destroying accountability data."""
        if self.use_memory or self.db is None:
            return 0
        now = time.monotonic()
        if now - self.storage_checked_at < 60:
            return 0
        self.storage_checked_at = now
        try:
            status = await self.storage_status()
            if status["used_mb"] <= settings.mongo_cleanup_threshold_mb:
                return 0
            logger.error("MongoDB storage budget exceeded (%s MB). Automatic deletion is disabled; archive through a reviewed retention process.", status["used_mb"])
            return 0
        except Exception as exc:
            logger.warning("storage_check_failed error_type=%s", type(exc).__name__)
            return 0

    async def ensure_demo_data(self) -> None:
        if await self.count("discussions") == 0:
            await self.insert_many("discussions", [
                {
                    "post_id": "DISC-1001",
                    "author_name": "Ayesha",
                    "area": "Lahore",
                    "topic": "Clean streets",
                    "message": "Civility starts when people stop throwing waste outside shops and homes.",
                    "upvotes": 18,
                    "created_at": now_utc(),
                },
                {
                    "post_id": "DISC-1002",
                    "author_name": "Hassan",
                    "area": "Karachi",
                    "topic": "Report with proof",
                    "message": "Citizens should upload clear photos so departments can act faster.",
                    "upvotes": 11,
                    "created_at": now_utc(),
                },
            ])

        if await self.count("complaints") == 0:
            await self.insert_many("complaints", [
            {
                "complaint_id": "CP-9082", "data_label": "Demo",
                "description": "Large pothole outside Main Market, Block C. Vehicles are swerving around it.",
                "location": {"area": "Main Market, Block C", "latitude": 31.5204, "longitude": 74.3587},
                "image_url": None,
                "category": "Road Infrastructure",
                "severity": "High",
                "confidence": 0.93,
                "summary": "Large pothole affecting vehicle movement near a market corridor.",
                "department": "Roads Department",
                "priority_score": 84,
                "priority_breakdown": {"severity": 38, "citizen_signal": 22, "waiting_time": 10, "location_impact": 14},
                "duplicate_count": 7,
                "status": "Assigned",
                "channel": "Portal",
                "created_at": now_utc(),
                "updated_at": now_utc(),
                "status_history": [
                    {"status": "Submitted", "note": "Citizen report received.", "at": now_utc()},
                    {"status": "AI Analyzed", "note": "Classified as road infrastructure.", "at": now_utc()},
                    {"status": "Assigned", "note": "Routed to Roads Department.", "at": now_utc()},
                ],
            },
            {
                "complaint_id": "CP-7194", "data_label": "Demo",
                "description": "Drainage overflow near school gate. Students cannot cross safely.",
                "location": {"area": "Zone B School Road", "latitude": 31.528, "longitude": 74.344},
                "image_url": None,
                "category": "Drainage / Sewerage",
                "severity": "Critical",
                "confidence": 0.91,
                "summary": "Drainage overflow blocking access near a school.",
                "department": "Drainage Department",
                "priority_score": 94,
                "priority_breakdown": {"severity": 46, "citizen_signal": 20, "waiting_time": 8, "location_impact": 20},
                "duplicate_count": 12,
                "status": "Submitted",
                "channel": "Portal",
                "created_at": now_utc(),
                "updated_at": now_utc(),
                "status_history": [{"status": "Submitted", "note": "Citizen report received.", "at": now_utc()}],
            },
            {
                "complaint_id": "CP-5510", "data_label": "Demo",
                "description": "Waste pile beside residential lane has not been collected.",
                "location": {"area": "Johar Town Phase 2", "latitude": 31.4697, "longitude": 74.2728},
                "image_url": None,
                "category": "Waste Management",
                "severity": "Medium",
                "confidence": 0.88,
                "summary": "Uncollected waste is spreading near homes.",
                "department": "Sanitation Department",
                "priority_score": 67,
                "priority_breakdown": {"severity": 30, "citizen_signal": 12, "waiting_time": 5, "location_impact": 20},
                "duplicate_count": 4,
                "status": "Resolved",
                "resolution_approvals": {"contractor": True, "government": True},
                "fully_verified": True,
                "channel": "Portal",
                "created_at": now_utc(),
                "updated_at": now_utc(),
                "status_history": [{"status": "Resolved", "note": "Demo case resolved.", "at": now_utc()}],
            },
            ])

        if await self.count("contractors") == 0:
            await self.insert_many("contractors", [
            {
                "contractor_id": "CTR-1001",
                "name": "Ahmed Roadworks Team",
                "contact": "+92 300 1111111",
                "service_area": "Main Market, Block C",
                "skills": ["Potholes", "Concrete patch", "Road Infrastructure", "Night crew"],
                "rating": 4.9,
                "completed_jobs": 43,
                "distance_km": 1.8,
                "verified": True,
                "available": True,
                "trust_score": 94,
            },
            {
                "contractor_id": "CTR-1002",
                "name": "Green Lane Services",
                "contact": "+92 300 2222222",
                "service_area": "Johar Town Phase 2",
                "skills": ["Waste Management", "Drain cleaning", "Rapid response"],
                "rating": 4.7,
                "completed_jobs": 31,
                "distance_km": 2.4,
                "verified": True,
                "available": True,
                "trust_score": 88,
            },
            {
                "contractor_id": "CTR-1003",
                "name": "City Light Technicians",
                "contact": "+92 300 3333333",
                "service_area": "Saddar Civic Center",
                "skills": ["Street Lighting", "Inspection", "Electrical repair"],
                "rating": 4.8,
                "completed_jobs": 56,
                "distance_km": 3.1,
                "verified": True,
                "available": True,
                "trust_score": 91,
            },
            ])

    async def count(self, collection: str, query: dict | None = None) -> int:
        if self.use_memory:
            return sum(matches(item, query or {}) for item in self.memory.get(collection, []))
        return await self.db[collection].count_documents(query or {})

    async def complaints_in_bbox(self, west: float, south: float, east: float, north: float, limit: int = 1000, query=None) -> list[dict]:
        if self.use_memory:
            found = []
            for item in self.memory["complaints"]:
                if not matches(item, query or {}):
                    continue
                location = item.get("location") or {}
                lat, lon = location.get("latitude"), location.get("longitude")
                if isinstance(lat, (int, float)) and isinstance(lon, (int, float)) and south <= lat <= north and west <= lon <= east:
                    found.append(deepcopy(item))
            found.sort(key=lambda item: item.get("priority_score", 0), reverse=True)
            return found[:limit]
        polygon = {"type": "Polygon", "coordinates": [[[west, south], [east, south], [east, north], [west, north], [west, south]]]}
        cursor = self.db.complaints.find({**(query or {}), "location_geo": {"$geoWithin": {"$geometry": polygon}}}).sort("priority_score", -1).limit(limit)
        return [clean_mongo_doc(item) async for item in cursor]

    async def complaint_clusters(self, west: float, south: float, east: float, north: float, zoom: int, query=None) -> list[dict]:
        """Return bounded spatial clusters instead of transferring every marker."""
        cell = max(0.002, 360 / ((2 ** zoom) * 8))
        if self.use_memory:
            groups: dict[tuple[int, int], list[dict]] = {}
            for item in await self.complaints_in_bbox(west, south, east, north, 100_000, query):
                location = item.get("location") or {}
                lat, lng = location.get("latitude"), location.get("longitude")
                if isinstance(lat, (int, float)) and isinstance(lng, (int, float)):
                    groups.setdefault((int(lat // cell), int(lng // cell)), []).append(item)
            return [{
                "cluster_id": f"{key[0]}:{key[1]}:{zoom}", "latitude": sum(i["location"]["latitude"] for i in items) / len(items),
                "longitude": sum(i["location"]["longitude"] for i in items) / len(items), "count": len(items),
                "max_priority": max(i.get("priority_score", 0) for i in items),
                "critical_count": sum(1 for i in items if i.get("severity") == "Critical"),
                "complaint_id": items[0].get("complaint_id") if len(items) == 1 else None,
            } for key, items in groups.items()]
        polygon = {"type": "Polygon", "coordinates": [[[west, south], [east, south], [east, north], [west, north], [west, south]]]}
        pipeline = [
            {"$match": {**(query or {}), "location_geo": {"$geoWithin": {"$geometry": polygon}}}},
            {"$project": {"complaint_id": 1, "priority_score": 1, "severity": 1, "lng": {"$arrayElemAt": ["$location_geo.coordinates", 0]}, "lat": {"$arrayElemAt": ["$location_geo.coordinates", 1]}}},
            {"$group": {"_id": {"x": {"$floor": {"$divide": ["$lng", cell]}}, "y": {"$floor": {"$divide": ["$lat", cell]}}}, "latitude": {"$avg": "$lat"}, "longitude": {"$avg": "$lng"}, "count": {"$sum": 1}, "max_priority": {"$max": "$priority_score"}, "critical_count": {"$sum": {"$cond": [{"$eq": ["$severity", "Critical"]}, 1, 0]}}, "first_id": {"$first": "$complaint_id"}}},
            {"$limit": 2000},
        ]
        rows = [clean_mongo_doc(item) async for item in self.db.complaints.aggregate(pipeline)]
        return [{"cluster_id": f"{row['_id']['x']}:{row['_id']['y']}:{zoom}", "latitude": row["latitude"], "longitude": row["longitude"], "count": row["count"], "max_priority": row.get("max_priority", 0), "critical_count": row.get("critical_count", 0), "complaint_id": row["first_id"] if row["count"] == 1 else None} for row in rows]

    async def aggregate_complaint_counts(self, query: dict | None = None) -> dict | None:
        """Exact server-side counters for high-volume dashboards.

        Detailed latency medians continue to use the bounded operational sample;
        headline totals and distributions never depend on that sample size.
        """
        if self.use_memory:
            return None
        facets = {
            "totals": [{"$group": {
                "_id": None, "total": {"$sum": 1},
                "active": {"$sum": {"$cond": [{"$ne": ["$status", "Resolved"]}, 1, 0]}},
                "resolved": {"$sum": {"$cond": [{"$eq": ["$status", "Resolved"]}, 1, 0]}},
                "critical": {"$sum": {"$cond": [{"$eq": ["$severity", "Critical"]}, 1, 0]}},
                "needs_review": {"$sum": {"$cond": ["$needs_review", 1, 0]}},
                "duplicates": {"$sum": {"$max": [{"$subtract": [{"$ifNull": ["$duplicate_count", 1]}, 1]}, 0]}},
            }}],
            "categories": [{"$group": {"_id": {"$ifNull": ["$category", "Other"]}, "count": {"$sum": 1}}}],
            "severities": [{"$group": {"_id": {"$ifNull": ["$severity", "Medium"]}, "count": {"$sum": 1}}}],
            "channels": [{"$group": {"_id": {"$ifNull": ["$channel", "Portal"]}, "count": {"$sum": 1}}}],
            "departments": [{"$match": {"status": {"$ne": "Resolved"}}}, {"$group": {"_id": {"$ifNull": ["$department", "Unassigned"]}, "count": {"$sum": 1}}}, {"$sort": {"count": -1}}],
            "areas": [{"$group": {"_id": {"$ifNull": ["$location.area", "Unknown"]}, "count": {"$sum": 1}}}, {"$sort": {"count": -1}}, {"$limit": 6}],
        }
        rows = await self.db.complaints.aggregate([{"$match": query or {}}, {"$facet": facets}]).to_list(length=1)
        row = rows[0] if rows else {}
        if query:
            offers = await self.db.offers.aggregate([
                {"$lookup": {"from": "complaints", "localField": "complaint_id", "foreignField": "complaint_id",
                             "pipeline": [{"$match": query}, {"$project": {"_id": 1}}], "as": "eligible"}},
                {"$match": {"eligible.0": {"$exists": True}}},
                {"$count": "total"},
            ]).to_list(length=1)
            offer_count = offers[0]["total"] if offers else 0
        else:
            offer_count = await self.count("offers")
        return {
            "totals": (row.get("totals") or [{}])[0],
            **{key: {item["_id"]: item["count"] for item in row.get(key, [])} for key in ("categories", "severities", "channels", "departments", "areas")},
            "offers_sent": offer_count,
        }

    async def insert_one(self, collection: str, item: dict, *, session=None) -> dict:
        record = deepcopy(item)
        if self.use_memory:
            self.memory.setdefault(collection, []).append(record)
            return record
        await self.db[collection].insert_one(record, session=session)
        if session is None:
            await self.enforce_storage_budget()
        return clean_mongo_doc(record)

    async def insert_many(self, collection: str, items: list[dict]) -> None:
        if self.use_memory:
            self.memory.setdefault(collection, []).extend(deepcopy(items))
            return
        await self.db[collection].insert_many(deepcopy(items))
        await self.enforce_storage_budget()

    async def list_all(self, collection: str) -> list[dict]:
        if self.use_memory:
            return deepcopy(self.memory.get(collection, []))
        docs = await self.db[collection].find({}).to_list(length=500)
        return [clean_mongo_doc(doc) for doc in docs]

    async def list_page(self, collection: str, *, skip: int = 0, limit: int = 100, query: dict | None = None, sort=None, session=None) -> list[dict]:
        if self.use_memory:
            items = deepcopy(self.memory.get(collection, []))
            if query:
                items = [item for item in items if matches(item, query)]
            if sort:
                for key, direction in reversed(sort):
                    items.sort(key=lambda item: (item.get(key) is not None, item.get(key)), reverse=direction < 0)
            return items[skip:skip + limit]
        cursor = self.db[collection].find(query or {}, session=session)
        if sort:
            cursor = cursor.sort(sort)
        docs = await cursor.skip(skip).limit(limit).to_list(length=limit)
        return [clean_mongo_doc(doc) for doc in docs]

    async def list_report_children(self, collection, scope, *, skip=0, limit=100, id_field):
        sort = [("created_at", -1), (id_field, 1)]
        if self.use_memory:
            ids = [row["complaint_id"] async for row in self.stream("complaints", scope)]
            return await self.list_page(collection, skip=skip, limit=limit, sort=sort,
                                        query={"complaint_id": {"$in": ids}})
        pipeline = [
            {"$sort": dict(sort)},
            {"$lookup": {
                "from": "complaints", "localField": "complaint_id", "foreignField": "complaint_id",
                "pipeline": [{"$match": scope}, {"$project": {"_id": 1}}], "as": "authorized_report",
            }},
            {"$match": {"authorized_report.0": {"$exists": True}}},
            {"$skip": skip},
            {"$limit": limit},
            {"$unset": "authorized_report"},
        ]
        return [clean_mongo_doc(row) async for row in self.db[collection].aggregate(pipeline)]

    async def stream(self, collection: str, query: dict, projection=None, *, session=None):
        if self.use_memory:
            rows = [deepcopy(item) for item in self.memory.get(collection, []) if matches(item, query)]
            for item in rows:
                yield item
        else:
            async for item in self.db[collection].find(query, projection, session=session):
                yield clean_mongo_doc(item)

    async def find_one(self, collection: str, key: str, value: str, *, session=None) -> dict | None:
        rows = await self.list_page(collection, query={key: value}, limit=1, session=session)
        return rows[0] if rows else None

    async def upsert_once(self, collection, key, value, fields, *, session=None) -> bool:
        record = {**fields, key: value}
        if self.use_memory:
            items = self.memory.setdefault(collection, [])
            if any(item.get(key) == value for item in items):
                return False
            items.append(deepcopy(record))
            return True
        from pymongo.errors import DuplicateKeyError
        try:
            result = await self.db[collection].update_one(
                {key: value}, {"$setOnInsert": record}, upsert=True, session=session,
            )
        except DuplicateKeyError:
            if session is not None:
                raise
            return False
        return result.upserted_id is not None

    @staticmethod
    def apply_changes(item, changes):
        for key, value in changes.items():
            target = item
            parts = key.split(".")
            for part in parts[:-1]:
                target = target.setdefault(part, {})
            target[parts[-1]] = value

    async def update_one(self, collection, key, value, changes, *, session=None, expected=None) -> dict | None:
        changes = {**deepcopy(changes), "updated_at": now_utc()}
        query = {key: value, **(expected or {})}
        if self.use_memory:
            for item in self.memory.get(collection, []):
                if matches(item, query):
                    self.apply_changes(item, changes)
                    return deepcopy(item)
            return None
        from pymongo import ReturnDocument
        return clean_mongo_doc(await self.db[collection].find_one_and_update(
            query, {"$set": changes}, return_document=ReturnDocument.AFTER, session=session,
        ))

    async def set_record(self, collection, key, value, changes):
        if self.use_memory:
            updated = await self.update_one(collection, key, value, changes)
            if not updated:
                await self.insert_one(collection, {**changes, key: value})
        else:
            await self.db[collection].update_one({key: value}, {"$set": changes}, upsert=True)

    async def update_many(self, collection, query, changes, *, session=None):
        if self.use_memory:
            for item in self.memory.get(collection, []):
                if matches(item, query):
                    item.update(deepcopy(changes))
        else:
            await self.db[collection].update_many(query, {"$set": changes}, session=session)

    async def delete_one(self, collection: str, key: str, value: str, *, expected=None) -> bool:
        query = {key: value, **(expected or {})}
        if self.use_memory:
            items = self.memory.get(collection, [])
            self.memory[collection] = [item for item in items if not matches(item, query)]
            return len(self.memory[collection]) < len(items)
        result = await self.db[collection].delete_one(query)
        return result.deleted_count == 1


civic_repo = CivicRepository()
