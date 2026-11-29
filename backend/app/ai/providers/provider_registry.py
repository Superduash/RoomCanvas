import logging
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.providers.base_provider import AnalysisProvider, GenerationProvider
from app.config import settings
from app.database.models import User
from app.services.key_service import KeyService
from app.services.usage_service import can_use_platform_key
from app.utils.error_mapper import ProviderAppError

logger = logging.getLogger(__name__)


async def _get_user(db: AsyncSession, user_id: int) -> User | None:
    result = await db.execute(select(User).where(User.id == user_id))
    return result.scalar_one_or_none()


async def get_text_provider(db: AsyncSession, user_id: int | None = None) -> AnalysisProvider:
    if user_id:
        user = await _get_user(db, user_id)
        active_prov = (user.active_text_provider if user else None) or "gemini"
        key_service = KeyService(db, user_id)
        api_key, preferred_text_model, _ = await key_service.get_user_key(active_prov)

        if api_key:
            if active_prov == "groq" and settings.ENABLE_GROQ:
                from app.ai.providers.groq_provider import GroqProvider
                return GroqProvider(api_key=api_key, model=settings.GROQ_VISION_MODEL_DEFAULT)
            from app.ai.providers.gemini_provider import GeminiProvider
            return GeminiProvider(
                api_key=api_key,
                model=preferred_text_model or settings.GEMINI_SCAN_MODEL or settings.GEMINI_TEXT_MODEL_DEFAULT,
            )

    # Platform key fallback
    platform_key = settings.PLATFORM_GEMINI_API_KEY or settings.GEMINI_API_KEY
    if platform_key and settings.PLATFORM_ENABLED:
        from app.ai.providers.gemini_provider import GeminiProvider
        return GeminiProvider(
            api_key=platform_key,
            model=settings.GEMINI_SCAN_MODEL or settings.GEMINI_TEXT_MODEL_DEFAULT,
        )

    raise ProviderAppError("NEEDS_KEY", "No AI key is configured. Add a Gemini key in Settings.", False, "No BYOK or platform key", 401)


async def get_image_provider(db: AsyncSession, user_id: int | None = None) -> tuple[GenerationProvider, bool]:
    """Returns (provider_instance, is_platform_key)."""
    if user_id:
        user = await _get_user(db, user_id)
        active_prov = (user.active_image_provider if user else None) or "gemini"
        key_service = KeyService(db, user_id)
        
        # Check Cloudflare BYOK first
        if active_prov == "cloudflare":
            account_id, api_token = await key_service.get_cloudflare_credentials()
            if account_id and api_token:
                from app.ai.providers.cloudflare_provider import CloudflareProvider
                return CloudflareProvider(account_id=account_id, api_token=api_token), False
        
        api_key, _, preferred_image_model = await key_service.get_user_key(active_prov)

        if api_key:
            if active_prov == "replicate":
                from app.ai.providers.replicate_provider import ReplicateProvider
                return ReplicateProvider(api_token=api_key, model=preferred_image_model or settings.REPLICATE_IMAGE_MODEL_DEFAULT), False
            from app.ai.providers.gemini_provider import GeminiProvider
            return GeminiProvider(
                api_key=api_key,
                model=preferred_image_model or settings.GEMINI_IMAGE_MODEL or settings.GEMINI_IMAGE_MODEL_DEFAULT,
            ), False

    # Cloudflare Workers AI platform fallback (free tier, resets daily)
    if settings.PLATFORM_ENABLED and settings.CF_ACCOUNT_ID and settings.CF_API_TOKEN:
        uid = user_id or 0
        allowed, reason = can_use_platform_key(uid)
        if not allowed:
            raise ProviderAppError("APP_LIMIT", reason or "Daily limit reached.", False, reason or "Platform cap", 429)
        from app.ai.providers.cloudflare_provider import CloudflareProvider
        return CloudflareProvider(), True

    # Platform key fallback with daily caps (Gemini)
    if settings.PLATFORM_ENABLED and settings.PLATFORM_GEMINI_API_KEY:
        uid = user_id or 0
        allowed, reason = can_use_platform_key(uid)
        if not allowed:
            raise ProviderAppError("APP_LIMIT", reason or "Daily limit reached.", False, reason or "Platform cap", 429)
        from app.ai.providers.gemini_provider import GeminiProvider
        return GeminiProvider(
            api_key=settings.PLATFORM_GEMINI_API_KEY,
            model=settings.GEMINI_IMAGE_MODEL or settings.GEMINI_IMAGE_MODEL_DEFAULT,
        ), True

    raise ProviderAppError("NEEDS_KEY", "No AI key is configured. Add a Gemini key in Settings or try a sample room.", False, "No BYOK or platform key", 401)


async def get_active_image_provider_info(db: AsyncSession, user_id: int | None = None) -> dict:
    if not user_id:
        return {"is_available": False, "provider_name": None, "is_platform": False}

    user = await _get_user(db, user_id)
    active_prov = (user.active_image_provider if user else None) or "gemini"
    key_service = KeyService(db, user_id)
    api_key, _, _ = await key_service.get_user_key(active_prov)

    if api_key:
        return {"is_available": True, "provider_name": f"Your {active_prov.capitalize()} Key", "is_platform": False}

    if settings.PLATFORM_ENABLED and (settings.CF_ACCOUNT_ID or settings.PLATFORM_GEMINI_API_KEY):
        allowed, _ = can_use_platform_key(user_id)
        return {"is_available": allowed, "provider_name": "RoomCanvas Free Tier", "is_platform": True}

    return {"is_available": False, "provider_name": None, "is_platform": False}


async def get_active_text_provider_info(db: AsyncSession, user_id: int | None = None) -> dict:
    if not user_id:
        return {"is_available": False, "provider_name": None, "is_platform": False}

    user = await _get_user(db, user_id)
    active_prov = (user.active_text_provider if user else None) or "gemini"
    key_service = KeyService(db, user_id)
    api_key, _, _ = await key_service.get_user_key(active_prov)

    if api_key:
        return {"is_available": True, "provider_name": f"Your {active_prov.capitalize()} Key", "is_platform": False}

    if settings.PLATFORM_ENABLED and (settings.CF_ACCOUNT_ID or settings.PLATFORM_GEMINI_API_KEY):
        return {"is_available": True, "provider_name": "RoomCanvas Free Tier", "is_platform": True}

    return {"is_available": False, "provider_name": None, "is_platform": False}
