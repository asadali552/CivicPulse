from app.db.repository import civic_repo, now_utc, public_id

KINDS = (
    "report_status", "department_assignment", "resolution_verified", "comment", "reply",
    "contractor_assignment", "evidence_review", "authority_action",
)


async def notify(user_id, kind, *, session=None, **target):
    if not user_id:
        return
    user = await civic_repo.find_one("users", "user_id", user_id, session=session)
    if not user or user.get("disabled") or not user.get("notification_preferences", {}).get(kind, True):
        return
    await civic_repo.insert_one("notifications", {
        "notification_id": public_id("NTF"), "user_id": user_id, "kind": kind,
        "target": target, "read": False, "created_at": now_utc(),
    }, session=session)


async def complaint_notifications(before, after, session):
    kinds = []
    if before.get("status") != after.get("status"):
        kinds.append("report_status")
    if before.get("department") != after.get("department") or (
        before.get("status") != "Assigned" and after.get("status") == "Assigned"
    ):
        kinds.append("department_assignment")
    if after.get("status") == "Resolved" and after.get("fully_verified") and (
        before.get("status") != "Resolved" or not before.get("fully_verified")
    ):
        kinds.append("resolution_verified")
    if not kinds:
        return
    report_id = after["complaint_id"]
    recipients = {after.get("owner_user_id")}
    async for row in civic_repo.stream("report_preferences", {"complaint_id": report_id, "followed": True},
                                       {"user_id": 1}, session=session):
        recipients.add(row["user_id"])
    for recipient in recipients - {None}:
        for kind in kinds:
            await notify(recipient, kind, complaint_id=report_id, session=session)


async def contractor_notification(offer, kind, session=None):
    contractor = await civic_repo.find_one("contractors", "contractor_id", offer["contractor_id"], session=session)
    if contractor and contractor.get("verified"):
        await notify(contractor.get("user_id"), kind, offer_id=offer["offer_id"],
                     complaint_id=offer["complaint_id"], session=session)
