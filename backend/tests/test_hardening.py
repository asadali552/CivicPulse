import asyncio
import pytest
from pydantic import ValidationError
from fastapi import HTTPException

from app.core.config import settings
from app.db.repository import CivicRepository
from app.services.drive_verification import normalize_drive_url, verification_url
from app.services.payments import release_contractor_payment


def test_production_rejects_demo_modes_and_insecure_origins():
    from app.core.config import Settings
    production = {
        "environment": "production", "admin_username": "operator", "admin_password": "unique-test-password",
        "public_base_url": "https://urbanfix.example.org", "allow_memory_fallback": False, "seed_demo_data": False,
        "reporter_token_secret": "x" * 32, "mongo_uri": "mongodb://db:27017",
        "cloudinary_url": "cloudinary://key:secret@cloud", "payment_provider": "stripe",
        "stripe_secret_key": "sk_test_placeholder",
    }
    assert Settings(**production).environment == "production"
    for invalid in ({"allow_demo_admin": True}, {"seed_demo_data": True}, {"allow_memory_fallback": True},
                    {"admin_password": "admin"}, {"public_base_url": "http://urbanfix.example.org"},
                    {"cors_origins": ["*"]}):
        with pytest.raises(ValidationError):
            Settings(**(production | invalid))


def test_unavailable_ai_supplies_no_confidence_and_requires_human_review(monkeypatch):
    from app.services.ai.gemini import analyze_complaint
    from app.services.workflow import requires_review
    monkeypatch.setattr(settings, "gemini_api_key", "")
    analysis = asyncio.run(analyze_complaint("Pothole at the crossing"))
    assert analysis["analysis_source"] == "fallback-rules" and analysis["confidence"] is None
    assert requires_review(analysis, {"location": {"area": "Crossing"}})[0]


def test_drive_links_are_allowlisted_and_canonical_download_is_used():
    link = "https://drive.google.com/file/d/abc_DEF-123/view?usp=sharing"
    assert normalize_drive_url(link) == link
    assert verification_url(link) == "https://drive.google.com/uc?export=download&id=abc_DEF-123"
    with pytest.raises(HTTPException) as rejected:
        normalize_drive_url("https://drive.google.com.attacker.example/file/d/abc/view")
    assert rejected.value.status_code == 422


def test_memory_transaction_rolls_back_all_collections():
    repo = CivicRepository()
    repo.use_memory = True
    async def execute():
        async with repo.transaction() as session:
            await repo.insert_one("complaints", {"complaint_id": "CP-ROLLBACK"}, session=session)
            await repo.insert_one("audit_events", {"event_id": "AUD-ROLLBACK"}, session=session)
            raise RuntimeError("fail after partial write")
    with pytest.raises(RuntimeError):
        asyncio.run(execute())
    assert repo.memory["complaints"] == []
    assert repo.memory["audit_events"] == []


def test_demo_payment_is_explicit_and_idempotency_ready(monkeypatch):
    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "payment_provider", "demo")
    receipt = asyncio.run(release_contractor_payment(
        {"offer_id": "OFF-1", "complaint_id": "CP-1", "budget_cap": 1250},
        {"payout_account_id": None},
    ))
    assert receipt.provider == "demo"
    assert receipt.reference == "demo-OFF-1"
    assert receipt.amount == 1250


def test_cluster_results_are_bounded_and_preserve_single_marker_identity():
    repo = CivicRepository()
    repo.use_memory = True
    repo.memory["complaints"] = [
        {"complaint_id": "CP-1", "location": {"latitude": 31.5, "longitude": 74.3}, "priority_score": 80, "severity": "Critical"},
        {"complaint_id": "CP-2", "location": {"latitude": 31.5001, "longitude": 74.3001}, "priority_score": 60, "severity": "Medium"},
        {"complaint_id": "OUTSIDE", "location": {"latitude": 40, "longitude": 70}, "priority_score": 10, "severity": "Low"},
    ]
    clusters = asyncio.run(repo.complaint_clusters(74, 31, 75, 32, 10))
    assert sum(row["count"] for row in clusters) == 2
    assert max(row["critical_count"] for row in clusters) == 1
