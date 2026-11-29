import time
from threading import Lock
from fastapi import Request, HTTPException
from app.cache.redis_cache import redis

_mem_buckets: dict[str, tuple[int, float]] = {}
_mem_lock = Lock()

def RateLimiter(key_prefix: str, limit: int, window_seconds: int):
    async def _rate_limit_dependency(request: Request):
        user_id = getattr(request.state, "user_id", None)
        if user_id is not None:
            client_id = f"user:{user_id}"
        else:
            ip = request.client.host if request.client else "127.0.0.1"
            client_id = f"ip:{ip}"

        key = f"ratelimit:{key_prefix}:{client_id}"
        if redis:
            try:
                count = redis.incr(key)
                if count == 1:
                    redis.expire(key, window_seconds)
                ttl = redis.ttl(key)
                if ttl < 0:
                    ttl = window_seconds
                if count > limit:
                    raise HTTPException(
                        status_code=429,
                        detail={"message": f"Rate limit exceeded. Try again in {ttl} seconds.", "retry_after": ttl},
                        headers={"Retry-After": str(ttl), "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": str(ttl)}
                    )
                request.state.rate_limit_headers = {
                    "X-RateLimit-Remaining": str(max(0, limit - count)),
                    "X-RateLimit-Reset": str(ttl)
                }
                return
            except HTTPException:
                raise
            except Exception:
                pass

        # In-memory fallback when Redis is unavailable
        now = time.monotonic()
        with _mem_lock:
            count, expires_at = _mem_buckets.get(key, (0, now + window_seconds))
            if now >= expires_at:
                count = 0
                expires_at = now + window_seconds
            count += 1
            _mem_buckets[key] = (count, expires_at)
            ttl = max(1, int(expires_at - now))

        if count > limit:
            raise HTTPException(
                status_code=429,
                detail={"message": f"Rate limit exceeded. Try again in {ttl} seconds.", "retry_after": ttl},
                headers={"Retry-After": str(ttl), "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": str(ttl)}
            )
        request.state.rate_limit_headers = {
            "X-RateLimit-Remaining": str(max(0, limit - count)),
            "X-RateLimit-Reset": str(ttl)
        }
    return _rate_limit_dependency

