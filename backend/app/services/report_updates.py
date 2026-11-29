from fastapi import HTTPException

from app.db.repository import civic_repo
from app.services.notifications import complaint_notifications


async def update_report(before, changes, *, session):
    """Commit a civic workflow change and its recipient notifications together."""
    if before.get("payment_pending") and changes.get("payment_pending", True) is not None:
        raise HTTPException(409, "A payment release is pending reconciliation for this report")
    updated = await civic_repo.update_one(
        "complaints", "complaint_id", before["complaint_id"], {**changes, "workflow_revision": (before.get("workflow_revision") or 0) + 1}, session=session,
        expected={"status": before.get("status"), "updated_at": before.get("updated_at"),
                  "department": before.get("department"), "workflow_revision": before.get("workflow_revision"),
                  "payment_pending": before.get("payment_pending")},
    )
    if not updated:
        raise HTTPException(409, "Report changed. Refresh and retry.")
    await complaint_notifications(before, updated, session)
    return updated
