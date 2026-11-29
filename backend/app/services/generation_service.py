"""
generation_service.py — Orchestrates Replicate generation from an analysis.
"""
import time
import json
import logging
from sqlalchemy.ext.asyncio import async_sessionmaker
from app.database.models import Generation
from app.database.session import engine
from app.ai.providers.provider_registry import get_image_provider
from app.ai.prompt_builder import build_generation_prompt
from app.repositories.generation_repository import GenerationRepository
from app.services.storage_service import StorageService
from app.utils.exceptions import InferenceServiceError
from app.utils.image_utils import resize_for_upload

logger = logging.getLogger(__name__)

class GenerationService:
    def __init__(self, repository: GenerationRepository):
        self.repository = repository

    async def prepare_generation(
        self,
        analysis_id: int,
        force_new: bool = False,
        customization=None,
        user_id: int = None,
        instruction: str = None
    ) -> Generation:
        generation = await self.repository.get_by_id(analysis_id)
        if not generation:
            raise InferenceServiceError(f"Analysis id={analysis_id} not found", 404)

        if generation.status == "completed" and generation.variations and not force_new:
            logger.info(f"Generation id={analysis_id} already completed — returning cached result")
            return generation

        effective_style = generation.style
        if customization and getattr(customization, 'style_override', None):
            effective_style = customization.style_override

        if generation.status == "completed" and force_new:
            # Prevent duplicate requests: check if a pending child already exists
            children = await self.repository.get_children(generation.id)
            pending_child = next((c for c in children if c.status in ("pending", "analyzed")), None)
            if pending_child:
                logger.info(f"Generation id={analysis_id} already has a pending child ({pending_child.id}) — returning it to prevent duplicates")
                return pending_child

            new_generation = await self.repository.create_generation({
                "original_image_path": generation.original_image_path,
                "style": effective_style,
                "redesign_prompt": generation.redesign_prompt,
                "prompt_version": generation.prompt_version,
                "analysis_json": generation.analysis_json,
                "provider": generation.provider,
                "provider_version": generation.provider_version,
                "model_used": generation.model_used,
                "model_version": generation.model_version,
                "status": "pending",
                "processing_time_sec": 0.0,
                "user_id": user_id if user_id is not None else generation.user_id,
                "parent_generation_id": generation.id if generation.parent_generation_id is None else generation.parent_generation_id,
            })
            return new_generation

        if effective_style != generation.style:
            generation.style = effective_style
            await self.repository.db.commit()
            
        updated_gen = await self.repository.update_status(generation.id, "pending")
        return updated_gen

    async def run_generation_task(self, generation_id: int, customization=None, is_regenerate=False, instruction=None):
        """Runs the Replicate task in the background and updates the DB."""
        t0 = time.perf_counter()
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        async with session_factory() as session:
            repo = GenerationRepository(session)
            generation = await session.get(Generation, generation_id)
            if not generation:
                logger.error(f"Generation {generation_id} not found in background task.")
                return

            try:
                # 0. Early Provider Check (Fail fast before consuming text tokens)
                image_provider = await get_image_provider(session, generation.user_id)
                current_img_prov = getattr(image_provider, '__class__', type(image_provider)).__name__.replace('Provider', '').lower()

                # 1. Prepare image
                image = await StorageService.download_image_as_pil(generation.original_image_path)
                image_bytes = resize_for_upload(image)
                t1 = time.perf_counter()
                logger.info(f"Generation id={generation.id}: image prep took {t1-t0:.1f}s")

                effective_style = customization.style_override if (customization and getattr(customization, 'style_override', None)) else generation.style

                # 2. Deferred Text Analysis
                analysis_data = {}
                if generation.analysis_json:
                    try:
                        analysis_data = json.loads(generation.analysis_json)
                    except Exception:
                        pass
                
                if not analysis_data:
                    logger.info(f"Generation id={generation.id}: executing deferred text analysis...")
                    from app.ai.providers.provider_registry import get_text_provider
                    from app.services.analysis_service import compute_budget_summary
                    from app.cache.redis_cache import cached_json_async
                    
                    async def fetch_analysis():
                        text_provider = await get_text_provider(session, generation.user_id)
                        
                        provider_name = getattr(text_provider, '__class__', type(text_provider)).__name__
                        model_name = getattr(text_provider, 'model_name', getattr(text_provider, 'model', 'unknown'))
                        logger.info(
                            "Using provider=%s model=%s for deferred analysis",
                            provider_name,
                            model_name,
                        )
                        
                        res = await text_provider.analyze_room(image_bytes, "image/jpeg", effective_style)
                        all_objects = res.get("movable_objects", []) + res.get("built_in_objects", [])
                        res["budget_summary"] = compute_budget_summary(all_objects)
                        res.pop("estimated_budget_range", None)
                        return res
                    
                    # We can use the image hash if it exists, otherwise generate one
                    image_hash = generation.image_hash
                    if not image_hash:
                        import hashlib
                        h = hashlib.sha256()
                        h.update(image_bytes)
                        image_hash = h.hexdigest()
                        
                    cache_key = f"analysis:{image_hash}:{effective_style}"
                    analysis_data = await cached_json_async(cache_key, 7200, fetch_analysis)
                    
                    # Update DB with generated analysis
                    generation.analysis_json = json.dumps(analysis_data)
                    generation.redesign_prompt = analysis_data.get("redesign_prompt", "")
                    generation.image_hash = image_hash
                    await session.commit()

                # 3. Build prompt
                final_prompt = build_generation_prompt(
                    generation.redesign_prompt, 
                    analysis_data, 
                    customization, 
                    is_regenerate, 
                    effective_style,
                    instruction
                )

                # 4. Call Image Generation Provider
                logger.info(
                    f"Generation id={generation.id} starting. "
                    f"Image: '{generation.original_image_path}' ({len(image_bytes)} bytes). "
                    f"Prompt length: {len(final_prompt)} chars."
                )
                logger.debug(f"Generation id={generation.id} prompt: '{final_prompt}'")
                logger.info(f"Background task: calling {current_img_prov} for Generation id={generation.id}…")
                
                try:
                    output_url, seed_used = await image_provider.generate(
                        image_bytes=image_bytes,
                        mime_type="image/jpeg",
                        prompt=final_prompt,
                    )
                except Exception as e:
                    elapsed = time.perf_counter() - t1
                    logger.error(f"Generation id={generation.id} failed after {elapsed:.1f} seconds: {e}")
                    status_code = getattr(e, 'status_code', getattr(e, 'status', 500))
                    error_type = type(e).__name__
                    model_used = getattr(image_provider, 'model', getattr(image_provider, 'model_name', "unknown"))
                    error_msg = f"Provider: {current_img_prov} | Model: {model_used} | Status: {status_code} | Elapsed: {elapsed:.1f}s | Error: {error_type} - {str(e)}"
                    raise Exception(error_msg)
                t2 = time.perf_counter()
                logger.info(f"Generation id={generation.id}: replicate call took {t2-t1:.1f}s")

                # 4. Download, normalize & save result with derivatives
                orig_w, orig_h = image.size
                raw_result_bytes = await StorageService.download_bytes(output_url)
                saved_files = await StorageService.save_result_with_derivatives(
                    raw_result_bytes,
                    prefix="generated",
                    target_width=orig_w,
                    target_height=orig_h,
                )
                t3 = time.perf_counter()
                logger.info(f"Generation id={generation.id}: result normalize+upload took {t3-t2:.1f}s")

                # 5. Persist variation
                await repo.add_variations(generation.id, [{**saved_files, "seed": seed_used}])

                # 6. Back-fill room_type_detected from analysis_json if not already set
                if not generation.room_type_detected and generation.analysis_json:
                    try:
                        analysis_data = json.loads(generation.analysis_json)
                        generation.room_type_detected = analysis_data.get("room_type") or "Room"
                    except Exception:
                        generation.room_type_detected = "Room"

                # 7. Commit processing time + mark complete
                elapsed = round(time.perf_counter() - t0, 2)
                generation.processing_time_sec = elapsed
                generation.provider = image_provider.__class__.__name__.replace('Provider', '').lower()
                generation.provider_version = getattr(image_provider, 'provider_version', "v1")
                generation.model_used = getattr(image_provider, 'model', "unknown")
                generation.model_version = "latest"
                
                # Critical: commit the Variation row first
                await session.commit()
                await session.refresh(generation)
                
                # Then update status to completed and commit again
                await repo.update_status(generation.id, "completed")
                
                # Only after both commits are done, log completion (SSE polls will see the completed status)
                logger.info(f"Background task: Generation id={generation.id} done ({elapsed}s)")

            except Exception as e:
                logger.error(f"Background task: Generation id={generation.id} failed: {e}", exc_info=True)
                await repo.set_error(generation.id, str(e))
