from __future__ import annotations

from datetime import timedelta
from hashlib import sha256

from fastapi import HTTPException, Request

from app.db.repository import civic_repo, now_utc


async def throttle(request: Request, action: str, limit: int, seconds: int = 60, user_id: str | None = None, *, check_only: bool = False):
    identity = user_id or (request.client.host if request.client else "unknown")
    now = now_utc()
    window = int(now.timestamp()) // seconds
    key = sha256(f"{action}:{identity}:{window}".encode()).hexdigest()
    if civic_repo.use_memory:
        rows = civic_repo.memory.setdefault("rate_buckets", [])
        rows[:] = [row for row in rows if row["expires_at"] > now]
        row = next((row for row in rows if row["_id"] == key), None)
        if row is None and not check_only:
            row = {"_id": key, "count": 0, "expires_at": now + timedelta(seconds=seconds)}
            rows.append(row)
        if not check_only:
            row["count"] += 1
    elif check_only:
        row = await civic_repo.db.rate_buckets.find_one({"_id": key})
    else:
        from pymongo import ReturnDocument
        row = await civic_repo.db.rate_buckets.find_one_and_update(
            {"_id": key}, {"$inc": {"count": 1}, "$setOnInsert": {"expires_at": now + timedelta(seconds=seconds)}},
            upsert=True, return_document=ReturnDocument.AFTER,
        )
    if row and row["count"] > (limit - 1 if check_only else limit):
        raise HTTPException(429, "Too many requests", headers={"Retry-After": str(seconds - int(now.timestamp()) % seconds)})


async def reserve_interval(name: str, seconds: int):
    key = f"upstream:{name}"
    now = now_utc()
    wait_until = now + timedelta(seconds=seconds)
    if civic_repo.use_memory:
        rows = civic_repo.memory.setdefault("rate_buckets", [])
        rows[:] = [row for row in rows if row["expires_at"] > now]
        if any(row["_id"] == key for row in rows):
            raise HTTPException(429, "Upstream limit reached", headers={"Retry-After": str(seconds)})
        rows.append({"_id": key, "expires_at": wait_until})
    else:
        from pymongo.errors import DuplicateKeyError
        try:
            await civic_repo.db.rate_buckets.update_one(
                {"_id": key, "expires_at": {"$lte": now}},
                {"$set": {"expires_at": wait_until}}, upsert=True,
            )
        except DuplicateKeyError as exc:
            raise HTTPException(429, "Upstream limit reached", headers={"Retry-After": str(seconds)}) from exc
