from __future__ import annotations

from dataclasses import dataclass
import asyncio
import logging

from fastapi import HTTPException

from app.core.config import settings
from app.db.repository import civic_repo, now_utc
from app.services.report_updates import update_report

logger = logging.getLogger(__name__)


@dataclass
class PaymentReceipt:
    provider: str
    reference: str
    amount: int
    currency: str = "pkr"


def check_release(amount: int, destination: str | None) -> None:
    if amount <= 0:
        raise HTTPException(409, "A positive approved budget is required before payment")
    if settings.payment_provider == "demo" and settings.environment != "production":
        return
    if settings.payment_provider != "stripe" or not settings.stripe_secret_key:
        raise HTTPException(503, "Payment provider is unavailable")
    if not destination:
        raise HTTPException(409, "Recipient payout account is not configured")


async def claim_release(collection, key, record, complaint, *, amount, destination):
    """Fence rework and other releases before contacting the provider."""
    check_release(amount, destination)
    async with civic_repo.transaction() as session:
        marked = await civic_repo.update_one(collection, key, record[key], {"release_started_at": now_utc()},
                                             expected={"status": record["status"], "release_started_at": None}, session=session)
        if not marked:
            raise HTTPException(409, "Payment release is already pending or the work changed")
        return await update_report(complaint, {"payment_pending": record[key]}, session=session)


async def release_contractor_payment(offer: dict, contractor: dict) -> PaymentReceipt:
    return await _release(
        reference=offer["offer_id"], amount=int(offer.get("budget_cap") or 0),
        destination=contractor.get("payout_account_id"),
        metadata={"offer_id": offer["offer_id"], "complaint_id": offer["complaint_id"]},
    )


async def release_community_payment(request: dict, applicant: dict) -> PaymentReceipt:
    return await _release(
        reference=request["request_id"], amount=int(request.get("approved_budget") or request.get("estimated_price") or 0),
        destination=applicant.get("payout_account_id"),
        metadata={"request_id": request["request_id"], "complaint_id": request["complaint_id"]},
    )


async def _release(*, reference: str, amount: int, destination: str | None, metadata: dict) -> PaymentReceipt:
    check_release(amount, destination)
    if settings.payment_provider == "demo":
        return PaymentReceipt("demo", f"demo-{reference}", amount)
    try:
        import stripe
        client = stripe.StripeClient(settings.stripe_secret_key, http_client=stripe.RequestsClient(timeout=15), max_network_retries=0)
        transfer = await asyncio.to_thread(client.transfers.create, {
            "amount": amount * 100, "currency": "pkr", "destination": destination,
            "transfer_group": reference, "metadata": metadata,
        }, options={"idempotency_key": f"civicpulse-release-{reference}"})
        return PaymentReceipt("stripe", transfer.id, amount)
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("payment_release_requires_reconciliation error_type=%s", type(exc).__name__)
        raise HTTPException(502, "Payment release is pending reconciliation") from exc
