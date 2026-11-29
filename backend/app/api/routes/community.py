from collections import Counter, defaultdict
from typing import Literal, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, Response, UploadFile
from pydantic import BaseModel, ConfigDict, Field

from app.core.rate_limit import throttle
from app.core.security import check_authority_scope, optional_user, require_admin, require_user
from app.db.repository import civic_repo, now_utc, public_id
from app.services.analytics.activity import verified
from app.services.audit import record_audit_event
from app.services.jurisdictions import location_filter, validate_place
from app.services.notifications import notify
from app.services.pagination import cursor_page
from app.services.privacy import exposed_fields, public_media_url
from app.services.storage.cloudinary import community_image_response, store_image

router = APIRouter(prefix="/api/community", tags=["community"])
Category = Literal["discussion", "suggestion", "official_update", "infrastructure_progress", "completed_project",
                   "initiative", "cleanup", "verified_resolution"]
OFFICIAL_CATEGORIES = {"official_update", "infrastructure_progress", "completed_project", "verified_resolution"}
VISIBLE = {"visibility": {"$in": [None, "public"]}}
FEED_KINDS = {"discussion": ["discussion", "suggestion", None], "initiative": ["initiative", "cleanup"]}
REACTIONS = ("support", "helpful", "thanks")


class PostCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    city_id: str = Field(min_length=1, max_length=80)
    neighborhood: Optional[str] = Field(None, max_length=120)
    topic: str = Field(min_length=3, max_length=120)
    message: str = Field(min_length=5, max_length=4000)
    category: Category = "discussion"
    complaint_id: Optional[str] = Field(None, max_length=80)
    department: Optional[str] = Field(None, max_length=120)
    latitude: Optional[float] = Field(None, ge=-90, le=90)
    longitude: Optional[float] = Field(None, ge=-180, le=180)


class PostEdit(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    topic: str = Field(min_length=3, max_length=120)
    message: str = Field(min_length=5, max_length=4000)


class CommentEdit(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    message: str = Field(min_length=2, max_length=2000)


class CommentCreate(CommentEdit):
    parent_id: Optional[str] = Field(None, max_length=80)


class Reaction(BaseModel):
    reaction: Literal["support", "helpful", "thanks"]


class Flag(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    reason: str = Field(min_length=3, max_length=500)


class Moderation(Flag):
    action: Literal["remove", "restore", "dismiss"]


def media_urls(post):
    return [f"/api/community/posts/{post['post_id']}/media/{photo['media_id']}" for photo in post.get("media", [])]


async def public_posts(rows):
    ids = list({row["complaint_id"] for row in rows if row.get("complaint_id")})
    verified_reports = {}
    if ids:
        async for report in civic_repo.stream("complaints", {"complaint_id": {"$in": ids}}):
            if verified(report):
                verified_reports[report["complaint_id"]] = report
    return [
        exposed_fields(row, (
            "post_id", "author_name", "area", "topic", "message", "upvotes", "city_id", "neighborhood",
            "category", "official", "department", "complaint_id", "created_at", "updated_at",
        ))
        | {"url": f"/api/community/posts/{row['post_id']}", "media": media_urls(row),
           **resolution_preview(row, verified_reports)}
        for row in rows
    ]


def resolution_preview(post, reports):
    report = reports.get(post.get("complaint_id"))
    if report and (report.get("location") or {}).get("city_id") != post.get("city_id"):
        report = None
    if not report:
        return {"verified_resolution": False}
    evidence = report.get("resolution_evidence") or {}
    return {"verified_resolution": True, "resolution_evidence": {
        "before": public_media_url(evidence.get("before_image_url") or report.get("image_url")),
        "after": public_media_url(evidence.get("after_image_url")),
    }}


async def feed_interactions(rows, posts, user):
    ids = [row["post_id"] for row in rows]
    user_id = user["user_id"] if user else None
    query = {"post_id": {"$in": ids}}
    reactions, own_reactions = defaultdict(Counter), defaultdict(list)
    comments, saved = Counter(), set()
    if ids:
        if civic_repo.use_memory:
            async for row in civic_repo.stream("community_reactions", query):
                reactions[row["post_id"]][row["reaction"]] += 1
            async for row in civic_repo.stream("community_comments", {**query, **VISIBLE}):
                comments[row["post_id"]] += 1
        else:
            async for row in civic_repo.db.community_reactions.aggregate([
                {"$match": query}, {"$group": {"_id": ["$post_id", "$reaction"], "count": {"$sum": 1}}},
            ]):
                post_id, reaction = row["_id"]
                reactions[post_id][reaction] = row["count"]
            async for row in civic_repo.db.community_comments.aggregate([
                {"$match": {**query, **VISIBLE}}, {"$group": {"_id": "$post_id", "count": {"$sum": 1}}},
            ]):
                comments[row["_id"]] = row["count"]
        if user_id:
            own_query = {**query, "user_id": user_id}
            async for row in civic_repo.stream("community_reactions", own_query):
                own_reactions[row["post_id"]].append(row["reaction"])
            saved = {row["post_id"] async for row in civic_repo.stream("saved_posts", own_query)}
    for row, post in zip(rows, posts):
        post_id = row["post_id"]
        post["reactions"] = {key: reactions[post_id][key] for key in REACTIONS}
        post["comment_count"] = comments[post_id]
        post["viewer"] = {"owned": bool(user_id and row.get("author_user_id") == user_id),
                          "saved": post_id in saved, "reactions": sorted(own_reactions[post_id])}
    return posts


async def visible_item(collection, key, item_id, session=None):
    rows = await civic_repo.list_page(collection, query={key: item_id, **VISIBLE}, limit=1, session=session)
    if not rows:
        raise HTTPException(404, "Content not found")
    return rows[0]


def check_post_owner(user, post):
    if post.get("author_user_id") != user["user_id"] and user["role"] != "admin":
        raise HTTPException(403, "Post author access required")
    if post.get("official"):
        check_authority_scope(user, post.get("city_id"), post.get("department"))


@router.get("/posts")
async def feed(response: Response, request: Request,
               city_id: Optional[str] = Query(None, max_length=80), neighborhood: Optional[str] = Query(None, max_length=120),
               category: Optional[Category] = None, official: bool = False,
               kind: Optional[Literal["discussion", "initiative"]] = None,
               interactions: bool = False, mine: bool = False,
               limit: int = Query(30, ge=1, le=100),
               cursor: Optional[str] = Query(None, max_length=160),
               west: Optional[float] = Query(None, ge=-180, le=180), south: Optional[float] = Query(None, ge=-90, le=90),
               east: Optional[float] = Query(None, ge=-180, le=180), north: Optional[float] = Query(None, ge=-90, le=90)):
    query = {**VISIBLE, **location_filter(city_id, neighborhood, "")}
    user = await optional_user(request) if interactions or mine else None
    if interactions or mine:
        response.headers["Cache-Control"] = "private, no-store"
    if mine:
        if not user:
            raise HTTPException(401, "Login required")
        query["author_user_id"] = user["user_id"]
    if category:
        query["category"] = category
    elif kind:
        query["category"] = {"$in": FEED_KINDS[kind]}
    if official:
        query["official"] = True
    if any(value is not None for value in (west, south, east, north)):
        if None in (west, south, east, north) or west >= east or south >= north:
            raise HTTPException(422, "Provide an ordered viewport")
        query.update({"latitude": {"$gte": south, "$lte": north}, "longitude": {"$gte": west, "$lte": east}})
    rows, next_cursor = await cursor_page(civic_repo, "discussions", query, limit, cursor, "post_id")
    posts = await public_posts(rows)
    return {"posts": await feed_interactions(rows, posts, user) if interactions else posts, "next_cursor": next_cursor}


@router.post("/posts", status_code=201)
async def create_post(payload: PostCreate, request: Request, user: dict = Depends(require_user)):
    await throttle(request, "community-post", 8, 300, user["user_id"])
    data = payload.model_dump()
    official = user["role"] in {"admin", "authority"}
    if official:
        if not payload.department:
            raise HTTPException(422, "Official posts require a department")
        check_authority_scope(user, payload.city_id, payload.department)
    elif user["role"] not in {"youth", "citizen"} or payload.category in OFFICIAL_CATEGORIES or payload.department:
        raise HTTPException(403, "This account cannot publish this post")
    data["city_id"], data["neighborhood"] = await validate_place(payload.city_id, payload.neighborhood, payload.latitude, payload.longitude)
    if payload.latitude is not None:
        data.update(latitude=round(payload.latitude, 3), longitude=round(payload.longitude, 3))
    report = None
    if payload.complaint_id:
        report = await civic_repo.find_one("complaints", "complaint_id", payload.complaint_id)
        if not report or (report.get("location") or {}).get("city_id") != payload.city_id:
            raise HTTPException(422, "Select a public report in this city")
    if payload.category == "verified_resolution" and (
        not verified(report) or report.get("department") != payload.department
    ):
        raise HTTPException(422, "Select a verified resolution from this department")
    async with civic_repo.transaction() as session:
        post = await civic_repo.insert_one("discussions", {
            **data, "post_id": public_id("DISC"), "author_user_id": user["user_id"], "author_name": user["name"],
            "area": data["neighborhood"] or data["city_id"], "official": official, "visibility": "public",
            "created_at": now_utc(), "upvotes": 0,
        }, session=session)
        if official:
            await record_audit_event("community_post", post["post_id"], "official_post_published", user, session=session)
    return (await public_posts([post]))[0]


@router.get("/posts/{post_id}")
async def post_detail(post_id: str, request: Request, response: Response):
    post = await visible_item("discussions", "post_id", post_id)
    response.headers["Cache-Control"] = "private, no-store"
    return (await feed_interactions([post], await public_posts([post]), await optional_user(request)))[0]


@router.patch("/posts/{post_id}")
async def edit_post(post_id: str, payload: PostEdit, request: Request, user: dict = Depends(require_user)):
    await throttle(request, "community-edit", 20, 300, user["user_id"])
    post = await visible_item("discussions", "post_id", post_id)
    check_post_owner(user, post)
    updated = await civic_repo.update_one("discussions", "post_id", post_id, payload.model_dump(), expected=VISIBLE)
    if not updated:
        raise HTTPException(404, "Content not found")
    return (await public_posts([updated]))[0]


@router.delete("/posts/{post_id}", status_code=204)
async def delete_post(post_id: str, user: dict = Depends(require_user)):
    post = await visible_item("discussions", "post_id", post_id)
    check_post_owner(user, post)
    if post.get("author_user_id") != user["user_id"]:
        raise HTTPException(403, "Use the moderation workflow for other authors' content")
    await civic_repo.update_one("discussions", "post_id", post_id, {"visibility": "deleted"}, expected=VISIBLE)


@router.post("/posts/{post_id}/media", status_code=201)
async def add_media(post_id: str, request: Request, image: UploadFile = File(...), user: dict = Depends(require_user)):
    await throttle(request, "community-media", 6, 300, user["user_id"])
    post = await visible_item("discussions", "post_id", post_id)
    check_post_owner(user, post)
    if len(post.get("media", [])) >= 3:
        raise HTTPException(409, "A post can contain up to three photos")
    photo = await store_image(image, community=True)
    photo["media_id"] = public_id("PIC")
    updated = await civic_repo.update_one("discussions", "post_id", post_id,
                                          {"media": [*post.get("media", []), photo]},
                                          expected={**VISIBLE, "updated_at": post.get("updated_at")})
    if not updated:
        raise HTTPException(409, "Post changed during upload")
    return {"media": media_urls(updated)}


@router.get("/posts/{post_id}/media/{media_id}")
async def get_media(post_id: str, media_id: str):
    post = await visible_item("discussions", "post_id", post_id)
    photo = next((photo for photo in post.get("media", []) if photo["media_id"] == media_id), None)
    if not photo:
        raise HTTPException(404, "Photo not available")
    return await community_image_response(photo)


def public_comment(row):
    return exposed_fields(row, ("comment_id", "post_id", "parent_id", "author_name", "message", "created_at"))


@router.get("/posts/{post_id}/comments")
async def comments(post_id: str, request: Request, response: Response,
                   limit: int = Query(30, ge=1, le=100), cursor: Optional[str] = Query(None, max_length=160)):
    await visible_item("discussions", "post_id", post_id)
    rows, next_cursor = await cursor_page(civic_repo, "community_comments", {**VISIBLE, "post_id": post_id}, limit, cursor, "comment_id")
    user = await optional_user(request)
    response.headers["Cache-Control"] = "private, no-store"
    return {"comments": [public_comment(row) | {"owned": bool(user and row["author_user_id"] == user["user_id"])}
                         for row in rows], "next_cursor": next_cursor}


@router.post("/posts/{post_id}/comments", status_code=201)
async def comment(post_id: str, payload: CommentCreate, request: Request, user: dict = Depends(require_user)):
    await throttle(request, "community-comment", 20, 300, user["user_id"])
    async with civic_repo.transaction() as session:
        post = await visible_item("discussions", "post_id", post_id, session)
        parent = None
        if payload.parent_id:
            parent = await visible_item("community_comments", "comment_id", payload.parent_id, session)
            if parent["post_id"] != post_id:
                raise HTTPException(422, "Reply must belong to this post")
        row = await civic_repo.insert_one("community_comments", {
            **payload.model_dump(), "comment_id": public_id("CMT"), "post_id": post_id,
            "author_user_id": user["user_id"], "author_name": user["name"], "created_at": now_utc(),
            "visibility": "public",
        }, session=session)
        recipients = {post.get("author_user_id"): "comment"}
        if parent:
            recipients[parent["author_user_id"]] = "reply"
        for recipient, kind in recipients.items():
            if recipient != user["user_id"]:
                await notify(recipient, kind, session=session, post_id=post_id, comment_id=row["comment_id"])
    return public_comment(row)


@router.delete("/comments/{comment_id}", status_code=204)
async def delete_comment(comment_id: str, user: dict = Depends(require_user)):
    row = await visible_item("community_comments", "comment_id", comment_id)
    if row["author_user_id"] != user["user_id"]:
        raise HTTPException(403, "Comment author access required")
    await civic_repo.update_one("community_comments", "comment_id", comment_id, {"visibility": "deleted"}, expected=VISIBLE)


@router.patch("/comments/{comment_id}")
async def edit_comment(comment_id: str, payload: CommentEdit, request: Request, user: dict = Depends(require_user)):
    await throttle(request, "community-edit", 20, 300, user["user_id"])
    row = await visible_item("community_comments", "comment_id", comment_id)
    if row["author_user_id"] != user["user_id"]:
        raise HTTPException(403, "Comment author access required")
    updated = await civic_repo.update_one("community_comments", "comment_id", comment_id,
                                          payload.model_dump(), expected=VISIBLE)
    if not updated:
        raise HTTPException(404, "Content not found")
    return public_comment(updated) | {"owned": True}


@router.post("/posts/{post_id}/reactions")
async def react(post_id: str, payload: Reaction, request: Request, user: dict = Depends(require_user)):
    await throttle(request, "community-reaction", 50, 300, user["user_id"])
    await visible_item("discussions", "post_id", post_id)
    await civic_repo.upsert_once("community_reactions", "key", f"{post_id}:{user['user_id']}:{payload.reaction}",
                                 {"post_id": post_id, "user_id": user["user_id"], "reaction": payload.reaction})
    return {"reaction": payload.reaction, "active": True}


@router.delete("/posts/{post_id}/reactions/{reaction}", status_code=204)
async def unreact(post_id: str, reaction: Literal["support", "helpful", "thanks"], user: dict = Depends(require_user)):
    await civic_repo.delete_one("community_reactions", "key", f"{post_id}:{user['user_id']}:{reaction}")


@router.post("/posts/{post_id}/save")
async def save(post_id: str, request: Request, user: dict = Depends(require_user)):
    await throttle(request, "community-save", 60, 300, user["user_id"])
    await visible_item("discussions", "post_id", post_id)
    await civic_repo.upsert_once("saved_posts", "key", f"{user['user_id']}:{post_id}",
                                 {"user_id": user["user_id"], "post_id": post_id, "created_at": now_utc()})
    return {"saved": True}


@router.delete("/posts/{post_id}/save", status_code=204)
async def unsave(post_id: str, user: dict = Depends(require_user)):
    await civic_repo.delete_one("saved_posts", "key", f"{user['user_id']}:{post_id}")


@router.get("/saved")
async def saved_posts(response: Response, page: int = Query(1, ge=1), limit: int = Query(30, ge=1, le=100),
                      interactions: bool = False, user: dict = Depends(require_user)):
    saved = await civic_repo.list_page("saved_posts", skip=(page - 1) * limit, limit=limit + 1,
                                      query={"user_id": user["user_id"]}, sort=[("created_at", -1), ("key", 1)])
    ids = [row["post_id"] for row in saved[:limit]]
    rows = await civic_repo.list_page("discussions", query={**VISIBLE, "post_id": {"$in": ids}}, limit=limit)
    posts = {row["post_id"]: row for row in rows}
    rows = [posts[post_id] for post_id in ids if post_id in posts]
    public = await public_posts(rows)
    response.headers["Cache-Control"] = "private, no-store"
    return {"posts": await feed_interactions(rows, public, user) if interactions else public, "has_more": len(saved) > limit}


def content_type(target_type):
    return ("discussions", "post_id") if target_type == "posts" else ("community_comments", "comment_id")


@router.post("/{target_type}/{target_id}/report", status_code=202)
async def report_content(target_type: Literal["posts", "comments"], target_id: str, payload: Flag, request: Request, user: dict = Depends(require_user)):
    await throttle(request, "community-flag", 6, 300, user["user_id"])
    await visible_item(*content_type(target_type), target_id)
    await civic_repo.upsert_once("moderation_reports", "key", f"{target_type}:{target_id}:{user['user_id']}", {
        "target_type": target_type, "target_id": target_id, "reason": payload.reason,
        "reporter_user_id": user["user_id"], "state": "open", "created_at": now_utc(),
    })
    return {"state": "received"}


@router.get("/moderation/queue")
async def moderation_queue(page: int = Query(1, ge=1), limit: int = Query(30, ge=1, le=100), _admin: dict = Depends(require_admin)):
    rows = await civic_repo.list_page("moderation_reports", query={"state": "open"}, sort=[("created_at", -1), ("key", 1)],
                                     skip=(page - 1) * limit, limit=limit + 1)
    return {"reports": rows[:limit], "has_more": len(rows) > limit}


@router.patch("/moderation/{target_type}/{target_id}")
async def moderate(target_type: Literal["posts", "comments"], target_id: str, payload: Moderation, admin: dict = Depends(require_admin)):
    collection, key = content_type(target_type)
    async with civic_repo.transaction() as session:
        target = await civic_repo.find_one(collection, key, target_id, session=session)
        if not target:
            raise HTTPException(404, "Content not found")
        prior = target.get("visibility") or "public"
        if prior == "deleted" and payload.action != "dismiss":
            raise HTTPException(409, "The author deleted this content")
        if payload.action == "restore" and prior != "removed":
            raise HTTPException(409, "Only moderated content can be restored")
        visibility = {"remove": "removed", "restore": "public", "dismiss": prior}[payload.action]
        if visibility != prior:
            updated = await civic_repo.update_one(collection, key, target_id, {"visibility": visibility},
                                                  expected={"visibility": target.get("visibility")}, session=session)
            if not updated:
                raise HTTPException(409, "Content changed")
        query = {"target_type": target_type, "target_id": target_id, "state": "open"}
        await civic_repo.update_many("moderation_reports", query, {"state": payload.action}, session=session)
        await record_audit_event("community_post" if target_type == "posts" else "community_comment",
                                 target_id, payload.action, admin, {"visibility": prior}, {"visibility": visibility},
                                 payload.reason, session=session)
        if visibility != prior:
            await notify(target.get("author_user_id"), "authority_action", session=session,
                         **{key: target_id})
    return {"visibility": visibility}
