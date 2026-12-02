"""
refinement_service.py — Orchestrates v2 image refinement with real stages, error mapping,
cancellation checks, and cache invalidation.
"""
from datetime import datetime, timezone
import json
import logging
import time

from sqlalchemy.ext.asyncio import async_sessionmaker

from app.ai.prompts.builder import build_refine_prompt
from app.ai.prompts.options import DesignOptions, from_legacy_customization
from app.ai.providers.provider_registry import get_image_provider
from app.cache import invalidate_history_cache
from app.database.models import Generation
from app.database.session import engine
from app.repositories.generation_repository import GenerationRepository
from app.services.storage_service import StorageService
from app.services.usage_service import PLATFORM_SEMAPHORE, record_platform_success
from app.utils.error_mapper import ProviderAppError, map_provider_error
from app.utils.exceptions import InferenceServiceError
from app.utils.image_utils import resize_for_upload

logger = logging.getLogger(__name__)

_REMOVAL_KEYWORDS = ("remove", "delete", "clear out", "get rid of", "take out", "take away", "eliminate")


class RefinementService:
    def __init__(self, repository: GenerationRepository):
        self.repository = repository

    async def prepare_refinement(
        self,
        parent_generation_id: int,
        instruction: str | None,
        customization=None,
        user_id: int = None,
    ) -> Generation:
        parent_gen = await self.repository.get_by_id(parent_generation_id)
        if not parent_gen:
            raise InferenceServiceError(f"Parent generation id={parent_generation_id} not found", 404)

        if parent_gen.status != "completed":
            raise InferenceServiceError(
                f"Cannot refine generation in '{parent_gen.status}' state — must be 'completed'", 400
            )

        variation = (
            parent_gen.selected_variation
            if parent_gen.selected_variation_id
            else (parent_gen.variations[0] if parent_gen.variations else None)
        )
        if not variation:
            raise InferenceServiceError(f"Generation id={parent_generation_id} has no images to refine", 500)

        clean_opts = from_legacy_customization(customization, parent_gen.style)
        root_id = parent_gen.root_id or parent_gen.id

        new_gen = await self.repository.create_generation({
            "original_image_path": parent_gen.original_image_path,
            "original_width": parent_gen.original_width,
            "original_height": parent_gen.original_height,
            "image_hash": parent_gen.image_hash,
            "style": parent_gen.style,
            "redesign_prompt": instruction or parent_gen.redesign_prompt,
            "change_summary": (instruction or "Design tweak")[:120],
            "options_json": clean_opts.model_dump_json(),
            "prompt_version": "refine-v2",
            "analysis_json": parent_gen.analysis_json,
            "scan_json": parent_gen.scan_json,
            "parent_generation_id": parent_generation_id,
            "root_id": root_id,
            "provider": "unknown",
            "provider_version": "v2",
            "model_used": "unknown",
            "model_version": "latest",
            "status": "pending",
            "stage": "queued",
            "stage_started_at": datetime.now(timezone.utc),
            "processing_time_sec": 0.0,
            "room_type_detected": parent_gen.room_type_detected,
            "room_confidence": parent_gen.room_confidence,
            "user_id": user_id if user_id is not None else parent_gen.user_id,
        })
        return new_gen

    async def run_refinement_task(
        self,
        generation_id: int,
        instruction: str | None,
        customization=None,
    ):
        t0 = time.perf_counter()
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        async with session_factory() as session:
            repo = GenerationRepository(session)
            generation = await session.get(Generation, generation_id)
            if not generation:
                return

            try:
                if generation.status == "cancelled":
                    return

                generation.stage = "uploading"
                generation.stage_started_at = datetime.now(timezone.utc)
                await session.commit()

                provider, is_platform = await get_image_provider(session, generation.user_id)
                prov_name = provider.__class__.__name__.replace("Provider", "").lower()

                # Resolve base image from parent's selected/latest variation
                parent = await session.get(Generation, generation.parent_generation_id)
                if not parent:
                    raise InferenceServiceError(f"Parent generation not found for id={generation.parent_generation_id}", 404)
                # Eagerly load variations if not loaded
                from sqlalchemy.orm import selectinload
                from sqlalchemy import select as sa_select
                from app.database.models import Variation as VariationModel
                parent_variations_stmt = sa_select(VariationModel).where(VariationModel.generation_id == parent.id)
                parent_variations = list((await session.execute(parent_variations_stmt)).scalars().all())
                if parent.selected_variation_id:
                    base_variation = next((v for v in parent_variations if v.id == parent.selected_variation_id), None)
                else:
                    base_variation = max(parent_variations, key=lambda v: v.id) if parent_variations else None
                if not base_variation:
                    raise InferenceServiceError(f"Parent generation id={parent.id} has no completed variations to refine", 500)
                parent_image_path = base_variation.image_path

                image = await StorageService.download_image_as_pil(parent_image_path)
                image_bytes = resize_for_upload(image)
                orig_w, orig_h = image.size

                opts = None
                if generation.options_json:
                    try:
                        opts = DesignOptions(**json.loads(generation.options_json)).validate_and_clean()
                    except Exception:
                        opts = from_legacy_customization(customization, generation.style)

                is_removal = bool(instruction and any(kw in instruction.lower() for kw in _REMOVAL_KEYWORDS))
                budget_tier = getattr(customization, "budget_tier", None) if customization else None
                from app.services.analysis_service import extract_existing_item_names
                existing_items = extract_existing_item_names(parent.analysis_json)
                built = build_refine_prompt(
                    prov_name,
                    instruction,
                    opts=opts,
                    is_removal=is_removal,
                    budget_tier=budget_tier,
                    existing_items=existing_items,
                    refine_mode=getattr(opts, "refine_mode", None) if opts else None,
                )
                generation.prompt_text = built.text
                generation.prompt_version = built.version
                generation.prompt_report_json = json.dumps({"applied": built.applied, "dropped": built.dropped, "words": built.words})
                generation.stage = "designing"
                generation.stage_started_at = datetime.now(timezone.utc)
                await session.commit()

                try:
                    if is_platform:
                        async with PLATFORM_SEMAPHORE:
                            output_url, seed_used = await provider.refine(
                                image_bytes=image_bytes, mime_type="image/jpeg", instruction=built.text
                            )
                    else:
                        output_url, seed_used = await provider.refine(
                            image_bytes=image_bytes, mime_type="image/jpeg", instruction=built.text
                        )
                except Exception as e:
                    raise map_provider_error(e, prov_name, getattr(provider, "model", ""), "image")

                session.expire_all()
                fresh = await session.get(Generation, generation_id)
                if fresh and fresh.status == "cancelled":
                    return

                generation.stage = "saving"
                generation.stage_started_at = datetime.now(timezone.utc)
                await session.commit()

                raw_result_bytes = await StorageService.download_bytes(output_url)
                saved_files = await StorageService.save_result_with_derivatives(
                    raw_result_bytes, prefix="generated", target_width=orig_w, target_height=orig_h
                )
                await repo.add_variations(generation.id, [{**saved_files, "seed": seed_used}])

                # Only record platform cap after image is saved successfully
                if is_platform and generation.user_id:
                    record_platform_success(generation.user_id)

                # Sync Mapped Elements / Palette / Budget / Rationale with the refined image (non-fatal)
                if raw_result_bytes:
                    from app.services.analysis_service import sync_analysis_with_generated_image
                    synced_json = await sync_analysis_with_generated_image(
                        session, generation.user_id, raw_result_bytes, generation.analysis_json
                    )
                    if synced_json:
                        generation.analysis_json = synced_json

                elapsed = round(time.perf_counter() - t0, 2)
                generation.processing_time_sec = elapsed
                generation.provider = prov_name
                generation.model_used = getattr(provider, "model", "unknown")
                generation.stage = "done"
                generation.stage_started_at = datetime.now(timezone.utc)
                generation.status = "completed"
                await session.commit()
                await session.refresh(generation)
                logger.info(f"Refinement id={generation.id} done ({elapsed}s)")

            except Exception as e:
                if isinstance(e, ProviderAppError):
                    mapped = e
                else:
                    logger.error(f"Refinement id={generation_id} non-provider error", exc_info=True)
                    mapped = map_provider_error(e, "gemini", "", "image")
                logger.error(f"Refinement id={generation_id} failed [{mapped.code}]: {mapped.detail}")
                generation.status = "failed"
                generation.error_code = mapped.code
                generation.error_message = mapped.user_message
                generation.error_detail = mapped.detail
                generation.error = mapped.user_message
                await session.commit()
            finally:
                try:
                    invalidate_history_cache(generation.user_id)
                except Exception:
                    pass
