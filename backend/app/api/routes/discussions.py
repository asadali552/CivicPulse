from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from app.db.repository import civic_repo, now_utc, public_id
from app.core.security import require_citizen, require_user
from app.core.rate_limit import throttle
from app.api.routes.community import VISIBLE, public_posts, visible_item

router = APIRouter(prefix="/api/discussions", tags=["discussions"])


class DiscussionCreate(BaseModel):
    author_name: str = Field(default="Citizen", min_length=2, max_length=80)
    area: str = Field(..., min_length=2, max_length=160)
    topic: str = Field(..., min_length=3, max_length=120)
    message: str = Field(..., min_length=5, max_length=2000)


@router.get("")
async def list_discussions():
    posts = await civic_repo.list_page("discussions", query=VISIBLE, limit=100, sort=[("created_at", -1)])
    return {"posts": await public_posts(posts)}


@router.post("")
async def create_discussion(payload: DiscussionCreate, request: Request, user: dict = Depends(require_citizen)):
    await throttle(request, "community-post", 8, 300, user["user_id"])
    post = {
        "post_id": public_id("DISC"),
        "author_name": user.get("name", "Citizen"),
        "author_user_id": user.get("user_id"),
        "area": payload.area,
        "topic": payload.topic,
        "message": payload.message,
        "upvotes": 0,
        "created_at": now_utc(),
    }
    return (await public_posts([await civic_repo.insert_one("discussions", post)]))[0]


@router.post("/{post_id}/upvote")
async def upvote_discussion(post_id: str, request: Request, user: dict = Depends(require_user)):
    await throttle(request, "community-reaction", 50, 300, user["user_id"])
    async with civic_repo.transaction() as session:
        post = await visible_item("discussions", "post_id", post_id, session)
        key = f"{post_id}:{user['user_id']}"
        if not await civic_repo.upsert_once("discussion_votes", "vote_key", key, {
            "post_id": post_id, "user_id": user["user_id"], "created_at": now_utc(),
        }, session=session):
            raise HTTPException(409, "You already upvoted this post")
        updated = await civic_repo.update_one("discussions", "post_id", post_id, {"upvotes": post.get("upvotes", 0) + 1},
                                              expected=VISIBLE, session=session)
    return (await public_posts([updated]))[0]
