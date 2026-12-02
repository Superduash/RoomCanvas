"""
analysis_service.py — Orchestrates Gemini room analysis.
"""
import time
import logging
import json
import hashlib
from fastapi.concurrency import run_in_threadpool
from app.ai.providers.provider_registry import get_text_provider
from app.schemas.generation import AnalyzeResponse
from app.repositories.generation_repository import GenerationRepository
from app.config import settings

logger = logging.getLogger(__name__)

def compute_budget_summary(furniture: list) -> dict:
    # Safely filter out any items that aren't dicts (e.g. if the AI returned a list of strings)
    valid_furniture = [f for f in furniture if isinstance(f, dict)]
    new_items = [f for f in valid_furniture if f.get("purchase_status") == "new_purchase"]
    optional_items = [f for f in valid_furniture if f.get("purchase_status") == "optional_upgrade"]
    required_min = sum(f.get("price_min", 0) for f in new_items)
    required_max = sum(f.get("price_max", 0) for f in new_items)
    optional_min = sum(f.get("price_min", 0) for f in optional_items)
    optional_max = sum(f.get("price_max", 0) for f in optional_items)
    return {
        "required_purchase_total": {"min": required_min, "max": required_max},
        "optional_upgrade_total": {"min": optional_min, "max": optional_max},
        "grand_total": {"min": required_min + optional_min, "max": required_max + optional_max},
        "items_to_buy_count": len(new_items),
        "items_kept_count": len([f for f in valid_furniture if f.get("purchase_status") == "keep_existing"]),
    }


def extract_existing_item_names(analysis_json: str | dict | None, limit: int = 6) -> list[str]:
    """Extract readable movable item names from analysis_json for prompt preservation."""
    if not analysis_json:
        return []
    try:
        data = json.loads(analysis_json) if isinstance(analysis_json, str) else analysis_json
    except Exception:
        return []
    if not isinstance(data, dict):
        return []
    names: list[str] = []
    seen: set[str] = set()
    for obj in (data.get("movable_objects") or []):
        if not isinstance(obj, dict):
            continue
        label = str(obj.get("item") or obj.get("name") or "").strip()
        if not label or label.casefold() in seen:
            continue
        seen.add(label.casefold())
        names.append(label)
        if len(names) >= limit:
            break
    return names


async def get_user_currency_units(session, user_id: int | None) -> tuple[str, str]:
    """Profile currency/units (falls back to USD / imperial)."""
    if not user_id:
        return "USD", "imperial"
    try:
        from app.database.models import User
        user = await session.get(User, user_id)
        if user:
            return (user.currency or "USD").upper(), (user.units or "imperial")
    except Exception as e:
        logger.debug(f"Could not load currency for user {user_id}: {e}")
    return "USD", "imperial"


async def sync_analysis_with_generated_image(
    session,
    user_id: int | None,
    raw_image_bytes: bytes,
    existing_analysis: str | dict | None = None,
) -> str | None:
    """Inspect an already-generated image and return updated analysis_json grounded in what is visible."""
    if not raw_image_bytes:
        return None
    try:
        import asyncio
        import io
        from PIL import Image as PILImage
        from app.utils.image_utils import resize_for_upload

        with PILImage.open(io.BytesIO(raw_image_bytes)) as after_pil:
            after_bytes = resize_for_upload(after_pil)

        currency, units = await get_user_currency_units(session, user_id)
        text_prov = await get_text_provider(session, user_id)
        after_res = await asyncio.wait_for(
            text_prov.analyze_room(
                after_bytes, "image/jpeg", "__inspect_generated__",
                currency=currency, units=units,
                previous_items=extract_existing_item_names(existing_analysis, limit=12),
            ),
            timeout=25.0,
        )
        if not (isinstance(after_res, dict) and after_res.get("movable_objects") is not None and after_res.get("color_palette") is not None):
            return None

        merged: dict = {}
        if isinstance(existing_analysis, str) and existing_analysis:
            try:
                merged = json.loads(existing_analysis)
            except Exception:
                merged = {}
        elif isinstance(existing_analysis, dict):
            merged = dict(existing_analysis)

        if merged.get("estimated_dimensions", {}).get("width_ft", 0) > 0:
            after_res["estimated_dimensions"] = merged["estimated_dimensions"]
        if merged.get("room_type") and str(merged.get("room_type")).lower() != "unknown":
            after_res["room_type"] = merged["room_type"]
        if merged.get("built_in_objects") and not after_res.get("built_in_objects"):
            after_res["built_in_objects"] = merged["built_in_objects"]

        all_objs = (after_res.get("movable_objects") or []) + (after_res.get("built_in_objects") or [])
        after_res["budget_summary"] = compute_budget_summary(all_objs)
        after_res.pop("estimated_budget_range", None)
        after_res["currency"] = currency
        after_res["analysis_source"] = "generated_image"  # describes this design, not the original room
        return json.dumps(after_res)
    except Exception as sync_err:
        logger.debug(f"Post-gen analysis sync skipped: {sync_err}")
        return None

class AnalysisService:
    def __init__(self, repository: GenerationRepository):
        self.repository = repository
        self.db = repository.db

    async def create_analysis(
        self,
        image_bytes: bytes,
        mime_type: str,
        style_id: str,
        original_image_path: str,
        user_id: int | None = None
    ) -> AnalyzeResponse:
        t0 = time.perf_counter()
        
        h = hashlib.sha256()
        h.update(image_bytes)
        image_hash = h.hexdigest()

        # Defer text model API call: Just create the DB row to track the upload
        generation_data = {
            "original_image_path": original_image_path,
            "style": style_id,
            "redesign_prompt": "",
            "prompt_version": "v1",
            "analysis_json": "",
            "provider": "deferred",
            "provider_version": "v1",
            "model_used": "deferred",
            "model_version": "deferred",
            "status": "analyzed",
            "processing_time_sec": round(time.perf_counter() - t0, 2),
            "user_id": user_id,
            "image_hash": image_hash,
        }

        try:
            generation = await self.repository.create_generation(generation_data)
            analysis_id = generation.id
            elapsed = round(time.perf_counter() - t0, 2)
            logger.info(f"Deferred analysis (upload registered) — id={analysis_id} style={style_id} ({elapsed}s)")
        except Exception as db_err:
            logger.error(f"Database save failed: {db_err}")
            analysis_id = 0
            
        # Return fallback empty data so Pydantic validation passes and frontend routing continues
        return AnalyzeResponse(
            analysis_id=analysis_id,
            analysis_confidence=0.0,
            room_type="Unknown",
            furniture=[],
            color_palette=[],
            redesign_prompt="",
            style_explanation="",
            layout_notes="",
            lighting_suggestions="",
            estimated_dimensions={},
            budget_summary={}
        )

