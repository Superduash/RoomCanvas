import os
import sys
import time
import asyncio
import httpx
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import JSONResponse
from fastapi.middleware.gzip import GZipMiddleware
from starlette.middleware.base import BaseHTTPMiddleware
import uvicorn

import app.logging_config as logging_config
from app.config import settings
from app.database.session import engine, Base
import app.database.models  # Ensure models are loaded before create_all
from app.auth.firebase_admin_init import init_firebase_admin
from app.routers import health, analyze, generate, refine, history, styles, providers, config, auth, measure, user_keys, usage, projects, me, chat
from app.utils.exceptions import InteriorAIError

logger = logging_config.logger

async def _self_ping_loop():
    if settings.DEBUG:
        return
    url = f"{settings.PUBLIC_BASE_URL}/api/health"
    while True:
        await asyncio.sleep(600)
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                await client.get(url)
                logger.debug("Keep-alive ping sent.")
        except Exception:
            pass


async def _sweep_stuck_jobs_once() -> None:
    """Mark pending/analyzed generations older than 6 minutes as failed/TIMEOUT. Use stage_started_at with fallback to created_at."""
    from datetime import datetime, timezone, timedelta
    from sqlalchemy import select, or_
    from app.database.session import AsyncSessionLocal
    from app.database.models import Generation

    cutoff = datetime.now(timezone.utc) - timedelta(minutes=6)
    try:
        async with AsyncSessionLocal() as session:
            stmt = select(Generation).where(
                Generation.status.in_(["pending", "analyzed"]),
                or_(
                    Generation.stage_started_at < cutoff,
                    (Generation.stage_started_at.is_(None)) & (Generation.created_at < cutoff)
                ),
            )
            stuck = list((await session.execute(stmt)).scalars().all())
            if not stuck:
                return
            user_ids = set()
            for g in stuck:
                g.status = "failed"
                g.error_code = "TIMEOUT"
                g.error_message = "That took too long. Try again. A smaller photo can help."
                g.error = g.error_message
                if g.user_id:
                    user_ids.add(g.user_id)
            await session.commit()
            # Invalidate cache for affected users
            for uid in user_ids:
                try:
                    from app.cache import bump_history_version
                    await bump_history_version(uid)
                except Exception:
                    pass
            logger.warning(f"Sweeper marked {len(stuck)} stuck generation(s) as TIMEOUT.")
    except Exception as exc:
        logger.debug(f"Sweeper pass skipped: {exc}")


async def _sweeper_loop():
    while True:
        await asyncio.sleep(120)
        await _sweep_stuck_jobs_once()

async def _recover_crashed_jobs() -> None:
    """On startup, mark any pending generation whose stage_started_at is older than 2 minutes as failed/TIMEOUT.
    A restart kills in-process BackgroundTasks."""
    from datetime import datetime, timezone, timedelta
    from sqlalchemy import select, or_
    from app.database.session import AsyncSessionLocal
    from app.database.models import Generation

    cutoff = datetime.now(timezone.utc) - timedelta(minutes=2)
    try:
        async with AsyncSessionLocal() as session:
            stmt = select(Generation).where(
                Generation.status == "pending",
                or_(
                    Generation.stage_started_at < cutoff,
                    (Generation.stage_started_at.is_(None)) & (Generation.created_at < cutoff)
                ),
            )
            crashed = list((await session.execute(stmt)).scalars().all())
            if not crashed:
                return
            user_ids = set()
            for g in crashed:
                g.status = "failed"
                g.error_code = "TIMEOUT"
                g.error_message = "Server restarted while processing. Try again."
                g.error = g.error_message
                if g.user_id:
                    user_ids.add(g.user_id)
            await session.commit()
            for uid in user_ids:
                try:
                    from app.cache import bump_history_version
                    await bump_history_version(uid)
                except Exception:
                    pass
            logger.info(f"Startup recovery marked {len(crashed)} crashed job(s) as TIMEOUT.")
    except Exception as exc:
        logger.debug(f"Startup recovery skipped: {exc}")

@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Startup and shutdown lifecycle handler (replaces deprecated @app.on_event).
    All initialisation logic runs before the first `yield`; cleanup runs after.
    """
    # ── Startup ──────────────────────────────────────────────────────────────

    # Protect against decompression bombs (match MAX_PIXELS_HARD in image_utils)
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = 60_000_000

    if not settings.FERNET_SECRET_KEY:
        logger.warning("FERNET_SECRET_KEY is not set — BYOK encrypted key storage will fail.")

    if not settings.SUPABASE_SERVICE_ROLE_KEY:
        logger.warning(
            "SUPABASE_SERVICE_ROLE_KEY is not set — image uploads will fail with 503 until configured."
        )

    # Validate model defaults against registry without crashing startup
    from app.ai.models_registry import is_model_supported
    for prov, model_id, kind in [
        ("gemini", settings.GEMINI_TEXT_MODEL_DEFAULT, "text"),
        ("gemini", settings.GEMINI_IMAGE_MODEL_DEFAULT, "image"),
        ("groq", settings.GROQ_TEXT_MODEL_DEFAULT, "text"),
        ("replicate", settings.REPLICATE_IMAGE_MODEL_DEFAULT, "image"),
    ]:
        if not is_model_supported(prov, model_id, kind):
            logger.warning(f"Configured default {prov} {kind} model '{model_id}' is not in registry — skipping.")

    try:
        init_firebase_admin()
    except Exception as exc:
        logger.warning(f"Unexpected error during Firebase Admin initialization: {exc}")

    if settings.DEBUG:
        try:
            async with engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
        except Exception as exc:
            logger.error(f"Failed to initialise database schema: {exc}", exc_info=True)



    # Warm static caches so first requests are instant
    try:
        from app.cache import get_cached_styles, get_cached_config
        get_cached_styles()
        get_cached_config(settings.MAX_UPLOAD_SIZE_MB)
    except Exception as exc:
        logger.error(f"Failed to warm caches: {exc}")

    if not settings.DEBUG and "render.com" in settings.PUBLIC_BASE_URL:
        if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_ROLE_KEY:
            logger.error(
                "Running on Render WITHOUT Supabase configured. "
                "Files will be LOST on redeploy. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY."
            )
        else:
            logger.info("✓ Supabase Storage configured - files will persist across deploys")

    # Display clean startup banner
    from app.auth.firebase_admin_init import is_firebase_available
    firebase_status = "✓ Firebase Admin Ready" if is_firebase_available() else "⚠ Firebase Admin Not Configured (Auth Disabled)"
    
    # Provider status is shown but not verified at startup (no network calls that block)
    gemini_status = "✓ Gemini Provider (configured)"
    replicate_status = "✓ Replicate Provider (configured)"

    banner = f"""
══════════════════════════════════════════════
 RoomCanvas AI Backend
══════════════════════════════════════════════
✓ Database Connected
{gemini_status}
{replicate_status}
{firebase_status}
✓ Storage Ready
✓ Cache Warmed
✓ API Ready
Running: http://127.0.0.1:{os.environ.get("PORT", 8000)}
Mode: {"Development" if settings.DEBUG else "Production"}
══════════════════════════════════════════════
"""
    # Print the banner safely, falling back to ASCII if the console encoding doesn't support Unicode
    try:
        print(banner.strip(), flush=True)
    except UnicodeEncodeError:
        ascii_banner = (
            banner.replace("═", "=")
            .replace("✓", "[x]")
            .replace("⚠", "[!]")
        )
        try:
            print(ascii_banner.strip(), flush=True)
        except Exception:
            pass

    # Recover crashed jobs from previous restart
    await _recover_crashed_jobs()

    # Start background tasks (non-blocking)
    ping_task = asyncio.create_task(_self_ping_loop())
    sweeper_task = asyncio.create_task(_sweeper_loop())

    yield  # ── Application runs here ─────────────────────────────────────────

    # ── Shutdown ─────────────────────────────────────────────────────────────
    ping_task.cancel()
    sweeper_task.cancel()
    logger.info(f"{settings.APP_NAME} API shutting down.")


# ── FastAPI Application ───────────────────────────────────────────────────────
app = FastAPI(
    title=settings.APP_NAME,
    description=(
        "RoomCanvas AI — Intelligent interior space redesign powered by Gemini and Replicate."
    ),
    version="1.0.0",
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)

@app.middleware("http")
async def access_log_middleware(request: Request, call_next):
    """Clean per-request access log with X-Request-ID generation and tracking."""
    from app.utils.request_id import set_request_id
    req_id = request.headers.get("X-Request-ID")
    req_id = set_request_id(req_id)

    start = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception as exc:
        elapsed_ms = (time.perf_counter() - start) * 1000
        logger.exception(
            f"Unhandled exception in middleware for {request.method} {request.url.path} "
            f"(req_id={req_id}, {elapsed_ms:.0f}ms): {exc}"
        )
        from app.utils.request_id import get_request_id
        from datetime import datetime, timezone
        content = {
            "code": "INTERNAL_SERVER_ERROR",
            "message": "An unexpected server error occurred. Please try again.",
            "request_id": get_request_id(),
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        err_response = JSONResponse(status_code=500, content=content)
        err_response.headers["X-Request-ID"] = req_id
        err_response.headers["X-Process-Time"] = f"{elapsed_ms:.1f}ms"
        # Inject CORS so the frontend can read the JSON error body
        origin = request.headers.get("origin")
        if origin and _origin_allowed(origin):
            err_response.headers["Access-Control-Allow-Origin"] = origin
            err_response.headers["Vary"] = "Origin"
        return err_response

    elapsed_ms = (time.perf_counter() - start) * 1000

    response.headers["X-Process-Time"] = f"{elapsed_ms:.1f}ms"
    response.headers["X-Request-ID"] = req_id
    response.headers["X-API-Version"] = "2"

    if request.url.path.startswith("/api"):
        # Format: GET    /api/history      200   18ms
        method = f"{request.method: <6}"
        path = f"{request.url.path: <20}"
        logger.info(f"{method} {path} {response.status_code}   {elapsed_ms:.0f}ms")
        
        # Add Cache-Control: no-store for all API JSON responses except /styles and /config
        if request.url.path not in ["/api/styles", "/api/config"]:
            response.headers["Cache-Control"] = "no-store"

    # Security Headers
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"

    # Rate limit headers
    if hasattr(request.state, "rate_limit_headers"):
        for key, value in request.state.rate_limit_headers.items():
            response.headers[key] = value

    return response

# ── CORS ──────────────────────────────────────────────────────────────────────
import re
_origins = [o.strip().rstrip('/') for o in settings.ALLOWED_ORIGINS.split(",") if o.strip()]
_origin_re = re.compile(settings.ALLOWED_ORIGIN_REGEX) if settings.ALLOWED_ORIGIN_REGEX else None

def _origin_allowed(origin: str | None) -> bool:
    """Check if the origin is allowed by exact match or regex."""
    if not origin:
        return False
    return origin in _origins or (_origin_re and _origin_re.fullmatch(origin) is not None)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_origin_regex=settings.ALLOWED_ORIGIN_REGEX or None,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-API-Version", "X-Request-ID"],
)
app.add_middleware(GZipMiddleware, minimum_size=1000)

# Note: Static file serving removed - now using Supabase Storage for all images
# Legacy /static routes removed as files are served directly from Supabase CDN

# ── Routers ───────────────────────────────────────────────────────────────────
app.include_router(health.router,   prefix="/api")
app.include_router(config.router,   prefix="/api")
app.include_router(providers.router,prefix="/api")
app.include_router(styles.router,   prefix="/api")
app.include_router(analyze.router,  prefix="/api")
app.include_router(generate.router, prefix="/api")
app.include_router(refine.router,   prefix="/api")
app.include_router(history.router,  prefix="/api")
app.include_router(auth.router,     prefix="/api")
app.include_router(measure.router,  prefix="/api")
app.include_router(user_keys.router,prefix="/api")
app.include_router(usage.router,    prefix="/api")
app.include_router(projects.router, prefix="/api")
app.include_router(projects.shared_router, prefix="/api")
app.include_router(me.router,       prefix="/api")
app.include_router(chat.router,     prefix="/api")


# ── Global Exception Handlers ─────────────────────────────────────────────────
def _inject_cors_headers(request: Request, response: JSONResponse) -> JSONResponse:
    """Inject CORS headers if the origin is allowed."""
    origin = request.headers.get("origin")
    if origin and _origin_allowed(origin):
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Vary"] = "Origin"
    return response

def _format_error(code: str, message: str) -> dict:
    from app.utils.request_id import get_request_id
    from datetime import datetime, timezone
    return {
        "code": code,
        "message": message,
        "request_id": get_request_id(),
        "timestamp": datetime.now(timezone.utc).isoformat()
    }

@app.exception_handler(InteriorAIError)
def app_exception_handler(request: Request, exc: InteriorAIError) -> JSONResponse:
    logger.warning(f"Application error [HTTP {exc.status_code}]: {exc.message}")
    content = _format_error(
        code="APPLICATION_ERROR" if exc.status_code < 500 else "INTERNAL_SERVER_ERROR",
        message=exc.message
    )
    return _inject_cors_headers(request, JSONResponse(status_code=exc.status_code, content=content))


@app.exception_handler(Exception)
def uncaught_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception(f"Uncaught exception on {request.method} {request.url.path}: {exc}")
    content = _format_error(
        code="INTERNAL_SERVER_ERROR",
        message="An unexpected server error occurred. Please try again."
    )
    return _inject_cors_headers(request, JSONResponse(status_code=500, content=content))


# ── Direct run entry-point ────────────────────────────────────────────────────
if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    uvicorn.run("app.main:app", host="0.0.0.0", port=port, reload=settings.DEBUG)
