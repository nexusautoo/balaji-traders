import os
import asyncio
from pathlib import Path
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from contextlib import asynccontextmanager

from app.config import settings
from app.database import SessionLocal
from app.init_db import init_database
from app.services.campaign_service import CampaignService

from app.routers import (
    auth, batches, campaigns, categories, customers, inbox,
    notifications, reports, settings as app_settings, templates, webhooks, worker
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    if settings.SECRET_KEY.startswith("CHANGE_ME") or "balaji2026nexus" in settings.SECRET_KEY or "REPLACE_WITH" in settings.SECRET_KEY:
        print("[SECURITY WARNING] Default SECRET_KEY detected! Set a strong random SECRET_KEY in .env before deploying live.")
    print("[STARTUP] Initializing Balaji Traders database (Manual Campaign System)...")
    init_database()

    # Recover any DB-backed campaigns interrupted by a host restart
    db = SessionLocal()
    try:
        resumed_ids = CampaignService.recover_interrupted_campaigns(db, SessionLocal)
        for cid in resumed_ids:
            asyncio.create_task(CampaignService.process_campaign_dispatch(cid, lambda: SessionLocal()))
    except Exception as exc:
        print(f"[STARTUP] Campaign recovery skipped: {exc}")
    finally:
        db.close()

    # Notice: NO automatic scheduler or time-based background sending is started.
    yield
    print("[SHUTDOWN] Server shutting down.")


is_prod = settings.ENVIRONMENT.lower() == "production" or os.getenv("RENDER", "").lower() == "true"
app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.PROJECT_VERSION,
    description="Manual Weekday-Batch WhatsApp Campaign Platform for Balaji Traders, Hyderabad.",
    docs_url=None if is_prod else "/docs",
    redoc_url=None if is_prod else "/redoc",
    lifespan=lifespan
)

# Strict CORS policy: exact production origin in production; localhost allowed only in development
if is_prod:
    allowed_origins = [
        origin for origin in settings.BACKEND_CORS_ORIGINS
        if origin.startswith("https://") and "localhost" not in origin and "127.0.0.1" not in origin
    ]
    if settings.PRODUCTION_CORS_ORIGIN not in allowed_origins:
        allowed_origins.insert(0, settings.PRODUCTION_CORS_ORIGIN)
else:
    allowed_origins = list(settings.BACKEND_CORS_ORIGINS)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Idempotency-Key"],
    expose_headers=["Content-Disposition"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline'; "
        "style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: blob:; "
        "media-src 'self' data: blob:; "
        "font-src 'self' data:; "
        "connect-src 'self' https://balaji-traders-cr2r.onrender.com; "
        "object-src 'none'; "
        "base-uri 'self'; "
        "frame-ancestors 'none';"
    )
    return response


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    if is_prod:
        return JSONResponse(status_code=500, content={"detail": "Internal server error"})
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})

# Mount active API routers
app.include_router(auth.router, prefix=settings.API_V1_STR)
app.include_router(batches.router, prefix=settings.API_V1_STR)
app.include_router(categories.router, prefix=settings.API_V1_STR)
app.include_router(customers.router, prefix=settings.API_V1_STR)
app.include_router(inbox.router, prefix=settings.API_V1_STR)
app.include_router(campaigns.router, prefix=settings.API_V1_STR)
app.include_router(reports.router, prefix=settings.API_V1_STR)
app.include_router(templates.router, prefix=settings.API_V1_STR)
app.include_router(notifications.router, prefix=settings.API_V1_STR)
app.include_router(app_settings.router, prefix=settings.API_V1_STR)
app.include_router(webhooks.router, prefix=settings.API_V1_STR)
app.include_router(worker.router, prefix=settings.API_V1_STR)


@app.get("/health")
@app.get(f"{settings.API_V1_STR}/health")
def health_check():
    return {
        "status": "healthy",
        "mode": "manual_batch_campaigns",
        "provider": settings.WHATSAPP_PROVIDER,
        "timezone": settings.TIMEZONE
    }


# Single-process static frontend serving (used for local unified startup)
FRONTEND_DIST_DIR = (Path(__file__).resolve().parents[2] / "frontend" / "dist").resolve()
FRONTEND_INDEX = FRONTEND_DIST_DIR / "index.html"

if FRONTEND_INDEX.is_file():
    assets_dir = FRONTEND_DIST_DIR / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_frontend_spa(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        if full_path:
            candidate = (FRONTEND_DIST_DIR / full_path).resolve()
            if candidate.is_file() and candidate.is_relative_to(FRONTEND_DIST_DIR):
                return FileResponse(candidate)
        return FileResponse(FRONTEND_INDEX)
else:
    @app.get("/")
    def root():
        return {
            "platform": "BALAJI TRADERS - Manual WhatsApp Campaign Platform",
            "developer": "NEXUS SOLUTIONS",
            "status": "ONLINE",
            "mode": "manual_batch_campaigns",
            "version": settings.PROJECT_VERSION,
        }
