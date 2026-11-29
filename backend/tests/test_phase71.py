from datetime import datetime, timedelta, timezone
from io import BytesIO
import os
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.core.config import settings
from app.db.repository import CivicRepository, civic_repo
from app.main import app


@pytest.fixture
def client(monkeypatch):
    async def connect():
        civic_repo.memory = CivicRepository().memory
        civic_repo.use_memory = True

    uri = os.environ.get("URBANFIX_TEST_MONGO_URI")
    if uri:
        # A unique disposable database. Never use application database settings.
        monkeypatch.setattr(settings, "mongo_uri", uri)
        monkeypatch.setattr(settings, "mongo_db_name", f"urbanfix_test_{uuid4().hex}")
        monkeypatch.setattr(settings, "allow_memory_fallback", False)
    else:
        monkeypatch.setattr(civic_repo, "connect", connect)
    monkeypatch.setattr(settings, "seed_demo_data", False)
    with TestClient(app) as client:
        try:
            yield client
        finally:
            if uri:
                assert not civic_repo.use_memory
                async def cleanup():
                    await civic_repo.client.drop_database(settings.mongo_db_name)
                client.portal.call(cleanup)


def account(client, email="citizen@example.org", **fields):
    return client.post("/api/auth/register", json={
        "name": "Civic Resident", "email": email, "password": "secure-password-123", **fields,
    })


def csrf(response):
    assert response.status_code < 300, response.text
    return {"X-CSRF-Token": response.json()["csrf_token"]}


def test_public_registration_cannot_assign_privileges(client):
    assert account(client, account_type="authority").status_code == 422
    result = account(client, account_type="contractor")
    assert result.status_code == 200
    assert result.json()["account_role"] == "citizen"
    assert client.portal.call(civic_repo.count, "contractors") == 0
    assert client.get("/api/operations/queue").status_code == 403


def login(client, email="admin", password="admin"):
    return csrf(client.post("/api/auth/login", json={"email": email, "password": password}))


def seed(client, collection, document):
    return client.portal.call(civic_repo.insert_one, collection, document)


def city_catalog(client, admin):
    for city_id in ("sample-east", "sample-west"):
        result = client.post("/api/geo/cities", headers=admin, json={
            "city_id": city_id, "name": city_id, "country": "Pakistan", "neighborhoods": ["Central"],
        })
        assert result.status_code == 201, result.text


def report(client, report_id, city_id="sample-east", department="Roads Department", **fields):
    return seed(client, "complaints", {
        "complaint_id": report_id, "status": "Submitted", "description": "Road issue",
        "summary": "Road issue", "location": {"area": "Central", "city_id": city_id, "neighborhood": "central"},
        "category": "Road Infrastructure", "department": department,
        "severity": "High", "priority_score": 70, "created_at": datetime(2026, 9, 1, tzinfo=timezone.utc),
        **fields,
    })


def provision(client, user_id, admin, role, **fields):
    response = client.patch(f"/api/auth/accounts/{user_id}/provision", headers=admin, json={"role": role, **fields})
    assert response.status_code == 200, response.text
    return response


def test_authority_scoping_and_verified_announcement(client):
    operator = account(client, "officer@example.org").json()["user_id"]
    admin = login(client)
    city_catalog(client, admin)
    provision(client, operator, admin, "authority", scopes=[{"city_id": "sample-east", "department": "Roads Department"}])
    report(client, "CP-OWN", status="Resolved", incident_id="INC-SCOPED", fully_verified=True, resolution_approvals={"contractor": True, "government": True})
    report(client, "CP-OTHER", "sample-west", incident_id="INC-SCOPED")
    report(client, "CP-DIFF", department="Water Department", incident_id="INC-SCOPED")
    report(client, "CP-OPEN", incident_id="INC-SCOPED")
    seed(client, "offers", {"offer_id": "OFF-OWN", "complaint_id": "CP-OPEN", "status": "Sent"})
    seed(client, "offers", {"offer_id": "OFF-FOREIGN", "complaint_id": "CP-OTHER", "status": "Sent"})
    headers = login(client, "officer@example.org", "secure-password-123")
    assert [item["offer_id"] for item in client.get("/api/offers").json()["offers"]] == ["OFF-OWN"]
    queue = client.get("/api/operations/queue").json()["items"]
    assert {row["complaint_id"] for row in queue} == {"CP-OWN", "CP-OPEN"}
    overview = client.get("/api/operations/queue?include_overview=true").json()["overview"]
    assert overview["metrics"]["total"] == 2
    assert overview["departments"] == {"Roads Department": {"active": 1, "verified": 1}}
    detail = client.get("/api/operations/incidents/CP-OWN")
    assert detail.status_code == 200
    assert [row["complaint_id"] for row in detail.json()["linked_reports"]] == ["CP-OPEN"]
    for report_id in ("CP-OTHER", "CP-DIFF"):
        assert client.get(f"/api/operations/incidents/{report_id}").status_code == 403
        assert client.patch(f"/api/complaints/{report_id}/status", headers=headers, json={"status": "Assigned"}).status_code == 403
    post = {"city_id": "sample-east", "topic": "Repair work complete", "message": "The road surface was restored.",
            "department": "Roads Department", "category": "verified_resolution"}
    assert client.post("/api/community/posts", headers=headers, json=post | {"complaint_id": "CP-OPEN"}).status_code == 422
    response = client.post("/api/community/posts", headers=headers, json=post | {"complaint_id": "CP-OWN"})
    assert response.status_code == 201, response.text
    assert response.json()["official"] and response.json()["verified_resolution"]
    assert client.get("/api/community/posts?city_id=sample-east&official=true").json()["posts"][0]["post_id"] == response.json()["post_id"]
    assert client.get("/api/community/posts?city_id=sample-west").json()["posts"] == []


def test_operations_overview_counts_cases_outside_queue_window(client):
    login(client)
    now = datetime.now(timezone.utc)
    reports = [{"complaint_id": f"CP-CAP-{n}", "created_at": now, "status": "Assigned"} for n in range(501)]
    reports.append({"complaint_id": "CP-CAP-OLD", "created_at": now - timedelta(days=400), "status": "Resolved",
                    "fully_verified": True, "resolution_approvals": {"government": True, "contractor": True}})
    client.portal.call(civic_repo.insert_many, "complaints", reports)
    queue = client.get("/api/operations/queue?include_overview=true").json()
    assert queue["has_more"] and len(queue["items"]) == 500
    assert queue["overview"]["metrics"] == {"total": 502, "active": 501, "resolved": 1, "verified": 1,
                                              "review": 0, "overdue": 0, "proofs": 0}


def test_production_analytics_excludes_demo_reports_and_their_offers(client, monkeypatch):
    monkeypatch.setattr(settings, "environment", "production")
    report(client, "CP-REAL", status="Resolved")
    report(client, "CP-DEMO", data_label="Demo")
    seed(client, "offers", {"offer_id": "OFF-REAL", "complaint_id": "CP-REAL"})
    seed(client, "offers", {"offer_id": "OFF-DEMO", "complaint_id": "CP-DEMO"})
    response = client.get("/api/analytics")
    assert response.status_code == 200, response.text
    stats = response.json()
    assert stats["resolved_vs_active"] == {"resolved": 1, "active": 0}
    assert stats["offers_sent"] == 1


def test_community_engagement_cursor_and_moderation(client, monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "upload_dir", str(tmp_path / "evidence"))
    for name in ("cloudinary_url", "cloudinary_cloud_name", "cloudinary_api_key", "cloudinary_api_secret"):
        monkeypatch.setattr(settings, name, "")
    admin = login(client)
    city_catalog(client, admin)
    author = csrf(account(client, "author@example.org"))
    data = {"city_id": "sample-east", "neighborhood": "Central", "topic": "Share cleanup ideas",
            "message": "Please write to hidden@example.org."}
    response = client.post("/api/community/posts", headers=author, json=data | {"official": True})
    assert response.status_code == 422
    assert client.post("/api/community/posts", headers=author, json=data | {"category": "official_update"}).status_code == 403
    post = client.post("/api/community/posts", headers=author, json=data)
    assert post.status_code == 201, post.text
    assert "hidden@example.org" not in post.text
    url = post.json()["url"]
    img = client.post(url + "/media", headers=author, files={"image": ("bad.png", b"invalid", "image/png")})
    assert img.status_code == 415
    photo = BytesIO()
    Image.new("RGB", (8, 8)).save(photo, "PNG")
    img = client.post(url + "/media", headers=author, files={"image": ("valid.png", photo.getvalue(), "image/png")})
    assert img.status_code == 201, img.text
    photo_url = img.json()["media"][0]
    assert client.get(photo_url).headers["content-type"] == "image/png"
    assert client.post("/api/community/posts", headers=author, json=data | {"topic": "Another cleanup post"}).status_code == 201
    first = client.get("/api/community/posts?limit=1&city_id=sample-east").json()
    second = client.get("/api/community/posts", params={"limit": 1, "city_id": "sample-east", "cursor": first["next_cursor"]}).json()
    assert second["posts"][0]["post_id"] == post.json()["post_id"]
    other = csrf(account(client, "neighbor@example.org"))
    assert client.patch(url, headers=other, json={"topic": "Changed", "message": "Changed"}).status_code == 403
    reply = client.post(url + "/comments", headers=other, json={"message": "I can help!"})
    assert reply.status_code == 201, reply.text
    for _ in range(2):
        assert client.post(url + "/reactions", headers=other, json={"reaction": "support"}).status_code == 200
    assert client.get(url).json()["reactions"]["support"] == 1
    assert client.post(url + "/save", headers=other).status_code == 200
    assert client.get("/api/community/saved").json()["posts"][0]["url"] == url
    assert client.post(url + "/report", headers=other, json={"reason": "Potential spam"}).status_code == 202
    assert client.get("/api/community/moderation/queue").status_code == 403
    login(client, "author@example.org", "secure-password-123")
    notifications = client.get("/api/notifications").json()
    assert notifications["unread_count"] == 1
    assert notifications["notifications"][0]["kind"] == "comment"
    notification = notifications["notifications"][0]["notification_id"]
    neighbor = login(client, "neighbor@example.org", "secure-password-123")
    assert client.patch(f"/api/notifications/{notification}", headers=neighbor, json={"read": True}).status_code == 404
    admin = login(client)
    queue = client.get("/api/community/moderation/queue").json()["reports"]
    assert queue[0]["target_id"] == post.json()["post_id"]
    mod = f"/api/community/moderation/posts/{post.json()['post_id']}"
    assert client.patch(mod, headers=admin, json={"action": "remove", "reason": "Queue reviewed"}).status_code == 200
    assert client.get(url).status_code == 404
    assert client.get(photo_url).status_code == 404
    assert url not in client.get("/api/discussions").text
    assert client.patch(mod, headers=admin, json={"action": "restore", "reason": "Appeal upheld"}).status_code == 200
    assert client.get(url).status_code == 200
    assert client.get(photo_url).status_code == 200
    assert client.portal.call(civic_repo.count, "audit_events") >= 4


def test_cloudinary_community_delivery_hides_the_upstream_url(client, monkeypatch):
    import httpx
    from app.services.storage import cloudinary as storage

    requested = []
    async_client = httpx.AsyncClient

    def upstream(request):
        requested.append(request)
        return httpx.Response(200, content=b"image fixture", headers={"content-type": "image/png"})

    monkeypatch.setattr(settings, "cloudinary_cloud_name", "fixture")
    monkeypatch.setattr(settings, "cloudinary_api_key", "fixture")
    monkeypatch.setattr(settings, "cloudinary_api_secret", "fixture")
    monkeypatch.setattr(storage.httpx, "AsyncClient", lambda **kwargs: async_client(
        **kwargs, transport=httpx.MockTransport(upstream)))
    seed(client, "discussions", {"post_id": "DISC-MEDIA", "visibility": "public", "media": [
        {"media_id": "PIC-MEDIA", "public_id": "urbanfix/community/image", "format": "png"}]})
    path = "/api/community/posts/DISC-MEDIA/media/PIC-MEDIA"
    response = client.get(path, follow_redirects=False)
    assert response.status_code == 200 and response.content == b"image fixture"
    assert "no-store" in response.headers["cache-control"]
    assert "location" not in response.headers and len(requested) == 1

    async def remove():
        await civic_repo.update_one("discussions", "post_id", "DISC-MEDIA", {"visibility": "removed"})

    client.portal.call(remove)
    assert client.get(path).status_code == 404
    assert len(requested) == 1


def test_guest_intake_tracking_ownership_and_report_notifications(client, monkeypatch):
    async def analyze(*args, **kwargs):
        return {"category": "Road Infrastructure", "severity": "High", "department": "Roads Department",
                "summary": "Road damage", "reasoning": "Pothole", "confidence": 0.98}

    monkeypatch.setattr("app.api.routes.complaints.analyze_complaint", analyze)
    admin = login(client)
    city_catalog(client, admin)
    client.cookies.clear()
    data = {"description": "A pothole on the corner", "reporter_contact": "private@example.org",
            "location": {"area": "Central", "city_id": "sample-east", "neighborhood": "Central",
                         "latitude": 31.510042, "longitude": 74.310042}}
    guest = client.post("/api/complaints", json=data)
    assert guest.status_code == 200, guest.text
    report_id = guest.json()["complaint_id"]
    token = guest.json()["reporter_verification_token"]
    query = "?west=73&south=31&east=75&north=32&city_id="
    assert client.get("/api/complaints/map" + query + "sample-east").json()["count"] == 1
    assert client.get("/api/complaints/map/clusters" + query + "sample-west").json()["count"] == 0
    track = client.get(f"/api/track/{report_id}")
    assert track.status_code == 200 and token not in track.text and "private@example.org" not in track.text
    assert track.json()["complaint"]["location"]["latitude"] == 31.51
    citizen = csrf(account(client))
    assert client.get("/api/activity/me").json()["items"] == []
    claim = f"/api/activity/reports/{report_id}/claim"
    assert client.post(claim, headers=citizen, json={"token": "invalid-token-guess-not-owner"}).status_code == 403
    assert client.post(claim, headers=citizen, json={"token": token}).status_code == 200
    assert client.get("/api/activity/me").json()["items"][0]["complaint_id"] == report_id
    assert "owner_user_id" not in client.get("/api/activity/me").text
    prefs = f"/api/activity/reports/{report_id}/preferences"
    assert client.patch(prefs, headers=citizen, json={"followed": True, "saved": True}).status_code == 200
    assert client.get("/api/activity/me?section=saved").json()["items"][0]["complaint_id"] == report_id
    assert client.patch("/api/notifications/preferences", headers=citizen, json={"report_status": False}).status_code == 200
    admin = login(client)
    status_url = f"/api/complaints/{report_id}/status"
    assert client.patch(status_url, headers=admin, json={"status": "Resolved"}).status_code == 409
    assert client.patch(status_url, headers=admin, json={"status": "Assigned"}).status_code == 200
    citizen = login(client, "citizen@example.org", "secure-password-123")
    notifications = client.get("/api/notifications").json()
    assert [item["kind"] for item in notifications["notifications"]] == ["department_assignment"]
    notif = notifications["notifications"][0]["notification_id"]
    assert client.patch(f"/api/notifications/{notif}", headers=citizen, json={"read": True}).status_code == 200
    assert client.get("/api/notifications").json()["unread_count"] == 0


def test_city_impact_counts_exclude_demo_and_use_real_dates(client):
    created = datetime(2026, 9, 1, tzinfo=timezone.utc)
    approvals = {"contractor": True, "government": True}
    report(client, "CP-FIXED", status="Resolved", fully_verified=True, resolution_approvals=approvals,
           resolved_at=created + timedelta(hours=24), resolution_evidence={"after_image_url": "/uploads/fixed.jpg", "gps_latitude": 31.555555})
    report(client, "CP-UNVERIFIED", status="Resolved", resolved_at=created + timedelta(hours=72))
    report(client, "CP-NEW")
    report(client, "CP-REJECTED", status="Rejected")
    report(client, "CP-DEMO", data_label="Demo", status="Resolved", fully_verified=True, resolution_approvals=approvals)
    report(client, "CP-FOREIGN", "sample-west")
    stats = client.get("/api/activity/city-impact?city_id=sample-east&start_date=2026-09-01&end_date=2026-09-30").json()
    assert (stats["total_reports"], stats["active_reports"], stats["resolved_reports"], stats["verified_resolutions"]) == (4, 1, 2, 1)
    assert (stats["resolution_rate"], stats["average_resolution_hours"]) == (50, 48)
    assert stats["trends"] == [{"month": "2026-09", "reports": 4, "resolutions": 2}]
    resolutions = client.get("/api/activity/resolutions?city_id=sample-east&neighborhood=Central").json()["resolutions"]
    assert [row["complaint_id"] for row in resolutions] == ["CP-FIXED"]
    assert resolutions[0]["resolution_evidence"] == {"after_image_url": "/uploads/fixed.jpg"}


def test_contractor_cannot_read_or_change_another_assignment(client):
    user_id = account(client, "contractor@example.org").json()["user_id"]
    admin = login(client)
    for contractor_id in ("CTR-FIRST", "CTR-OTHER"):
        seed(client, "contractors", {"contractor_id": contractor_id, "name": contractor_id, "verified": True, "available": True})
    provision(client, user_id, admin, "contractor", contractor_id="CTR-FIRST")
    report(client, "CP-JOB", image_url="/uploads/test-road.jpg", description="Repair the crossing. Notify private@example.org.")
    fields = {"complaint_id": "CP-JOB", "contractor_id": "CTR-FIRST", "budget_cap": 500, "sla_hours": 24, "work_type": "Patch road"}
    assigned = client.post("/api/offers", headers=admin, json=fields)
    assert assigned.status_code == 200, assigned.text
    offer = assigned.json()["offer_id"]
    seed(client, "offers", {"offer_id": "OFF-OTHER", "complaint_id": "CP-OTHER", "contractor_id": "CTR-OTHER", "status": "Sent"})
    headers = login(client, "contractor@example.org", "secure-password-123")
    visible = client.get("/api/offers").json()["offers"]
    assert [item["offer_id"] for item in visible] == [offer]
    assert visible[0]["original_image_url"] == "/uploads/test-road.jpg"
    assert visible[0]["work_description"] == "Repair the crossing. Notify [email redacted]."
    assert client.patch("/api/offers/OFF-OTHER/status", headers=headers, json={"status": "Accepted"}).status_code == 403
    assert client.patch(f"/api/offers/{offer}/status", headers=headers, json={"status": "Accepted"}).status_code == 200
    assert client.get("/api/notifications").json()["notifications"][0]["kind"] == "contractor_assignment"


def test_recovery_codes_are_single_use_and_revoke_existing_session(client, monkeypatch):
    delivery = []
    monkeypatch.setattr(settings, "recovery_smtp_host", "smtp.example.org")
    monkeypatch.setattr(settings, "recovery_from_email", "urbanfix@example.org")
    monkeypatch.setattr("app.api.routes.auth.send_recovery_code", lambda email, code: delivery.append((email, code)))
    account(client)
    email = "citizen@example.org"
    assert client.post("/api/auth/recovery/request", json={"email": email}).status_code == 202
    assert delivery[0][0] == email
    reset = {"email": email, "code": delivery[0][1], "password": "replacement-password"}
    assert client.post("/api/auth/recovery/confirm", json=reset).status_code == 200
    assert client.post("/api/auth/recovery/confirm", json=reset).status_code == 422
    assert client.get("/api/auth/me").status_code == 401
    assert login(client, email, reset["password"])


def test_reverse_lookup_caches_coarse_location_and_suggests_city(client, monkeypatch):
    admin = login(client)
    city_catalog(client, admin)
    sent = []

    class Geocoder:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def get(self, url, *, params, headers):
            from httpx import Response, Request
            sent.append(params)
            return Response(200, request=Request("GET", url), json={"address": {
                "city": "Sample-East", "country": "Pakistan", "neighbourhood": "Central",
                "road": "Private lane", "house_number": "123",
            }})

    monkeypatch.setattr(settings, "reverse_geocoder_url", "https://geocoder.example.org/reverse")
    monkeypatch.setattr("app.api.routes.geocoding.httpx.AsyncClient", lambda **kwargs: Geocoder())
    first = client.get("/api/geo/reverse?latitude=31.50002&longitude=74.30003")
    assert first.status_code == 200, first.text
    assert first.json()["city_id"] == "sample-east"
    assert "Private lane" not in first.text
    assert sent[0]["lat"] == 31.5
    assert sent[0]["lon"] == 74.3
    assert client.get("/api/geo/reverse?latitude=31.50004&longitude=74.30002").status_code == 200
    assert len(sent) == 1


def test_public_leaderboard_deduplicates_across_windows(client):
    city_catalog(client, login(client))
    now = datetime.now(timezone.utc)
    approvals = {"contractor": True, "government": True}
    for index in range(20):
        report(client, f"CP-RANK-{index}", incident_id=f"INC-RANK-{index}", status="Resolved",
               created_at=now - timedelta(days=5), sla_due_at=now - timedelta(days=1),
               resolved_at=now - timedelta(days=2), fully_verified=True, resolution_approvals=approvals)
    report(client, "CP-DUPLICATE", incident_id="INC-RANK-0", created_at=now - timedelta(days=2),
           sla_due_at=now - timedelta(days=1))
    report(client, "CP-EARLIER", incident_id="INC-OLDER", created_at=now - timedelta(days=100),
           sla_due_at=now - timedelta(days=99))
    report(client, "CP-LATER-DUPLICATE", incident_id="INC-OLDER", created_at=now - timedelta(days=2),
           sla_due_at=now - timedelta(days=1))
    report(client, "CP-PENDING", created_at=now - timedelta(days=2), sla_due_at=now + timedelta(days=3))
    report(client, "CP-DATE-MISSING", status="Resolved", created_at=now - timedelta(days=5))
    report(client, "CP-SMALL", city_id="sample-west", created_at=now - timedelta(days=2),
           sla_due_at=now - timedelta(days=1))
    client.post("/api/auth/logout", headers=login(client))
    national = client.get("/api/activity/leaderboard")
    assert national.status_code == 200, national.text
    data = national.json()
    row = data["rankings"][0]
    assert data["period"]["days"] == 90
    assert row["id"] == "sample-east" and row["eligible_reports"] == 21
    assert row["sla_compliance_rate"] == 95.24
    assert row["sla_coverage_rate"] == 95.24
    assert data["insufficient_data"][0]["id"] == "sample-west"
    local = client.get("/api/activity/leaderboard?scope=city&city_id=sample-east").json()["rankings"][0]
    assert local["name"] == "Roads Department" and local["score"] == row["score"]
    assert client.get("/api/activity/leaderboard?scope=city").status_code == 422
    assert client.get("/api/activity/leaderboard?scope=city&city_id=missing").status_code == 404


def test_feed_interactions_are_public_but_ownership_is_private(client):
    city_catalog(client, login(client))
    owner = csrf(account(client))
    response = client.post("/api/community/posts", headers=owner, json={
        "city_id": "sample-east", "category": "suggestion", "topic": "Fix the crossing", "message": "The crossing needs a ramp.",
    })
    assert response.status_code == 201, response.text
    post = response.json()["post_id"]
    path = f"/api/community/posts/{post}"
    comment = client.post(f"{path}/comments", headers=owner, json={"message": "Agreed"}).json()["comment_id"]
    edit = f"/api/community/comments/{comment}"
    assert client.patch(edit, headers=owner, json={"message": "Agreed, especially near the school."}).status_code == 200
    assert client.post(f"{path}/reactions", headers=owner, json={"reaction": "support"}).status_code == 200
    assert client.post(f"{path}/save", headers=owner).status_code == 200
    result = client.get("/api/community/posts?kind=discussion&mine=true&interactions=true").json()["posts"][0]
    assert result["viewer"] == {"owned": True, "saved": True, "reactions": ["support"]}
    assert result["reactions"]["support"] == 1 and result["comment_count"] == 1
    assert client.get(f"{path}/comments").json()["comments"][0]["owned"]
    other = csrf(account(client, "other@example.org"))
    assert client.patch(edit, headers=other, json={"message": "Unauthorised"}).status_code == 403
    assert not client.get(path).json()["viewer"]["owned"]
    client.post("/api/auth/logout", headers=other)
    assert client.get("/api/community/posts?mine=true").status_code == 401
    guest = client.get(path).json()
    assert guest["reactions"]["support"] == 1
    assert guest["viewer"] == {"owned": False, "saved": False, "reactions": []}
    assert "author_user_id" not in guest


def test_public_report_ids_survive_privacy_filtering(client):
    complaint_id = "CP-3334567899"
    incident_id = "INC-3334567899"
    seed(client, "complaints", {
        "complaint_id": complaint_id, "incident_id": incident_id,
        "status": "Resolved", "fully_verified": True,
        "resolution_approvals": {"contractor": True, "government": True},
        "description": "Call 0333-4567899 about the crossing",
        "status_history": [{"status": "Resolved", "note": "Notify resident@example.org"}],
    })
    public = client.get("/api/activity/resolutions").json()["resolutions"][0]
    assert public["complaint_id"] == complaint_id
    assert public["incident_id"] == incident_id
    assert public["description"] == "Call [phone redacted] about the crossing"
    assert public["status_history"][0]["note"] == "Notify [email redacted]"
    tracked = client.get(f"/api/track/{public['complaint_id']}")
    assert tracked.status_code == 200
    assert tracked.json()["complaint"]["complaint_id"] == complaint_id
    assert tracked.json()["priority_score"] is None
    receipt = client.get(f"/api/track/{public['complaint_id']}/receipt")
    assert receipt.status_code == 200
    assert receipt.json()["incident_reports"][0]["complaint_id"] == complaint_id
    seed(client, "discussions", {"post_id": "DISC-3334567899", "complaint_id": complaint_id,
                                "message": "Call 0333-4567899", "created_at": datetime.now(timezone.utc)})
    post = client.get("/api/community/posts").json()["posts"][0]
    assert post["post_id"] == "DISC-3334567899"
    assert post["complaint_id"] == complaint_id
    assert post["message"] == "Call [phone redacted]"


def test_legacy_favicon_url_reaches_the_existing_icon(client):
    response = client.get("/favicon.ico")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("image/svg+xml")


def test_requested_rework_clears_previous_resolution_approvals(client):
    admin = login(client)
    report(client, "CP-REWORK", status="Resolved", fully_verified=True,
           resolution_approvals={"contractor": True, "government": True}, resolved_at=datetime.now(timezone.utc),
           resolution_evidence={"after_image_url": "/uploads/completed.jpg"})
    seed(client, "offers", {"offer_id": "OFF-REWORK", "complaint_id": "CP-REWORK",
         "contractor_id": "CTR-QA", "status": "Proof Submitted", "created_at": datetime.now(timezone.utc)})
    response = client.patch("/api/offers/OFF-REWORK/status", headers=admin,
                            json={"status": "In Progress", "note": "Document the crossing after rework."})
    assert response.status_code == 200, response.text
    public = client.get("/api/track/CP-REWORK").json()["complaint"]
    assert public["status"] == "In Progress"
    assert public["resolution_approvals"] == {"contractor": False, "government": False}
    assert not public["fully_verified"] and public["resolved_at"] is None
    assert "resolution_evidence" not in public


def test_payment_failure_fences_retry_and_rework(client, monkeypatch):
    from fastapi import HTTPException
    calls = []

    async def uncertain_payment(offer, contractor):
        calls.append(offer["offer_id"])
        raise HTTPException(502, "Payment release is pending reconciliation")

    monkeypatch.setattr("app.api.routes.offers.release_contractor_payment", uncertain_payment)
    monkeypatch.setattr(settings, "payment_provider", "demo")
    admin = login(client)
    report(client, "CP-PAY", status="Evidence Uploaded",
           resolution_evidence={"after_image_url": "/uploads/completed.jpg"})
    seed(client, "contractors", {"contractor_id": "CTR-PAY"})
    seed(client, "offers", {"offer_id": "OFF-PAY", "complaint_id": "CP-PAY", "contractor_id": "CTR-PAY",
                            "status": "Proof Submitted", "budget_cap": 100, "created_at": datetime.now(timezone.utc)})
    route = "/api/offers/OFF-PAY/status"
    assert client.patch(route, headers=admin, json={"status": "Approved"}).status_code == 502
    assert client.patch(route, headers=admin, json={"status": "Approved"}).status_code == 409
    assert client.patch(route, headers=admin, json={"status": "In Progress"}).status_code == 409
    public = client.get("/api/track/CP-PAY").json()["complaint"]
    assert public["status"] == "Evidence Uploaded"
    assert "payment_pending" not in public and calls == ["OFF-PAY"]


def test_admin_secret_rotation_revokes_existing_session(client, monkeypatch):
    login(client)
    assert client.get("/api/auth/me").status_code == 200
    monkeypatch.setattr(settings, "admin_password", "rotated-administrator-password")
    assert client.get("/api/auth/me").status_code == 401


def test_oversized_intake_is_rejected_before_processing(client):
    response = client.post("/api/complaints", content=b"x" * 1_000_001, headers={"Content-Type": "application/json"})
    assert response.status_code == 413
    assert response.headers["X-Content-Type-Options"] == "nosniff"
