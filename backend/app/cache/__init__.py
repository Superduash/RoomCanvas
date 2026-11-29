"""
cache.py — In-memory application-level cache with version-based invalidation.

Three layers of caching:
1. Static data (styles, config) — computed once at import time, never changes.
2. GET /api/history — Versioned cache so a single version bump invalidates all limits.
3. Individual Generation rows — Removed (DB query is cheap and caused staleness issues).
"""
import time
import logging
import json
import asyncio
from threading import Lock
from typing import Any

logger = logging.getLogger(__name__)

from app.cache.redis_cache import cached_json, redis

def get_cached_styles() -> list[dict]:
    """Cached /api/styles response — built from STYLE_TEMPLATES once."""
    def compute_fn():
        from app.ai.prompts.style_hints import STYLE_TEMPLATES, ADDITIONAL_STYLES
        styles = [{"id": k, **v} for k, v in STYLE_TEMPLATES.items()]
        styles.extend(ADDITIONAL_STYLES)
        return styles
    return cached_json("styles:v1", 3600, compute_fn)


def get_cached_config(max_upload_mb: int) -> dict:
    """Cached /api/config — never changes during a process lifetime."""
    def compute_fn():
        return {
            "max_upload_mb": max_upload_mb,
            "allowed_types": ["image/jpeg", "image/png", "image/webp"],
            "features": {
                "generation_stages": True,
                "generation_cancel": True,
                "public_share": True,
                "key_test": True,
                "favourites": True,
                "notes": True,
                "export": True,
                "delete_account": True,
                "mix_styles": True,
                "reference_image": False,
                "scan_items": True,
                "shopping_list": False,
                "thumbnails": True,
                "cursor_pagination": True,
            },
        }
    return cached_json("config:v3", 3600, compute_fn)


# ── Version-stamped history cache ──────────────────────────────────────────────
_HISTORY_TTL_SECONDS = 60
_history_cache: dict[str, Any] = {}
_history_versions: dict[int, int] = {}  # user_id -> version
_history_lock = Lock()


async def _safe_redis(fn, *args, default=None, timeout=2):
    """Wrap Redis calls with try/except and timeout."""
    if not redis:
        return default
    try:
        result = await asyncio.wait_for(
            asyncio.to_thread(fn, *args),
            timeout=timeout
        )
        return result
    except Exception as e:
        logger.warning(f"Redis call failed: {e}")
        return default


def get_history_version(user_id: int) -> int:
    """Get current version for user's history cache."""
    if redis:
        try:
            ver = redis.get(f"history_ver:{user_id}")
            return int(ver) if ver else 1
        except Exception:
            pass
    
    with _history_lock:
        return _history_versions.get(user_id, 1)


async def bump_history_version(user_id: int) -> None:
    """Increment version to invalidate all cached history for this user."""
    if redis:
        try:
            await asyncio.to_thread(redis.incr, f"history_ver:{user_id}")
            logger.debug(f"History version bumped for user {user_id}")
        except Exception as e:
            logger.warning(f"Failed to bump history version in Redis: {e}")
            # Fall through to in-memory
    
    with _history_lock:
        _history_versions[user_id] = _history_versions.get(user_id, 1) + 1
        # Clear in-memory cache for this user
        keys_to_delete = [k for k in _history_cache.keys() if k.startswith(f"history:{user_id}:")]
        for k in keys_to_delete:
            del _history_cache[k]


def get_cached_history(user_id: int, limit: int) -> list | None:
    ver = get_history_version(user_id)
    key = f"history:{user_id}:v{ver}:{limit}"
    
    if redis:
        try:
            cached = redis.get(key)
            if cached:
                return json.loads(cached) if isinstance(cached, str) else cached
        except Exception:
            pass
        return None

    with _history_lock:
        slot = _history_cache.get(key)
        if slot and (time.monotonic() - slot["ts"]) < _HISTORY_TTL_SECONDS:
            return slot["data"]
    return None


def set_cached_history(user_id: int, limit: int, data: list) -> None:
    ver = get_history_version(user_id)
    key = f"history:{user_id}:v{ver}:{limit}"
    
    if redis:
        try:
            redis.set(key, json.dumps(data), ex=_HISTORY_TTL_SECONDS)
            return
        except Exception:
            pass

    with _history_lock:
        _history_cache[key] = {"data": data, "ts": time.monotonic()}


def invalidate_history_cache(user_id: int = None) -> None:
    """Call after any mutation (generate, refine, delete, select-variation).
    Use bump_history_version for async contexts."""
    if user_id is None:
        return
    
    # Synchronous fallback - just bump in-memory
    with _history_lock:
        _history_versions[user_id] = _history_versions.get(user_id, 1) + 1
        keys_to_delete = [k for k in _history_cache.keys() if k.startswith(f"history:{user_id}:")]
        for k in keys_to_delete:
            del _history_cache[k]
    
    logger.debug(f"History cache invalidated for user {user_id}")

