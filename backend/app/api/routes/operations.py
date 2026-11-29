from datetime import datetime, timedelta, timezone
from collections import defaultdict
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from app.core.security import authority_scope, check_complaint_scope, require_admin, require_operator
from app.core.config import settings

from app.db.repository import civic_repo
from app.services.contractors.matching import rank_contractors
from app.services.audit import record_audit_event
from app.services.jurisdictions import validate_place
from app.services.report_updates import update_report

router = APIRouter(prefix="/api/operations", tags=["authority operations"])


def _utc(value):
    if not value:
        return None
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


async def scoped_overview(scope: dict) -> dict:
    metrics = dict.fromkeys(("total", "active", "resolved", "review", "overdue", "proofs", "verified"), 0)
    groups = defaultdict(lambda: {"active": 0, "verified": 0})
    fields = ("complaint_id", "status", "department", "needs_review", "sla_due_at", "sla_status",
              "fully_verified", "resolution_approvals")
    pending = {offer["complaint_id"] async for offer in civic_repo.stream(
        "offers", {"status": "Proof Submitted"}, {"complaint_id": 1}) if offer.get("complaint_id")}
    now = datetime.now(timezone.utc)
    async for report in civic_repo.stream("complaints", scope, dict.fromkeys(fields, 1)):
        status = report.get("status")
        active = status not in {"Resolved", "Rejected"}
        resolved = status == "Resolved"
        approvals = report.get("resolution_approvals") or {}
        verified = bool(resolved and report.get("fully_verified") and approvals.get("government") and approvals.get("contractor"))
        try:
            deadline = _utc(report.get("sla_due_at"))
        except (ValueError, AttributeError):
            deadline = None
        overdue = deadline < now if deadline else str(report.get("sla_status") or "").startswith("Overdue")
        metrics["total"] += 1
        metrics["active"] += active
        metrics["resolved"] += resolved
        metrics["review"] += bool(report.get("needs_review")) or status in {"Needs Review", "Reopened - Needs Review"}
        metrics["overdue"] += active and overdue
        metrics["proofs"] += status in {"Evidence Uploaded", "Resolution Submitted", "Verification"} or report.get("complaint_id") in pending
        metrics["verified"] += verified
        department = report.get("department") or "Unassigned"
        counts = groups["Awaiting review" if department == "Needs Review" else department]
        counts["active"] += active
        counts["verified"] += verified
    return {"metrics": metrics, "departments": dict(groups)}


@router.get("/queue")
async def filtered_incident_queue(
    days: Optional[int] = Query(default=None, ge=1, le=3650),
    state: str = Query(default="all", pattern="^(all|assigned|unresolved|resolved|needs_action)$"),
    category: Optional[str] = None,
    severity: Optional[str] = None,
    search: Optional[str] = Query(default=None, max_length=120),
    include_overview: bool = False,
    _admin: dict = Depends(require_operator),
):
    scope = authority_scope(_admin)
    if settings.environment == "production":
        scope["data_label"] = {"$ne": "Demo"}
    items = await civic_repo.list_page("complaints", query=scope, limit=501, sort=[("created_at", -1)])
    has_more = len(items) > 500
    items = items[:500]
    cutoff = datetime.now(timezone.utc) - timedelta(days=days) if days else None
    assigned_states = {"Assigned", "In Progress", "Evidence Uploaded"}
    needs_action_states = {"Submitted", "Needs Review"}

    def included(item: dict) -> bool:
        created = _utc(item.get("created_at"))
        if cutoff and (not created or created < cutoff):
            return False
        if state == "assigned" and item.get("status") not in assigned_states:
            return False
        if state == "unresolved" and item.get("status") == "Resolved":
            return False
        if state == "resolved" and item.get("status") != "Resolved":
            return False
        if state == "needs_action" and item.get("status") not in needs_action_states:
            return False
        if category and item.get("category", "").lower() != category.lower():
            return False
        if severity and item.get("severity", "").lower() != severity.lower():
            return False
        if search:
            haystack = " ".join(str(item.get(key, "")) for key in ("complaint_id", "summary", "description", "category", "status"))
            haystack += " " + str(item.get("location", {}).get("area", ""))
            if search.lower() not in haystack.lower():
                return False
        return True

    filtered = [item for item in items if included(item)]
    filtered.sort(key=lambda item: (item.get("priority_score", 0), _utc(item.get("created_at")) or datetime.min.replace(tzinfo=timezone.utc)), reverse=True)
    overview = await scoped_overview(scope) if include_overview else None
    return {"items": filtered, "count": len(filtered), "total": len(items), "has_more": has_more,
            **({"overview": overview} if overview is not None else {})}


@router.get("/audit/{entity_type}/{entity_id}")
async def entity_audit_trail(entity_type: str, entity_id: str, _admin: dict = Depends(require_operator)):
    if _admin["role"] == "authority":
        if entity_type not in {"complaint", "offer", "repair_request"}:
            raise HTTPException(403, "This audit log requires administrator access")
        report_id = entity_id
        if entity_type != "complaint":
            collection, key = ("offers", "offer_id") if entity_type == "offer" else ("repair_requests", "request_id")
            resource = await civic_repo.find_one(collection, key, entity_id)
            if not resource:
                raise HTTPException(404, "Resource not found")
            report_id = resource["complaint_id"]
        complaint = await civic_repo.find_one("complaints", "complaint_id", report_id)
        if not complaint:
            raise HTTPException(404, "Complaint not found")
        check_complaint_scope(_admin, complaint)
    events = await civic_repo.list_page("audit_events", query={"entity_type": entity_type, "entity_id": entity_id},
                                       limit=200, sort=[("created_at", -1)])
    return {"events": events[:200], "count": len(events)}


def recommended_action(complaint: dict) -> str:
    if complaint.get("needs_review"):
        return "Human officer must verify the AI classification before dispatch."
    if complaint.get("sla_status", "").startswith("Overdue"):
        return "Escalate this overdue incident to the department supervisor."
    if complaint.get("severity") == "Critical" or complaint.get("safety_flag"):
        return "Dispatch the nearest qualified team immediately and secure the area."
    if complaint.get("resolution_evidence") and not complaint.get("fully_verified"):
        return "Review completion evidence and collect remaining stakeholder approvals."
    if complaint.get("status") in {"Submitted", "Assigned"}:
        return "Assign a qualified contractor or departmental field team."
    return "Monitor SLA progress and require photographic evidence before closure."


@router.get("/incidents/{complaint_id}")
async def incident_workspace(complaint_id: str, _admin: dict = Depends(require_operator)):
    complaint = await civic_repo.find_one("complaints", "complaint_id", complaint_id)
    if not complaint:
        raise HTTPException(status_code=404, detail="Complaint not found")
    check_complaint_scope(_admin, complaint)
    contractors = await civic_repo.list_all("contractors")
    offers = await civic_repo.list_page("offers", query={"complaint_id": complaint_id}, limit=100, sort=[("created_at", -1)])
    repair_requests = await civic_repo.list_page("repair_requests", query={"complaint_id": complaint_id}, limit=100, sort=[("created_at", -1)])
    linked = []
    if complaint.get("incident_id"):
        linked = await civic_repo.list_page("complaints", query={"$and": [authority_scope(_admin),
            {"incident_id": complaint["incident_id"], "complaint_id": {"$ne": complaint_id}}]},
            limit=20, sort=[("created_at", -1)])
    return {
        "complaint": complaint,
        "contractor_matches": rank_contractors(contractors, complaint)[:5],
        "offers": offers,
        "repair_requests": repair_requests,
        "linked_reports": [{"complaint_id": row["complaint_id"], "status": row["status"],
                            "created_at": row.get("created_at")} for row in linked],
        "recommended_action": recommended_action(complaint),
        "risk_signals": [
            label for active, label in [
                (complaint.get("safety_flag"), "Public safety risk"),
                (complaint.get("needs_review"), "Human review required"),
                (complaint.get("hotspot_warning"), "Recurring-area hotspot"),
                (complaint.get("duplicate_count", 1) > 1, "Duplicate citizen reports"),
                (complaint.get("sla_status", "").startswith("Overdue"), "SLA overdue"),
                (complaint.get("low_quality_image"), "Low-quality evidence"),
            ] if active
        ],
    }


class JurisdictionChange(BaseModel):
    city_id: str = Field(min_length=1, max_length=80)
    neighborhood: Optional[str] = Field(None, max_length=120)
    reason: str = Field(min_length=3, max_length=500)


@router.patch("/incidents/{complaint_id}/jurisdiction")
async def change_jurisdiction(complaint_id: str, payload: JurisdictionChange, admin: dict = Depends(require_admin)):
    complaint = await civic_repo.find_one("complaints", "complaint_id", complaint_id)
    if not complaint:
        raise HTTPException(404, "Complaint not found")
    location = complaint.get("location") or {}
    city_id, neighborhood = await validate_place(payload.city_id, payload.neighborhood, location.get("latitude"), location.get("longitude"))
    place = {"city_id": city_id, "neighborhood": neighborhood}
    async with civic_repo.transaction() as session:
        updated = await update_report(complaint, {"location": {**location, **place}}, session=session)
        await record_audit_event("complaint", complaint_id, "jurisdiction_updated", admin,
                                 {key: location.get(key) for key in place}, place, payload.reason, session=session)
    return updated
