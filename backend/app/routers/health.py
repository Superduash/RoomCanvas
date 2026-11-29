"""
health.py — GET /api/health
Liveness check with short-TTL browser cache to avoid repeated pings.
"""
import time
import asyncio
from fastapi import APIRouter, Request, Header, HTTPException
from fastapi.responses import JSONResponse
from sqlalchemy import text
from app.config import settings
from app.database.session import engine
from app.auth.firebase_admin_init import is_firebase_available

router = APIRouter()

import httpx
from google import genai

_PROVIDER_CACHE: dict = {"ts": 0.0, "data": None}
_PROVIDER_CACHE_TTL = 600.0  # 10 minutes

async def verify_provider_keys():
    results = {}
    if settings.GEMINI_API_KEY:
        try:
            client = genai.Client(api_key=settings.GEMINI_API_KEY)
            await asyncio.to_thread(client.models.list)
            results["gemini"] = "valid"
        except Exception as e:
            results["gemini"] = f"invalid: {e}"
    else:
        results["gemini"] = "not configured"

    if settings.REPLICATE_API_TOKEN:
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.get(
                    "https://api.replicate.com/v1/account",
                    headers={"Authorization": f"Bearer {settings.REPLICATE_API_TOKEN}"},
                    timeout=10,
                )
                results["replicate"] = "valid" if resp.status_code == 200 else f"invalid: HTTP {resp.status_code}"
        except Exception as e:
            results["replicate"] = f"invalid: {e}"
    else:
        results["replicate"] = "not configured"

    return results

@router.get(
    "/health",
    summary="Cheap liveness check",
    description="Runs only SELECT 1; makes zero outbound AI provider calls.",
)
async def check_health(request: Request) -> JSONResponse:
    db_status = "ok"
    try:
        async with engine.begin() as conn:
            await conn.execute(text("SELECT 1"))
    except Exception:
        db_status = "unreachable"

    ok = db_status == "ok"
    app_status = "ready" if ok else "degraded"
    firebase_status = "ready" if is_firebase_available() else "unconfigured"

    payload = {
        "ok": ok,
        "version": settings.APP_VERSION,
        "status": app_status,
        "application": app_status,
        "database": db_status,
        "firebase": firebase_status,
        "providers": {
            "gemini": bool(settings.GEMINI_API_KEY),
            "replicate": bool(settings.REPLICATE_API_TOKEN),
        },
    }
    response = JSONResponse(content=payload, status_code=200 if ok else 503)
    response.headers["Cache-Control"] = "no-store"
    return response

@router.get(
    "/health/providers",
    summary="Provider key check (cached 10m)",
)
async def check_providers_health(x_admin_key: str | None = Header(default=None)):
    if not settings.DEBUG:
        if not settings.FERNET_SECRET_KEY or x_admin_key != settings.FERNET_SECRET_KEY:
            raise HTTPException(status_code=403, detail="Admin access required")

    now = time.monotonic()
    if _PROVIDER_CACHE["data"] is not None and (now - _PROVIDER_CACHE["ts"]) < _PROVIDER_CACHE_TTL:
        return _PROVIDER_CACHE["data"]

    results = await verify_provider_keys()
    _PROVIDER_CACHE["data"] = {"providers": results}
    _PROVIDER_CACHE["ts"] = now
    return _PROVIDER_CACHE["data"]
