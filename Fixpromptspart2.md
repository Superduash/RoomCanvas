# RoomCanvas — Fix Prompts, Part 2 (`Fixpromptspart2.md`)

**For:** Antigravity (Gemini Flash) coding agent.
**Source of truth:** `polishes-part-2.md` only. Item IDs (BE, PV, JB, CU, PR, IM, API, FT, OP, TS) point to that file.
**Scope:** Part 2 is backend, AI providers, data, prompts, images, jobs, deploy. The screens and words are in Part 1 and are **not** part of this file. Where Part 2 names a frontend change (error messages, `resolveImageUrl`, `useHealth`, polling, `/s/:token`, usage display, key status), it is included here. Keep every new API field **additive** so Part 1 screens can use it later.
**Tags:** **[P0]** demo-critical, **[P1]** big effect, **[P2]** polish, **[P3]** later. **(verify)** = inspect or test first; never assume.

---

## 0. Rules for every phase

1. Work on a git branch per phase (`part2-phase-N`). Commit when the phase passes.
2. **Inspect before editing.** Read the real files, grep usages, then change. Don't guess names; the paths below come from the current repo (`backend/app/...`, `frontend/src/...`). If a path is different, find the real one.
3. **Keep what works:** Firebase auth, Supabase storage and existing images, existing database rows, BYOK keys, current routes. Don't rename existing API fields. Add fields, don't remove.
4. **Schema changes only through Alembic** (Phase 2). No manual SQL on production.
5. **No new dependencies** except `alembic` (required) and ones a phase names. No rewrites of working code.
6. **Never** put the platform Gemini key, Supabase service-role key or Fernet key in the frontend or the repo. Never log keys or prompts at INFO.
7. Build and check after **every** phase:
   - Backend: `cd backend && pip install -r requirements.txt && python -c "import app.main" && pytest -q` (once tests exist, Phase 5) and start `uvicorn app.main:app` for a smoke run.
   - Frontend: `cd frontend && npm ci && npm run build` (the build runs `tsc`; type errors fail it).
   - One manual click path (stated in each phase).
8. If something is marked **(verify)**, write what you found in `docs/part2-verification.md` (Phase 0) and use that, not the plan's text.
9. Within a phase do P0 items first, then P1, P2, P3.
10. Keep prompts, comments and user messages in simple English.

---

## Phase 0 — Preflight and verification (no feature code)

**Objective:** a safe baseline and a record of every fact the plan says to verify.

**Do:**
1. Create a branch, copy the DB (or note that SQLite/Postgres is backed up), confirm `backend` and `frontend` build today. Save the baseline results.
2. Create `docs/part2-verification.md`. For each item below write: what you checked, how, the real result.
   - **(verify) Gemini model IDs.** At startup-style script call `client.models.list()` with the dev key and record which of these exist: `gemini-3.1-flash-lite`, `gemini-3.5-flash`, `gemini-2.5-flash-lite`, `gemini-3.1-flash-image`, `gemini-2.5-flash-image`, `gemini-nano-banana-2.1`. Also check `gemini-3.1-pro` vs `gemini-3.1-pro-preview`, and `gemini-3-pro-image-preview` vs `gemini-3-pro-image` (BE-02).
   - **(verify)** `gemini-2.5-flash` retirement (~1 Dec 2026) on `ai.google.dev/gemini-api/docs/deprecations`; `gemini-2.0-flash` already shut down.
   - **(verify)** Which Gemini models are free vs paid (pricing page). Treat any price as a **note**, not a fact. Do not hard-code prices as exact. The plan's numbers ($0.067, $0.039, ~$0.034, $5 minimum prepaid) must be re-checked.
   - **(verify)** The free-key image response: with a **free** key, call an image model once. Save the real error body as a test fixture (`backend/tests/fixtures/gemini_free_key_image_error.json`). This defines `IMAGE_NEEDS_BILLING` (PV-05).
   - **(verify)** google-genai SDK version in `requirements.txt` and the real field names: `response_modalities` (`["IMAGE"]` vs `["TEXT","IMAGE"]` per model), `image_config.aspect_ratio`, `image_config.image_size` (which models support it), `thinking_budget` (2.5) vs `thinking_level` (3.x), `response.parsed`, `prompt_feedback.block_reason`.
   - **(verify)** Replicate: input field names for each model in the registry (`flux-kontext-pro` takes `input_image` and `aspect_ratio: match_input_image`; check `google/imagen-4`, `flux-1.1-pro`, and Flux 2 before listing any).
   - **(verify BE-04)** Search logs/code for the warning "near Kontext's 512 limit" and confirm `build_full_prompt` trims the customization clause. Record a sample trimmed prompt.
   - **(verify)** `README.md` claims an SSE endpoint; check if the app uses it (JB-05).
   - **(verify)** The `.env.example` key mismatch: `UPSTASH_REDIS_REST_URL/TOKEN` vs `UPSTASH_REDIS_URL/TOKEN` read in `config.py` (OP-02).
   - **(verify)** The delete-all route (`history`/`me`) removes **storage files**, not just rows (API-07).
   - **(verify)** Where `useHealth` and `resolveImageUrl` live in `frontend/src` (grep).
   - **(verify, later)** Supabase host (direct vs pooler, IPv4/IPv6) and Render free-tier sleep behaviour in current docs (OP-01, OP-05).
3. Gemini plan A/B/C (Section 0 of the plan) is a product decision: record it in the doc, do not code it yet. Plan A = billed platform key with caps. Plan B = showcase mode (no spend). Plan C = recorded video.

**Acceptance:** baseline builds pass; `docs/part2-verification.md` has an answer for every **(verify)** above; no source files changed.

---

## Phase 1 — Safety, honesty and cheap fixes

**Objective:** remove crashes, leaks and wasted calls before bigger changes.

**Files:** `backend/app/services/storage_service.py`, `logging_config.py`, `main.py`, `config.py`, `routers/health.py`, `middleware/rate_limit.py`, `render.yaml`, `frontend/src/**/useHealth*`.

**Do:**
1. **BE-13 [P1] Lazy Supabase client.** Remove `create_client(...)` at import time in `storage_service.py`. Create it on first use (cached). If env vars are empty, raise a clear `AppError` ("Storage is not configured") at the first call, not at import. App must start with empty storage env vars.
2. **BE-15 [P2] + OP-08 [P1] Logging.** Prompts and user notes only at DEBUG. At INFO log only the `PromptReport` summary (counts, applied, dropped) once it exists (until then: prompt length only). Add a log formatter/filter that redacts `Authorization`, `x-goog-api-key`, `AIza[0-9A-Za-z_-]{20,}`, `r8_[0-9A-Za-z]+`.
3. **OP-01 [P0] Cheap health.** `GET /api/health` runs only `SELECT 1` and returns `{ ok, version }` in under 100 ms. **No** provider calls (fixes BE-11). Add `GET /api/health/providers` that runs the provider checks, caches the result for 10 minutes, and requires an admin header or `DEBUG=true`. Point the self-ping (`PUBLIC_BASE_URL`) to the cheap one. In the frontend remove 30-second polling in `useHealth` or point it at `/api/health` only (and poll rarely).
4. **BE-12 [P1] Rate-limit keys.** In `middleware/rate_limit.py` key on `current_user.id` when known, otherwise on the real client IP. Stop hashing the `Authorization` header. Read the real IP from `request.client.host` (made correct by `FORWARDED_ALLOW_IPS=*`, OP-02). Keep in-memory fallback if Redis is down.
5. **BE-02 part [P0] Startup must not crash.** In `main.py` lifespan, replace `raise ValueError` for a default model missing from the registry with a logged **warning** and disable that model.
6. **API-08 [P1] Compatibility header.** Add `X-API-Version: 2` to every response. Frontend: store it from the first response; if a later response has a lower or missing version, show a one-line "Please refresh, the app was updated" toast (once).
7. **OP-08 [P1] Hardening:** fail fast at startup if BYOK is enabled and `FERNET_SECRET_KEY` is missing; set `Image.MAX_IMAGE_PIXELS` to a safe limit; CORS: exact `ALLOWED_ORIGINS` + `ALLOWED_ORIGIN_REGEX` (preview URLs) via `allow_origin_regex`, and `allow_credentials=False` (bearer tokens, no cookies). Check existing upload-size limit still works. Make sure error bodies still return `request_id`.

**Edge cases:** health must still work when Redis/Supabase are down; redaction must not break JSON logs; rate limit must work for signed-out routes.

**Acceptance:** app starts with empty `SUPABASE_*`; `/api/health` < 100 ms with no outbound calls (confirm via logs); keys never appear in logs (grep test); two users behind one proxy IP get separate limits.
**Verify:** build both; click path: open the site, sign in, load the library.

---

## Phase 2 — Database foundation (Alembic migration)

**Objective:** all new columns exist, old rows keep working. Everything later depends on this.

**Files:** `backend/requirements.txt`, `backend/alembic/` (new), `backend/alembic.ini`, `backend/app/database/models.py`, `database/session.py`, `render.yaml` (pre-deploy), `README`.

**Do:**
1. **API-01 [P0] Add Alembic.** `alembic` is not in `requirements.txt`. Add it. Create a **baseline** migration from the current models (marked as already applied on existing databases via `alembic stamp`), then **one** migration with the columns below. All new columns nullable or with defaults.
   - `generations`: `root_id` (int, index), `title` (text), `favorite` (bool, default false), `notes` (text), `change_summary` (text), `options_json` (text), `scan_json` (text), `design_json` (text), `prompt_text` (text), `prompt_report_json` (text), `stage` (text), `stage_started_at` (datetime), `error_code`, `error_message`, `error_detail` (text), `original_width`, `original_height` (int), `structure_score` (float), `take` (int, default 1), `share_token` (text, unique, nullable), `shared_at` (datetime).
   - `variations`: `thumb_path`, `medium_path` (text), `width`, `height` (int).
   - `users`: `preferences_json` (text), `currency` (text), `units` (text), `has_seen_tour` (bool, default false).
   - `user_api_keys`: `text_ok`, `image_ok` (bool), `tested_at` (datetime).
   - New table `usage_daily(user_id, day, count)` (PV-03; Redis is primary, table is optional fallback).
   - Make `generations.model_used` and `generations.redesign_prompt` **nullable** (remove the fake "deferred"/empty values requirement).
2. **Backfill `root_id`:** root rows = their own id; child rows = their root's id (walk parent links once in the migration, in batches). Idempotent.
3. **BE-16 [P2]:** make `seed` nullable; new Gemini rows store `NULL`. Don't show seed anywhere.
4. **OP-05 [P0] Engine config in `session.py`:** if the DB URL contains `pooler` or port `6543`, set `connect_args={"statement_cache_size": 0}` (asyncpg + transaction pooler). Make SSL work when the host needs it. Keep `_make_async_url` behaviour (`postgresql://` → `postgresql+asyncpg://`, strip `sslmode`). `Base.metadata.create_all` only when `settings.DEBUG`.
5. In `render.yaml` prepare a **pre-deploy command** `alembic upgrade head` (don't run migrations at app start).
6. Update SQLAlchemy models to match, with `server_default`s so inserts from old code paths still work.

**Edge cases:** run on SQLite (local) and Postgres; downgrade works for the new migration; large tables are backfilled in batches; running `upgrade head` twice is safe.

**Acceptance:** fresh DB: `alembic upgrade head` creates everything. Copy of existing DB: `stamp` baseline then `upgrade head` keeps all rows, `root_id` filled. `downgrade -1` works. App still lists old projects.
**Verify:** build + run; open an old project; create a new one.

---

## Phase 3 — Image pipeline (P0 core)

**Objective:** correct orientation, matching shape, fast thumbnails, long cache.

**Files:** `backend/app/utils/image_utils.py`, `services/storage_service.py`, `services/generation_service.py`, `schemas/generation.py`, `schemas/project.py`, `frontend/src/components/common/ResponsiveImage.tsx`, `frontend/src/api/client.ts` (`resolveImageUrl`).

**Do:**
1. **IM-01 + BE-03 [P0] Clean on arrival.** In `save_upload` and `resize_for_upload`: open → `ImageOps.exif_transpose` **first** → convert RGB → resize to max 1536 px long side (Lanczos) → save JPEG q90 progressive → store `original_width/height` → compute the image hash from the **cleaned** bytes. Add tests with sample photos having EXIF orientation 6 and 8.
2. **IM-02 [P0] Normalize every result** (one function used by all providers): decode → `exif_transpose` → if aspect ratio differs from the original by more than 1% centre-crop to the original ratio → resize to the original size (Lanczos; if smaller, upscale gently but never above original) → JPEG q90 → store `width/height`.
3. **IM-03 [P0] Derivatives.** On every save (original and results) also create `thumb` (480 px wide WebP q75, ~40 KB) and `medium` (960 px WebP q80); `full` stays the normalized JPEG. Store keys/sizes in the new columns. Return `thumb_url`, `medium_url`, `full_url`, `width`, `height` in `VariationOut` and `ProjectOut` and keep `image_path` pointing to `full`.
4. **Cache headers:** uploaded objects get `Cache-Control: public, max-age=31536000, immutable` (names contain UUIDs).
5. **Backfill script** `backend/scripts/backfill_images.py`: for existing variations create thumb/medium/width/height. Resumable, batch size configurable, skips rows already done, logs progress, never deletes originals.
6. **Frontend (B-10 part named in Part 2):** remove the `?width=` trick from `resolveImageUrl`; use `thumb_url/medium_url/full_url` with `srcset`/`sizes` in `ResponsiveImage.tsx`; fall back to `image_path` when new fields are missing (old rows).
7. **BE-01 prerequisite:** the normalizer takes **bytes**, not URLs (Phase 4 relies on this).

**Edge cases:** PNG with alpha, CMYK, huge pixel counts (bomb guard), EXIF-less files, tiny images (don't upscale beyond original), animated GIF/WebP (first frame), corrupt files → `BAD_IMAGE`.

**Acceptance:** orientation 6/8 uploads appear upright; result matches original ratio and size; thumbs < ~40 KB; old rows still display; library loads faster.
**Verify:** build; upload a sideways phone photo; compare before/after boxes.

---

## Phase 4 — Providers, models, errors (P0)

**Objective:** Gemini scan + image work end to end with honest labels and human errors. Only after Phase 0 verification results.

**Files:** `backend/app/ai/models_registry.py`, `ai/providers/gemini_provider.py`, `replicate_provider.py`, `groq_provider.py`, `provider_registry.py`, `base_provider.py`, `services/generation_service.py`, `services/key_service.py`, `utils/exceptions.py`, `config.py`, `routers/providers.py`, `render.yaml`/`.env.example`.

**Do:**
1. **PV-01 [P0] Models from config.** Add env + defaults in `config.py`: `GEMINI_SCAN_MODEL`, `GEMINI_SCAN_FALLBACKS`, `GEMINI_IMAGE_MODEL`, `GEMINI_IMAGE_FALLBACKS`, `GEMINI_IMAGE_SIZE=1K`, `GEMINI_TIMEOUT_SECONDS=90`. Use the model IDs **verified in Phase 0** (the plan's defaults only if they exist). At startup call `client.models.list()` once; log which configured IDs exist; a missing ID disables that model with a warning (never stops the app). At runtime on "model not found" move to the next fallback and remember the bad ID for 10 minutes.
2. **PV-02 + BE-02 [P0] Rewrite the registry with capabilities.** Entries: `id`, `label`, `tier` (`free|paid`, **never** "Free" on an image model), `price_note` (approximate text), `image_size` list, `max_input_images`, `edit` flag. Only list models that can **edit a given photo**. Remove Imagen 4 and Flux 1.1 Pro unless Phase 0 proves they accept the room photo. Add Flux 2 only after its input fields are verified. Fix `gemini-3.1-pro` / `gemini-3-pro-image-preview` IDs per Phase 0. Add `gemini-nano-banana-2.1` only if it is in the model list. Hide Groq behind `ENABLE_GROQ=false` (keep the code). The frontend advanced model picker reads this list (via `routers/providers.py` / `GET /api/config`): update it so it never offers an unusable model.
3. **PV-04 + BE-01 [P0] Rewrite Gemini.** Two small classes sharing one client: `GeminiTextProvider` (scan, describe) and `GeminiImageProvider` (edit). Use `client.aio.models.generate_content`. Providers return `GeneratedImage(bytes, mime)` — **not URLs**. `GenerationService` passes bytes to the normalizer (Phase 3) and storage. Replicate downloads its output URL into bytes first. Remove the `download_and_save(url)` use for `data:` URLs.
   - Image edit: send original (+ optional extra images, max per registry), set `aspect_ratio` to the **closest supported** to the original (1:1, 1:4, 1:8, 2:3, 3:2, 3:4, 4:1, 4:3, 4:5, 5:4, 8:1, 9:16, 16:9, 21:9). Set `image_size` only where the registry says. Read `mime_type` from the response (often JPEG). Check `prompt_feedback.block_reason` → `SAFETY_BLOCKED`. No image in reply → retry **once** with a simpler prompt, then `NO_IMAGE`. Confirm `response_modalities` value per model (Phase 0).
   - Scan: `response_mime_type="application/json"`, `response_schema` (Pydantic, Phase 10 finalises `ScanResult`; use the current analysis schema until then), `temperature=0.2`, minimal thinking using the SDK field verified in Phase 0. Use `response.parsed`, fall back to `json.loads(response.text)` + Pydantic validation; invalid JSON → retry once.
4. **PV-05 + BE-05 [P0] Error taxonomy.** Add `map_provider_error(exc, provider, model, kind) -> AppError(code, user_message, can_retry, detail)` used by **all** providers. Codes: `KEY_INVALID`, `IMAGE_NEEDS_BILLING`, `RATE_LIMIT`, `NO_CREDIT`, `MODEL_UNAVAILABLE`, `PROVIDER_DOWN`, `TIMEOUT`, `SAFETY_BLOCKED`, `NO_IMAGE`, `BAD_IMAGE`, `APP_LIMIT`, `UNKNOWN`. Mapping rules exactly as the plan's table (e.g. image model + 429/403 with quota 0 or "billing" → `IMAGE_NEEDS_BILLING`, verified with the Phase 0 fixture; Replicate 402 → `NO_CREDIT`; 404/"model not found" → `MODEL_UNAVAILABLE` and try the fallback first). Save `error_code`, `error_message` (human), `error_detail` (raw, internal) on the generation. **Never** build the old "Provider | Model | Status | Error" string. API returns only code + message (+ `request_id`). Use the three exact messages for `IMAGE_NEEDS_BILLING`, `MODEL_UNAVAILABLE`, `NO_IMAGE` from the plan; write short plain messages for the rest.
5. **PV-07 [P1] Retry and backoff.** Retry only 429/5xx/timeouts, max 2 retries. On 429 wait the returned `retryDelay` (cap 20 s). If the quota is 0 do not retry. A shared `asyncio.Semaphore(2)` per process for platform-key calls. Total budget 120 s per design, then `TIMEOUT`.
6. **BE-16 [P2]:** Gemini rows save `seed=NULL`; remove any seed display in API/UI.
7. **Frontend:** `utils/errors.ts` maps `error_code` to the human message; show `IMAGE_NEEDS_BILLING` with two buttons (open Google AI Studio, use demo/sample designs). Keep `Copy details` using `request_id`.
8. Update `.env.example`/`render.yaml` with the new variables.

**Edge cases:** fallback loops must not recurse forever; two concurrent requests hitting a bad model; user-key vs platform key must both go through the same mapper; safety block must not retry.

**Acceptance:** with a billed key, a design saves (bytes path works). With a free key, image step returns `IMAGE_NEEDS_BILLING` (not a raw error). A wrong model ID logs a warning and falls back. Registry labels are accurate; no `free` tag on any image model.
**Verify:** build; run one design with each key type; check the stored `error_code`.

---

## Phase 5 — Styles, options, prompt system v2 (P0)

**Objective:** the user's choices are always applied, prompts are short and realistic, and you can inspect them without calling an API.

**Files:** `backend/app/ai/prompt_builder.py` (replace with `ai/prompts/builder.py`), `ai/prompts/style_hints.py` → style packs, `ai/prompts/schemas.py`, `schemas/generation.py`, `routers/generate.py`, `routers/refine.py`, `routers/styles.py`, `services/generation_service.py`, `services/refinement_service.py`, `backend/scripts/prompt_lab.py`, `backend/tests/`.

**Do (P0 first):**
1. **PR-05 Style packs.** Replace `STYLE_TEMPLATES` / `ADDITIONAL_STYLES` with one `STYLES` shape (`name`, `tagline`, `feel`, `best_for`, `palette` [name+hex], `materials`, `cost_feel`, `rooms` incl. `_default`). Convert the 10 current styles first; drop budget tags; every item is photographable, everyday words, 3–5 per room; every style has `rooms._default`. Kitchen: only decor, stools, lighting, plants. `GET /api/styles` returns `id, name, tagline, best_for, palette, cost_feel, examples` (examples from the static manifest; return `[]` if the manifest isn't there yet). New Part-1 styles can be added later in the same shape.
2. **CU-01 + CU-02 Options model.** Add `DesignOptions` (v=2) exactly as the plan's fields and limits (`change_level`, `style_id`, `accent_style_id`, `style_text` ≤ 80, `moods` ≤ 3, `colors` ≤ 3, `wall_color`, `lighting`, `must_have` ≤ 6 × 30 chars, `avoid` ≤ 6, `keep_items`, `remove_items`, `household`, room size 3–60 ft, `notes` ≤ 300, `currency`, `inspiration_image_id`). Keep old `CustomizationOptions` accepted and mapped (`must_have_furniture`→`must_have`, `color_preference`→`colors[0]`, `budget_tier`→`cost_feel` hint, `lighting_preference`→`lighting`, `avoid`→`avoid`, `style_override`→`style_id`). Clean text: trim, collapse spaces, strip control characters and instruction-like lines ("ignore the above", "you are now"). Over-limit → **422 with a clear message** (never silently cut). De-duplicate lists case-insensitively. Conflicts (same item in `must_have` and `avoid`, or `keep_items` and `remove_items`) → 422 `OPTION_CONFLICT` with the item name. Save `options_json` on every generation.
3. **CU-05 Change level.** Replace the "always remove every movable object" rule (`removal_hints` in `build_generation_prompt`). `light` keeps furniture in place; `balanced` keeps main pieces, allows moving/swapping a few and removes clutter; `full` replaces furniture and layout. Remove only `remove_items` (+ clutter at balanced/full). Never remove `keep_items`.
4. **PR-02 + PR-03 + BE-04 Builder with budget and report.** `build_design_prompt(provider, opts, style, scan | None) -> BuiltPrompt(text, applied, dropped, words, version)`. Section order: task line, what stays the same, change level, **user requirements**, style pack, realism line. Budgets: Gemini image ≤ 320 words, Replicate Kontext ≤ 120. When over budget shorten in this order: style items (3→2→1), realism line, mood phrases. **Never drop the user-requirements section.** If it still doesn't fit, return `dropped`. Use the plan's copy-ready Gemini template and `change_level_text`; user text goes **inside quotes**, marked as the person's preference. Work with `scan = None` (scan comes in Phase 10). Set `aspect_ratio` per Phase 4. Save `prompt_text`, `prompt_version`, `prompt_report_json`; API returns `applied` and `dropped`.
5. **PR-08 Routing + BE-08.** `/generate` (first design, new style/room type/change level → original photo, new branch). "Try another take" = `/generate` with `parent`, same options, `take += 1` (PR-09 line added in Phase 10). `/refine` for text edits and removals using the **viewed version** as input. Edit and removal templates exactly as the plan. Instruction sanitized, ≤ 300 chars, quoted if free text. Detect removal words only to pick the template. If the instruction names something in `must_have`, return a `warnings` list (don't block). Style changes must **not** go through refine.
6. **PR-11 Cleanup.** Remove or replace `build_generation_prompt`, `build_refinement_prompt`, `build_full_prompt`, `COMPOSITION_LOCK_V1`, `QUALITY_SUFFIX`, `DESIGN_PRINCIPLES`, `build_customization_clause`, the "transform → change" regex, the `removal_hints` block. Stop using `redesign_prompt` for new rows (keep the column). Keep `is_removal_instruction` only for refine. Bump versions to `design-v2` (and `scan-v2` in Phase 10).
7. **PR-01 + PR-10 Principles** (apply in the templates): short and positive; build the prompt **in code** from structured data (no second AI-written prompt layer); say "normal phone photo", real details (creases, soft shadows, texture); never "photorealistic", "render", "architectural visualization", "high-end", "8K"; always keep the original light; no brand names or text on objects.
8. **TS-01 [P0] Backend unit tests** (pytest, no network): for 20 random option sets every set choice appears in `text`, `dropped` is empty, words within each provider budget; notes appear inside quotes; injection strings removed; every style has `rooms._default` and non-empty items; options conflicts return 422; old `CustomizationOptions` payloads still work; error-mapper fixtures (use the Phase 0 free-key fixture); image tests from Phase 3.
9. **TS-04 [P0] Prompt lab.** `scripts/prompt_lab.py --room living_room --style japandi --opts opts.json` prints the exact prompt per provider and the `applied/dropped` report. No API call.
10. **PR-04 [P1]** Replicate Kontext short prompt (≤ 120 words, same requirements in one line each).

**Edge cases:** empty options (all defaults), unknown `style_id`, unknown room type (`_default`), unicode/emoji in notes, very long notes (422), both `style_text` and two styles (reject), old projects with `options_json = NULL` (Edit still works).

**Acceptance:** tests pass; prompt lab output for the 3 sample rooms shows every selected option; a living-room style no longer puts a sofa in a bedroom; a "light" change keeps furniture; no "photorealistic/render" words remain.
**Verify:** build + `pytest -q`; run prompt lab; click path: create a design with must-have + avoid + notes, open `GET /history/{id}` and see `applied`.

---

## Phase 6 — Jobs, stages and the project list (P0 + P1)

**Objective:** real progress, no stuck jobs, fast library that shows in-progress and failed items.

**Files:** `services/generation_service.py`, `services/refinement_service.py`, `routers/generate.py`, `routers/history.py`, `repositories/generation_repository.py`, `schemas/*`, `cache/redis_cache.py`, `main.py` (sweeper), `frontend/src/hooks/usePollGeneration.ts`, `api/queries.ts`, `api/types.ts`.

**Do:**
1. **JB-01 [P0] Real stages.** Set `stage` and `stage_started_at` through `queued → uploading → scanning → designing → saving → listing → done`. `GET /history/{id}` returns `stage`, `stage_started_at`, `error_code`, `error_message`. (`scanning`/`listing` become real in Phase 10; until then pass through quickly.)
2. **JB-03 [P0] Stuck-job sweeper.** On startup and every 2 minutes mark generations in `pending/analyzed` older than 10 minutes as `failed` with `TIMEOUT`, then invalidate the history cache. One worker; make the sweeper safe if two run (idempotent update).
3. **BE-06 + API-02 [P0] Project list.** `GET /api/projects?q=&style=&room=&status=&favorite=&sort=updated_desc&limit=24&cursor=` → `{ items: ProjectOut[], next_cursor }`. One query using `root_id` + a subquery for the latest completed version, `version_count`, `in_progress` flag. `q` matches title, style, room type, notes. Keep in-progress and failed projects in the list. Keep `GET /api/history?limit=` as a thin alias for old clients. Cache per user 15 s.
4. **BE-10 [P1]** Call `invalidate_history_cache(user_id)` at the end of generation **and** refinement tasks, on success and failure, plus on every state change.
5. **BE-07 + API-03 [P1]** `PATCH /api/projects/{id}` with `title`, `favorite`, `notes`. Stop writing names into `room_type_detected`. Old `PATCH /history/{id}` keeps working but writes `title`. `POST /history/{id}/select/{variation}` stays.
6. **API-04 [P1] Response additions** (additive): `stage`, `stage_started_at`, `error_code`, `error_message`, `applied`, `dropped`, `change_summary`, `take`, `structure_score`, image URL fields (Phase 3), `design` (parsed `design_json` or null).
7. **JB-04 [P1] Cancel.** `POST /generate/{id}/cancel` sets `status=cancelled`; the task checks the flag between steps and before saving; if the provider call already ran, discard the result and **don't** count the daily cap. Comment in code that the provider's own work can't be stopped.
8. **JB-05 [P1] Polling.** In `usePollGeneration`: 1.5 s for the first 20 s, then 3 s, then 6 s. In-progress `GET /history/{id}` is never cached. The page can resume from the id in the URL. Resolve the README SSE claim: remove the claim or leave a TODO (don't half-build SSE).
9. Frontend types/queries updated for the new fields and `/projects`; keep old `/history` consumers working until migrated.

**Edge cases:** cancel after completion (no-op), cancel by another user (403), sweeper vs. a job that is genuinely slow (10 min limit), cursor stability when rows update, `q` with special characters.

**Acceptance:** progress shows real stages; killing the server mid-job leaves the job `failed/TIMEOUT` within ~12 minutes; library shows in-progress and failed items; loading the library uses a constant number of queries; rename doesn't change `room_type_detected`.
**Verify:** build; start a design and cancel it; restart server during a job; check the list.

---

## Phase 7 — Platform key, caps, showcase (P0 demo-critical)

**Objective:** the demo works for anyone without exposing the key or money.

**Files:** `config.py`, `services/key_service.py`, `ai/providers/provider_registry.py`, `routers/generate.py`, new `routers/usage.py`, `cache/redis_cache.py`, `services/generation_service.py`, `showcase/` assets, frontend key/usage UI.

**Do:**
1. **PV-03 + BE-09 [P0] Platform key.** Env: `PLATFORM_GEMINI_API_KEY`, `PLATFORM_ENABLED`, `PLATFORM_DAILY_PER_USER=3`, `PLATFORM_DAILY_GLOBAL=40`, `PLATFORM_REQUIRE_VERIFIED_EMAIL=true` (Firebase `email_verified`), `PLATFORM_KILL_SWITCH=false`. Key order for every AI call: user key (BYOK) → platform key if allowed → `NEEDS_KEY`. Update `get_text_provider` / `get_image_provider`. Caps in Redis with daily TTL keys (in-memory fallback). Read the kill switch from Redis so it works without a deploy. Count a design **only when the image call succeeds**; edits count as designs; cancelled jobs after the provider call don't count (JB-04). On cap return `APP_LIMIT` with the reset time and an "Use your own key" hint.
2. **API-06 [P1] `GET /api/usage`** → `{ source: "own_key"|"platform", used_today, limit_today, resets_at }`. Frontend shows "2 of 3 free designs left today" (hook + small text where the create button is). Paused banner when kill switch is on: "Free designs are paused for today. Use your own key or try the sample designs."
3. **FT-06 [P0] Showcase mode.** `SHOWCASE_MODE` env or per-user flag. If the uploaded photo hash matches one of the 3 built-in sample rooms (or the user picked "Try a sample room"), `/generate` returns the pre-made `showcase/{sample}/{style}.jpg` after 10–20 s through the **same stages**, no model call, no cost, no cap counted. Other photos use the live path if a key exists, else `NEEDS_KEY` with a link to the showcase. Label honestly: `Sample design (pre-made)`; never present it as live. Pre-made files: 3 rooms × 10 styles (same files as the Part 1 example gallery); the agent creates the loading code and a clear folder README; the human generates the images with a billed key.
4. **PV-06 [P1] Key test.** `POST /api/user-keys/test { provider }`: text test = tiny scan-model call (free) → `text_ok`. Picture test is a **separate** endpoint/button "Test making a picture (about 4 cents)": real edit on a built-in 256 px sample → `image_ok`. Save `text_ok`, `image_ok`, `tested_at`; set `image_ok=true` after any successful real generation. Settings (`ApiKeysSection.tsx`) shows `Reads photos: ✓ free` and `Makes pictures: ✓ / ✗ needs billing / not tested`. Never run the picture test automatically.
5. **PV-08 [P1] Privacy line** in the key setup card and Privacy page: "If you use a free Gemini key, Google may use your photos to improve its products. A key with billing turned on doesn't."
6. **OP-09 [P1] Cost guard.** Log one line per design (`user, model, stage timings, cost_estimate`). Protected `GET /api/admin/usage` sums the day. (Budget alerts are in Phase 9.)

**Edge cases:** user without verified email; Redis down (fall back to in-memory, log once); two parallel requests racing the cap (use atomic increment, release on failure); showcase sample with a style that has no pre-made file (clear message); key rotation; never expose which key source is used beyond `source`.

**Acceptance:** with no user key, a verified user gets platform designs up to the cap, then `APP_LIMIT`; kill switch stops spend immediately; showcase returns a pre-made result with no model call; failed image calls don't consume the cap.
**Verify:** build; set cap to 1 locally and test; test showcase with the hash of a sample room.

---

## Phase 8 — Frontend wiring for Part 2 (P0/P1)

**Objective:** the UI understands the new API without a redesign.

**Files:** `frontend/src/api/{client,queries,schemas,types}.ts`, `hooks/usePollGeneration.ts`, `utils/errors.ts`, `pages/{UploadPage,AnalysisPage,ResultsPage,HistoryPage,SettingsPage}.tsx`, `components/upload/AdvancedOptions.tsx`, `components/common/{ProviderWarning,ResponsiveImage}.tsx`, `components/settings/ApiKeysSection.tsx`, `router/routes.tsx`.

**Do:**
1. Send `DesignOptions` v2 from the create screen (map existing fields to the new model; keep the old payload path as fallback). Show 422 messages (`OPTION_CONFLICT`, limits) inline near the field.
2. Show `applied` / `dropped` ("Couldn't fit: ...") after generation if present.
3. Show `stage` text from the API on the progress screen; show the error code message (Phase 4) and the "slow" warning at 3 minutes.
4. Library page uses `GET /api/projects` (search, filter, cursor "load more"); shows in-progress and failed projects; rename uses `PATCH /api/projects/{id}`.
5. Images use `thumb_url/medium_url/full_url` (Phase 3). The advanced model picker reads the registry from the API (Phase 4).
6. Usage display and kill-switch banner (Phase 7); key status lines and the "test picture" button (Phase 7).
7. Stale-deploy toast (Phase 1, API-08).

**Acceptance:** `npm run build` passes with zero type errors; old projects still render; every new field is optional in the types so missing values don't crash.
**Verify:** click path: sign in → create → progress stages → result → library search → rename → settings key status.

---

## Phase 9 — Deployment configuration (P0)

**Objective:** Render + Vercel + services configured correctly, rehearsed once. Uses OP-01..OP-06.

**Files:** `render.yaml`, `backend/.env.example` (single copy), `frontend/vercel.json`, `frontend/.env.example`, `backend/app/main.py`, `backend/runtime.txt` (optional), docs.

**Do:**
1. **OP-02 `render.yaml` [P0] (replace)** with the plan's service: python, region singapore, plan free, `rootDir: backend`, `buildCommand: pip install -r requirements.txt`, start command `gunicorn -k uvicorn.workers.UvicornWorker app.main:app --workers 1 --timeout 120 --graceful-timeout 30 --bind 0.0.0.0:$PORT`, `healthCheckPath: /api/health`, pre-deploy `alembic upgrade head`, **one worker only** (512 MB, `BackgroundTasks` run in-process). Env vars: all in the plan's list (`PYTHON_VERSION` real 3.12.x, `DEBUG=false`, `FORWARDED_ALLOW_IPS=*`, `PUBLIC_BASE_URL`, `ALLOWED_ORIGINS`, `ALLOWED_ORIGIN_REGEX=https://roomcanvas.*\.vercel\.app`, `DATABASE_URL`, Supabase keys/bucket, `FERNET_SECRET_KEY`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `UPSTASH_REDIS_URL/TOKEN`, `PLATFORM_*`, `GEMINI_*`, `SHOWCASE_MODE`). Secrets use `sync: false`. Verify the exact Render YAML keys for pre-deploy in current Render docs before using them.
2. **`main.py` CORS:** exact `ALLOWED_ORIGINS` + `allow_origin_regex` for previews.
3. **One `.env.example`** in `backend/` with every variable and a short comment. Fix the Upstash key mismatch (`UPSTASH_REDIS_URL/TOKEN` as `config.py` reads). Remove the root `.env.example` duplicate.
4. **OP-03 `frontend/vercel.json` [P0] (replace)** with the plan's rewrites and headers (`/assets` immutable, `/styles` 7 days, `/sw.js` no-cache, COOP `same-origin-allow-popups`, nosniff, referrer policy). Vercel project: root `frontend`, Node 20 or 22, `npm run build`, output `dist`. Remove the real `VITE_SUPABASE_URL` from `frontend/.env.example` (placeholder).
5. **OP-04 [P0] Env table** in the README exactly as the plan (Render vs Vercel; Fernet key backup note; service-role key server-only).
6. **OP-05 [P0] Database:** production uses Postgres (Supabase or Neon), not SQLite. Document: use the host the dashboard gives for Render; **(verify)** pooler vs direct host and IPv4/IPv6; transaction pooler (6543) needs `statement_cache_size=0` (done in Phase 2); ensure SSL.
7. **OP-06 [P0] Service checklist (document + tick):** Firebase Authorized domains include the Vercel domain (and preview); keep the COOP header; Supabase bucket `roomcanvas` exists (public for v1), 10 MB limit, jpeg/png/webp only; Upstash same region as Render, few Redis calls per request; Google Cloud **billing + budget alerts at $5 and $10** and, if available, a quota cap; rotate the Gemini key if it ever appears in a log or chat; `PUBLIC_BASE_URL` set to the real URL.
8. **OP-01 note:** document the outside uptime ping (UptimeRobot every 5 min to `/api/health`) for demo week; a sleeping Render service cannot wake itself. **(verify)** current Render free-tier sleep/cold-start text.

**Acceptance:** `render.yaml` validates; local run with production-like env works (`DEBUG=false`, Postgres, pooler settings); frontend `npm run build` passes; README env table matches `config.py` exactly (no variable read in code is missing from `.env.example`).
**Verify:** do a staging deploy only if allowed; otherwise run the app locally with the production env file.

---

## Phase 10 — Scan, choices and P1 features

**Objective:** real room scan and the choices that depend on it; shopping list, sharing, currency.

**Files:** `ai/prompts/schemas.py`, `services/analysis_service.py`, `routers/analyze.py`, `routers/generate.py`, `ai/prompts/builder.py`, new `routers/options.py`, `routers/me.py`, `routers/projects.py` (share), `frontend` details step.

**Do:**
1. **PR-06 [P1] Scan schema + prompt.** Implement `SceneObject` and `ScanResult` exactly as in the plan (room type, confidence, objects ≤ 20 with `kind movable|built_in`, light, camera, clutter, `open_floor_pct`, `photo_issues`, notes). Use the plan's prompt text. No prices, budgets, dimensions or palettes in the scan. Write to `scan_json`; keep `analysis_json` for old rows. Bump `scan-v2`.
2. **JB-02 [P1] Real `/analyze`.** Save the photo (orientation fixed), compute the hash, run the scan (free model, ≤ 12 s). Return the real `ScanResult` + `photo_issues`. If the scan fails or times out, still return `analysis_id` with `scan: null` so the user can continue. Keep old response fields with empty defaults. `/generate` uses the scan + keep/change/remove choices. Stage `scanning` becomes real.
3. **BE-14 [P1] Scan cache** keyed by image hash + scan prompt version only (not style).
4. **CU-06 [P1] Keep/Change/Remove.** The UI sends `keep_items`/`remove_items` using scan names. Everything else = Change at balanced/full, stays at light. No scan → lists empty. Validate names against the scan when present (unknown names → 422).
5. **CU-07 [P1] Room-aware lists.** `GET /api/options/{room_type}` returns must-have chips and the shared `avoid` list from the plan (living room, bedroom, dining, home office, kids room, kitchen limited). Frontend reads it instead of two hard-coded copies.
6. **CU-03 [P1]** server table mapping moods and household to the exact short phrases from the plan.
7. **CU-04 [P1]** `accent_style_id` adds at most 2 pieces and 1 colour from the accent pack; `style_text` only when `style_id` is empty; never both free text and two styles.
8. **CU-08 [P1]** `GET/PUT /api/me/preferences` (only moods, colors, avoid, household, currency, units, change_level). Create screen pre-fills from it.
9. **PR-09 [P1] Try another take.** Add one room-aware variation line (filter by room type and `avoid`; remove fireplace/chandelier/brick items for rooms they don't fit); store `take`; never claim a seed.
10. **PR-07 + FT-01 [P1] Shopping list.** After the image is saved, stage `listing` calls the free text model with the **generated** image and `DesignDescription`/`DesignItem` schema (≤ 12 items, price ranges in the requested currency, `search_query`, no shop names, `market_hint` from currency/locale). Store `design_json`. On failure the design stays `completed` and the tab can "Try again" (`POST /history/{id}/design`).
11. **FT-05 [P1]** `users.currency` / `users.units` used by PR-07; frontend formats with `Intl.NumberFormat`.
12. **API-05 [P1] Share link.** `POST /api/projects/{id}/share` → `{token, url}` (random 22-char token), `DELETE` turns it off, `GET /api/shared/{token}` (no sign-in) returns only original and result URLs (signed if IM-06 is on), style name, room type, created date. No email, notes, options or IDs. Rate-limit by IP. Frontend page `/s/:token`.

**Edge cases:** photo with people (flag, don't block), scan JSON invalid twice (return `scan: null`), objects with duplicate names, share token reuse after revoke (404), design listing for failed/cancelled generation (skip).

**Acceptance:** `/analyze` returns objects and issues; same photo with another style does not re-run the scan; keep/remove choices appear in `applied`; shopping list renders or can be retried; a revoked share link returns 404.
**Verify:** build + tests; click path: upload → scan → mark keep/remove → create → list → share link in private window.

---

## Phase 11 — P2 / P3 extras

**Objective:** optional polish; every item behind a flag or clearly isolated.

1. **IM-04 [P2] Structure check.** Edge-map comparison (Pillow `FIND_EDGES`, 256 px greyscale, numpy correlation) on the top 15% band and left/right 10% strips. Save `structure_score` (0–1). Low score → message "Some walls or windows may have moved. Check the slider, or try another take." Warning only, never blocks. Threshold tuned on the golden set (Phase 12).
2. **IM-05 [P3] Photo match.** `POSTPROCESS_PHOTO_MATCH=false` by default: per-channel mean/std match blended 30%, light grain, JPEG re-encode. Keep only if golden-set review says it helps.
3. **IM-06 [P2] Private photos.** v1: say "anyone with a link can open a photo" on the Privacy page. Better: private bucket + 1-hour signed URLs from the API (one function change in `resolveImageUrl` + backend URL builder), share links use their own short-lived signed URLs. Make it config-driven (`STORAGE_PRIVATE=false` default) so it can be switched without a code change.
4. **FT-02 [P2] Design brief.** Print stylesheet on `/results/:id/brief` (before/after, palette from the picture, shopping list, notes, measurements). Backend only returns the data. No `weasyprint`.
5. **FT-04 [P2] Inspiration photo (Gemini only).** `POST /api/inspiration` stores a JPEG ≤ 1024 px; `inspiration_image_id` in options; Gemini edit adds it as a second image part with the plan's mood-reference line; hide for Replicate; counts as 1 design.
6. **API-07 [P2] Your data.** `GET /api/me/export` (zip: images + JSON, streamed). `DELETE /api/me` deletes the user's rows **and storage files** (fix the delete-all route if Phase 0 found it leaves files). Typed confirmation stays in the UI.
7. **FT-03 [P3] Two options per request.** `options_count: 1|2` on `/generate`; two parallel image calls; two variations on one generation; counts twice against caps; disabled for the platform key.
8. **BE-16 / BE-15** already done; re-check nothing displays or logs seeds/prompts.

**Edge cases:** export size limits and streaming timeouts on Render; delete must continue if one storage file fails (log and continue); signed URLs expiring on long pages (refetch).

**Acceptance:** each feature is off or harmless by default; build and tests pass with flags off and on.

---

## Phase 12 — Tests, golden set, pinned dependencies

1. **TS-02 [P1]** Provider contract test with a fake provider (gradient image). Runs the whole job: stages in order, cancel, sweeper, cap counting, history invalidation. No network, no spend.
2. **TS-03 [P1]** API tests: `/projects` filters and cursor paging (including in-progress and failed), rename not touching `room_type_detected`, share link exposing only allowed fields, `OPTION_CONFLICT` 422, old payload compatibility.
3. **TS-04 [P0] Golden run.** `scripts/golden_run.py --model gemini-3.1-flash-image --out docs/golden/<date>` runs 3 sample rooms × 2 styles (6 images), saves before/after pairs and an `index.html` contact sheet with the prompt under each. Run for each candidate image model (roughly $0.25–$0.40 each; **(verify)** current price). Keep the folders; use them to pick the model, tune IM-04, and for the report. Re-run after any prompt change.
4. **TS-05 [P2]** Frontend smoke tests are Part 1 Q-02 — out of scope here; make sure `npm run build` and type checks pass.
5. **OP-07 [P1] Pin dependencies.** In a clean venv run the tests, then `pip freeze` and commit exact versions for `google-genai`, `replicate`, `supabase`, `firebase-admin` and the rest; remove unused packages (`loguru`, `sse-starlette` if unused). Frontend: commit `package-lock.json`; Vercel uses `npm ci`.

**Acceptance:** `pytest -q` green offline; golden contact sheet exists; `pip install -r requirements.txt` in a fresh venv + `python -c "import app.main"` works.

---

## Phase 13 — Release: deploy order and demo (OP-10, Section 11)

**Deploy order (once, in this order) — [P0]**
1. Create Postgres, Supabase bucket, Upstash, Firebase project (web app + admin key).
2. Local: run all migrations, pin dependencies, run tests (TS-01..TS-03).
3. Render: create from `render.yaml`, add every secret, deploy, open `/api/health`, then `/docs`.
4. Vercel: add env vars, deploy, copy the production URL.
5. Render: put that URL in `ALLOWED_ORIGINS`, redeploy.
6. Firebase: add the Vercel domain to Authorized domains.
7. Smoke test on a phone: sign up → showcase sample → real photo (platform key) → compare → edit → download → delete.
8. Turn on the outside uptime ping for demo week.
9. Write the real release date in the changelog (Part 1 X-01 if present) and tag `v1.0.0`.

**Demo plan (3 days)**
- **Day −3:** deploy; make the 3 sample rooms × 10 styles with a billed key; fill `public/styles/` and `showcase/`; run the golden set for both picture models; choose one.
- **Day −2:** feature freeze, fix bugs only; test on phone and laptop; check Firebase domain, CORS, quota; set the budget alert.
- **Day −1:** rehearse the 5-minute flow twice (sample room → style examples → details → create → compare → change something → library → measure); record a backup 90-second screen video; put the video and 6 result images on a phone (Plan C).
- **Demo day:** start the uptime ping; open the site once to wake the server; sign in on both devices; confirm `GET /api/usage` shows free designs left; keep showcase mode one click away (`SHOWCASE_MODE=true` + redeploy ≈ 2 minutes, or the per-user flag).
- **Say honestly:** the scan is free and live; the picture step uses a paid model; there is a daily cap; sizes and prices are rough guesses; the AI can move small things.
- **For the report:** cost per design, the two-step pipeline, the golden-set comparison sheet, the error-code table, the before/after of the prompt (old 20-line block vs new template).

---

## Final end-to-end verification checklist

**Local development**
- [ ] Fresh clone: `pip install -r requirements.txt`, `alembic upgrade head`, backend starts with empty optional env vars; `npm ci && npm run build` passes (no type errors).
- [ ] `pytest -q` passes offline; `scripts/prompt_lab.py` prints prompts with `applied/dropped`.
- [ ] `/api/health` < 100 ms with no outbound calls; `/api/health/providers` is protected and cached.
- [ ] No keys, full prompts or user notes in INFO logs (grep).

**Database migrations**
- [ ] Fresh DB: `upgrade head` works. Copy of an old DB: baseline stamp + `upgrade head` keeps all rows; `root_id` backfilled; `downgrade -1` works; running twice is safe.
- [ ] Postgres via pooler works (`statement_cache_size=0`); no `create_all` outside DEBUG.
- [ ] Old projects open; rename uses `title`, not `room_type_detected`.

**AI generation**
- [ ] Billed key: scan (free model) + picture saved as bytes (no `data:` URL error); result matches the original's ratio and size; thumbs/medium exist.
- [ ] Free key: image step returns `IMAGE_NEEDS_BILLING` with the right message and buttons; scan still works.
- [ ] Phone photo with EXIF 6/8 is upright; wrong/missing model ID falls back with a warning; app never fails to start from a stale ID.
- [ ] Every chosen option appears in `applied`; `dropped` empty; change level `light` keeps furniture; styles are room-aware.
- [ ] Stages advance in order; cancel works; killed job becomes `failed/TIMEOUT` via the sweeper; history updates immediately after finish.
- [ ] Caps: per-user and global limits, kill switch, count only on success, `GET /api/usage` correct.
- [ ] Shopping list appears or can be retried; share link exposes only allowed fields and can be revoked.
- [ ] Replicate Kontext path works with its short prompt (if enabled).

**Showcase mode**
- [ ] Sample room + style returns the pre-made image after 10–20 s through the same stages; labelled `Sample design (pre-made)`; no model call; no cap used.
- [ ] Other photo without a key returns `NEEDS_KEY` with a link to the showcase.

**Render**
- [ ] Single worker, health check passes, pre-deploy migration runs, env vars complete, CORS exact + preview regex, real client IP used for rate limits.
- [ ] Postgres connected, Supabase uploads work, Upstash works, Firebase admin works.

**Vercel**
- [ ] `VITE_API_BASE_URL` and `VITE_FIREBASE_*` set; SPA rewrites work on refresh; cache headers correct; COOP header present; Google sign-in works on the live domain (Authorized domains updated).

**Release**
- [ ] Phone smoke test passed; budget alerts set at $5 and $10; uptime ping running; backup video and images on the phone; `v1.0.0` tagged.

---

## Cross-check: every Part 2 item → phase

| Section | Items → Phase |
|---|---|
| §0 Gemini plan (A/B/C, models, costs) | Phase 0 (record), 4 (models), 7 (Plan A caps, Plan B showcase), 13 (Plan C video) |
| §1 Bugs | BE-01→4 · BE-02→1,4 · BE-03→3 · BE-04→0,5 · BE-05→4 · BE-06→6 · BE-07→6 · BE-08→5 · BE-09→7 · BE-10→6 · BE-11→1 · BE-12→1 · BE-13→1 · BE-14→10 · BE-15→1 · BE-16→2,4 |
| §2 Providers | PV-01→4 · PV-02→4 · PV-03→7 · PV-04→4 · PV-05→4 · PV-06→7 · PV-07→4 · PV-08→7 |
| §3 Jobs | JB-01→6 · JB-02→10 · JB-03→6 · JB-04→6 · JB-05→6 |
| §4 Customization | CU-01→5 · CU-02→5 · CU-03→10 · CU-04→10 · CU-05→5 · CU-06→10 · CU-07→10 · CU-08→10 |
| §5 Prompts | PR-01→5 · PR-02→5 · PR-03→5 · PR-04→5 (P1) · PR-05→5 · PR-06→10 · PR-07→10 · PR-08→5 · PR-09→10 · PR-10→5 · PR-11→5 |
| §6 Images | IM-01→3 · IM-02→3 · IM-03→3 · IM-04→11 · IM-05→11 · IM-06→11 |
| §7 Data/API | API-01→2 · API-02→6 · API-03→6 · API-04→6 · API-05→10 · API-06→7 · API-07→11 · API-08→1 |
| §8 Features | FT-01→10 · FT-02→11 · FT-03→11 · FT-04→11 · FT-05→10 · FT-06→7 |
| §9 Deploy | OP-01→1,9 · OP-02→9 · OP-03→9 · OP-04→9 · OP-05→2,9 · OP-06→9 · OP-07→12 · OP-08→1 · OP-09→7,9 · OP-10→13 |
| §10 Tests | TS-01→5 · TS-02→12 · TS-03→12 · TS-04→5 (prompt lab), 12 (golden run) · TS-05→12 (Part 1 Q-02, out of scope) |
| §11 Demo plan | Phase 13 |
| §12 Suggested phase order | followed, with deployment config (Phase 9) before P1 features so P0 is complete first |
