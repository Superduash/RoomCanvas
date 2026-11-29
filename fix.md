# RoomCanvas AI — Complete Fix Plan (for the IDE agent)

Read this whole file before touching code. Work in the order given. **No bypasses, no `try/except: pass`, no hiding errors, no hard-coded fallbacks that mask a real fault.** Every fix must be verified with the acceptance tests in Section 7.

> **Honesty note about "0 console errors".** Browser-generated lines such as `blocked by CORS policy` and `net::ERR_FAILED` are written by the browser itself. JavaScript cannot suppress them. The only way to get zero is to make sure the failing requests never happen: the backend must be awake and answering with correct CORS headers, and the frontend must never send malformed requests (`/projects/NaN`). Section 1 fixes both causes.

> **Rule for every item:** Reproduce → fix → verify. The code was analysed from the exported `Backend.txt` / `Frontend.txt`. If the deployed code differs from the export (for example the `/projects/NaN` caller), find the real caller with a stack trace first, then apply the guard in 1.4 as well.

---

## 0. Diagnosis summary (what is actually broken)

| # | Symptom | Root cause (file) | Fix |
|---|---|---|---|
| A | Every API call fails with CORS / `ERR_FAILED` | Backend isn't answering at all (Render free instance asleep / deploy failed / startup blocked). Errors from Render's edge carry no CORS header. `render.yaml` runs `alembic upgrade head` but **no Alembic folder exists in the export**; `lifespan` awaits network calls (`verify_provider_keys`, sweeper) before `yield`. | 1.1 – 1.3 |
| B | `/api/projects/NaN` → 422, "Couldn't load this project" | `GenerationOut` has **no `project_id`**, but `AnalysisPage.tsx` navigates to `/results/${gen.project_id}` (→ `undefined`/`NaN`). | 1.4 |
| C | "Finalizing your design…" stuck until reload | `useProjectTimeline` **never polls** (staleTime 30 s, no `refetchInterval`). The stepper is a fake 2.5 s timer that parks on the last step. | 2.1, 2.2 |
| D | Edits fail or apply to the wrong image | `refine.py` passes `request.generation_id` (an int) into the parameter `parent_image_path`; `download_image_as_pil(int)` crashes. Even when corrected, it would edit the **original** photo, not the latest version. | 2.3 |
| E | Edit from the first version ignores the instruction | `DesignEditorPanel` calls `/generate` when `isRefinement` is false, and `/generate` **drops `instruction`** (never forwarded to `prepare_generation`). | 3.1 |
| F | Multi-change prompt only half-applied | Prompt says *"with **one** change"*, truncates to 300 chars, flips to "removal mode" if any word like "remove" appears, has no per-edit checklist, and nothing verifies the result. | 3.2 – 3.5 |
| G | Stale UI after changes | History cache only invalidates `limit=50/100`, UI asks `limit=8`. Sync Redis calls inside async handlers with no `try/except`. | 4.1 |
| H | `$0–$0` budget, `N/A` dimensions | Scan result cached for 2 h even when degraded; budget sums only `new_purchase` items; UI renders zeros. | 5.1 |
| I | Duplicate project → 500 | `duplicate_generation` uses columns that don't exist (`variation_number`, `control_image_path`). | 4.4 |
| J | Security | `RefinementService`/`GenerationService` use a repository **without `user_id`** → any logged-in user can refine/generate from another user's generation ID. | 2.4 |

---

## 1. Console errors first

### 1.1 Prove where the failure is (do this before editing)

```bash
# 1) Is the backend alive and does it answer preflight with CORS?
curl -i -X OPTIONS "https://roomcanvas.onrender.com/api/history?limit=8" \
  -H "Origin: https://roomcanvasai.vercel.app" \
  -H "Access-Control-Request-Method: GET" \
  -H "Access-Control-Request-Headers: authorization"
# Expected: HTTP 200 and `access-control-allow-origin: https://roomcanvasai.vercel.app`

# 2) Health
curl -i https://roomcanvas.onrender.com/api/health
```

Interpretation:
- HTML body, 502/503, or a timeout → the service is down, cold-starting, or the deploy failed. Read the Render **Events** and **Logs**. Go to 1.2 and 1.3.
- 200 but no `access-control-allow-origin` → the Render **dashboard** env var `ALLOWED_ORIGINS` overrides `render.yaml`. Check it for trailing slashes, spaces, or a missing `https://roomcanvasai.vercel.app`. Go to 1.5.

Also run locally with production-like env and confirm the app boots: `cd backend && python -c "import app.main"` and `uvicorn app.main:app` with `DEBUG=false`.

### 1.2 Make the deploy actually succeed (migrations)

`render.yaml` start command is `alembic upgrade head && gunicorn …`. The export contains **no `alembic.ini`, no `alembic/` folder, no versions**. If they are missing in the repo, the start command fails and the service never goes live (or an old build keeps answering).

Tasks:
1. Check whether `backend/alembic.ini` and `backend/alembic/` exist in git. If not, create them (`alembic init -t async alembic`), point `env.py` at `app.database.session.Base.metadata`, and read the URL from `settings.DATABASE_URL` converted with `_make_async_url`.
2. Generate a **baseline** migration from the current models, then a second migration for the new columns in Section 3/4 (`stage_detail`, indexes, backfill).
3. Postgres boolean defaults: models use `server_default="0"` on `Boolean` columns (`favorite`, `has_seen_tour`). That is invalid on Postgres. Use `server_default=sa.false()` in the models and in the migration. Also `email_notifications` and `profile_completed` are declared `Mapped[bool]` but `mapped_column(Integer)` — make them real `Boolean` columns (migration with `postgresql_using`).
4. Keep `create_all` only for `DEBUG=true` local SQLite. Production uses Alembic only.
5. In `session.py` for the Supabase pooler (port 6543 / pgbouncer transaction mode) asyncpg also needs `prepared_statement_cache_size=0` and unique statement names, otherwise you get `DuplicatePreparedStatementError` intermittently:

```python
if _is_pooler:
    from uuid import uuid4
    _engine_kwargs["connect_args"] = {
        "statement_cache_size": 0,
        "prepared_statement_cache_size": 0,
        "prepared_statement_name_func": lambda: f"__asyncpg_{uuid4()}__",
    }
```

### 1.3 Startup must never block (`backend/app/main.py`)

`lifespan` currently does, **before** `yield`: `await verify_provider_keys()` (calls Google and Replicate with no overall timeout) and `await _sweep_stuck_jobs_once()`. A slow upstream means the app is not ready, Render's health check fails, and the browser sees CORS errors.

Do this instead:
- Remove `verify_provider_keys()` from startup entirely. Expose it only via the admin-gated `/api/health/providers`.
- Run the sweeper as a background task only (`asyncio.create_task(_sweeper_loop())`), never awaited before `yield`.
- Keep the startup banner purely static (no network).
- `GET /api/health` must stay a single `SELECT 1` with a 2 s timeout (`asyncio.wait_for`).
- Sweeper: use `stage_started_at` (fallback `created_at`) with a 6-minute cutoff. Mark `failed/TIMEOUT` and call the cache invalidation helper from 4.1.
- At startup, mark any `pending` generation whose `stage_started_at` is older than 2 minutes as `failed/TIMEOUT` (a restart kills in-process `BackgroundTasks`, see 2.5).

**Keep the instance awake.** Render's free plan sleeps after ~15 min idle; the first request then takes 30–60 s and has no CORS headers.
- Preferred: upgrade the backend to a plan that does not spin down.
- Otherwise: add an **external** monitor (UptimeRobot / cron-job.org) hitting `https://roomcanvas.onrender.com/api/health` every 5 minutes. The in-process `_self_ping_loop` cannot wake a sleeping instance and only helps while it is already awake. Keep it, but do not rely on it.
- Set `PUBLIC_BASE_URL` in the Render dashboard (it is `sync: false`).

### 1.4 Stop `/projects/NaN` at the source

Backend (`schemas/generation.py`): expose the project id on every generation.

```python
from pydantic import computed_field

class GenerationOut(BaseModel):
    id: int
    root_id: int | None = None
    ...
    @computed_field  # type: ignore[misc]
    @property
    def project_id(self) -> int:
        return self.root_id or self.id
```

Also add to `GenerationOut`: `change_summary: str | None`, `title: str | None`, `favorite: bool = False`, `take: int = 1`, `stage_detail: str | None` (after 3.5). Mirror all of them in `frontend/src/api/types.ts` (`project_id: number`, `root_id: number | null`, etc.). Add `'cancelled'` to `GenerationStatus`.

Frontend:
- `AnalysisPage.handleGenerationComplete`: use `const pid = gen.project_id`. If it is not a finite integer, do **not** navigate; show the error state and log once in dev. Remove the duplicated `invalidate` + `prefetch` + 300 ms sleep; do one `invalidateQueries(['history'])`, then `navigate('/results/' + pid, { replace: true })`.
- Create `src/utils/ids.ts`:

```ts
export function toId(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : (v as number);
  return Number.isInteger(n) && n > 0 ? n : null;
}
```
  Use it in `ResultsPage` (`projectId`, `?v=`), `GlobalSearch`, `HistoryCard`, `CommandPalette`. `GlobalSearch` and `CommandPalette` navigate to `/results/${g.id}` using a **generation** id; switch them to `g.project_id`.
- Last line of defence in `api/client.ts` → `safeFetch`: reject before the network call.

```ts
if (/\/(NaN|undefined|null)(?=\/|\?|$)/.test(path)) {
  throw new ApiError('Invalid request path', 400); // no network request is made
}
```
- Fix the retry predicate in `useProjectTimeline`: it reads `error.response.status`, but `ApiError` exposes `.status`.

```ts
retry: (n, err) => !(err instanceof ApiError && [400,401,403,404,422].includes(err.status)) && n < 2,
```

### 1.5 CORS hardening (`main.py`)

- Create one helper and use it everywhere (`_inject_cors_headers`, the access-log middleware error path):

```python
import re
_origin_re = re.compile(settings.ALLOWED_ORIGIN_REGEX) if settings.ALLOWED_ORIGIN_REGEX else None
def _origin_allowed(origin: str | None) -> bool:
    return bool(origin) and (origin in _origins or (_origin_re and _origin_re.fullmatch(origin)))
```
- Today the injected error headers use only the exact list (previews on `*.vercel.app` fail) and set `Access-Control-Allow-Credentials: true` while `CORSMiddleware` uses `allow_credentials=False`. Make them consistent: no credentials header (you use Bearer tokens, not cookies). Add `Vary: Origin`.
- `ALLOWED_ORIGIN_REGEX` → `^https://roomcanvas[a-z0-9-]*\.vercel\.app$` (anchored, escaped).
- Ensure `get_current_user` failures (401/503) and every unhandled exception return JSON with CORS headers (the handlers above already cover this once the helper is shared).
- Add `Cache-Control: no-store` to all `/api` JSON responses in the access-log middleware (except `/styles` and `/config`).
- Vercel: `VITE_API_BASE_URL=https://roomcanvas.onrender.com` (no trailing slash), then **redeploy** (Vite inlines it at build time). In `client.ts` remove the `localhost` default for production builds: if `import.meta.env.PROD` and the variable is missing, throw at startup.

### 1.6 Redis / env hygiene (affects cache + rate limits)

- Root `.env.example` documents `UPSTASH_REDIS_REST_URL` / `_TOKEN`, but `config.py` reads `UPSTASH_REDIS_URL` / `_TOKEN`. Make them one name. Accept both in `Settings` with `validation_alias=AliasChoices(...)`, and fix the example files. Remove stale `UPLOAD_DIR`, `GENERATED_DIR`, `ACTIVE_*_PROVIDER` entries.
- Implement 4.1 (safe cache layer) so a Redis hiccup can never turn into a 500.

### 1.7 Remove self-inflicted request noise

- `/analysis` fires `/history` four times and `/settings/keys/active*` repeatedly, each retried 3× on failure. Set `QueryClient` defaults: `retry: 1`, `retryDelay: 1500`, `refetchOnWindowFocus: false` for config-like queries; give the provider queries `retry: false`.
- Do not mount more than one consumer that fetches `history?limit=8`; share one hook instance via the same query key (they already share the key, so the repeats are retries — fixed by the retry change).
- Add a one-time warm-up: on first app load call `GET /api/health` with a normal CORS fetch, retry for up to 60 s with a friendly "Waking up the server…" banner, and mark all other queries `enabled: ready`. With the keep-alive from 1.3, this never fires in practice. In a genuine cold start the browser may still print one network line, which is the browser, not the app.

---

## 2. "Finalizing your design…" stuck / errors (new design and edit)

### 2.1 Poll the timeline while anything is in flight

`frontend/src/api/queries.ts`:

```ts
export function useProjectTimeline(projectId: number | null) {
  return useQuery({
    queryKey: ['project_timeline', projectId],
    queryFn: () => api.get<ProjectDetails>(`/projects/${projectId}`),
    enabled: projectId !== null,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchIntervalInBackground: true,
    refetchInterval: (q) => {
      const tl = q.state.data?.timeline;
      const inFlight = tl?.some(g => g.status === 'pending' || g.status === 'analyzed');
      if (!inFlight) return false;
      const n = q.state.dataUpdateCount;
      return n < 15 ? 1500 : n < 40 ? 3000 : 6000;
    },
    retry: (n, err) => !(err instanceof ApiError && [400,401,403,404,422].includes(err.status)) && n < 2,
  });
}
```

`useRefineDesign` / `useGenerateDesign` `onSuccess`: `invalidateQueries({ queryKey: ['project_timeline'] })` (already present) — keep. Polling now picks up the new pending child and stops when it is `completed`, `failed` or `cancelled`.

In `ResultsPage`: fire `toast.success('Your design is ready')` exactly once when the active generation transitions from `pending` to `completed` (track previous status in a ref). Do not navigate.

### 2.2 Real progress instead of a fake timer

`RegeneratingState` currently advances every 2.5 s and parks on "Finalizing". Replace it with stage-driven progress using the backend's `stage` / `stage_detail`:

| backend `stage` | step shown |
|---|---|
| `queued`, `uploading` | Applying your changes… |
| `scanning`, `planning` | Understanding your request… |
| `designing` | Rendering materials and lighting… (show `stage_detail`, e.g. "Edit 2 of 3") |
| `saving`, `verifying` | Finalizing your design… |
| `done` | (page switches to the result) |

Pass `stage` and `stage_detail` from `activeGeneration`. Add elapsed time: after 90 s show "This is taking longer than usual…" plus a **Cancel** button (calls `POST /api/generate/{id}/cancel`, which already exists). Add `stage_detail` to the model, the `GenerationOut` schema, and the TS type. `AnalysisPage` uses the same hook for new designs; replace its timer-based stepper with the same mapping.

If the status is `failed`, show the error banner (already there). Fix its **Try again** for refinements: `handleGenerateAgain` currently calls `/generate` with `analysisId: activeGeneration.id`, which regenerates from scratch and ignores the failed edit. For a failed refinement call `/refine` with `generation_id: activeGeneration.parent_generation_id` and `instruction: activeGeneration.redesign_prompt`.

### 2.3 Fix the refine pipeline (the actual crash)

`backend/app/routers/refine.py` schedules:

```python
service.run_refinement_task(result.id, request.generation_id, request.instruction, request.customization)
```
but the method signature is `(generation_id, parent_image_path, instruction, customization)`. An **int** is passed as the image path → `key.startswith` raises → the job is marked failed. Also, even with a real path, editing must start from the **version the user is looking at**, not the original photo.

Change the method so it resolves the base image itself and cannot be miscalled:

```python
async def run_refinement_task(self, generation_id: int, instruction: str | None, customization=None):
    ...
    gen = await session.get(Generation, generation_id)
    parent = await session.get(Generation, gen.parent_generation_id)
    base = (parent.selected_variation if parent.selected_variation_id
            else max(parent.variations, key=lambda v: v.id))
    image = await StorageService.download_image_as_pil(base.image_path)  # storage key or URL
```
Router: `background_tasks.add_task(service.run_refinement_task, result.id, request.instruction, request.customization)`.

Other defects in the same file:
- `except Exception` falls back to `map_provider_error(e, "gemini", …)` for non-provider bugs, which hides programming errors as "UNKNOWN". Log with `exc_info=True` for non-`ProviderAppError` (generation_service already does; refinement_service does not).
- `finally: invalidate_history_cache(...)` is sync Redis inside async. Use the safe helper from 4.1.
- Make sure a failure after the provider call (storage upload) still frees the platform cap correctly (`record_platform_success` only after the image is saved).

### 2.4 Authorization (IDOR) — fix while you are in here

`refine.py` and `generate.py` build `GenerationRepository(db)` **without** `user_id`, so `get_by_id` is not user-scoped. Use `GenerationRepository(db, user_id=current_user.id)` in both routers. Add a test: user B posting `/refine` with user A's `generation_id` gets 404.

### 2.5 Background-job durability and timeouts

FastAPI `BackgroundTasks` live inside the web worker. A Render restart or sleep kills them silently and the row stays `pending`.
- Per-call budgets today can add up to many minutes (Gemini 90 s × 3 attempts × 2 models). Set: per attempt 75 s, max 2 attempts, and wrap the whole job in `asyncio.timeout(200)`. On timeout set `failed/TIMEOUT` with a message.
- Sweeper and startup recovery from 1.3 handle crashed jobs. Frontend shows the "taking longer" state from 2.2 and the failure state when the sweeper flips it.
- Do not create the cache-invalidation tasks with bare `asyncio.create_task(asyncio.to_thread(...))` (exceptions vanish). Use `await` on the safe helper.

---

## 3. Edit prompting (why multi-change edits half-worked, and the fix)

Your test case: *"replace the table with a glass table with only a coffee mug on it, make all sofas green, make the rug red with a pattern."* Result: one of two sofas green, table swapped but not glass, no mug, rug untouched. Cause is a mix of pipeline bugs and a weak prompt, not "the AI model is bad".

### 3.1 Always edit the version on screen (and make `/generate` honour instructions)

- `DesignEditorPanel.handleSubmit`: delete the `generate` branch for edits. If the active generation is `completed` and has a variation, **always** call `/refine` with `generation_id = activeGeneration.id`. Only fall back to `/generate` when no completed image exists yet.
- `generate.py` never forwards `request.instruction` to `prepare_generation`, so on the first version the instruction is discarded. Pass it through and store it in `DesignOptions.notes` (raise the field's 300-char limit to 1000 and update the validator and the `notes` Pydantic `max_length`).
- Frontend textarea: `maxLength={1200}` with a counter.

### 3.2 Edit planner (new file `backend/app/ai/prompts/edit_planner.py`)

Turn free text into a numbered list of atomic edits **before** drawing. Use the user's text provider (Gemini text model, JSON schema). The planner receives the **current image**, the instruction, and the object inventory from `analysis_json` (so "all sofas" resolves to the actual count).

```python
EDIT_PLAN_SCHEMA = {
  "type": "object",
  "required": ["edits"],
  "properties": {"edits": {"type": "array", "maxItems": 8, "items": {
    "type": "object",
    "required": ["target", "scope", "action", "instruction", "check"],
    "properties": {
      "target": {"type": "string"},                         # "coffee table"
      "scope": {"type": "string", "enum": ["all", "one", "specific"]},
      "action": {"type": "string", "enum": ["replace", "recolor", "add", "remove", "restyle"]},
      "instruction": {"type": "string"},                     # concrete visual sentence
      "check": {"type": "string"}                            # yes/no question for verification
  }}}}}
```

Planner prompt rules:
- Keep one edit per object/intent. Never merge, never drop, never invent extra edits.
- Preserve literal constraints ("only a coffee mug" → "exactly one mug and nothing else").
- Expand vague modifiers into visual language: *glass table* → "clear tempered-glass top with visible reflections and thin metal legs"; *red rug with a pattern* → "deep red rug with a clearly visible geometric pattern, same size and position".
- Resolve plurals with the inventory: *all sofas* → "both sofas (2 visible)".
- Return `check` as a question a vision model can answer from the final photo: "Are both sofas green?".

Fallback if the planner call fails: deterministic splitter (`re.split(r"[.;\n]|,\s*(?:then|and)\s+|\bthen\b", text)`), one edit per fragment, `scope="all"` when the fragment contains all/every/both/plural noun. The fallback must still produce a numbered list; log a warning with the request id.

### 3.3 New refine prompt (`builder.py`, `PROMPT_VERSION_REFINE = "refine-v3"`)

Replace the `"with one change"` template and the `[:300]` truncation. Remove the whole-instruction "removal mode" (`_REMOVAL_KEYWORDS`); handle `action == "remove"` **per edit**.

```
Edit the attached photo of a room. Apply ALL {n} numbered edits below. Every edit is mandatory.
Do not skip, merge, or soften any edit. Each must be clearly visible at normal viewing size.

1. {edit1.instruction}
2. {edit2.instruction}
...

Rules:
- "all", "both", or plural targets mean every visible instance.
- For removals, remove the item completely and continue the floor, wall and baseboard naturally behind it.
- Everything not listed above stays identical: walls, windows, doors, ceiling, camera angle, perspective,
  light direction, and the position of all other furniture and decor.
- Natural phone-photo realism: soft real shadows, believable materials, no text or logos.
- Return only the edited photo.
```

Do not append the old generic *"Do not change any other elements of the image"* sentence after the list — it contradicts multi-edit prompts. The "everything else stays identical" rule above replaces it.

### 3.4 Chunking and verification

New settings: `REFINE_MAX_EDITS_PER_PASS=3`, `REFINE_VERIFY=true`, `REFINE_MAX_FIXUP_PASSES=1`.

In `run_refinement_task` after resolving the base image:
1. `stage="planning"` → build the edit plan (3.2).
2. Split edits into chunks of at most `REFINE_MAX_EDITS_PER_PASS`. For each chunk set `stage="designing"`, `stage_detail=f"Edit pass {i} of {k}"`, call the provider, and feed the output bytes into the next chunk as its base image. Image models follow 2–3 instructions reliably and degrade quickly beyond that.
3. `stage="verifying"` (shown to the user as "Finalizing"): add `GeminiProvider.verify_edits(before_bytes, after_bytes, checks: list[str]) -> list[bool]` (two image parts + the check questions, JSON schema `{"results":[{"index":int,"met":bool}]}`, `temperature=0`, 20 s timeout). If verification itself fails, keep the result and record `verification: "skipped"` — verification must never fail the job.
4. For unmet edits, run up to `REFINE_MAX_FIXUP_PASSES` extra pass(es) using the current result as the base and a prompt containing **only** the unmet edits, with the same "everything else identical" rule.
5. Count one platform-cap unit per refine request regardless of the number of passes (`record_platform_success` once).
6. Persist into `prompt_report_json`: `{"edits":[...], "passes":n, "met":[...], "unmet":[...], "verification":"ok|skipped"}` and set `change_summary` to a short joined list of the edit instructions (≤ 400 chars).

If edits remain unmet after the fix-up pass, still mark `completed` but expose `unmet` through `GenerationOut` (parse `prompt_report_json` into `edit_report: {met: [...], unmet: [...]} | None`) and show a non-blocking notice under the image: "Couldn't fully apply: *make rug red*. Try that on its own." Never silently claim success.

### 3.5 Provider details (`gemini_provider.py`)

- Per-attempt timeout 75 s, max 2 attempts (see 2.5). Keep the model fallback list.
- Add `generate_json_multi(images: list[bytes], prompt, schema, timeout_seconds)` used by the verifier.
- `edit()` must always send the **resized current version** (`resize_for_upload`, max 1536 px, JPEG) as the first image part.
- Keep `aspect_ratio` derived from that image so versions don't drift in framing.

### 3.6 "Current Edit" shows empty quotes

`ResultsPage` renders `“{activeGeneration.redesign_prompt}”`. Show `change_summary` (fall back to `redesign_prompt`), and render the card only when the trimmed text is non-empty. Render multiple edits as a short list, not one italic blob. For the root version show nothing.

---

## 4. Database, caching, and data correctness

### 4.1 Safe, versioned cache (`app/cache/__init__.py`, `redis_cache.py`)

Problems: invalidation only deletes `history:{uid}:50/100`, but the UI requests `limit=8`, so the list is stale for up to 60 s; Redis calls are synchronous inside async handlers and unguarded (an Upstash timeout becomes a 500); per-generation cache can serve a stale `pending` row.

Implement:
- **Version-stamped keys**: `history:{uid}:v{ver}:{limit}` where `ver` lives at `history_ver:{uid}`. Invalidate with a single `INCR` (Redis) or an integer bump (in-memory). Every limit and every future query shape is invalidated at once.
- A `_safe(fn, default)` wrapper: every Redis call has try/except with a logged warning, and the code falls back to in-memory or "no cache". Run Redis calls through `asyncio.to_thread` (or the async client with a 2 s `wait_for`), never inline in async code.
- **Remove the per-generation cache** (`get_cached_generation` / `set_cached_generation`) and its call sites in `history.py`. The query is cheap and the cache is the main source of "stuck pending" staleness. Delete `invalidate_generation_cache` calls or turn them into history-version bumps.
- Call the history bump from: generate/refine create, task completion and failure (`finally`), sweeper, cancel, rename, duplicate, delete, project patch.
- Set `Cache-Control: no-store` on `/projects/{id}`, `/history/{id}` and `/generation/{id}`.

### 4.2 Repository performance and correctness

`list_projects` and `get_project_timeline` walk the tree recursively with one query per node. With a remote Postgres on a free tier this is what makes `/history` slow enough to time out.
- Timeline: one query — `WHERE user_id = :uid AND (id = :root OR root_id = :root) ORDER BY created_at, id`.
- List: one query for roots (`parent_generation_id IS NULL`), one query for all children `WHERE root_id IN (:root_ids)`, group in Python. Keep the existing "only projects with a completed generation" rule.
- Make sure every child row carries `root_id` (refine and force-new generate already set it). Migration backfill:

```sql
WITH RECURSIVE tree AS (
  SELECT id, id AS root FROM generations WHERE parent_generation_id IS NULL
  UNION ALL
  SELECT g.id, t.root FROM generations g JOIN tree t ON g.parent_generation_id = t.id
)
UPDATE generations g SET root_id = t.root FROM tree t WHERE g.id = t.id AND g.root_id IS NULL;
```
- Add indexes: `generations(parent_generation_id)`, `generations(root_id, status)`, `variations(generation_id)`.
- Add `stage_detail` column (3.5/2.2).

### 4.3 `analysis_id = 0` swallow

`AnalysisService.create_analysis` catches a DB error and returns `analysis_id=0`, so the client then calls `/generate` with `0` → 404 and a confusing failure. Remove the try/except; let it surface as a 500 with the real log line so the upload page shows a proper error.

### 4.4 Duplicate project 500

`history.py::duplicate_generation` constructs `Variation(variation_number=…, control_image_path=…)`. Those columns don't exist. Copy only real columns: `image_path, thumb_path, medium_path, width, height, seed`. Copy `title`, `style`, `analysis_json`, `scan_json`, `options_json`, `original_width/height` too, set `root_id=None` (new project), and set `selected_variation_id` to the copied variation matching the original's selection.

### 4.5 Route cleanliness

`/projects/{id}` GET lives in `history.py` while the rest of `/projects/*` lives in `projects.py`. Move the GET into `projects.py` (same path, no behaviour change) so there is one owner and no ordering surprises. `DELETE /history/all` stays registered before `/history/{generation_id}`.

---

## 5. Analysis data quality (the `$0–$0`, `N/A` screenshot)

### 5.1 Don't cache or display degraded analysis

- `generation_service` caches `analysis:{hash}:scan-v2` for 2 h whatever the model returned. Validate before caching: at least one object in `movable_objects` or `built_in_objects`, `estimated_dimensions.width_ft > 0`, non-empty `color_palette`. If validation fails, **do not cache**, set `analysis_confidence = 0`, and log it with the model name.
- `compute_budget_summary` sums only `new_purchase`/`optional_upgrade`. When everything is `keep_existing` the result is legitimately `0`, but the UI shows a progress bar of hard-coded percentages. Fix in `RecommendationPanel.BudgetCard`:
  - `items_to_buy_count === 0` and items exist → "Nothing to buy — all detected items are kept."
  - no items / confidence 0 → hide the card (don't render `$0–$0`).
  - Remove the hard-coded "Furn. 40% / Soft 25% / Light 20% / Acc. 15%" bar unless computed from real item categories.
  - Hide dimension rows showing `N/A`.
- Improve the scan prompt so `purchase_status` is judged **relative to the chosen style** (what the redesign would add or replace), with price ranges for those items. This is the reason the budget is empty for a room whose existing items are all "kept".
- Refinements copy the parent's `analysis_json`; label the panel "Original room analysis" so it doesn't pretend to describe the edited image.

---

## 6. File-by-file checklist

Backend
- `main.py` — 1.3, 1.5
- `config.py`, `.env.example`, `backend/.env.example`, `render.yaml` — 1.2, 1.6
- `alembic/**`, models — 1.2, 4.2
- `database/session.py` — 1.2
- `schemas/generation.py` — 1.4, 3.4 (`edit_report`), 2.2 (`stage_detail`)
- `routers/refine.py`, `routers/generate.py` — 2.3, 2.4, 3.1
- `services/refinement_service.py` — 2.3, 2.5, 3.2–3.4
- `services/generation_service.py` — 2.5, 3.1, 5.1
- `services/analysis_service.py` — 4.3
- `ai/prompts/builder.py`, `ai/prompts/options.py`, new `ai/prompts/edit_planner.py` — 3.2, 3.3
- `ai/providers/gemini_provider.py` — 3.5
- `cache/*`, `middleware/rate_limit.py` — 1.6, 4.1
- `repositories/generation_repository.py` — 4.2
- `routers/history.py`, `routers/projects.py` — 4.1, 4.4, 4.5

Frontend
- `api/client.ts` — 1.4, 1.5
- `api/queries.ts` — 1.4, 1.7, 2.1
- `api/types.ts` — 1.4
- `utils/ids.ts` (new)
- `pages/AnalysisPage.tsx` — 1.4, 2.2
- `pages/ResultsPage.tsx` — 1.4, 2.1, 2.2, 3.4, 3.6
- `components/refine/DesignEditorPanel.tsx` — 3.1
- `components/results/RecommendationPanel.tsx` — 5.1
- `components/layout/GlobalSearch.tsx`, `components/command/CommandPalette.tsx`, `components/history/HistoryCard.tsx` — 1.4
- `main.tsx` (QueryClient defaults) — 1.7

---

## 7. Acceptance tests (all must pass before you report done)

**Automated (Playwright against the deployed or local stack, with a test Firebase user):**
1. Collect `page.on('console')` and `page.on('requestfailed')` for these flows: sign in → upload → analysis → results → edit → history → settings → open a deleted project URL. **Assert zero console messages of type `error`/`warning` and zero failed requests** (the deleted-project page may show a 404 UI but must not log errors beyond the single expected 404 handled in code; make the client treat 404 as data, not a console error).
2. No request URL ever matches `/(NaN|undefined|null)`.
3. Create a design; the page navigates to `/results/{integer}` automatically with no reload; the stepper moves through real stages and the result appears without a manual refresh.
4. Edit test with the **exact** prompt: `replace the table with a glass table and only a coffee mug on it, then change all sofa colour to green and make the rug red with a pattern`. Expected: planner returns 3 edits; both sofas green; glass table with exactly one mug; red patterned rug; walls, windows and camera unchanged; `edit_report.unmet` empty or shown to the user. The new version is built from the previously displayed version (check `parent_generation_id` and that the downloaded base image key equals the parent's variation key).
5. Edit an edit (v3 from v2): confirms v2's changes persist.
6. Kill the backend process mid-job: within the sweeper window the row becomes `failed/TIMEOUT` and the UI shows the failure state (no infinite spinner).
7. Failed refinement → "Try again" re-runs `/refine` with the same instruction against the parent.

**Backend tests (pytest):**
- CORS: preflight and a 500 error response both carry `Access-Control-Allow-Origin` for `https://roomcanvasai.vercel.app` and a `roomcanvas-git-x-y.vercel.app` preview, and none for `https://evil.example`.
- `GenerationOut.project_id == root_id or id` for roots and children.
- Refine IDOR: another user's generation id → 404.
- Planner fallback splitter returns 3 edits for the test prompt; "all sofas" → `scope="all"`.
- Cache: after a refine completes, `GET /history?limit=8` reflects the new version immediately.
- Duplicate project returns 201 and copies variations.
- `alembic upgrade head` on an empty Postgres and on the existing production schema both succeed; `alembic check` shows no pending diffs.

**Manual checks:**
- `curl` commands from 1.1 return 200 with the CORS header, repeatedly, including after 20 minutes idle (proves the keep-alive works).
- Render logs show no `Task exception was never retrieved`, no `DuplicatePreparedStatementError`, no startup warnings except missing optional keys.

---

## 8. Do-not list

- Do not add `no-cors` fetches or catch-and-ignore around API calls to "hide" console output.
- Do not raise timeouts as the fix for stuck jobs; fix polling, durability and the crashes above.
- Do not keep the generic *"Do not change any other elements"* line in multi-edit prompts.
- Do not edit the original photo for refinements; always use the version being viewed.
- Do not ship without the migrations — `create_all` does not alter existing tables.
