from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, StrictBool

from app.core.security import require_user
from app.db.repository import civic_repo
from app.services.notifications import KINDS
from app.services.pagination import cursor_page

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


class ReadStatus(BaseModel):
    read: StrictBool


@router.get("")
async def notifications(unread_only: bool = False, limit: int = Query(30, ge=1, le=100),
                        cursor: Optional[str] = Query(None, max_length=160), user: dict = Depends(require_user)):
    query = {"user_id": user["user_id"]}
    unread = {**query, "read": False}
    rows, next_cursor = await cursor_page(civic_repo, "notifications", unread if unread_only else query, limit, cursor, "notification_id")
    return {"notifications": [{k: v for k, v in row.items() if k != "user_id"} for row in rows],
            "next_cursor": next_cursor, "unread_count": await civic_repo.count("notifications", unread)}


@router.get("/preferences")
async def preferences(user: dict = Depends(require_user)):
    return {kind: user.get("notification_preferences", {}).get(kind, True) for kind in KINDS}


@router.patch("/preferences")
async def update_preferences(payload: dict[str, StrictBool], user: dict = Depends(require_user)):
    if user["user_id"] == "ADMIN":
        raise HTTPException(403, "The environment administrator has no personal notification profile")
    if payload.keys() - set(KINDS):
        raise HTTPException(422, "Unknown notification preference")
    updated = await civic_repo.update_one("users", "user_id", user["user_id"], {
        f"notification_preferences.{key}": value for key, value in payload.items()
    })
    if not updated:
        raise HTTPException(404, "Account not found")
    return await preferences(updated)


@router.patch("/{notification_id}")
async def mark(notification_id: str, payload: ReadStatus, user: dict = Depends(require_user)):
    updated = await civic_repo.update_one("notifications", "notification_id", notification_id,
                                          payload.model_dump(), expected={"user_id": user["user_id"]})
    if not updated:
        raise HTTPException(404, "Notification not found")
    return {"notification_id": notification_id, "read": updated["read"]}
