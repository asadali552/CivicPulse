from datetime import date, datetime, time, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app.api.routes.community import VISIBLE, public_comment, public_posts
from app.core.rate_limit import throttle
from app.core.security import require_citizen
from app.db.repository import civic_repo, now_utc
from app.services.analytics.activity import VERIFIED_QUERY, impact_stats, resolved_date
from app.services.analytics.leaderboard import MIN_COVERAGE, MIN_REPORTS, WEIGHTS, canonical_cases, rank_cases
from app.services.jurisdictions import location_filter
from app.services.privacy import public_complaint
from app.services.reporter_access import verify_reporter_access

router = APIRouter(prefix="/api/activity", tags=["activity"])


class ReportPreferences(BaseModel):
    followed: bool
    saved: bool


class Claim(BaseModel):
    token: str = Field(min_length=20, max_length=200)


@router.get("/city-impact")
async def city_impact(request: Request, city_id: Optional[str] = Query(None, max_length=80),
                      start_date: Optional[date] = None, end_date: Optional[date] = None):
    await throttle(request, "city-impact", 30)
    if (start_date and end_date and start_date > end_date) or end_date == date.max:
        raise HTTPException(422, "Invalid date range")
    start = datetime.combine(start_date, time.min, timezone.utc) if start_date else None
    end = datetime.combine(end_date + timedelta(days=1), time.min, timezone.utc) if end_date else None
    query = {**location_filter(city_id), "data_label": {"$ne": "Demo"}}
    window = {**({"$gte": start} if start else {}), **({"$lt": end} if end else {})}
    if window:
        query["$or"] = [
            {"created_at": window},
            {"status": "Resolved", "resolved_at": window},
            {"status": "Resolved", "resolved_at": None, "status_history": {"$ne": None}},
        ]
    stream = civic_repo.stream("complaints", query, {
        "created_at": 1, "resolved_at": 1, "status": 1, "category": 1, "department": 1,
        "fully_verified": 1, "resolution_approvals": 1, "status_history": 1,
    })
    return {"city_id": city_id, "start_date": start_date, "end_date": end_date, **await impact_stats(stream, start, end)}


@router.get("/resolutions")
async def resolutions(city_id: Optional[str] = Query(None, max_length=80),
                      neighborhood: Optional[str] = Query(None, max_length=120),
                      category: Optional[str] = Query(None, max_length=120),
                      page: int = Query(1, ge=1), limit: int = Query(30, ge=1, le=100)):
    query = {**VERIFIED_QUERY, **location_filter(city_id, neighborhood)}
    if category:
        query["category"] = category
    rows = await civic_repo.list_page("complaints", query=query, skip=(page - 1) * limit, limit=limit + 1,
                                     sort=[("resolved_at", -1), ("created_at", -1), ("complaint_id", 1)])
    return {"resolutions": [
        public_complaint(row) | {"resolved_at": resolved_date(row)} for row in rows[:limit]
    ], "has_more": len(rows) > limit}


@router.get("/leaderboard")
async def leaderboard(request: Request, scope: Literal["national", "city"] = "national",
                      city_id: Optional[str] = Query(None, max_length=80), days: int = Query(90, ge=30, le=365)):
    await throttle(request, "leaderboard", 30)
    if (scope == "city") != bool(city_id):
        raise HTTPException(422, "Select a city for the city ranking")
    query = {"city_id": city_id} if city_id else {}
    cities = [city async for city in civic_repo.stream("cities", query, {"city_id": 1, "name": 1, "country": 1})
              if (city.get("country") or "").strip().casefold() == "pakistan"]
    if city_id and not cities:
        raise HTTPException(404, "City is unavailable for ranking")
    end = now_utc()
    start = end - timedelta(days=days)
    rows = await canonical_cases(civic_repo, [city["city_id"] for city in cities], start, end)
    return {"scope": scope, "city_id": city_id, "period": {"from": start, "through": end, "days": days},
            "methodology": {"weights": WEIGHTS, "minimum_eligible_reports": MIN_REPORTS,
                            "minimum_sla_coverage": MIN_COVERAGE, "version": "1.0"},
            **rank_cases(rows, cities, end, scope)}


@router.patch("/reports/{report_id}/preferences")
async def set_report_preferences(report_id: str, payload: ReportPreferences, request: Request,
                                 user: dict = Depends(require_citizen)):
    await throttle(request, "report-preferences", 60, 300, user["user_id"])
    report = await civic_repo.find_one("complaints", "complaint_id", report_id)
    if not report:
        raise HTTPException(404, "Report not found")
    key = f"{user['user_id']}:{report_id}"
    if not payload.followed and not payload.saved:
        await civic_repo.delete_one("report_preferences", "key", key)
    else:
        await civic_repo.set_record("report_preferences", "key", key, {
            **payload.model_dump(), "complaint_id": report_id, "user_id": user["user_id"], "updated_at": now_utc(),
        })
    return payload


@router.post("/reports/{report_id}/claim")
async def claim_report(report_id: str, payload: Claim, request: Request, user: dict = Depends(require_citizen)):
    await throttle(request, "report-claim", 8, 300, user["user_id"])
    if not await verify_reporter_access(report_id, payload.token):
        raise HTTPException(403, "Reporter ownership could not be verified")
    updated = await civic_repo.update_one("complaints", "complaint_id", report_id, {
        "owner_user_id": user["user_id"],
    }, expected={"owner_user_id": {"$in": [None, user["user_id"]]}})
    if not updated:
        raise HTTPException(409, "Report is unavailable for claiming")
    return {"complaint_id": report_id, "claimed": True}


@router.get("/me")
async def my_activity(
    section: Literal["submitted", "followed", "saved", "posts", "comments"] = "submitted",
    page: int = Query(1, ge=1), limit: int = Query(30, ge=1, le=100), user: dict = Depends(require_citizen),
):
    skip = (page - 1) * limit
    user_id = user["user_id"]
    options = {"skip": skip, "limit": limit + 1}
    sort = [("created_at", -1)]
    if section == "submitted":
        rows = await civic_repo.list_page("complaints", query={"owner_user_id": user_id}, sort=sort + [("complaint_id", 1)], **options)
        items = [public_complaint(row) for row in rows[:limit]]
    elif section in {"followed", "saved"}:
        rows = await civic_repo.list_page("report_preferences", query={"user_id": user_id, section: True},
                                          sort=[("updated_at", -1), ("key", 1)], **options)
        ids = [row["complaint_id"] for row in rows[:limit]]
        reports = await civic_repo.list_page("complaints", query={"complaint_id": {"$in": ids}}, limit=limit)
        by_id = {report["complaint_id"]: public_complaint(report) for report in reports}
        items = [by_id[report_id] for report_id in ids if report_id in by_id]
    elif section == "posts":
        rows = await civic_repo.list_page("discussions", query={**VISIBLE, "author_user_id": user_id}, sort=sort + [("post_id", 1)], **options)
        items = await public_posts(rows[:limit])
    else:
        rows = await civic_repo.list_page("community_comments", query={**VISIBLE, "author_user_id": user_id},
                                          sort=sort + [("comment_id", 1)], **options)
        items = [public_comment(row) for row in rows[:limit]]
    return {"section": section, "items": items, "has_more": len(rows) > limit}
