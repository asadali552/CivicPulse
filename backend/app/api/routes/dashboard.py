from fastapi import APIRouter, Depends
from app.core.security import require_admin

from app.db.repository import civic_repo
from app.services.ai.gemini import generate_governance_insight
from app.services.analytics.calculations import build_dashboard_stats
from app.core.config import settings

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("")
async def dashboard_overview(_admin: dict = Depends(require_admin)):
    query = {"data_label": {"$ne": "Demo"}} if settings.environment == "production" else {}
    complaints = await civic_repo.list_page("complaints", query=query, limit=500, sort=[("created_at", -1)])
    offers = await civic_repo.list_all("offers")
    stats = build_dashboard_stats(complaints, offers)
    aggregate = await civic_repo.aggregate_complaint_counts(query)
    if aggregate:
        totals = aggregate["totals"]
        stats.update({
            "active_issues": totals.get("active", 0),
            "critical_queue": totals.get("critical", 0),
            "critical_count": totals.get("critical", 0),
            "needs_review": totals.get("needs_review", 0),
            "offers_sent": aggregate["offers_sent"],
            "resolution_rate": round(totals.get("resolved", 0) / max(totals.get("total", 0), 1) * 100),
            "category_counts": aggregate["categories"],
            "severity_counts": aggregate["severities"],
            "top_category": max(aggregate["categories"], key=aggregate["categories"].get) if aggregate["categories"] else "None",
        })
    insight = await generate_governance_insight(stats)
    return {
        "stats": stats,
        "detail_sample_limit": 500,
        "priority_queue": sorted(complaints, key=lambda item: item.get("priority_score", 0), reverse=True)[:10],
        "map_markers": [
            {
                "complaint_id": item["complaint_id"],
                "area": (item.get("location") or {}).get("area"),
                "latitude": (item.get("location") or {}).get("latitude"),
                "longitude": (item.get("location") or {}).get("longitude"),
                "severity": item.get("severity"),
                "priority_score": item.get("priority_score"),
                "status": item.get("status"),
                "safety_flag": item.get("safety_flag", False),
                "hotspot_warning": item.get("hotspot_warning", False),
            }
            for item in complaints
        ],
        "needs_review": [item for item in complaints if item.get("needs_review")],
        "system_health": {
            "ai": "gemini-configured" if settings.gemini_api_key else "deterministic-fallback",
            "database": "memory-demo" if civic_repo.use_memory else "mongodb",
            "messaging": "future-module-disabled",
            "privacy": "public map hides reporter identity",
        },
        "insight": insight,
    }
