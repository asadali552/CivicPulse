from datetime import datetime, timezone
import re

from fastapi import HTTPException


async def cursor_page(repo, collection, query, limit, cursor, id_field):
    if cursor:
        try:
            stamp, record_id = cursor.rsplit(",", 1)
            date = datetime.fromisoformat(stamp)
            if not date.tzinfo or not re.fullmatch(r"[A-Z0-9-]{1,80}", record_id):
                raise ValueError
            date = date.astimezone(timezone.utc)
        except (OverflowError, ValueError):
            raise HTTPException(422, "Invalid pagination cursor")
        query = {"$and": [query, {"$or": [
            {"created_at": {"$lt": date}},
            {"created_at": date, id_field: {"$lt": record_id}},
        ]}]}
    rows = await repo.list_page(collection, query=query, limit=limit + 1, sort=[("created_at", -1), (id_field, -1)])
    next_cursor = None
    if len(rows) > limit:
        tail = rows[limit - 1]
        next_cursor = f"{tail['created_at'].isoformat()},{tail[id_field]}"
    return rows[:limit], next_cursor
