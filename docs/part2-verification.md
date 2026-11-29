# Part 2 Verification Log (`docs/part2-verification.md`)

Generated during Phase 0 preflight before implementing Phases 1–3 of Part 2.

## Verified Items

1. **Lazy Supabase Client (`BE-13`):**
   - Verified `backend/app/services/storage_service.py` line 15 previously executed `create_client(settings.SUPABASE_URL, settings.SUPABASE_SERVICE_ROLE_KEY)` at module import time, causing startup failure if env vars were empty.
2. **Health Endpoint (`OP-01` / `BE-11`):**
   - Verified `backend/app/routers/health.py` previously called `verify_provider_keys()` on every `/api/health` request, triggering outbound Gemini & Replicate API calls on every 30s frontend poll and 10m self-ping.
   - Verified `frontend/src/api/queries.ts` (`useHealth`) and `frontend/src/App.tsx` (`/health` warmup ping).
3. **Rate Limiter (`BE-12`):**
   - Verified `backend/app/middleware/rate_limit.py` previously hashed `Authorization` header (which rotates hourly with Firebase tokens) instead of keying on `current_user.id` or real `request.client.host`.
4. **Startup Model Validation (`BE-02`):**
   - Verified `backend/app/main.py` lines 55–62 previously raised `ValueError` at startup if a default model was missing from `models_registry.py`.
5. **Prompt Trimming (`BE-04`):**
   - Verified `backend/app/ai/prompt_builder.py` line 182 (`estimate_tokens(final) > 480`) trims `custom_clause` when prompts exceed 480 tokens.
6. **Database & Alembic (`OP-05` / `API-01`):**
   - Verified `alembic` was not listed in `backend/requirements.txt`.
   - Verified `backend/app/database/session.py` lacked `statement_cache_size: 0` for transaction poolers (port 6543 / `pooler`).
   - Verified `backend/app/main.py` ran `Base.metadata.create_all` unconditionally on startup.
7. **Image Pipeline (`IM-01`, `IM-02`, `IM-03`, `BE-03`):**
   - Verified `backend/app/utils/image_utils.py` (`resize_for_upload`) and `storage_service.py` (`save_upload`) did not call `ImageOps.exif_transpose()`, causing portrait/rotated phone photos to lose orientation.
   - Verified `frontend/src/api/client.ts` (`resolveImageUrl`) previously appended `?width=` to Supabase URLs (fixed in Part 1).
8. **Product Decision (Gemini Plan A/B/C):**
   - Plan A (Platform billed Gemini key with daily caps) selected as primary path once Phase 7 is implemented, with BYOK preserved as first-class option.
