from pathlib import Path
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from contextlib import asynccontextmanager

from app.config import settings
from app.init_db import init_database

from app.routers import (
    auth, batches, campaigns, templates,
    notifications, settings as app_settings, webhooks
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    if settings.SECRET_KEY.startswith("CHANGE_ME") or "balaji2026nexus" in settings.SECRET_KEY or "REPLACE_WITH" in settings.SECRET_KEY:
        print("[SECURITY WARNING] Default SECRET_KEY detected! Set a strong random SECRET_KEY in .env before deploying live.")
    print("[STARTUP] Initializing Balaji Traders database (Manual Campaign System)...")
    init_database()
    # Notice: NO automatic scheduler or time-based background sending is started.
    yield
    print("[SHUTDOWN] Server shutting down.")


is_prod = settings.ENVIRONMENT.lower() == "production"
app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.PROJECT_VERSION,
    description="Manual Weekday-Batch WhatsApp Campaign Platform for Balaji Traders, Hyderabad.",
    docs_url=None if is_prod else "/docs",
    redoc_url=None if is_prod else "/redoc",
    lifespan=lifespan
)

# CORS Middleware (preserve Vercel + local frontend support)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.BACKEND_CORS_ORIGINS if settings.BACKEND_CORS_ORIGINS else ["*"],
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount active API routers (manual batch campaign system only)
app.include_router(auth.router, prefix=settings.API_V1_STR)
app.include_router(batches.router, prefix=settings.API_V1_STR)
app.include_router(campaigns.router, prefix=settings.API_V1_STR)
app.include_router(templates.router, prefix=settings.API_V1_STR)
app.include_router(notifications.router, prefix=settings.API_V1_STR)
app.include_router(app_settings.router, prefix=settings.API_V1_STR)
app.include_router(webhooks.router, prefix=settings.API_V1_STR)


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
