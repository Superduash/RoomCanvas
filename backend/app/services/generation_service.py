"""
generation_service.py — Orchestrates room analysis, v2 prompt building, image generation,
showcase mode, stage tracking, and derivative storage.
"""
from datetime import datetime, timezone
import json
import logging
from pathlib import Path
import time

from sqlalchemy.ext.asyncio import async_sessionmaker

from app.ai.prompts.builder import build_design_prompt
from app.ai.prompts.options import DesignOptions, from_legacy_customization
from app.ai.providers.provider_registry import get_image_provider, get_text_provider
from app.cache import invalidate_history_cache
from app.cache import bump_history_version
from app.cache.redis_cache import get_json_async, set_json_async
from app.config import settings
from app.database.models import Generation, User
from app.database.session import engine
from app.repositories.generation_repository import GenerationRepository
from app.services.storage_service import StorageService
from app.services.usage_service import PLATFORM_SEMAPHORE, record_platform_success
from app.utils.error_mapper import ProviderAppError, map_provider_error, classify_internal_error
from app.utils.exceptions import InferenceServiceError
from app.utils.image_utils import resize_for_upload

logger = logging.getLogger(__name__)


def _is_valid_room_scan(res: dict | None) -> bool:
    """Flexible validation: a scan is useful if it detects objects OR identifies room type with palette/dimensions."""
    if not isinstance(res, dict) or not res:
        return False
    has_objects = (len(res.get("movable_objects") or []) + len(res.get("built_in_objects") or [])) > 0
    room_type = str(res.get("room_type") or "").strip().lower()
    has_room = bool(room_type and room_type != "unknown")
    has_palette = len(res.get("color_palette") or []) > 0
    dims = res.get("estimated_dimensions") or {}
    has_dims = (dims.get("width_ft", 0) or 0) > 0 and (dims.get("length_ft", 0) or 0) > 0
    return has_objects or (has_room and (has_palette or has_dims))

SHOWCASE_DIR = Path(__file__).resolve().parent.parent.parent / "showcase"


async def _set_stage(session, generation: Generation, stage: str) -> None:
    generation.stage = stage
    generation.stage_started_at = datetime.now(timezone.utc)
    await session.commit()


async def _is_cancelled(session, generation_id: int) -> bool:
    session.expire_all()
    fresh = await session.get(Generation, generation_id)
    return bool(fresh and fresh.status == "cancelled")


def _find_showcase_file(image_hash: str | None, style: str) -> Path | None:
    manifest_path = SHOWCASE_DIR / "manifest.json"
    if not manifest_path.exists() or not image_hash:
        return None
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        sample_name = manifest.get("hashes", {}).get(image_hash)
        if not sample_name:
            return None
        candidate = SHOWCASE_DIR / sample_name / f"{style}.jpg"
        return candidate if candidate.exists() else None
    except Exception:
        return None


class GenerationService:
    def __init__(self, repository: GenerationRepository):
        self.repository = repository

    async def prepare_generation(
        self,
        analysis_id: int,
        force_new: bool = False,
        customization=None,
        user_id: int = None,
        instruction: str = None,
        options: DesignOptions | None = None,
    ) -> Generation:
        generation = await self.repository.get_by_id(analysis_id)
        if not generation:
            raise InferenceServiceError(f"Analysis id={analysis_id} not found", 404)

        if generation.status == "completed" and generation.variations and not force_new:
            logger.info(f"Generation id={analysis_id} already completed — returning cached result")
            return generation

        effective_style = generation.style
        if options and options.style_id:
            effective_style = options.style_id
        elif customization and getattr(customization, "style_override", None):
            effective_style = customization.style_override

        clean_opts = options.validate_and_clean() if options else from_legacy_customization(customization, effective_style)
        if instruction and not clean_opts.notes:
            clean_opts.notes = instruction[:300]
        opts_json = clean_opts.model_dump_json()

        if generation.status in ("completed", "personal") and force_new:
            children = await self.repository.get_children(generation.id)
            pending_child = next((c for c in children if c.status in ("pending", "analyzed")), None)
            if pending_child:
                return pending_child

            root_id = generation.root_id or generation.id
            new_generation = await self.repository.create_generation({
                "original_image_path": generation.original_image_path,
                "original_width": generation.original_width,
                "original_height": generation.original_height,
                "image_hash": generation.image_hash,
                "style": effective_style if effective_style != "personal" else "auto",
                "title": generation.title,
                "room_type_detected": generation.room_type_detected,
                "redesign_prompt": instruction or generation.redesign_prompt,
                "change_summary": (instruction or "")[:120] or None,
                "options_json": opts_json,
                "prompt_version": "design-v2",
                "analysis_json": generation.analysis_json,
                "scan_json": generation.scan_json,
                "provider": generation.provider,
                "provider_version": generation.provider_version,
                "model_used": generation.model_used,
                "model_version": generation.model_version,
                "status": "pending",
                "stage": "queued",
                "stage_started_at": datetime.now(timezone.utc),
                "processing_time_sec": 0.0,
                "user_id": user_id if user_id is not None else generation.user_id,
                "parent_generation_id": generation.id if generation.parent_generation_id is None else generation.parent_generation_id,
                "root_id": root_id,
                "take": (generation.take or 1) + 1,
            })
            return new_generation

        if effective_style != generation.style:
            generation.style = effective_style
        generation.options_json = opts_json
        generation.root_id = generation.root_id or generation.id
        generation.stage = "queued"
        generation.stage_started_at = datetime.now(timezone.utc)
        await self.repository.db.commit()

        updated_gen = await self.repository.update_status(generation.id, "pending")
        return updated_gen

    async def run_generation_task(self, generation_id: int, customization=None, is_regenerate=False, instruction=None):
        """Runs room scan, v2 prompt building, image generation, and normalization in background."""
        t0 = time.perf_counter()
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        async with session_factory() as session:
            repo = GenerationRepository(session)
            generation = await session.get(Generation, generation_id)
            if not generation:
                logger.error(f"Generation {generation_id} not found in background task.")
                return

            try:
                if await _is_cancelled(session, generation.id):
                    return

                await _set_stage(session, generation, "uploading")

                # 1. Load image & compute dimensions
                image = await StorageService.download_image_as_pil(generation.original_image_path)
                image_bytes = resize_for_upload(image)
                orig_w, orig_h = image.size
                if not generation.original_width:
                    generation.original_width = orig_w
                    generation.original_height = orig_h

                effective_style = generation.style
                if generation.options_json:
                    try:
                        opts = DesignOptions(**json.loads(generation.options_json)).validate_and_clean()
                    except Exception:
                        opts = from_legacy_customization(customization, effective_style)
                else:
                    opts = from_legacy_customization(customization, effective_style)

                # Showcase mode check (FT-06)
                showcase_file = _find_showcase_file(generation.image_hash, effective_style)
                if showcase_file and settings.SHOWCASE_MODE:
                    await _set_stage(session, generation, "designing")
                    import asyncio
                    await asyncio.sleep(2)
                    await _set_stage(session, generation, "saving")
                    raw_showcase = showcase_file.read_bytes()
                    saved_files = await StorageService.save_result_with_derivatives(
                        raw_showcase, prefix="generated", target_width=orig_w, target_height=orig_h
                    )
                    await repo.add_variations(generation.id, [{**saved_files, "seed": None}])
                    generation.provider = "showcase"
                    generation.model_used = "showcase-sample"
                    generation.change_summary = f"Sample design (pre-made) · {effective_style}"
                    generation.processing_time_sec = round(time.perf_counter() - t0, 2)
                    await _set_stage(session, generation, "done")
                    await repo.update_status(generation.id, "completed")
                    return

                # 2. Provider resolution (BYOK -> Platform -> NEEDS_KEY)
                image_provider, is_platform = await get_image_provider(session, generation.user_id)
                current_img_prov = image_provider.__class__.__name__.replace("Provider", "").lower()

                # 3. Room scan (cached by image_hash only — BE-14)
                await _set_stage(session, generation, "scanning")
                if await _is_cancelled(session, generation.id):
                    return

                analysis_data = {}
                if generation.analysis_json:
                    try:
                        analysis_data = json.loads(generation.analysis_json)
                    except Exception:
                        pass

                if not analysis_data:
                    image_hash = generation.image_hash
                    if not image_hash:
                        import hashlib
                        image_hash = hashlib.sha256(image_bytes).hexdigest()
                        generation.image_hash = image_hash

                    user_currency = "USD"
                    user_units = "imperial"
                    if generation.user_id:
                        owner = await session.get(User, generation.user_id)
                        if owner:
                            user_currency = (owner.currency or "USD").upper()
                            user_units = owner.units or "imperial"

                    scan_key = f"analysis:{image_hash}:scan-v3"
                    reco_key = f"reco:{image_hash}:{effective_style}:{user_currency}:{user_units}:v1"

                    try:
                        cached_reco = await get_json_async(reco_key)
                        if isinstance(cached_reco, dict) and _is_valid_room_scan(cached_reco):
                            analysis_data = cached_reco
                        else:
                            cached_scan = await get_json_async(scan_key)
                            text_provider = await get_text_provider(session, generation.user_id)
                            res = await text_provider.analyze_room(image_bytes, "image/jpeg", effective_style)

                            # Merge cached room geometry if the new call missed dimensions/built-ins
                            if isinstance(cached_scan, dict) and isinstance(res, dict):
                                res_dims = res.get("estimated_dimensions") or {}
                                scan_dims = cached_scan.get("estimated_dimensions") or {}
                                if (res_dims.get("width_ft", 0) or 0) <= 0 and (scan_dims.get("width_ft", 0) or 0) > 0:
                                    res["estimated_dimensions"] = scan_dims
                                if not res.get("built_in_objects") and cached_scan.get("built_in_objects"):
                                    res["built_in_objects"] = cached_scan["built_in_objects"]
                                if (not res.get("room_type") or str(res.get("room_type")).lower() == "unknown") and cached_scan.get("room_type"):
                                    res["room_type"] = cached_scan["room_type"]

                            from app.services.analysis_service import compute_budget_summary
                            all_objects = (res.get("movable_objects") or []) + (res.get("built_in_objects") or [])
                            res["budget_summary"] = compute_budget_summary(all_objects)
                            res.pop("estimated_budget_range", None)

                            if _is_valid_room_scan(res):
                                if not isinstance(cached_scan, dict):
                                    room_only = {
                                        "room_type": res.get("room_type"),
                                        "estimated_dimensions": res.get("estimated_dimensions"),
                                        "built_in_objects": res.get("built_in_objects") or [],
                                        "layout_notes": res.get("layout_notes"),
                                        "space_occupancy": res.get("space_occupancy"),
                                        "open_floor_area_pct": res.get("open_floor_area_pct"),
                                    }
                                    await set_json_async(scan_key, room_only, 7200)
                                await set_json_async(reco_key, res, 7200)
                            else:
                                res["analysis_confidence"] = 0.0
                                logger.warning(
                                    f"Generation id={generation.id}: degraded scan from model={getattr(text_provider, 'model', 'unknown')} — not caching"
                                )
                            analysis_data = res

                        generation.analysis_json = json.dumps(analysis_data)
                        generation.scan_json = json.dumps(analysis_data)
                        generation.room_type_detected = analysis_data.get("room_type") or generation.room_type_detected
                        await session.commit()
                    except Exception as scan_err:
                        logger.warning(f"Generation id={generation.id}: scan failed non-fatally: {scan_err}")

                # 4. Build budgeted v2 prompt (PR-02)
                built = build_design_prompt(
                    provider=current_img_prov,
                    opts=opts,
                    style_id=effective_style,
                    scan=analysis_data or None,
                    take=generation.take or 1,
                )
                generation.prompt_text = built.text
                generation.prompt_version = built.version
                generation.prompt_report_json = json.dumps({"applied": built.applied, "dropped": built.dropped, "words": built.words})
                await session.commit()

                logger.info(
                    f"Generation id={generation.id} starting. "
                    f"Provider={current_img_prov} platform={is_platform} words={built.words} "
                    f"applied={len(built.applied)} dropped={len(built.dropped)}"
                )
                logger.debug(f"Generation id={generation.id} prompt: '{built.text}'")

                if await _is_cancelled(session, generation.id):
                    return

                # 5. Call image generation provider
                await _set_stage(session, generation, "designing")
                t1 = time.perf_counter()
                try:
                    if is_platform:
                        async with PLATFORM_SEMAPHORE:
                            output_url, seed_used = await image_provider.generate(
                                image_bytes=image_bytes, mime_type="image/jpeg", prompt=built.text
                            )
                    else:
                        output_url, seed_used = await image_provider.generate(
                            image_bytes=image_bytes, mime_type="image/jpeg", prompt=built.text
                        )
                except Exception as e:
                    raise map_provider_error(
                        e, current_img_prov, getattr(image_provider, "model", ""), "image"
                    )

                # External provider call cannot be aborted mid-flight; if cancelled meanwhile, discard without counting cap
                if await _is_cancelled(session, generation.id):
                    logger.info(f"Generation id={generation.id} was cancelled mid-flight; discarding output.")
                    return

                t2 = time.perf_counter()

                # 6. Download result bytes (keep in memory to protect paid result)
                raw_result_bytes = await StorageService.download_bytes(output_url)
                
                # 7. Save result + WebP derivatives with retry protection
                await _set_stage(session, generation, "saving")
                try:
                    saved_files = await StorageService.save_result_with_derivatives(
                        raw_result_bytes, prefix="generated", target_width=orig_w, target_height=orig_h
                    )
                    await repo.add_variations(generation.id, [{**saved_files, "seed": seed_used}])
                    
                    # Only count platform cap AFTER successful save
                    if is_platform and generation.user_id:
                        record_platform_success(generation.user_id)

                    # Sync Mapped Elements / Palette / Budget with the actual generated image (non-fatal)
                    if raw_result_bytes:
                        try:
                            import asyncio
                            import io as _io
                            from PIL import Image as _PILImage
                            with _PILImage.open(_io.BytesIO(raw_result_bytes)) as after_pil:
                                after_bytes = resize_for_upload(after_pil)
                            text_prov = await get_text_provider(session, generation.user_id)
                            after_res = await asyncio.wait_for(
                                text_prov.analyze_room(after_bytes, "image/jpeg", effective_style),
                                timeout=18.0,
                            )
                            if _is_valid_room_scan(after_res):
                                from app.services.analysis_service import compute_budget_summary
                                merged = dict(analysis_data or {})
                                # Keep original room geometry/type if already known
                                if merged.get("estimated_dimensions", {}).get("width_ft", 0) > 0:
                                    after_res["estimated_dimensions"] = merged["estimated_dimensions"]
                                if merged.get("room_type") and str(merged.get("room_type")).lower() != "unknown":
                                    after_res["room_type"] = merged["room_type"]
                                if merged.get("built_in_objects") and not after_res.get("built_in_objects"):
                                    after_res["built_in_objects"] = merged["built_in_objects"]
                                all_objs = (after_res.get("movable_objects") or []) + (after_res.get("built_in_objects") or [])
                                after_res["budget_summary"] = compute_budget_summary(all_objs)
                                after_res.pop("estimated_budget_range", None)
                                generation.analysis_json = json.dumps(after_res)
                                await session.commit()
                        except Exception as sync_err:
                            logger.debug(f"Generation id={generation.id}: post-gen analysis sync skipped: {sync_err}")
                    
                except InferenceServiceError as storage_err:
                    # Storage unavailable after retries - we have the image but can't save it
                    logger.error(
                        f"Generation id={generation.id} completed but storage save failed after retries: {storage_err}",
                        exc_info=True
                    )
                    generation.status = "failed"
                    generation.error_code = "STORAGE_UNAVAILABLE"
                    generation.error_message = "We made your design but couldn't save it. Please try again."
                    generation.error = generation.error_message
                    await session.commit()
                    # Don't count platform cap - user didn't get a usable result
                    return

                # 8. Finalize
                elapsed = round(time.perf_counter() - t0, 2)
                generation.processing_time_sec = elapsed
                generation.provider = current_img_prov
                generation.provider_version = getattr(image_provider, "provider_version", "v2")
                generation.model_used = getattr(image_provider, "model", "unknown")
                generation.model_version = "latest"
                await _set_stage(session, generation, "done")
                await repo.update_status(generation.id, "completed")
                logger.info(
                    f"Generation id={generation.id} completed user={generation.user_id} "
                    f"model={generation.model_used} elapsed={elapsed}s gen_s={t2-t1:.1f}s"
                )

            except Exception as e:
                # Classify error properly - don't map everything to provider errors
                if isinstance(e, ProviderAppError):
                    mapped = e
                elif isinstance(e, InferenceServiceError):
                    # Storage errors already wrapped
                    mapped = classify_internal_error(e, generation.stage or "unknown")
                else:
                    # Internal error (storage, DB, PIL, etc)
                    mapped = classify_internal_error(e, generation.stage or "unknown")
                
                logger.error(
                    f"Generation id={generation_id} failed [{mapped.code}] stage={generation.stage or 'unknown'} "
                    f"cause={type(e).__name__}: {mapped.detail}",
                    exc_info=not isinstance(e, (ProviderAppError, InferenceServiceError))
                )
                try:
                    generation.status = "failed"
                    generation.error_code = mapped.code
                    generation.error_message = mapped.user_message
                    generation.error_detail = mapped.detail
                    generation.error = mapped.user_message
                    await session.commit()
                except Exception as commit_err:
                    logger.error(f"Failed to commit error state for generation {generation_id}: {commit_err}")
                    try:
                        await session.rollback()
                    except Exception:
                        pass
            finally:
                # Safe cache invalidation - never raise
                try:
                    await bump_history_version(generation.user_id)
                except Exception as cache_err:
                    logger.warning(f"Cache invalidation failed for user {generation.user_id}: {cache_err}")
