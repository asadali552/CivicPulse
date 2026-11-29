from __future__ import annotations

import hashlib
import json

from app.db.repository import civic_repo, now_utc
from app.services.privacy import public_complaint, redact_public_text


def _canonical_hash(value) -> str:
    payload = json.dumps(value, sort_keys=True, default=str, separators=(",", ":")).encode("utf-8")
    return "sha256:" + hashlib.sha256(payload).hexdigest()


async def build_accountability_receipt(complaint: dict) -> dict:
    public = public_complaint(complaint)
    incident_id = complaint.get("incident_id")
    cluster_query = {"incident_id": incident_id} if incident_id else {"complaint_id": complaint["complaint_id"]}
    cluster_count = await civic_repo.count("complaints", cluster_query)
    cluster = await civic_repo.list_page("complaints", query={**cluster_query, "$and": [
        {"complaint_id": {"$ne": complaint["complaint_id"]}},
    ]}, limit=49, sort=[("created_at", 1), ("complaint_id", 1)])
    cluster.insert(0, public)
    offers = await civic_repo.list_page("offers", query={"complaint_id": complaint["complaint_id"]},
                                       limit=50, sort=[("created_at", -1)])
    audit = await civic_repo.list_page("audit_events", query={"entity_type": "complaint", "entity_id": complaint["complaint_id"]},
                                      limit=100, sort=[("created_at", -1)])
    receipt = {
        "receipt_version": "1.0",
        "generated_at": now_utc(),
        "complaint_id": complaint["complaint_id"],
        "incident_id": incident_id,
        "public_case": public,
        "incident_report_count": max(1, cluster_count),
        "incident_reports_truncated": cluster_count > len(cluster),
        "incident_reports": [{
            "complaint_id": item.get("complaint_id"),
            "created_at": item.get("created_at"),
            "channel": item.get("channel"),
            "status": item.get("status"),
        } for item in cluster],
        "ai_assessment": {
            "source": complaint.get("analysis_source"),
            "category": complaint.get("ai_category"),
            "severity": complaint.get("ai_severity"),
            "department": complaint.get("ai_department"),
            "confidence": public.get("confidence"),
            "human_review_required": complaint.get("needs_review", False),
            "final_decision": public.get("final_decision"),
        },
        "priority": {
            "score": complaint.get("priority_score"),
            "breakdown": complaint.get("priority_breakdown"),
            "methodology": "Severity, safety, incident reports, affected citizens, waiting time, and location impact; AI does not authorize closure.",
        },
        "sla": {
            "started_at": complaint.get("sla_started_at"),
            "due_at": complaint.get("sla_due_at"),
            "status": complaint.get("sla_status"),
        },
        "assignments": [{
            "offer_id": item.get("offer_id"), "contractor_name": redact_public_text(item.get("contractor_name")),
            "status": item.get("status"), "created_at": item.get("created_at"),
        } for item in offers],
        "resolution": {
            "evidence": public.get("resolution_evidence"),
            "evidence_hash": _canonical_hash(public.get("resolution_evidence")) if public.get("resolution_evidence") else None,
            "approvals": complaint.get("resolution_approvals"),
            "fully_verified": public.get("fully_verified", False),
            "citizen_verification": public.get("citizen_verification"),
            "resolved_at": complaint.get("resolved_at"),
        },
        "audit_summary": [{
            "action": item.get("action"), "actor_role": item.get("actor_role"),
            "source": item.get("source"), "created_at": item.get("created_at"),
            "event_hash": item.get("event_hash"), "previous_hash": item.get("previous_hash"),
        } for item in sorted(audit, key=lambda value: str(value.get("created_at")))],
    }
    receipt["receipt_hash"] = _canonical_hash(receipt)
    return receipt
