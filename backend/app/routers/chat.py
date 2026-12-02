"""
chat.py — POST /api/chat
Compact conversational assistant ("Ask about this design") bound to a specific
generation_id and variation_id, reusing the user's configured Gemini key/model.
"""
import json
import logging
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.providers.gemini_provider import GeminiProvider
from app.auth.dependencies import get_current_user
from app.config import settings
from app.database.models import User
from app.database.session import get_db
from app.middleware.rate_limit import RateLimiter
from app.repositories.generation_repository import GenerationRepository
from app.services.key_service import KeyService
from app.services.storage_service import StorageService
from app.utils.error_mapper import ProviderAppError
from app.utils.image_utils import resize_for_upload

router = APIRouter(prefix="/chat", tags=["Design Chat"])
logger = logging.getLogger(__name__)

_VISUAL_KEYWORDS = (
    "color", "colour", "wall", "sofa", "couch", "chair", "table", "rug", "carpet",
    "curtain", "window", "door", "floor", "lamp", "light", "lighting", "layout",
    "look", "looks", "visible", "see", "image", "photo", "picture", "compare",
    "before", "after", "edit", "changed", "material", "texture", "wood", "plant",
    "art", "shelf", "bookshelf", "bed", "desk", "ceiling", "corner", "left", "right",
    "space", "fit", "missing", "where", "place", "decor", "mirror", "cushion", "style",
    "paint", "cabinet", "pendant", "item",
)


def _needs_visual_inspection(message: str) -> bool:
    low = (message or "").lower()
    return any(kw in low for kw in _VISUAL_KEYWORDS)


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=6000)


class DesignChatRequest(BaseModel):
    generation_id: int
    variation_id: int | None = None
    message: str = Field(..., min_length=1, max_length=1000)
    history: list[ChatTurn] = Field(default_factory=list, max_length=12)


class DesignChatResponse(BaseModel):
    reply: str
    used_vision: bool
    stale_analysis_warning: bool


async def _resolve_gemini_provider(db: AsyncSession, user_id: int) -> GeminiProvider:
    key_service = KeyService(db, user_id)
    api_key, preferred_text_model, _ = await key_service.get_user_key("gemini")
    if api_key:
        return GeminiProvider(
            api_key=api_key,
            model=preferred_text_model or settings.GEMINI_SCAN_MODEL or settings.GEMINI_TEXT_MODEL_DEFAULT,
        )

    platform_key = settings.PLATFORM_GEMINI_API_KEY or settings.GEMINI_API_KEY
    if platform_key and settings.PLATFORM_ENABLED:
        return GeminiProvider(
            api_key=platform_key,
            model=settings.GEMINI_SCAN_MODEL or settings.GEMINI_TEXT_MODEL_DEFAULT,
        )

    raise HTTPException(
        status_code=401,
        detail="No Gemini API key configured. Add your Gemini key in Settings to use the design assistant.",
    )


@router.post(
    "",
    response_model=DesignChatResponse,
    dependencies=[Depends(RateLimiter("design_chat", 15, 60))],
)
async def ask_about_design(
    req: DesignChatRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    repo = GenerationRepository(db, user_id=current_user.id)
    gen = await repo.get_by_id(req.generation_id)
    if not gen:
        raise HTTPException(status_code=404, detail="Design version not found.")

    # Resolve active variation (if any)
    target_var = None
    if req.variation_id is not None:
        target_var = next((v for v in gen.variations if v.id == req.variation_id), None)
        if not target_var:
            raise HTTPException(status_code=404, detail="Selected variation not found for this generation.")
    elif gen.variations:
        if gen.selected_variation_id:
            target_var = next((v for v in gen.variations if v.id == gen.selected_variation_id), None)
        target_var = target_var or gen.variations[0]

    provider = await _resolve_gemini_provider(db, current_user.id)

    has_analysis = bool(gen.analysis_json and gen.analysis_json.strip())
    parsed_analysis: dict = {}
    if has_analysis:
        try:
            loaded = json.loads(gen.analysis_json)
            parsed_analysis = loaded if isinstance(loaded, dict) else {}
        except Exception:
            parsed_analysis = {}
    # Analyses re-run on the generated image after each design/edit describe the current design,
    # so only flag the analysis as stale when that sync did not happen.
    is_inherited_analysis = (
        gen.parent_generation_id is not None
        and parsed_analysis.get("analysis_source") != "generated_image"
    )
    currency = str(parsed_analysis.get("currency") or "USD").upper()
    units = current_user.units or "imperial"

    # Hybrid mode: attach the image for visual questions, or whenever the stored analysis may not
    # describe the current image (missing or inherited from before an edit).
    use_vision = _needs_visual_inspection(req.message) or not has_analysis or is_inherited_analysis
    image_bytes: bytes | None = None
    if use_vision:
        image_path = target_var.image_path if target_var else gen.original_image_path
        if image_path:
            try:
                pil_img = await StorageService.download_image_as_pil(image_path)
                image_bytes = resize_for_upload(pil_img)
            except Exception as img_err:
                logger.warning(f"Chat could not load image for gen={gen.id}: {img_err}")
                image_bytes = None

    # Build grounded system prompt with stale-analysis guard
    analysis_block = "No stored room analysis is available for this version."
    if has_analysis:
        try:
            parsed = json.loads(gen.analysis_json)
            analysis_label = (
                "INHERITED ORIGINAL/PARENT ROOM ANALYSIS (captured BEFORE recent edits — may NOT match the current edited image)"
                if is_inherited_analysis
                else "STORED ANALYSIS OF THIS DESIGN"
            )
            analysis_block = f"{analysis_label}:\n{json.dumps(parsed, ensure_ascii=False)[:6000]}"
        except Exception:
            analysis_block = "Stored analysis is unavailable (invalid JSON)."

    style_label = (
        "Natural / AI-recommended (no fixed style)"
        if gen.style in ("auto", "personal", "", None)
        else gen.style.replace("_", " ").title()
    )

    system_prompt = (
        "You are RoomCanvas AI's concise, helpful interior design assistant.\n"
        f"Active design style: {style_label}\n"
        f"Active edit instruction/prompt: {gen.redesign_prompt or 'Initial redesign'}\n\n"
        f"{analysis_block}\n\n"
        "STRICT GROUNDING RULES:\n"
        "1. Distinguish clearly between: (a) what is directly visible in the attached current image, "
        "(b) what comes from the stored room analysis, (c) general design estimates, and (d) missing information.\n"
        "2. If the stored analysis is marked INHERITED ORIGINAL/PARENT ROOM ANALYSIS, explicitly note that it reflects "
        "the original room before edits and must not be assumed to describe newly edited items.\n"
        "3. Never invent room dimensions, exact prices, or objects that are neither visible nor in the stored analysis.\n"
        "4. Keep answers concise, practical, and directly focused on the user's question.\n"
        "5. Do NOT use raw Markdown asterisks (* or **) — write clean plain prose or simple bullet points using '• '.\n"
        f"6. All prices in the stored analysis are in {currency}. Quote every price in {currency} with its symbol and "
        "never convert to US dollars unless the currency is USD. Prefer the stored item prices and budget totals over "
        "new guesses, and label any new price as an estimate.\n"
        f"7. The user prefers {'metric units (metres and centimetres)' if units == 'metric' else 'imperial units (feet and inches)'}. "
        "Stored room dimensions are in feet; convert them when answering.\n"
        "8. If the attached image and the stored analysis disagree, trust the image and say so briefly."
    )

    messages = [{"role": t.role, "content": t.content} for t in req.history[-8:]]
    messages.append({"role": "user", "content": req.message.strip()})

    try:
        reply = await provider.generate_chat_reply(
            system_prompt=system_prompt,
            messages=messages,
            image_bytes=image_bytes,
            mime_type="image/jpeg",
            timeout_seconds=20,
        )
    except ProviderAppError as pe:
        raise HTTPException(status_code=pe.status_code, detail=pe.user_message)
    except Exception as exc:
        logger.error(f"Design chat failed for gen={gen.id}: {exc}", exc_info=True)
        raise HTTPException(status_code=502, detail="Could not reach the AI assistant. Please try again.")

    return DesignChatResponse(
        reply=reply,
        used_vision=image_bytes is not None,
        stale_analysis_warning=is_inherited_analysis and has_analysis,
    )
