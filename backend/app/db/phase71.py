"""Additive MongoDB indexes for Phase 7.1."""
from datetime import datetime
from operator import eq, ge, gt, le, lt, ne

# The memory adapter mirrors the subset used by the API and its isolated tests.
def matches(item, query):
    operators = {"$eq": eq, "$ne": ne, "$lt": lt, "$lte": le, "$gt": gt, "$gte": ge}
    for key, expected in query.items():
        if key == "$or":
            if not any(matches(item, branch) for branch in expected):
                return False
            continue
        if key == "$and":
            if not all(matches(item, branch) for branch in expected):
                return False
            continue
        value = item
        for part in key.split("."):
            value = value.get(part) if isinstance(value, dict) else None
        if not isinstance(expected, dict):
            if value != expected:
                return False
            continue
        for operation, operand in expected.items():
            if operation == "$in":
                if value not in operand:
                    return False
            elif operation in ("$eq", "$ne"):
                if not operators[operation](value, operand):
                    return False
            elif value is None or (isinstance(operand, datetime) and not isinstance(value, datetime)) or not operators[operation](value, operand):
                return False
    return True


UNIQUE_KEYS = {
    "cities": "city_id", "discussions": "post_id", "community_comments": "comment_id",
    "community_reactions": "key", "saved_posts": "key", "report_preferences": "key",
    "moderation_reports": "key", "notifications": "notification_id", "password_resets": "token_hash",
    "users": "user_id",
}


async def ensure_indexes(db):
    from pymongo import ASCENDING, DESCENDING

    for name, key in UNIQUE_KEYS.items():
        await db[name].create_index(key, unique=True)
    await db.contractors.create_index("user_id", unique=True, partialFilterExpression={"user_id": {"$type": "string"}})
    await db.password_resets.create_index("expires_at", expireAfterSeconds=0)
    await db.geocoding_cache.create_index("cache_key", unique=True, partialFilterExpression={"expires_at": {"$type": "date"}})
    await db.geocoding_cache.create_index("expires_at", expireAfterSeconds=0)
    await db.cities.create_index([("name_key", 1), ("country_key", 1)])
    await db.rate_buckets.create_index("expires_at", expireAfterSeconds=0)
    for collection, fields in (
        ("discussions", ("city_id", "created_at", "post_id")),
        ("discussions", ("created_at", "post_id")),
        ("discussions", ("author_user_id", "visibility", "created_at")),
        ("community_comments", ("post_id", "visibility", "created_at")),
        ("community_comments", ("author_user_id", "visibility", "created_at")),
        ("community_reactions", ("post_id", "reaction")),
        ("saved_posts", ("user_id", "created_at")),
        ("report_preferences", ("user_id", "updated_at")),
        ("report_preferences", ("complaint_id", "followed")),
        ("moderation_reports", ("state", "created_at")),
        ("moderation_reports", ("target_type", "target_id", "state")),
        ("discussions", ("city_id", "neighborhood", "created_at", "post_id")),
        ("discussions", ("official", "city_id", "created_at", "post_id")),
        ("discussions", ("city_id", "category", "created_at", "post_id")),
        ("notifications", ("user_id", "created_at", "notification_id")),
        ("notifications", ("user_id", "read")),
        ("complaints", ("location.city_id", "department", "created_at")),
        ("complaints", ("location.city_id", "created_at")),
        ("complaints", ("location.city_id", "resolved_at")),
        ("complaints", ("incident_id", "created_at")),
        ("complaints", ("incident_id", "location.city_id", "created_at")),
        ("complaints", ("location.city_id", "location.neighborhood", "created_at")),
        ("complaints", ("owner_user_id", "created_at")),
        ("complaints", ("fully_verified", "status", "resolved_at")),
        ("offers", ("contractor_id", "created_at")),
        ("offers", ("complaint_id", "created_at")),
        ("offers", ("created_at", "offer_id")),
        ("repair_requests", ("created_at", "request_id")),
        ("repair_requests", ("complaint_id", "created_at")),
    ):
        await db[collection].create_index([
            (field, DESCENDING if field.endswith("_at") or field in {"post_id", "notification_id", "comment_id"} else ASCENDING) for field in fields
        ])
