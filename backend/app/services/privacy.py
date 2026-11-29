from __future__ import annotations

import re


PUBLIC_COMPLAINT_FIELDS = {
    "complaint_id", "incident_id", "description", "summary", "image_url", "category", "severity",
    "ai_category", "ai_severity", "ai_department", "confidence", "department",
    "priority_score", "priority_breakdown", "duplicate_count", "affected_count", "needs_review",
    "sla_minutes", "sla_started_at", "sla_due_at", "sla_status", "sla_remaining_label",
    "recurring_count_90d", "hotspot_warning", "safety_flag", "low_quality_image", "missing_location",
    "multi_issue_detected", "data_label", "status", "channel", "created_at", "updated_at",
    "resolution_approvals", "fully_verified", "resolved_at", "assigned_at", "acknowledged_at",
    "reopened_at", "resolution_submitted_at", "analysis_source", "is_civic_issue",
    "detected_language", "citizen_response", "volunteer_eligible", "volunteer_eligibility_reason",
    "assigned_contractor_id", "assigned_contractor_name", "contractor_ratings", "community_repair_interest_count",
}

PII_PATTERNS = (
    (re.compile(r"(?<!\d)(?:\+?92[-\s]?)?0?3\d{2}[-\s]?\d{7}(?!\d)"), "[phone redacted]"),
    (re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I), "[email redacted]"),
    (re.compile(r"(?<!\d)\d{5}-?\d{7}-?\d(?!\d)"), "[identifier redacted]"),
)

PUBLIC_ID_FIELDS = {"complaint_id", "incident_id", "city_id", "assigned_contractor_id",
                    "post_id", "comment_id", "parent_id"}


def redact_public_text(value):
    if not isinstance(value, str):
        return value
    for pattern, replacement in PII_PATTERNS:
        value = pattern.sub(replacement, value)
    return value


def public_media_url(value):
    if not isinstance(value, str):
        return None
    from urllib.parse import urlsplit
    try:
        parsed = urlsplit(value)
    except ValueError:
        return None
    if parsed.scheme == "https" and parsed.hostname and parsed.username is None and parsed.password is None:
        return value
    if re.fullmatch(r"/uploads/[a-zA-Z0-9_-]+\.(?:jpg|jpeg|gif|png|webp)", value, re.I):
        return value
    return None


def exposed_fields(data, fields):
    return {key: data[key] if key in PUBLIC_ID_FIELDS else redact_public_text(data[key])
            for key in fields if key in data}


def public_complaint(item: dict) -> dict:
    result = exposed_fields(item, PUBLIC_COMPLAINT_FIELDS)
    if item.get("analysis_source") == "fallback-rules" and "confidence" in result:
        result["confidence"] = None
    if "image_url" in result:
        result["image_url"] = public_media_url(item["image_url"])
    location = exposed_fields(item.get("location") or {}, ("area", "city_id", "neighborhood", "latitude", "longitude", "source", "confirmed"))
    for field in ("latitude", "longitude"):
        if isinstance(location.get(field), (int, float)):
            location[field] = round(location[field], 3)
    result["location"] = location
    result["status_history"] = [
        exposed_fields(event, ("status", "note", "at", "done", "step", "time", "stakeholder", "outcome"))
        for event in item.get("status_history") or []
    ]
    if (decision := item.get("final_decision")) is not None:
        result["final_decision"] = exposed_fields(decision, ("category", "severity", "department", "at"))
    if evidence := item.get("resolution_evidence"):
        result["resolution_evidence"] = exposed_fields(evidence, ("completion_note", "uploaded_at", "submitted_at", "report_access"))
        for field in ("before_image_url", "after_image_url", "report_url"):
            if field in evidence:
                result["resolution_evidence"][field] = public_media_url(evidence[field])
    if verification := item.get("citizen_verification"):
        result["citizen_verification"] = exposed_fields(verification, ("outcome", "fixed", "verified_at"))
    if "fully_verified" in result:
        result["fully_verified"] = item.get("status") == "Resolved" and bool(result["fully_verified"])
    result["public_reporter_visible"] = False
    return result
