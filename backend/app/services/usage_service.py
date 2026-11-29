"""
Platform key usage tracking, daily caps, and kill switch (PV-03, API-06, OP-09).
"""
import asyncio
from datetime import datetime, timezone, timedelta
from threading import Lock
import logging

from app.cache.redis_cache import redis
from app.config import settings

logger = logging.getLogger(__name__)

# Shared semaphore for platform-key calls (PV-07)
PLATFORM_SEMAPHORE = asyncio.Semaphore(2)

_mem_usage: dict[str, int] = {}
_mem_lock = Lock()
_warned_redis_down = False


def _today_key() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _resets_at_iso() -> str:
    now = datetime.now(timezone.utc)
    tomorrow = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return tomorrow.isoformat()


def is_kill_switch_on() -> bool:
    if redis:
        try:
            val = redis.get("platform:kill_switch")
            if val is not None:
                return str(val).lower() in ("1", "true", "yes", "on")
        except Exception:
            pass
    return bool(settings.PLATFORM_KILL_SWITCH)


def _get_count(key: str) -> int:
    global _warned_redis_down
    if redis:
        try:
            val = redis.get(key)
            return int(val) if val is not None else 0
        except Exception as exc:
            if not _warned_redis_down:
                logger.warning(f"Redis unavailable for usage tracking; using in-memory fallback: {exc}")
                _warned_redis_down = True
    with _mem_lock:
        return _mem_usage.get(key, 0)


def _incr_count(key: str, ttl_seconds: int = 90000) -> int:
    if redis:
        try:
            count = redis.incr(key)
            if count == 1:
                redis.expire(key, ttl_seconds)
            return int(count)
        except Exception:
            pass
    with _mem_lock:
        _mem_usage[key] = _mem_usage.get(key, 0) + 1
        return _mem_usage[key]


def get_platform_counts(user_id: int) -> tuple[int, int]:
    day = _today_key()
    user_used = _get_count(f"usage:user:{user_id}:{day}")
    global_used = _get_count(f"usage:global:{day}")
    return user_used, global_used


def can_use_platform_key(user_id: int) -> tuple[bool, str | None]:
    if not settings.PLATFORM_ENABLED or not settings.PLATFORM_GEMINI_API_KEY:
        return False, "Platform free tier is not enabled."
    if is_kill_switch_on():
        return False, "Free designs are paused for today. Use your own key or try the sample designs."
    user_used, global_used = get_platform_counts(user_id)
    if global_used >= settings.PLATFORM_DAILY_GLOBAL:
        return False, "Daily platform capacity reached. Use your own key or try again tomorrow."
    if user_used >= settings.PLATFORM_DAILY_PER_USER:
        return False, "You've used all free designs for today. Use your own key or try again tomorrow."
    return True, None


def record_platform_success(user_id: int) -> None:
    day = _today_key()
    _incr_count(f"usage:user:{user_id}:{day}")
    _incr_count(f"usage:global:{day}")


def get_usage_summary(user_id: int, has_own_key: bool) -> dict:
    user_used, global_used = get_platform_counts(user_id)
    return {
        "source": "own_key" if has_own_key else "platform",
        "used_today": user_used,
        "limit_today": settings.PLATFORM_DAILY_PER_USER,
        "global_used_today": global_used,
        "global_limit_today": settings.PLATFORM_DAILY_GLOBAL,
        "kill_switch": is_kill_switch_on(),
        "resets_at": _resets_at_iso(),
    }
