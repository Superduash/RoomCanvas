from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from app.database.session import get_db
from app.auth.dependencies import get_current_user
from app.database.models import User
from app.services.key_service import KeyService
import httpx
import logging
from app.ai.providers.provider_registry import get_active_image_provider_info, get_active_text_provider_info

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/settings/keys", tags=["User Keys"])

class KeySetRequest(BaseModel):
    provider: str
    api_key: str | None = None
    preferred_text_model: str | None = None
    preferred_image_model: str | None = None
    account_id: str | None = None  # Only for Cloudflare

class ProviderStatus(BaseModel):
    provider: str
    preferred_text_model: str | None = None
    preferred_image_model: str | None = None

class ActiveProviderResponse(BaseModel):
    is_available: bool
    provider_name: str | None = None
    is_platform: bool = False

async def validate_api_key(provider: str, api_key: str, model_to_validate: str | None = None, account_id: str | None = None) -> None:
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            if provider == "groq":
                resp = await client.get(
                    "https://api.groq.com/openai/v1/models",
                    headers={"Authorization": f"Bearer {api_key}"}
                )
                if resp.status_code != 200:
                    logger.warning(f"Groq API validation failed: {resp.text}")
                    raise ValueError("That API key was rejected by Groq. Double-check it and try again.")
            elif provider == "gemini":
                # Use the user's selected model for validation, not a hardcoded one
                from app.config import settings
                test_model = model_to_validate or settings.GEMINI_TEXT_MODEL_DEFAULT
                resp = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{test_model}:generateContent?key={api_key}",
                    json={"contents": [{"parts": [{"text": "Hello"}]}]}
                )
                if resp.status_code == 404:
                    # Model deprecated - provide helpful error
                    logger.warning(f"Gemini API validation failed - model {test_model} deprecated: {resp.text}")
                    raise ValueError(f"Model '{test_model}' is no longer available. Please select gemini-3.1-flash-lite or gemini-2.5-flash from the model dropdown.")
                elif resp.status_code != 200:
                    logger.warning(f"Gemini API validation failed: {resp.text}")
                    raise ValueError("That API key was rejected by Gemini. Double-check it and try again.")
            elif provider == "replicate":
                resp = await client.get(
                    "https://api.replicate.com/v1/models/black-forest-labs/flux-kontext-pro",
                    headers={"Authorization": f"Bearer {api_key}"}
                )
                if resp.status_code != 200:
                    logger.warning(f"Replicate API validation failed: {resp.text}")
                    raise ValueError("That API key was rejected by Replicate. Double-check it and try again.")
            elif provider == "cloudflare":
                if not account_id:
                    raise ValueError("Cloudflare requires both Account ID and API Token.")
                # Test by listing models
                resp = await client.get(
                    f"https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/models/search",
                    headers={"Authorization": f"Bearer {api_key}"}
                )
                if resp.status_code == 403:
                    raise ValueError("That API token was rejected by Cloudflare. Check your Account ID and API Token.")
                elif resp.status_code != 200:
                    logger.warning(f"Cloudflare API validation failed: {resp.text}")
                    raise ValueError("Could not validate Cloudflare credentials. Double-check your Account ID and API Token.")
            else:
                raise ValueError(f"Unknown provider: {provider}")
    except httpx.RequestError as e:
        raise ValueError(f"Network error validating key: {str(e)}")

@router.get("", response_model=list[ProviderStatus])
async def get_keys(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    key_service = KeyService(db, user.id)
    return await key_service.get_all_configured_providers()

@router.get("/active", response_model=ActiveProviderResponse)
async def get_active_provider(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    # This is for image upload backwards compatibility
    return await get_active_image_provider_info(db, user.id)

@router.get("/active-text", response_model=ActiveProviderResponse)
async def get_active_text_provider(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    return await get_active_text_provider_info(db, user.id)

@router.put("")
async def set_key(
    req: KeySetRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    key_service = KeyService(db, user.id)

    # Validate the new key against the provider if one was supplied
    if req.api_key:  # treats None and "" identically — both skip validation
        try:
            # Pass the user's selected model to validate against it
            model_to_validate = req.preferred_text_model or req.preferred_image_model
            await validate_api_key(req.provider, req.api_key, model_to_validate, req.account_id)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
    else:
        # Model-only update: existing key must already be on file
        if req.provider == "cloudflare":
            account_id, api_token = await key_service.get_cloudflare_credentials()
            if not account_id or not api_token:
                raise HTTPException(status_code=400, detail="No Cloudflare credentials saved yet. Please enter both Account ID and API Token first.")
        else:
            existing_key, _, _ = await key_service.get_user_key(req.provider)
            if not existing_key:
                raise HTTPException(status_code=400, detail="No API key saved yet for this provider. Please enter your key first.")

    try:
        await key_service.save_key(
            req.provider,
            req.api_key or None,  # normalise empty string to None
            req.preferred_text_model,
            req.preferred_image_model,
            req.account_id,
        )
    except HTTPException:
        raise  # pass through intentional 4xx from save_key
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.exception(f"Failed to save key for provider '{req.provider}' (user {user.id}): {e}")
        raise HTTPException(
            status_code=500,
            detail="Could not save your API key. Please try again."
        )

    return {"message": "Key saved successfully"}

@router.delete("/{provider}")
async def delete_key(
    provider: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    key_service = KeyService(db, user.id)
    deleted = await key_service.delete_key(provider)
    if not deleted:
        raise HTTPException(status_code=404, detail="Key not found")
    return {"message": "Key deleted"}


class KeyTestRequest(BaseModel):
    provider: str = "gemini"
    mode: str = "text"  # "text" (free) or "image" (paid sample check)


@router.post("/test")
async def test_saved_key(
    req: KeyTestRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    from datetime import datetime, timezone
    from sqlalchemy import select
    from app.database.models import UserApiKeys
    from app.utils.error_mapper import map_provider_error

    key_service = KeyService(db, user.id)
    api_key, text_model, image_model = await key_service.get_user_key(req.provider)
    if not api_key:
        raise HTTPException(status_code=404, detail="No key saved for this provider.")

    row = (
        await db.execute(
            select(UserApiKeys).where(UserApiKeys.user_id == user.id, UserApiKeys.provider == req.provider)
        )
    ).scalar_one_or_none()

    now = datetime.now(timezone.utc)
    if req.mode == "text":
        try:
            await validate_api_key(req.provider, api_key, text_model)
            if row:
                row.text_ok = True
                row.tested_at = now
                await db.commit()
            return {"provider": req.provider, "text_ok": True, "tested_at": now.isoformat()}
        except Exception as exc:
            if row:
                row.text_ok = False
                row.tested_at = now
                await db.commit()
            return {"provider": req.provider, "text_ok": False, "error": str(exc)}

    # Explicit paid image test on tiny 256x256 neutral sample
    if req.provider != "gemini":
        raise HTTPException(status_code=400, detail="Image test is only supported for Gemini keys.")

    try:
        import io
        from PIL import Image
        from app.ai.providers.gemini_provider import GeminiProvider

        img = Image.new("RGB", (256, 256), color=(230, 225, 215))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=80)
        provider = GeminiProvider(api_key=api_key, model=image_model)
        await provider.edit(buf.getvalue(), "image/jpeg", "Add a small potted plant in the corner. Do not change any other elements.", aspect_ratio="1:1")
        if row:
            row.image_ok = True
            row.tested_at = now
            await db.commit()
        return {"provider": req.provider, "image_ok": True, "tested_at": now.isoformat()}
    except Exception as exc:
        mapped = map_provider_error(exc, "gemini", image_model or "", "image")
        if row:
            row.image_ok = False
            row.tested_at = now
            await db.commit()
        return {
            "provider": req.provider,
            "image_ok": False,
            "error_code": mapped.code,
            "error": mapped.user_message,
        }
