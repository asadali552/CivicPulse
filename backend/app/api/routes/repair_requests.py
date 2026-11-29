from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, File, Form, Query, UploadFile
from pydantic import BaseModel, Field

from app.db.repository import civic_repo, now_utc, public_id
from app.services.storage.cloudinary import store_upload
from app.core.security import authority_scope, check_complaint_scope, require_admin, require_operator, require_user
from app.services.audit import record_audit_event
from app.services.notifications import notify
from app.services.report_updates import update_report
from app.services.privacy import public_media_url
from app.services.payments import claim_release, release_community_payment
from app.services.volunteer_safety import volunteer_eligibility

router = APIRouter(prefix="/api/repair-requests", tags=["community repair requests"])


class RepairRequestCreate(BaseModel):
    complaint_id: str
    applicant_name: str = ""
    applicant_contact: str = ""
    estimated_price: int = Field(..., gt=0, le=10_000_000)
    plan: str = Field(..., min_length=10, max_length=3000)
    estimated_hours: int = Field(default=24, ge=1, le=720)


class DecisionCreate(BaseModel):
    approved: bool
    approved_budget: Optional[int] = Field(default=None, gt=0, le=10_000_000)
    note: Optional[str] = Field(default=None, max_length=1000)


class ProofCreate(BaseModel):
    before_image_url: Optional[str] = None
    after_image_url: str = Field(..., min_length=3, max_length=2000)
    completion_note: str = Field(..., min_length=5, max_length=2000)
    gps_latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    gps_longitude: Optional[float] = Field(default=None, ge=-180, le=180)


@router.get("")
async def list_repair_requests(page: int = Query(1, ge=1), limit: int = Query(100, ge=1, le=200), user: dict = Depends(require_user)):
    options = {"skip": (page - 1) * limit, "limit": limit + 1}
    if user["role"] == "authority":
        rows = await civic_repo.list_report_children("repair_requests", authority_scope(user), id_field="request_id", **options)
    else:
        query = {} if user["role"] == "admin" else {"applicant_user_id": user["user_id"]}
        rows = await civic_repo.list_page("repair_requests", query=query, sort=[("created_at", -1), ("request_id", 1)], **options)
    return {"requests": rows[:limit], "has_more": len(rows) > limit}


@router.post("")
async def create_repair_request(payload: RepairRequestCreate, user: dict = Depends(require_user)):
    if user["role"] != "youth":
        raise HTTPException(status_code=403, detail="A youth account is required to submit repair proposals")
    complaint = await civic_repo.find_one("complaints", "complaint_id", payload.complaint_id)
    if not complaint:
        raise HTTPException(status_code=404, detail="Complaint not found")
    if complaint.get("status") == "Resolved":
        raise HTTPException(status_code=409, detail="This problem is already resolved")
    eligible, reason = volunteer_eligibility(complaint)
    if not eligible:
        raise HTTPException(status_code=403, detail=reason)
    existing = await civic_repo.list_page("repair_requests", query={
        "applicant_user_id": user["user_id"], "complaint_id": payload.complaint_id,
        "$and": [{"status": {"$ne": "Rejected"}}, {"status": {"$ne": "Completed"}}],
    }, limit=1)
    if existing:
        raise HTTPException(status_code=409, detail="You already have an active proposal for this problem")
    assigned_offer = await civic_repo.list_page("offers", query={"complaint_id": payload.complaint_id,
        "status": {"$in": ["Sent", "Accepted", "In Progress", "Proof Submitted"]}}, limit=1)
    if assigned_offer:
        raise HTTPException(status_code=409, detail="This incident is already assigned to a professional contractor")
    timestamp = now_utc()
    request = {
        "request_id": public_id("REQ"),
        **payload.model_dump(),
        "applicant_user_id": user["user_id"],
        "applicant_name": user["name"],
        "applicant_contact": user.get("email") or payload.applicant_contact,
        "issue_title": complaint.get("summary") or complaint.get("description"),
        "issue_location": complaint.get("location"),
        "status": "Pending Admin Review",
        "approved_budget": None,
        "funds_status": "Not Allocated",
        "proof": None,
        "admin_note": None,
        "created_at": timestamp,
        "updated_at": timestamp,
    }
    async with civic_repo.transaction() as session:
        created = await civic_repo.insert_one("repair_requests", request, session=session)
        await record_audit_event("repair_request", created["request_id"], "created", user, after={"complaint_id": payload.complaint_id, "estimated_price": payload.estimated_price}, session=session)
        await civic_repo.update_one("complaints", "complaint_id", payload.complaint_id, {
            "community_repair_interest_count": complaint.get("community_repair_interest_count", 0) + 1,
        }, session=session)
    return created


@router.patch("/{request_id}/decision")
async def decide_repair_request(request_id: str, payload: DecisionCreate, _admin: dict = Depends(require_operator)):
    request = await civic_repo.find_one("repair_requests", "request_id", request_id)
    if not request:
        raise HTTPException(status_code=404, detail="Repair request not found")
    complaint = await civic_repo.find_one("complaints", "complaint_id", request["complaint_id"])
    if not complaint:
        raise HTTPException(404, "Complaint not found")
    check_complaint_scope(_admin, complaint)
    if request.get("status") != "Pending Admin Review":
        raise HTTPException(status_code=409, detail=f"A decision cannot be recorded while request is {request.get('status')}")
    if payload.approved and payload.approved_budget is None:
        raise HTTPException(status_code=400, detail="Approved budget is required")
    async with civic_repo.transaction() as session:
        current = await civic_repo.find_one("complaints", "complaint_id", request["complaint_id"], session=session)
        if not current:
            raise HTTPException(404, "Complaint not found")
        check_complaint_scope(_admin, current)
        if payload.approved:
            related = {"complaint_id": request["complaint_id"]}
            competing = await civic_repo.list_page("repair_requests", query={**related, "request_id": {"$ne": request_id},
                "status": {"$in": ["Approved - Awaiting Work", "Proof Submitted - Awaiting Verification"]}}, limit=1, session=session)
            contractor_jobs = await civic_repo.list_page("offers", query={**related,
                "status": {"$in": ["Sent", "Accepted", "In Progress", "Proof Submitted"]}}, limit=1, session=session)
            if competing or contractor_jobs or current.get("status") in {"Resolved", "Rejected"}:
                raise HTTPException(409, "This incident is closed or already has an active assignment")
            await update_report(current, {}, session=session)
        updated = await civic_repo.update_one("repair_requests", "request_id", request_id, {
            "status": "Approved - Awaiting Work" if payload.approved else "Rejected",
            "approved_budget": payload.approved_budget if payload.approved else None,
            "funds_status": "Budget Reserved" if payload.approved else "Not Allocated",
            "admin_note": payload.note,
        }, expected={"status": request["status"]}, session=session)
        if not updated:
            raise HTTPException(409, "Repair request changed")
        await notify(request["applicant_user_id"], "authority_action", request_id=request_id, session=session)
        await record_audit_event("repair_request", request_id, "approved" if payload.approved else "rejected", _admin, {"status": request.get("status")}, {"status": updated.get("status"), "approved_budget": updated.get("approved_budget")}, payload.note, session=session)
    return updated


@router.post("/{request_id}/proof")
async def submit_repair_proof(request_id: str, payload: ProofCreate, user: dict = Depends(require_user)):
    request = await civic_repo.find_one("repair_requests", "request_id", request_id)
    if not request:
        raise HTTPException(status_code=404, detail="Repair request not found")
    if user["role"] != "admin" and request.get("applicant_user_id") != user["user_id"]:
        raise HTTPException(status_code=403, detail="You can only submit proof for your own repair request")
    if request.get("status") != "Approved - Awaiting Work":
        raise HTTPException(status_code=400, detail="Request must be approved before proof can be submitted")
    if not public_media_url(payload.after_image_url) or (payload.before_image_url and not public_media_url(payload.before_image_url)):
        raise HTTPException(422, "Invalid proof image URL")
    async with civic_repo.transaction() as session:
        updated = await civic_repo.update_one("repair_requests", "request_id", request_id, {
            "status": "Proof Submitted - Awaiting Verification",
            "proof": payload.model_dump() | {"submitted_at": now_utc()},
        }, expected={"status": request["status"]}, session=session)
        if not updated:
            raise HTTPException(409, "Repair request changed")
        await record_audit_event("repair_request", request_id, "proof_submitted", user, {"status": request.get("status")}, {"status": updated.get("status")}, payload.completion_note, session=session)
    return updated


@router.post("/{request_id}/proof-with-image")
async def submit_repair_proof_image(
    request_id: str,
    completion_note: str = Form(..., min_length=5),
    image: UploadFile = File(...),
    gps_latitude: Optional[float] = Form(default=None),
    gps_longitude: Optional[float] = Form(default=None),
    user: dict = Depends(require_user),
):
    request = await civic_repo.find_one("repair_requests", "request_id", request_id)
    if not request:
        raise HTTPException(status_code=404, detail="Repair request not found")
    if user["role"] != "admin" and request.get("applicant_user_id") != user["user_id"]:
        raise HTTPException(status_code=403, detail="You can only submit proof for your own repair request")
    if request.get("status") != "Approved - Awaiting Work":
        raise HTTPException(status_code=409, detail="Request must be approved before proof can be uploaded")
    image_url = await store_upload(image)
    return await submit_repair_proof(request_id, ProofCreate(
        after_image_url=image_url,
        completion_note=completion_note,
        gps_latitude=gps_latitude,
        gps_longitude=gps_longitude,
    ), user)


@router.post("/{request_id}/release-funds")
async def release_funds(request_id: str, _admin: dict = Depends(require_admin)):
    request = await civic_repo.find_one("repair_requests", "request_id", request_id)
    if not request:
        raise HTTPException(status_code=404, detail="Repair request not found")
    if request.get("status") == "Completed" and request.get("funds_status") == "Released":
        return request
    if request.get("status") != "Proof Submitted - Awaiting Verification" or not request.get("proof"):
        raise HTTPException(status_code=400, detail="Verified completion proof is required before funds can be released")
    applicant = await civic_repo.find_one("users", "user_id", request["applicant_user_id"])
    if not applicant:
        raise HTTPException(status_code=409, detail="Community worker payment profile is unavailable")
    complaint = await civic_repo.find_one("complaints", "complaint_id", request["complaint_id"])
    if not complaint:
        raise HTTPException(404, "Complaint not found")
    complaint = await claim_release("repair_requests", "request_id", request, complaint,
        amount=int(request.get("approved_budget") or request.get("estimated_price") or 0), destination=applicant.get("payout_account_id"))
    payment = await release_community_payment(request, applicant)
    history = complaint.get("status_history", [])
    history.append({"status": "Resolved", "note": f"Community repair proof verified and funds released for {request_id}.", "at": now_utc()})
    async with civic_repo.transaction() as session:
        updated = await civic_repo.update_one("repair_requests", "request_id", request_id, {
            "status": "Completed", "funds_status": "Released", "funds_released_at": now_utc(),
            "payment_provider": payment.provider, "payment_reference": payment.reference,
        }, expected={"status": request["status"]}, session=session)
        if not updated:
            raise HTTPException(409, "Repair request changed")
        await update_report(complaint, {
            "status": "Resolved", "resolution_evidence": request["proof"],
            "resolution_approvals": {"contractor": True, "government": True}, "fully_verified": True,
            "resolved_at": now_utc(), "status_history": history, "payment_pending": None,
        }, session=session)
        await notify(request["applicant_user_id"], "evidence_review", request_id=request_id, session=session)
        await record_audit_event("repair_request", request_id, "payment_released_after_proof", _admin, {"status": request.get("status"), "funds_status": request.get("funds_status")}, {"status": "Completed", "funds_status": "Released", "payment_reference": payment.reference}, "Completion proof reviewed by authority", session=session)
    return updated
