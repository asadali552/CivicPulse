from fastapi import APIRouter, HTTPException, Request
from app.core.rate_limit import throttle

from app.db.repository import civic_repo
from app.services.privacy import public_complaint
from app.services.accountability import build_accountability_receipt

router = APIRouter(prefix="/api/track", tags=["tracking"])


def _complaint_id(value: str) -> str:
    normalized = value.strip().upper()
    return normalized if normalized.startswith("CP-") else f"CP-{normalized}"


@router.get("/{complaint_id}")
async def track_complaint(complaint_id: str, request: Request):
    await throttle(request, "public-tracking", 120)
    complaint_id = _complaint_id(complaint_id)
    complaint = await civic_repo.find_one("complaints", "complaint_id", complaint_id)
    if not complaint:
        raise HTTPException(status_code=404, detail="Complaint not found")
    offers = await civic_repo.list_page("offers", query={"complaint_id": complaint_id}, limit=100)
    public = public_complaint(complaint)
    return {
        "complaint": public,
        "complaint_id": complaint["complaint_id"],
        "status": complaint["status"],
        "summary": public.get("summary"),
        "department": public.get("department"),
        "priority_score": public.get("priority_score"),
        "status_history": public["status_history"],
        "offers": [{"status": offer.get("status"), "proof_required": offer.get("proof_required"), "created_at": offer.get("created_at")} for offer in offers],
    }


@router.get("/{complaint_id}/receipt")
async def accountability_receipt(complaint_id: str, request: Request):
    await throttle(request, "public-receipt", 40)
    complaint_id = _complaint_id(complaint_id)
    complaint = await civic_repo.find_one("complaints", "complaint_id", complaint_id)
    if not complaint:
        raise HTTPException(status_code=404, detail="Complaint not found")
    return await build_accountability_receipt(complaint)
