"""
Unified provider error taxonomy & mapping (PV-05).
"""
from dataclasses import dataclass


@dataclass
class ProviderAppError(Exception):
    code: str
    user_message: str
    can_retry: bool
    detail: str
    status_code: int = 500

    def __str__(self) -> str:
        return self.user_message


USER_ERROR_MESSAGES = {
    "KEY_INVALID": "Your API key was rejected. Check it in Settings.",
    "IMAGE_NEEDS_BILLING": (
        "Your Gemini key is on the free plan, and free keys can't make pictures. "
        "Turn on billing in Google AI Studio (a few dollars of prepaid credit is enough), "
        "or use the free demo designs."
    ),
    "RATE_LIMIT": "The AI service is busy, or you've used its free limit. Wait a minute and try again.",
    "NO_CREDIT": "Your Replicate account has no credit left. Add credit there, or switch to Gemini in Settings.",
    "MODEL_UNAVAILABLE": "The AI model we tried isn't available right now. We switched models; please try again.",
    "PROVIDER_DOWN": "The AI service isn't answering right now. Try again in a few minutes.",
    "TIMEOUT": "That took too long. Try again. A smaller photo can help.",
    "SAFETY_BLOCKED": "The AI wouldn't use this photo. Try a different one.",
    "NO_IMAGE": "The AI answered with text but no picture. Try again.",
    "BAD_IMAGE": "We couldn't read this photo. Try a JPG or PNG.",
    "APP_LIMIT": "You've reached the daily limit in RoomCanvas. Use your own key or try again tomorrow.",
    "NEEDS_KEY": "No AI key is configured. Add a Gemini key in Settings or try a sample room.",
    "STORAGE_UNAVAILABLE": "We made your design but couldn't save it. Please try again.",
    "STORAGE_NOT_CONFIGURED": "Image storage isn't set up on the server.",
    "DB_ERROR": "We couldn't save your progress. Please try again.",
    "INTERNAL": "Something went wrong on our side. Try again.",
    "UNKNOWN": "Something went wrong on our side. Try again.",
}


def classify_internal_error(exc: Exception, stage: str = "") -> ProviderAppError:
    """Classify non-provider errors (storage, DB, internal bugs) with correct codes."""
    exc_type = type(exc).__name__
    exc_str = str(exc)
    exc_lower = exc_str.lower()
    
    # Truncate and clean error detail (never store HTML)
    detail = exc_str
    if '<html' in detail.lower() or '<!doctype' in detail.lower():
        detail = f"{exc_type} at stage={stage}: HTML error page (likely 520)"
    detail = detail[:500]
    
    # Storage errors
    if isinstance(exc, InferenceServiceError) and exc.status_code == 503 and "storage" in exc_lower:
        if "not configured" in exc_lower:
            return ProviderAppError("STORAGE_NOT_CONFIGURED", USER_ERROR_MESSAGES["STORAGE_NOT_CONFIGURED"], False, detail, 503)
        return ProviderAppError("STORAGE_UNAVAILABLE", USER_ERROR_MESSAGES["STORAGE_UNAVAILABLE"], True, detail, 503)
    
    # JSONDecodeError from storage3 (HTML error pages)
    if "jsondecode" in exc_type.lower():
        return ProviderAppError("STORAGE_UNAVAILABLE", USER_ERROR_MESSAGES["STORAGE_UNAVAILABLE"], True, detail, 503)
    
    # httpx errors from storage operations
    if "httpx" in exc_type.lower() or "transport" in exc_type.lower() or "network" in exc_type.lower():
        return ProviderAppError("STORAGE_UNAVAILABLE", USER_ERROR_MESSAGES["STORAGE_UNAVAILABLE"], True, detail, 503)
    
    # Supabase/storage3 errors
    if "storage3" in exc_type.lower() or "supabase" in exc_type.lower():
        return ProviderAppError("STORAGE_UNAVAILABLE", USER_ERROR_MESSAGES["STORAGE_UNAVAILABLE"], True, detail, 503)
    
    # Database errors
    if "sqlalchemy" in exc_type.lower() or "operational" in exc_type.lower() or "integrity" in exc_type.lower():
        return ProviderAppError("DB_ERROR", USER_ERROR_MESSAGES["DB_ERROR"], True, detail, 500)
    
    # Everything else is internal
    return ProviderAppError("INTERNAL", USER_ERROR_MESSAGES["INTERNAL"], True, detail, 500)


def map_provider_error(
    exc: Exception,
    provider: str = "gemini",
    model: str = "",
    kind: str = "image",
) -> ProviderAppError:
    if isinstance(exc, ProviderAppError):
        return exc

    raw = f"{type(exc).__name__}: {exc}"
    lower = raw.lower()
    http_code = getattr(exc, "code", getattr(exc, "status_code", getattr(exc, "status", 500)))
    try:
        http_code = int(http_code)
    except Exception:
        http_code = 500

    if "api key not valid" in lower or http_code == 401 or (
        http_code == 403 and "permission" in lower and "billing" not in lower
    ):
        return ProviderAppError("KEY_INVALID", USER_ERROR_MESSAGES["KEY_INVALID"], False, raw, 401)

    if kind == "image" and (
        "billing" in lower
        or ("quota" in lower and ("limit: 0" in lower or "limit 0" in lower or "free_tier" in lower))
        or (http_code in (403, 429) and "free tier" in lower)
    ):
        return ProviderAppError("IMAGE_NEEDS_BILLING", USER_ERROR_MESSAGES["IMAGE_NEEDS_BILLING"], False, raw, 402)

    if http_code == 402 or "insufficient credit" in lower:
        return ProviderAppError("NO_CREDIT", USER_ERROR_MESSAGES["NO_CREDIT"], False, raw, 402)

    if http_code == 404 or "model not found" in lower or "is not found for api version" in lower:
        return ProviderAppError("MODEL_UNAVAILABLE", USER_ERROR_MESSAGES["MODEL_UNAVAILABLE"], True, raw, 503)

    if "safety" in lower or "block_reason" in lower or "prohibited" in lower or "nsfw" in lower:
        return ProviderAppError("SAFETY_BLOCKED", USER_ERROR_MESSAGES["SAFETY_BLOCKED"], False, raw, 400)

    if "no image" in lower:
        return ProviderAppError("NO_IMAGE", USER_ERROR_MESSAGES["NO_IMAGE"], True, raw, 502)

    if "cannot identify image" in lower or "unsupported image" in lower or "decode" in lower:
        return ProviderAppError("BAD_IMAGE", USER_ERROR_MESSAGES["BAD_IMAGE"], False, raw, 400)

    if http_code == 429 or "rate" in lower or "resource_exhausted" in lower or "quota" in lower:
        return ProviderAppError("RATE_LIMIT", USER_ERROR_MESSAGES["RATE_LIMIT"], True, raw, 429)

    if "timeout" in lower or "timed out" in lower or "deadline" in lower or isinstance(exc, TimeoutError):
        return ProviderAppError("TIMEOUT", USER_ERROR_MESSAGES["TIMEOUT"], True, raw, 504)

    if http_code in (500, 502, 503) or "overloaded" in lower or "unavailable" in lower:
        return ProviderAppError("PROVIDER_DOWN", USER_ERROR_MESSAGES["PROVIDER_DOWN"], True, raw, 503)

    return ProviderAppError("UNKNOWN", USER_ERROR_MESSAGES["UNKNOWN"], True, raw, 500)
