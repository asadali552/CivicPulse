import hmac
import logging
import re
import secrets
from datetime import timedelta
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from app.core.config import settings
from app.core.rate_limit import throttle
from app.core.security import (
    SESSION_COOKIE, active_account, configured_admin, create_session, hash_password, optional_user, public_user, require_admin,
    require_user, token_hash, verify_password,
)
from app.db.repository import civic_repo, now_utc, public_id
from app.services.account_recovery import send_recovery_code
from app.services.audit import record_audit_event

router = APIRouter(prefix="/api/auth", tags=["authentication"])
logger = logging.getLogger(__name__)


class RegisterCreate(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: str = Field(min_length=5, max_length=160)
    password: str = Field(min_length=8, max_length=128)
    phone: str = Field(default="", max_length=40)
    payout_account_id: str = Field(default="", max_length=120)
    account_type: Literal["citizen", "youth", "contractor"] = "citizen"


class LoginCreate(BaseModel):
    email: str = Field(min_length=1, max_length=160)
    password: str = Field(min_length=1, max_length=128)


class Scope(BaseModel):
    city_id: str = Field(max_length=80)
    department: str = Field(min_length=2, max_length=120)


class AccountProvision(BaseModel):
    role: Literal["citizen", "authority", "contractor"]
    scopes: list[Scope] = Field(default_factory=list, max_length=40)
    contractor_id: Optional[str] = Field(default=None, max_length=80)


class RecoveryRequest(BaseModel):
    email: str = Field(max_length=160)


class RecoveryConfirm(BaseModel):
    email: str = Field(max_length=160)
    code: str = Field(min_length=32, max_length=100)
    password: str = Field(min_length=8, max_length=128)


async def sign_in(user, response):
    token, session = await create_session(user)
    response.set_cookie(
        SESSION_COOKIE, token, max_age=7 * 24 * 60 * 60,
        httponly=True, secure=settings.environment == "production", samesite="lax", path="/",
    )
    return public_user({**user, "csrf_token": session["csrf_token"]})


@router.post("/register")
async def register(payload: RegisterCreate, request: Request, response: Response):
    await throttle(request, "registration", 10, 300)
    email = payload.email.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email) or len(payload.name.strip()) < 2:
        raise HTTPException(422, "Enter a valid name and email address")
    if email == settings.admin_username.strip().lower():
        raise HTTPException(409, "An account already exists for this email")
    salt, password_hash = await run_in_threadpool(hash_password, payload.password)
    user = {
        "user_id": public_id("USR"), "name": payload.name.strip(), "email": email,
        "phone": payload.phone.strip(), "role": "youth", "password_salt": salt,
        "payout_account_id": payload.payout_account_id.strip() or None,
        "password_hash": password_hash, "created_at": now_utc(), "updated_at": now_utc(),
    }
    if not await civic_repo.upsert_once("users", "email", email, user):
        raise HTTPException(409, "An account already exists for this email")
    return await sign_in(user, response)


@router.post("/login")
async def login(payload: LoginCreate, request: Request, response: Response):
    await throttle(request, "login", 20, 300)
    email = payload.email.strip().lower()
    await throttle(request, "login-account", 10, 300, email, check_only=True)
    if hmac.compare_digest(email.encode(), settings.admin_username.strip().lower().encode()) and hmac.compare_digest(payload.password.encode(), settings.admin_password.encode()):
        user = configured_admin()
    else:
        user = await civic_repo.find_one("users", "email", email)
        valid = await run_in_threadpool(
            verify_password, payload.password, (user or {}).get("password_salt", "00" * 16),
            (user or {}).get("password_hash", "00" * 32),
        )
        if not user or not valid or user.get("disabled"):
            await throttle(request, "login-account", 10, 300, email)
            logger.warning("authentication_failed request_id=%s", getattr(request.state, "request_id", None))
            raise HTTPException(401, "Invalid username or password")
        user = await active_account(user)
    return await sign_in(user, response)


@router.get("/me")
async def me(request: Request):
    user = await optional_user(request)
    if not user:
        raise HTTPException(401, "Not logged in")
    return public_user(user)


@router.post("/logout")
async def logout(request: Request, response: Response, _user: dict = Depends(require_user)):
    await civic_repo.delete_one("sessions", "token_hash", token_hash(request.cookies[SESSION_COOKIE]))
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"message": "Logged out"}


@router.patch("/accounts/{user_id}/provision")
async def provision(user_id: str, payload: AccountProvision, admin: dict = Depends(require_admin)):
    async with civic_repo.transaction() as session:
        user = await civic_repo.find_one("users", "user_id", user_id, session=session)
        if not user:
            raise HTTPException(404, "Account not found")
        scopes = [scope.model_dump() for scope in payload.scopes]
        if payload.role == "authority":
            if not scopes or payload.contractor_id or user["role"] == "contractor":
                raise HTTPException(422, "Authority provisioning requires city and department scopes")
            for scope in scopes:
                if not await civic_repo.find_one("cities", "city_id", scope["city_id"], session=session):
                    raise HTTPException(422, "Unknown city")
        elif payload.role == "contractor":
            if scopes or not payload.contractor_id or user["role"] == "authority":
                raise HTTPException(422, "Contractor provisioning requires an approved contractor profile")
            contractor = await civic_repo.find_one("contractors", "contractor_id", payload.contractor_id, session=session)
            linked = await civic_repo.find_one("contractors", "user_id", user_id, session=session)
            if not contractor or not contractor.get("verified") or contractor.get("user_id") not in (None, user_id) or (linked and linked["contractor_id"] != payload.contractor_id):
                raise HTTPException(409, "Contractor profile is unavailable")
            await civic_repo.update_one("contractors", "contractor_id", payload.contractor_id, {"user_id": user_id}, session=session)
        elif scopes or payload.contractor_id:
            raise HTTPException(422, "Citizen accounts do not have privileged scopes")
        role = "youth" if payload.role == "citizen" else payload.role
        updated = await civic_repo.update_one("users", "user_id", user_id, {
            "role": role, "scopes": scopes, "credential_version": public_id("CRED"),
        }, session=session)
        await record_audit_event("account", user_id, "provisioned", admin, {"role": user["role"]}, {"role": payload.role, "scopes": scopes}, session=session)
    return public_user(updated)


@router.post("/recovery/request", status_code=202)
async def request_recovery(payload: RecoveryRequest, request: Request):
    email = payload.email.strip().lower()
    await throttle(request, "recovery-ip", 15, 900)
    await throttle(request, "recovery-email", 3, 900, email)
    if not settings.recovery_smtp_host or not settings.recovery_from_email:
        raise HTTPException(503, "Account recovery is temporarily unavailable")
    user = await civic_repo.find_one("users", "email", email)
    if user and not user.get("disabled"):
        code = secrets.token_urlsafe(32)
        digest = token_hash(code)
        await civic_repo.insert_one("password_resets", {
            "token_hash": digest, "user_id": user["user_id"], "credential_version": user.get("credential_version"),
            "expires_at": now_utc() + timedelta(minutes=30),
        })
        try:
            await run_in_threadpool(send_recovery_code, email, code)
        except (OSError, ValueError):
            await civic_repo.delete_one("password_resets", "token_hash", digest)
            logger.warning("Password recovery delivery failed")
    return {"message": "If the account exists, a reset code will be sent"}


@router.post("/recovery/confirm")
async def confirm_recovery(payload: RecoveryConfirm, request: Request):
    await throttle(request, "recovery-confirm", 12, 900)
    digest = token_hash(payload.code)
    reset = await civic_repo.find_one("password_resets", "token_hash", digest)
    user = await civic_repo.find_one("users", "email", payload.email.strip().lower())
    if not reset or not user or user.get("disabled") or reset["user_id"] != user["user_id"] or reset["expires_at"] <= now_utc():
        raise HTTPException(422, "Invalid or expired recovery code")
    salt, password_hash = await run_in_threadpool(hash_password, payload.password)
    updated = await civic_repo.update_one("users", "user_id", user["user_id"], {
        "password_salt": salt, "password_hash": password_hash, "credential_version": public_id("CRED"),
    }, expected={"credential_version": reset.get("credential_version")})
    if not updated:
        raise HTTPException(422, "Invalid or expired recovery code")
    await civic_repo.delete_one("password_resets", "token_hash", digest)
    return {"message": "Password updated"}
