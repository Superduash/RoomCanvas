from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import get_current_user
from app.config import settings
from app.database.models import User
from app.database.session import get_db
from app.services.key_service import KeyService
from app.services.usage_service import get_platform_counts, get_usage_summary, is_kill_switch_on

router = APIRouter(tags=["Usage"])


@router.get("/usage")
async def get_my_usage(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    key_service = KeyService(db, user.id)
    active_img = user.active_image_provider or "gemini"
    own_key, _, _ = await key_service.get_user_key(active_img)
    return get_usage_summary(user.id, bool(own_key))


@router.get("/admin/usage")
async def get_admin_usage(x_admin_key: str | None = Header(default=None)):
    if not settings.DEBUG:
        if not settings.FERNET_SECRET_KEY or x_admin_key != settings.FERNET_SECRET_KEY:
            raise HTTPException(status_code=403, detail="Admin access required")
    _, global_used = get_platform_counts(0)
    return {
        "global_used_today": global_used,
        "global_limit_today": settings.PLATFORM_DAILY_GLOBAL,
        "kill_switch": is_kill_switch_on(),
        "platform_enabled": settings.PLATFORM_ENABLED,
    }
