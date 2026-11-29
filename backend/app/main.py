from contextlib import asynccontextmanager
from html import escape
import json
import logging
import re
import time
from uuid import uuid4
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pymongo.errors import PyMongoError

from app.api.routes import activity, analytics, auth, community, complaints, contractors, dashboard, discussions, geocoding, health, notifications, offers, operations, repair_requests, seo, tracking, whatsapp
from app.core.config import project_root, settings, upload_directory
from app.db.repository import civic_repo

PROJECT_ROOT = project_root()
STATIC_ASSET_DIR = PROJECT_ROOT / "public" / "assets"
BUILT_FRONTEND_DIR = PROJECT_ROOT / "dist"
BUILT_ASSET_DIR = BUILT_FRONTEND_DIR / "build"
UPLOAD_DIR = upload_directory()
LOCAL_UPLOADS_ENABLED = settings.environment != "production"
if LOCAL_UPLOADS_ENABLED:
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
logger = logging.getLogger("uvicorn.error.urbanfix.http")

class RequestBodyLimit:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] not in {"POST", "PUT", "PATCH", "DELETE"}:
            return await self.app(scope, receive, send)
        headers = dict(scope.get("headers", []))
        multipart = headers.get(b"content-type", b"").lower().startswith(b"multipart/form-data")
        max_image_mb = min(4, settings.max_upload_mb) if settings.environment == "production" else settings.max_upload_mb
        limit = max_image_mb * 1_048_576 + 524_288 if multipart else 1_000_000
        length = headers.get(b"content-length", b"")
        if length.isdigit() and int(length) > limit:
            return await JSONResponse({"detail": "Request body is too large"}, 413)(scope, receive, send)
        total = 0

        async def capped_receive():
            nonlocal total
            message = await receive()
            total += len(message.get("body", b""))
            if total > limit:
                raise HTTPException(413, "Request body is too large")
            return message

        return await self.app(scope, capped_receive, send)


@asynccontextmanager
async def lifespan(app: FastAPI):
    if settings.environment == "production" and not (BUILT_FRONTEND_DIR / "index.html").is_file():
        raise RuntimeError("The production frontend build is missing")
    await civic_repo.connect()
    if settings.seed_demo_data:
        await civic_repo.ensure_demo_data()
    try:
        yield
    finally:
        await civic_repo.close()


app = FastAPI(
    title="UrbanFix AI API",
    description="AI-powered civic governance and decision-support backend.",
    version="0.7.1",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin for origin in settings.cors_origins if settings.environment != "production" or origin != "null"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-CSRF-Token", "Idempotency-Key", "X-Hub-Signature-256", "X-Request-ID"],
)
app.add_middleware(RequestBodyLimit)


@app.exception_handler(PyMongoError)
async def database_error(request: Request, exc: PyMongoError):
    retryable_conflict = exc.has_error_label("TransientTransactionError") or getattr(exc, "code", None) == 112
    logger.warning("database_request_failed request_id=%s error_type=%s", request.state.request_id, type(exc).__name__)
    return JSONResponse({"detail": "Records changed. Refresh and retry." if retryable_conflict else
                         "Data is temporarily unavailable. Try again shortly."}, 409 if retryable_conflict else 503)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    supplied_id = request.headers.get("X-Request-ID", "")
    request_id = supplied_id if re.fullmatch(r"[A-Za-z0-9_-]{1,64}", supplied_id) else uuid4().hex
    started = time.perf_counter()
    request.state.request_id = request_id
    try:
        response = await call_next(request)
    except Exception as exc:
        logger.error("request_failed request_id=%s error_type=%s", request_id, type(exc).__name__)
        response = JSONResponse({"detail": "Something went wrong. Try again shortly."}, 500)
    duration_ms = round((time.perf_counter() - started) * 1000, 2)
    response.headers["X-Request-ID"] = request_id
    response.headers["Server-Timing"] = f"app;dur={duration_ms}"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(self), geolocation=(self), microphone=()"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    response.headers["Content-Security-Policy"] = "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'"
    if settings.environment == "production":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    route = request.scope.get("route")
    endpoint = getattr(route, "path", None) or getattr(route, "name", None) or "unmatched"
    logger.info(json.dumps({"event": "request_complete", "request_id": request_id, "method": request.method, "route": endpoint, "status": response.status_code, "duration_ms": duration_ms}))
    return response

app.include_router(health.router)
app.include_router(auth.router)
app.include_router(community.router)
app.include_router(notifications.router)
app.include_router(complaints.router)
app.include_router(dashboard.router)
app.include_router(contractors.router)
app.include_router(offers.router)
app.include_router(repair_requests.router)
app.include_router(operations.router)
app.include_router(geocoding.router)
app.include_router(tracking.router)
app.include_router(analytics.router)
app.include_router(activity.router)
app.include_router(discussions.router)
app.include_router(whatsapp.router)
app.include_router(seo.router)
if LOCAL_UPLOADS_ENABLED:
    app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")
from fastapi.staticfiles import StaticFiles

if STATIC_ASSET_DIR.exists():
    app.mount(
        "/assets",
        StaticFiles(directory=STATIC_ASSET_DIR),
        name="assets"
    )
if BUILT_ASSET_DIR.exists():
    app.mount("/build", StaticFiles(directory=BUILT_ASSET_DIR), name="frontend-build")


@app.get("/api", include_in_schema=False)
async def api_root():
    return {"service": settings.app_name, "status": "ok", "health": "/api/health", "docs": "/docs"}


@app.get("/", include_in_schema=False)
async def frontend(request: Request):
    base = settings.public_base_url.rstrip("/") or str(request.base_url).rstrip("/")
    frontend_file = BUILT_FRONTEND_DIR / "index.html" if (BUILT_FRONTEND_DIR / "index.html").exists() else PROJECT_ROOT / "index.html"
    html = frontend_file.read_text(encoding="utf-8").replace("__PUBLIC_BASE_URL__", escape(base))
    return HTMLResponse(html)


@app.get("/robots.txt", include_in_schema=False)
async def robots(request: Request):
    base = settings.public_base_url.rstrip("/") or str(request.base_url).rstrip("/")
    return PlainTextResponse(f"User-agent: *\nAllow: /\nSitemap: {base}/sitemap.xml\n")


@app.get("/favicon.ico", include_in_schema=False)
async def favicon():
    return RedirectResponse("/assets/favicon.svg")


@app.get("/google071715fa18feee5a.html", include_in_schema=False)
async def google_site_verification():
    return PlainTextResponse("google-site-verification: google071715fa18feee5a.html")


@app.get("/sitemap.xml", include_in_schema=False)
async def sitemap(request: Request):
    base = escape(settings.public_base_url.rstrip("/") or str(request.base_url).rstrip("/"))
    paths = ["/", *seo.SEO_PATHS]
    entries = "".join(
        f"<url><loc>{base}{path}</loc><changefreq>{'daily' if path == '/' else 'weekly'}</changefreq><priority>{'1.0' if path == '/' else '0.8'}</priority></url>"
        for path in paths
    )
    xml = f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{entries}</urlset>'
    return Response(xml, media_type="application/xml")
