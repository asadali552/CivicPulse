from __future__ import annotations

from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import secrets

from app.core.config import settings

from fastapi import Depends, HTTPException, Request, status

from app.db.repository import civic_repo, now_utc, public_id

SESSION_COOKIE = "urbanfix_session"
SESSION_DAYS = 7


def hash_password(password: str, salt: bytes | None = None) -> tuple[str, str]:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 310_000)
    return salt.hex(), digest.hex()


def verify_password(password: str, salt_hex: str, digest_hex: str) -> bool:
    try:
        _, candidate = hash_password(password, bytes.fromhex(salt_hex))
    except (TypeError, ValueError):
        return False
    return hmac.compare_digest(candidate, digest_hex)


def configured_admin() -> dict:
    version = hmac.new(settings.reporter_token_secret.encode(),
                       f"admin\0{settings.admin_username.strip().lower()}\0{settings.admin_password}".encode(),
                       hashlib.sha256).hexdigest()
    return {"user_id": "ADMIN", "name": "UrbanFix Administrator", "email": settings.admin_username.strip().lower(),
            "role": "admin", "credential_version": version}


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


async def create_session(user: dict) -> tuple[str, dict]:
    token = secrets.token_urlsafe(48)
    csrf = secrets.token_urlsafe(24)
    session = {
        "session_id": public_id("SES"),
        "token_hash": token_hash(token),
        "csrf_token": csrf,
        "user_id": user["user_id"],
        "role": user["role"],
        "credential_version": user.get("credential_version"),
        "expires_at": now_utc() + timedelta(days=SESSION_DAYS),
        "created_at": now_utc(),
    }
    await civic_repo.insert_one("sessions", session)
    return token, session


async def active_account(user: dict) -> dict:
    if user["role"] == "contractor":
        contractor = await civic_repo.find_one("contractors", "user_id", user["user_id"])
        if not contractor or not contractor.get("verified"):
            return {**user, "role": "youth"}
    return user


async def optional_user(request: Request) -> dict | None:
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return None
    session = await civic_repo.find_one("sessions", "token_hash", token_hash(token))
    if not session:
        return None
    expires = session.get("expires_at")
    if isinstance(expires, str):
        try:
            expires = datetime.fromisoformat(expires)
        except ValueError:
            expires = None
    # MongoDB stores BSON datetimes in UTC but returns them as timezone-naive
    # unless tz_aware is enabled. Normalize both Mongo and memory values before
    # comparing so a valid persisted session never crashes after login.
    if expires and expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if not expires or expires < datetime.now(timezone.utc):
        await civic_repo.delete_one("sessions", "token_hash", token_hash(token))
        return None
    if session["user_id"] == "ADMIN" and session["role"] == "admin":
        user = configured_admin()
    else:
        user = await civic_repo.find_one("users", "user_id", session["user_id"])
    if not user or user.get("disabled") or user.get("credential_version") != session.get("credential_version"):
        return None
    return {**await active_account(user), "csrf_token": session["csrf_token"], "session_id": session["session_id"]}


async def require_user(request: Request) -> dict:
    user = await optional_user(request)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Login required")
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        validate_csrf(request, user)
    return user


def validate_csrf(request: Request, user: dict):
    csrf = request.headers.get("x-csrf-token", "")
    if not hmac.compare_digest(csrf.encode(), user["csrf_token"].encode()):
        raise HTTPException(403, "Invalid CSRF token")


async def require_admin(user: dict = Depends(require_user)) -> dict:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Administrator access required")
    return user


def account_role(user: dict) -> str:
    return {"youth": "citizen", "admin": "administrator"}.get(user["role"], user["role"])


async def require_citizen(user: dict = Depends(require_user)) -> dict:
    if account_role(user) != "citizen":
        raise HTTPException(403, "Citizen access required")
    return user


async def require_operator(user: dict = Depends(require_user)) -> dict:
    if user["role"] not in {"authority", "admin"}:
        raise HTTPException(403, "Authority access required")
    return user


def authority_scope(user: dict) -> dict:
    if user["role"] == "admin":
        return {}
    return {"$or": [
        {"location.city_id": scope["city_id"], "department": scope["department"]}
        for scope in user.get("scopes", [])
    ] or [{"complaint_id": {"$in": []}}]}


def check_authority_scope(user: dict, city_id: str | None, department: str | None) -> None:
    if user["role"] == "admin":
        return
    if user["role"] != "authority" or {"city_id": city_id, "department": department} not in user.get("scopes", []):
        raise HTTPException(403, "Outside your assigned jurisdiction or department")


def check_complaint_scope(user: dict, complaint: dict) -> None:
    check_authority_scope(user, (complaint.get("location") or {}).get("city_id"), complaint.get("department"))


def public_user(user: dict) -> dict:
    role = account_role(user)
    permissions = {
        "citizen": ["community:publish", "activity:personal", "escrow:apply"],
        "authority": ["community:official", "operations:scoped"],
        "contractor": ["assignments:own"],
        "administrator": ["community:official", "community:moderate", "operations:all", "accounts:provision"],
    }
    return {key: user.get(key) for key in ("user_id", "name", "email", "role", "csrf_token")} | {
        "account_role": role,
        "permissions": ["notifications:own", "community:engage", *permissions.get(role, [])],
        "scopes": user.get("scopes", []),
    }
