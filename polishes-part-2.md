# RoomCanvas polishes — Part 2 of 2

**This part:** the Gemini plan (which models, what is free), prompts, image quality, jobs, data/API, new backend features, and deployment on Render + Vercel.
**Part 1** has the screens and words. IDs like `B-05` or `R-09` point to Part 1.

Same rules as Part 1, section 0: small phases, exact files, additive changes, app builds after every phase. Tags: **[P0]** fix before demo, **[P1]** big effect, **[P2]** polish, **[P3]** later. **(verify)** = check in the running app or AI Studio first.

---

## 0. The most important finding: Gemini's free key cannot make images

I checked Google's current pricing page (`ai.google.dev/gemini-api/docs/pricing`) and newer trackers.

- **Free tier = text and photo-reading models only.** Free of charge: `gemini-3.5-flash`, `gemini-3.1-flash-lite`, `gemini-3-flash-preview`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`, Gemma 4.
- **Image models have no free tier in the API:** `gemini-3.1-flash-image`, `gemini-3-pro-image`, `gemini-2.5-flash-image`, and Imagen 4 all show "Free Tier: Not available". Newer trackers (Nov 2026) say the same about the newest Nano Banana models. Old blog posts that promise "500 free images a day" are out of date.
- Free limits per model are **not published in the docs**. Look at your own project on `aistudio.google.com/rate-limit`.
- Free-tier content may be used by Google to improve its products. Paid tier: not used. (Tell users, see PV-08.)
- Paid is prepaid credit (one tracker says a minimum of $5, **verify**). Google Cloud credits can be used for the Gemini API (official billing FAQ). If you have free-trial credit on a Cloud account, that counts.

**What this means for your demo:** with only a free AI Studio key, the *scan* step works, but the *picture* step will fail. Your current registry labels `gemini-2.5-flash-image` and `gemini-3.1-flash-image` as "Free". That label is wrong and will confuse people (BE-02).

### The answer to "which model should I use?"

| Job | Use | Cost | Why |
|---|---|---|---|
| **Look at the photo** (scan) | `gemini-3.1-flash-lite` | Free | Fast, cheapest, handles photos, already your default. |
| Scan backup 1 | `gemini-3.5-flash` | Free | Smarter, slower, free quota is probably smaller. |
| Scan backup 2 | `gemini-2.5-flash-lite` | Free | Older but stable. Don't use `gemini-2.5-flash` as the default: a tracker says it is being retired around 1 Dec 2026 **(verify at `ai.google.dev/gemini-api/docs/deprecations`)**. `gemini-2.0-flash` is already shut down (1 Jun 2026). |
| **Make the picture** (default) | `gemini-3.1-flash-image` | $0.067 per 1K image (official) | Better at following edit instructions. |
| Picture, cheaper | `gemini-2.5-flash-image` | $0.039 per image (official, up to 1024 px) | Cheapest official lane. |
| Picture, check if you have it | `gemini-nano-banana-2.1` | reported ~$0.034 per 1K (third-party, **verify**) | The current default in Google's image docs. Use it if it shows in your AI Studio model list. |
| Shopping list from the final picture | same as scan (free) | Free | Text model reads the result. |

**Do this before choosing:** run the same 6 test pictures through the two picture models (TS-04). It costs about $0.25 to $0.40 and tells you which one looks better for rooms. Pick on what you see, not on a blog.

**Cost per design = one picture ($0.039 to $0.067) + two free text calls.** About 75 designs per $5 on `gemini-3.1-flash-image`, about 125 on `gemini-2.5-flash-image`. Set a Google Cloud budget alert at $5 and $10 (OP-09).

### Three ways to run the demo (pick one, build the other two as backup)

- **Plan A, live and cheap (recommended):** one billed Gemini key on the server (`PLATFORM_GEMINI_API_KEY`), with caps per user and per day (PV-03). Budget about $2 to $5 for the whole demo.
- **Plan B, zero spend:** **Showcase mode** (FT-06). Scan runs live on the free key. The "picture" step returns pre-made results for the 3 sample rooms. Looks live, costs nothing, can't fail.
- **Plan C, last resort:** a recorded 90-second screen video + the pre-made gallery. Keep it on your phone.

---

## 1. Confirmed backend bugs

**BE-01 [P0] Gemini pictures can never be saved.**
`gemini_provider._run_gemini_generation` returns `data:image/png;base64,...`. `GenerationService` then calls `StorageService.download_and_save(output_url)`, which uses `httpx.get(url)`. `httpx` can't fetch `data:` URLs. So the Gemini image path fails at the save step.
Fix: providers return **bytes + mime type**, not URLs (PV-04). One save function takes bytes. Replicate downloads its URL into bytes first.

**BE-02 [P0] The model registry is wrong or misleading.** `ai/models_registry.py`
- Badges say "Free" for image models that need billing.
- `gemini-3.1-pro` is probably not a real id (the docs list `gemini-3.1-pro-preview`). `gemini-3-pro-image-preview` should be checked against `gemini-3-pro-image`. **(verify)**
- Replicate list has `google/imagen-4` and `flux-1.1-pro`. `ReplicateProvider` always sends `input_image` + `aspect_ratio: match_input_image`. Only Flux Kontext takes that input. The others are text-to-image or use different field names, so they will error or ignore the room photo. **(verify each model's input fields on Replicate)**
- `main.py` lifespan raises `ValueError` and stops the app if a default model isn't in the registry. A stale model id can stop a deploy.
Fix: PV-02. Add capability flags, fix labels, and turn startup failures into warnings.

**BE-03 [P0] Phone photos can end up sideways.**
`resize_for_upload` and `StorageService.save_upload` re-encode with Pillow but never call `ImageOps.exif_transpose`. Many phone photos carry an orientation tag. After re-encoding, the tag is gone and the picture is rotated wrong.
Fix: call `ImageOps.exif_transpose(img)` right after opening, before resizing (IM-01). Test with a photo that has orientation 6 or 8.

**BE-04 [P0] The user's choices are probably dropped on every run.**
`build_full_prompt` trims the prompt when `estimate_tokens(final) > 480`, and the trim removes the whole customization clause (must have, avoid, colour, budget, lighting, room size). The base parts alone (composition rules + AI redesign prompt + architecture hints + object list + quality text + design principles) are roughly 500 to 700 words, so the trim almost always fires. The only sign is a warning in the log. **(verify: search your logs for "near Kontext's 512 limit")**
Fix: the new builder (PR-02) never drops user input, reports what was applied, and keeps each prompt inside its own budget.

**BE-05 [P0] Raw provider errors reach the user.**
`generation_service` builds `"Provider: ... | Model: ... | Status: ... | Error: ..."` and stores it in `generation.error`. Fix: PV-05 (error codes + human messages). Raw detail goes to the log and a hidden `error_detail` column only.

**BE-06 [P0] The library hides unfinished and failed projects, and is slow.**
`list_projects` skips any project with no completed version, loads every root, and calls `get_children` recursively for each (many queries). It loads all rows, then slices to `limit`.
Fix: add `root_id` on every generation (API-01), one grouped query, server-side filters and cursor paging (API-02). Keep in-progress and failed projects in the list.

**BE-07 [P1] Renaming overwrites the room type.**
`PATCH /history/{id}` writes the new name into `room_type_detected`. That column is also used for search, filters and prompts. Fix: new `title` column (API-01). Keep `room_type_detected` as detected data only.

**BE-08 [P1] Refinement ignores the style and the analysis.**
`build_refinement_prompt` takes `analysis_data` and `customization.style_override` but uses neither. A style change in the edit panel has no effect (B-05). Fix: PR-08 routing: edits go to refine, style changes go to generate from the original.

**BE-09 [P0] No platform key path, even though the config has one.**
`config.py` says "Fallback AI Provider Keys (for users without BYOK)" but `get_text_provider` and `get_image_provider` raise unless the user saved a key. Fix: PV-03.

**BE-10 [P1] History list can show "Generating" for up to 60 s after it finished.**
`run_generation_task` never clears the history cache when it finishes. Fix: call `invalidate_history_cache(user_id)` at the end of both generation and refinement tasks (success and failure).

**BE-11 [P1] `/api/health` calls Gemini and Replicate every time.**
`check_health` runs `verify_provider_keys()` (two outside requests) on every call, with `no-store`. `useHealth` polls every 30 s, and the self-ping calls it every 10 min. That wastes quota and slows the check. Fix: OP-01.

**BE-12 [P1] Rate limits don't work as intended.**
`RateLimiter` keys on a hash of the `Authorization` header. A Firebase token changes about every hour, so the limit resets. For signed-out routes it uses `request.client.host`, which on Render is the proxy, so everyone shares one limit.
Fix: key on `current_user.id` when known, else the real client IP. Set `FORWARDED_ALLOW_IPS=*` for gunicorn/uvicorn so `request.client.host` is the real IP (OP-02).

**BE-13 [P1] Storage client is created at import time.**
`storage_service.py` runs `create_client(settings.SUPABASE_URL, ...)` at the top. With empty env vars the app crashes on import. Fix: create it lazily on first use, and report a clear error.

**BE-14 [P1] Scan cache key includes the style.**
`cache_key = f"analysis:{image_hash}:{effective_style}"`. The room scan doesn't depend on style, so the same photo is scanned again for every style. Fix: key on the image hash (and scan prompt version) only.

**BE-15 [P2] Full prompts, including user notes, are logged at INFO.**
Fix: log prompts at DEBUG only, never log API keys, and log the `PromptReport` summary (counts, applied, dropped) at INFO.

**BE-16 [P2] Seeds are fake for Gemini.**
Gemini generation makes up a random `seed` and stores it, but it is not sent to the model. Fix: store `seed = NULL` for Gemini. Don't show it anywhere.

---

## 2. Gemini and providers

**PV-01 [P0] Pick the models above and make them config.**
Env vars (defaults in `config.py`, listed in OP-04):
```
GEMINI_SCAN_MODEL=gemini-3.1-flash-lite
GEMINI_SCAN_FALLBACKS=gemini-3.5-flash,gemini-2.5-flash-lite
GEMINI_IMAGE_MODEL=gemini-3.1-flash-image
GEMINI_IMAGE_FALLBACKS=gemini-2.5-flash-image
GEMINI_IMAGE_SIZE=1K
```
At startup call `client.models.list()` once (free). Log which configured ids exist. A missing id disables that model with a warning. It must never stop the app. If the primary scan or image model returns "model not found" at runtime, move to the next in the fallback list and remember the bad one for 10 minutes.

**PV-02 [P0] Rewrite the registry with capabilities.**
```python
MODELS = {
  "gemini": {
    "scan": [
      {"id": "gemini-3.1-flash-lite", "label": "Gemini 3.1 Flash-Lite", "tier": "free"},
      {"id": "gemini-3.5-flash",      "label": "Gemini 3.5 Flash",      "tier": "free"},
      {"id": "gemini-2.5-flash-lite", "label": "Gemini 2.5 Flash-Lite", "tier": "free"},
    ],
    "image": [
      {"id": "gemini-3.1-flash-image", "label": "Nano Banana 2", "tier": "paid", "price_note": "about $0.067 per picture",
       "image_size": ["0.5K","1K","2K","4K"], "max_input_images": 14},
      {"id": "gemini-2.5-flash-image", "label": "Nano Banana",   "tier": "paid", "price_note": "about $0.039 per picture",
       "image_size": [],  "max_input_images": 14},
      # add gemini-nano-banana-2.1 if it appears in your model list
    ],
  },
  "replicate": {
    "image": [ {"id": "black-forest-labs/flux-kontext-pro", "label": "Flux Kontext Pro", "tier": "paid", "edit": True} ],
  },
}
```
Rules: `tier` is `free` or `paid` (never "Free" on an image model). Only list models that can **edit a given photo**. Remove Imagen 4 and Flux 1.1 Pro. Add Flux 2 only after you check its input fields. The frontend `Advanced` model picker reads this list, so it never offers a model that can't work. Drop Groq from the default setup (extra moving part for the demo); keep the code, hide it behind `ENABLE_GROQ=false`.

**PV-03 [P0] Platform key + safe caps (this is what makes the demo work for anyone).**
- New env: `PLATFORM_GEMINI_API_KEY` (your billed key), `PLATFORM_ENABLED=true`.
- Resolution order for every AI call: user's own key (BYOK) → platform key if allowed → clear error `NEEDS_KEY`.
- Caps (all env, all enforced in Redis with a daily TTL key, in-memory fallback):
  - `PLATFORM_DAILY_PER_USER=3` designs per user per day.
  - `PLATFORM_DAILY_GLOBAL=40` designs per day for everyone.
  - `PLATFORM_REQUIRE_VERIFIED_EMAIL=true` (use Firebase `email_verified`).
  - `PLATFORM_KILL_SWITCH=false` (set to `true` to stop all platform spend at once, no deploy needed if read from Redis).
- `GET /api/usage` returns `{ source: "own_key" | "platform", used_today, limit_today, resets_at }`. Frontend shows `2 of 3 free designs left today` (Part 1 K-01, V-02).
- On cap: error `APP_LIMIT` with the reset time. Offer "Use your own key".
- Count a design only when the image call succeeds.
- Edits (refine) count as designs.

**PV-04 [P0] Rewrite `GeminiProvider` (scan, image, describe).**
Split into two small classes sharing one client: `GeminiTextProvider` (scan, describe) and `GeminiImageProvider` (edit). Both use the async client (`client.aio.models.generate_content`) instead of `asyncio.to_thread(sync call)`.

Image edit skeleton:
```python
async def edit(self, image_bytes: bytes, mime: str, prompt: str, aspect_ratio: str,
               extra_images: list[bytes] = ()) -> GeneratedImage:
    parts = [types.Part.from_bytes(data=image_bytes, mime_type=mime)]
    parts += [types.Part.from_bytes(data=b, mime_type="image/jpeg") for b in extra_images]
    parts.append(prompt)
    cfg = types.GenerateContentConfig(
        response_modalities=["IMAGE"],                      # (verify per model; some need ["TEXT","IMAGE"])
        image_config=types.ImageConfig(aspect_ratio=aspect_ratio,
                                       **({"image_size": self.size} if self.supports_size else {})),
    )
    resp = await self.client.aio.models.generate_content(model=self.model, contents=parts, config=cfg)
    block = getattr(getattr(resp, "prompt_feedback", None), "block_reason", None)
    if block: raise ProviderError("SAFETY_BLOCKED", ...)
    for cand in (resp.candidates or []):
        for p in (cand.content.parts or []):
            if getattr(p, "inline_data", None) and p.inline_data.data:
                return GeneratedImage(bytes=p.inline_data.data, mime=p.inline_data.mime_type or "image/jpeg")
    raise ProviderError("NO_IMAGE", ...)   # text-only reply or empty: retry once with a simpler prompt
```
Facts to use (from Google's image docs): the model keeps the input image size or otherwise makes a 1:1 square, so **always set `aspect_ratio` to the closest supported ratio to the original** (supported: 1:1, 1:4, 1:8, 2:3, 3:2, 3:4, 4:1, 4:3, 4:5, 5:4, 8:1, 9:16, 16:9, 21:9). Up to 14 input images are allowed (inspiration photo, FT-04). The API often returns JPEG bytes, so read `mime_type` instead of assuming PNG. `image_size` only exists on some models (see registry flags). Edit prompts that end with "Do not change any other elements of the image" are the pattern in Google's own examples.
Scan call: `response_mime_type="application/json"`, `response_schema=ScanResult` (Pydantic model, PR-06), `temperature=0.2`, thinking turned down to minimum if the model supports it (`thinking_budget` for 2.5, `thinking_level` for 3.x, **verify the field for your SDK version**). Use `response.parsed`, fall back to `json.loads(response.text)` and validate with Pydantic. Reject and retry once on invalid JSON.

**PV-05 [P0] Error taxonomy.** One function `map_provider_error(exc, provider, model, kind) -> AppError(code, user_message, can_retry, detail)` used by every provider.

| Code | When |
|---|---|
| `KEY_INVALID` | 400/401 "API key not valid", 403 permission denied |
| `IMAGE_NEEDS_BILLING` | image model + 429/403 with quota/limit 0, or "billing" in the message. **Test once with a free key and save the real response as a test fixture.** |
| `RATE_LIMIT` | 429 with a real quota (use `retryDelay` if given) |
| `NO_CREDIT` | Replicate 402 |
| `MODEL_UNAVAILABLE` | 404 or "model not found". Try the fallback model first. |
| `PROVIDER_DOWN` | 500/503/"overloaded" after retries |
| `TIMEOUT` | timeouts |
| `SAFETY_BLOCKED` | block reason, `finish_reason` in the safety group, prohibited content |
| `NO_IMAGE` | reply had no image |
| `BAD_IMAGE` | file can't be read |
| `APP_LIMIT` | our own rate/quota limit |
| `UNKNOWN` | anything else |

Store `error_code`, `error_message` (human, from Part 1 V-06 plus the 3 new ones below), and `error_detail` (raw, internal) on the generation. The API returns the first two only.
```
IMAGE_NEEDS_BILLING  Your Gemini key is on the free plan, and free keys can't make pictures. Turn on billing in Google AI Studio (a few dollars of prepaid credit is enough), or use the free demo designs.   [Open AI Studio]  [Use demo]
MODEL_UNAVAILABLE    The AI model we tried isn't available right now. We switched models; please try again.
NO_IMAGE             The AI answered with text but no picture. Try again.
```

**PV-06 [P1] Key test with honest status.** `POST /api/user-keys/test { provider }`:
- Text test: a tiny scan-model call ("reply with the word ok"). Free. Returns `text_ok`.
- Picture test: **never automatic** (it costs money). A separate button `Test making a picture (about 4 cents)` runs a real edit on a built-in 256 px sample and returns `image_ok`.
- Save `text_ok`, `image_ok`, `tested_at` on the key row. The settings screen shows `Reads photos: ✓ free` and `Makes pictures: ✓ / ✗ needs billing / not tested`.
- Also mark `image_ok = true` after any successful real generation.

**PV-07 [P1] Retry and backoff that fits free limits.**
- Retry only 429/5xx/timeouts, max 2 retries.
- On 429, wait the `retryDelay` Google returns (cap at 20 s). If the quota is 0, do not retry (see `IMAGE_NEEDS_BILLING`).
- A shared `asyncio.Semaphore(2)` per process for platform-key calls, so a burst of users doesn't trip RPM limits.
- Scan results are cached by image hash (BE-14), which saves free quota.
- Total time budget per design: 120 s. After that `TIMEOUT`.

**PV-08 [P1] Tell people about free-tier data use.** Free Gemini keys: Google may use what you send to improve its products. Add one line to the key setup card (Part 1 K-01) and to the Privacy page: `If you use a free Gemini key, Google may use your photos to improve its products. A key with billing turned on doesn't.` Platform-key calls run on your billed project.

---

## 3. Jobs, stages and recovery

**JB-01 [P0] Real stages.** Add `stage` (string) and `stage_started_at` to generations. Values: `queued → uploading → scanning → designing → saving → listing → done`. The task updates them at each step. `GET /history/{id}` returns `stage`, `stage_started_at`, `error_code`, `error_message`. Part 1 G-01 shows them.

**JB-02 [P1] Make "analysis" real again.**
Today `/analyze` only registers the upload and returns empty data. Change it:
1. `POST /analyze` saves the photo (fixing orientation, IM-01), computes the hash, and runs the **scan** (free model, ≤ 12 s timeout). It returns the real `ScanResult` plus `photo_issues`.
2. If the scan fails or times out, it still returns `analysis_id` with `scan: null` so the user can go on (skip scan).
3. `POST /generate` uses the scan and the user's keep/change/remove choices (CU-06).
Frontend: show "Looking at your room" with the scan result in the Details step (Part 1 C-01 section 3). Keep the old response fields (empty defaults) so nothing breaks.

**JB-03 [P0] Stuck-job sweeper.** `BackgroundTasks` run inside the web process. If Render restarts, the job vanishes and the row stays `pending` forever.
On startup and every 2 minutes: mark generations in `pending/analyzed` older than 10 minutes as `failed` with `TIMEOUT`, then invalidate history cache. Frontend shows the slow warning at 3 min (Part 1 G-06).

**JB-04 [P1] Cancel.** `POST /generate/{id}/cancel`: set `status=cancelled`. The task checks this flag between steps and before saving. If the provider call already ran, discard the result and don't count it against the daily cap. (You can't stop the provider's own work; say so in a code comment.)

**JB-05 [P1] Resume and polling.** Keep polling (`usePollGeneration`) but 1.5 s for the first 20 s, then 3 s, then 6 s. The result of `GET /history/{id}` for in-progress items is never cached. Frontend resumes by id from the URL (Part 1 B-04). Optional: an SSE endpoint exists in the README but the app doesn't use it. Either remove the claim from the README or finish it later.

---

## 4. Customization v2 (data)

Part 1 section C is the screen. This is what the backend accepts.

**CU-01 [P0] New options model (versioned, all optional).**
```python
class DesignOptions(BaseModel):
    v: int = 2
    room_type: Literal["living_room","bedroom","dining_room","kitchen","home_office","kids_room","entryway","other"] | None = None
    change_level: Literal["light","balanced","full"] = "balanced"
    style_id: str | None = None
    accent_style_id: str | None = None          # mix two styles (CU-04)
    style_text: str | None = Field(None, max_length=80)   # "like a small boutique hotel"
    moods: list[str] = []                       # max 3, from a fixed list
    colors: list[str] = []                      # max 3, names or hex
    wall_color: str | None = None              # None = keep
    lighting: Literal["keep","warm","cool","daylight"] = "keep"
    must_have: list[str] = []                  # max 6, each max 30 chars
    avoid: list[str] = []                      # max 6
    keep_items: list[str] = []                 # from scan names
    remove_items: list[str] = []
    household: list[Literal["kids","pets","work_from_home","older_people"]] = []
    room_width_ft: float | None = Field(None, ge=3, le=60)
    room_length_ft: float | None = Field(None, ge=3, le=60)
    notes: str | None = Field(None, max_length=300)
    currency: str | None = None                # "INR", "USD" ... for the shopping list
    inspiration_image_id: int | None = None
```
Keep the old `CustomizationOptions` accepted (map: `must_have_furniture`→`must_have`, `color_preference`→`colors[0]`, `budget_tier`→ dropped into `cost_feel` hint, `lighting_preference`→`lighting`, `avoid`→`avoid`, `style_override`→`style_id`). Save the options used on each generation (`options_json`) so "Edit" can start from them (Part 1 C-04).

**CU-02 [P0] Validate and clean everything.** Trim, collapse spaces, strip control characters and any line that looks like an instruction to the AI ("ignore the above", "you are now"). Limits as in the model. Reject, don't silently cut, anything over the limit with a clear 422 message. Lists are de-duplicated and case-folded. Conflicts (same item in `must_have` and `avoid`, or a `keep_item` also in `remove_items`): return 422 `OPTION_CONFLICT` with the item name, and the UI shows it inline (Part 1 C-01).

**CU-03 [P1] Moods and household map to short phrases** (fixed server-side table, not free text):
```
cosy → "warm, soft and cosy"             bright_airy → "bright and airy"      calm → "calm and uncluttered"
bold → "confident, strong colour"       warm → "warm tones"                  minimal → "minimal, few objects"
luxurious → "polished, rich materials"
kids → "tough, easy-clean fabrics and rounded corners"   pets → "scratch-resistant fabrics, no fragile items at floor level"
work_from_home → "a proper desk and good task light"      older_people → "stable furniture with clear walking paths, no low seats"
```

**CU-04 [P1] Mix two styles and custom styles.** `accent_style_id` adds at most 2 pieces and 1 colour from the accent style's pack. `style_text` is used only when `style_id` is empty. Never allow both a free-text style and two styles at once.

**CU-05 [P0] Change level is the core control (and fixes "rearrange a bit").** It replaces the current rule "always remove every movable object" (`removal_hints` in `build_generation_prompt`).
- `light`: keep every piece where it is; change colours, fabrics, rugs, curtains, decor.
- `balanced`: keep the main pieces, allow moving them and swapping a few, remove clutter.
- `full`: replace furniture and layout.
Only objects in `remove_items` (plus clutter, at `balanced` and `full`) are removed. Never remove `keep_items`.

**CU-06 [P1] Keep / Change / Remove from the scan.** The scan returns `objects` (PR-06). The UI sends `keep_items` and `remove_items` using the scan's names. Anything else is "Change" (at `balanced`/`full`) or stays (at `light`). If there is no scan (skipped or failed), these lists are empty.

**CU-07 [P1] Room-aware lists.** The chips for `must_have` and `avoid` come from the server (`GET /api/options/{room_type}`), not copied into two frontend files. Example:
```
living_room: Sofa, Armchair, Coffee table, TV unit, Bookshelf, Rug, Curtains, Plants, Floor lamp
bedroom:     Bed, Bedside tables, Wardrobe, Dresser, Reading chair, Rug, Curtains, Mirror, Plants
dining_room: Dining table, Chairs, Sideboard, Pendant light, Rug
home_office: Desk, Office chair, Shelves, Desk lamp, Plants, Pin board
kids_room:   Bed, Study table, Toy storage, Bookshelf, Rug
kitchen:     (limited: Dining stool, Pendant light, Plants, Rug)   # cabinets are built in, not changed
avoid (all): Dark colours, Glass surfaces, Open shelving, Heavy curtains, Bright colours, Patterns, Carpet, Clutter, Plastic
```

**CU-08 [P1] Remember choices.** Add `preferences_json` on the user: last `moods`, `colors`, `avoid`, `household`, `currency`, `units`, `change_level`. `GET/PUT /api/me/preferences`. The create screen pre-fills from it (Part 1 C-04). Only non-sensitive fields.

---

## 5. Prompt system v2

### PR-01 [P0] Principles (why the old prompts feel generic and break)

1. Too long and too negative. About 20 lines of "MUST NEVER change" plus a second AI-written paragraph. Image models follow a short, clear edit better. Say what stays the same once, in plain words.
2. Two prompt layers. Gemini text writes a `redesign_prompt`, then code wraps it. The first layer adds randomness and drifts away from the user's choices. Build the prompt **in code** from structured data (PR-03). Use the scan only for facts (room type, objects, light).
3. "Architectural visualization quality", "real-estate renders", "high-end" push the model toward a glossy 3D look. Ask for a normal phone photo (PR-10).
4. Styles describe a living room only (sofa, coffee table). A bedroom gets a sofa (PR-05).
5. It removes every movable object every time, so "rearrange a bit" is impossible (CU-05).
6. User choices are silently dropped (BE-04).

### PR-02 [P0] One builder with a budget and a report
`ai/prompts/builder.py`:
```python
def build_design_prompt(provider: str, opts: DesignOptions, style: StylePack, scan: ScanResult | None) -> BuiltPrompt
@dataclass
class BuiltPrompt:
    text: str
    applied: list[str]      # ["keep: brown sofa", "avoid: dark colours", "notes"]
    dropped: list[str]      # anything that didn't fit (should be empty)
    words: int
    version: str            # "v2"
```
- Sections are assembled in this **priority order**: 1 task line, 2 what stays the same, 3 change level, 4 user requirements (keep/remove/must/avoid/notes/household/size/lighting/colours), 5 style pack, 6 realism line.
- Budgets (words): Gemini image **≤ 320**, Replicate Kontext **≤ 120**. If over budget, shorten in this order: style pack items (3 → 2 → 1), realism line, mood phrases. **Never** drop section 4. If it still doesn't fit, return `dropped` and the UI shows "Couldn't fit: ..." (Part 1 C-05).
- Save `prompt_text`, `prompt_version`, `prompt_report_json` on the generation. The API returns `applied` and `dropped`.
- Replace `sanitize_prompt` use: user text goes inside quotes and is marked as the person's preference, never as a system instruction.
- Delete: `COMPOSITION_LOCK_V1`, `QUALITY_SUFFIX`, `DESIGN_PRINCIPLES`, `build_customization_clause`, the "transform → change" regex, the `removal_hints` block. Keep `is_removal_instruction` logic only for refine (PR-08).

### PR-03 [P0] Gemini image prompt (default). Copy-ready template
```
Edit this photo of a {room_label}. Return one edited photo.

KEEP THE SAME
The room and the photo itself: walls, windows, doors, ceiling, floor, built-in items,
camera position, angle and lens, and the direction and colour of the light.
Do not change any other elements of the image.

CHANGE  ({change_level_label})
{change_level_text}

STYLE: {style_name}
{style_feel} Colours: {palette_words}. Materials: {materials}.
Typical pieces for a {room_label}: {room_items}.
{accent_style_line}

THE PERSON ASKED FOR
{requirements}

HOW IT SHOULD LOOK
A normal photo taken on a phone in a real home. Light matches the original photo.
Real materials with small imperfections: fabric creases, soft shadows under furniture,
a little texture. Furniture is a realistic size for this room. No text, logos,
watermarks or people. Not glossy, not a 3D render, not a magazine shoot.
```
`change_level_text`:
```
light:    Keep the furniture where it is. Change colours, fabrics, rugs, curtains and decor to suit the style.
balanced: Keep the main furniture. You may move pieces to improve the layout and swap a few pieces and decor to suit the style. Remove clutter.
full:     Replace the furniture and decor with new pieces in this style and choose a sensible new layout. Remove clutter.
```
`requirements` lines (include only the ones that are set):
```
Keep exactly as they are: {keep_items}.
Remove completely and fill the space with the same floor and wall as around it: {remove_items}.
Must include: {must_have}.
Do not use: {avoid}.
Main colours: {colors}.            Walls: keep the current colour.  |  Paint the walls {wall_color}.
Lighting: keep the original.       |  Make the lighting {warmer/cooler/more like daylight}.
Mood: {mood_phrases}.
Practical needs: {household_phrases}.
The room is about {w} by {l} ft, so keep furniture in proportion.
The person also wrote: "{notes}"
```
Set `aspect_ratio` from the original (PV-04). Ask for **one** image.

### PR-04 [P1] Replicate (Flux Kontext) prompt. Short version, ≤ 120 words
```
Edit this photo of a {room_label}. {change_level_sentence}
Keep the room exactly as photographed: same walls, windows, doors, floor, ceiling, camera angle and lighting.
Style: {style_name}, {style_feel_short}. Colours: {palette_words}. Pieces: {2_room_items}.
{requirements_short}
It should look like a normal phone photo of a real room. Real materials, soft shadows, nothing glossy.
```
`requirements_short` keeps all of section 4 but in one line each, no explanations.

### PR-05 [P0] Room-aware style packs
Replace the flat `STYLE_TEMPLATES` / `ADDITIONAL_STYLES` with one shape:
```python
STYLES = {
 "scandinavian": {
   "name": "Scandinavian",
   "tagline": "Light, calm and simple. Pale wood, soft whites, wool and linen.",   # shown in the UI (Part 1 S-01)
   "feel": "Light, calm and simple, with natural wood and soft textures.",          # used in prompts
   "best_for": ["Small rooms", "Lots of daylight"],
   "palette": [{"name":"warm white","hex":"#F4F1EA"},{"name":"pale oak","hex":"#D8C3A5"},
               {"name":"mist grey","hex":"#B8BEC2"},{"name":"sage green","hex":"#9CAF88"}],
   "materials": ["pale oak","wool","linen","matte ceramic"],
   "cost_feel": "lower",
   "rooms": {
     "living_room": ["pale oak coffee table","cream wool armchair","low sofa with slim legs","paper pendant light"],
     "bedroom":     ["low pale oak bed","linen bedding in white and sage","round bedside tables","woven rug"],
     "home_office": ["light oak desk","simple wooden chair","wall shelves","small plant"],
     "dining_room": ["round oak table","wishbone-style chairs","simple glass pendant"],
     "_default":    ["pale wood furniture","wool throw","linen curtains","a few plants"]
   }
 },
 ...
}
```
Rules for writing packs: every item is something you can photograph, in everyday words, 3 to 5 per room; palette names are plain colour names, not brand names; keep the 10 current styles first (convert `STYLE_TEMPLATES` + `ADDITIONAL_STYLES`, drop the budget tags), then add the new ones from Part 1 S-05. For a room not in `rooms`, use `_default`. For `kitchen`, only decor, stools, lighting and plants (cabinets are built in). `GET /api/styles` returns `id, name, tagline, best_for, palette, cost_feel, examples` (examples come from the static manifest, Part 1 S-03). The prompt builder reads `feel`, `materials`, `rooms`.

### PR-06 [P1] Scan prompt and schema (free text model)
```python
class SceneObject(BaseModel):
    name: str                       # "sofa"
    kind: Literal["movable","built_in"]
    where: str                      # "left wall, facing the window"
    note: str | None = None         # "brown leather, 3 seats"
class ScanResult(BaseModel):
    room_type: Literal["living_room","bedroom","dining_room","kitchen","home_office","kids_room","entryway","other"]
    confidence: float
    objects: list[SceneObject] = Field(default_factory=list, max_length=20)
    light: str                      # "daylight from a window on the right; warm ceiling light"
    camera: str                     # "eye level, from a corner, wide angle"
    clutter: Literal["low","medium","high"]
    open_floor_pct: int
    photo_issues: list[Literal["dark","blurry","too_close","cut_off","people_visible","too_small"]] = []
    notes: str | None = None
```
Prompt:
```
Look at this room photo and fill in the JSON. Be literal. Only list what you can see.
- room_type: pick one.
- objects: up to 20. kind = built_in only for things fixed to the building
  (windows, doors, fitted cupboards, radiators, ceiling fans, fireplaces). Everything else is movable.
- light: where the light comes from.
- camera: height and angle.
- photo_issues: only real problems.
- notes: one short sentence a designer should know (under 40 words).
Do not suggest a design. Do not give prices.
```
No prices, budgets, dimensions or palettes in the scan any more (they were guesses about the old room, see FT-01). Keep `analysis_json` for old rows; write the new scan to `scan_json`.

### PR-07 [P1] "Describe the final picture" prompt (shopping list, free text model)
Input: the **generated** image. Output schema:
```python
class DesignItem(BaseModel):
    name: str; description: str                # "round oak coffee table, about 80 cm wide"
    price_min: float; price_max: float         # in the requested currency
    search_query: str                          # "round oak coffee table 80cm"
class DesignDescription(BaseModel):
    summary: str                               # under 30 words
    items: list[DesignItem] = Field(max_length=12)
    colors: list[str] = []                     # plain colour names
```
Prompt: `List the main furniture and decor you can see in this room photo. Give rough price ranges in {currency} for new, mid-range items in {market_hint}. If you are unsure, give a wide range. Do not name shops. Under 12 items.` `market_hint` comes from the user's currency/locale setting (INR → "India"). Show with the disclaimer from Part 1 V-05.

### PR-08 [P0] Which call does what
| User action | Backend call | Image input | Prompt |
|---|---|---|---|
| First design | `/generate` | original photo | PR-03 / PR-04 |
| Try another take | `/generate` with `parent` and same options, `take += 1` | original photo | same prompt + one variation line (PR-09) |
| Change something (text) | `/refine` | the version being viewed | PR-08 edit template |
| Remove an object | `/refine` | the version being viewed | PR-08 removal template |
| Change style / room type / change level | `/generate` (new branch) | original photo | PR-03 with new options |

Edit template:
```
Edit this photo. {instruction}
Do not change any other elements of the image: keep the room structure, camera angle,
lighting, and everything else exactly as it is.
```
Removal template (shorter than today's):
```
Remove the {object} completely. Fill the space with the same floor, wall and skirting as the area around it.
Do not add anything new. Do not change any other elements of the image.
```
`instruction` is sanitized (CU-02), max 300 chars, put in quotes if it came from free text. Detect removal words only for choosing the template. If the instruction names something in the project's `must_have`, ask the UI to confirm (return a `warnings` list, don't block).

### PR-09 [P1] "Try another take"
Add one line from a **room-aware** variation list (accent material, focal point, textile mood). The old `STYLE_VARIATION_POOLS` mention fireplaces, chandeliers and brick walls for every room. Filter by room type and by `avoid`. Store `take` number. Don't claim a seed.

### PR-10 [P1] Realism rules (for all templates)
- Say "normal phone photo" and name real details (creases, soft shadows, texture). Don't say "photorealistic", "render", "architectural visualization", "high-end", "8K".
- Don't ask for perfection. A lived-in room (a throw, a few books) reads as real.
- Keep the **original light**: say so every time.
- Never put brand names or text on objects.
- If you add post-processing (IM-05), keep it subtle.

### PR-11 [P0] Cleanup list
Remove or replace: `ANALYSIS_PROMPT_V1`, `ANALYSIS_RESPONSE_SCHEMA` (replace with PR-06), `build_generation_prompt`, `build_refinement_prompt`, `build_full_prompt`, the `redesign_prompt` field usage (keep the column for old rows, write the new text to `prompt_text`), `CURRENT_ANALYSIS_PROMPT_VERSION` (bump to `scan-v2`, `design-v2`).

---

## 6. Image quality and files

**IM-01 [P0] Clean the photo when it arrives.** In `save_upload`:
1. `img = ImageOps.exif_transpose(Image.open(...))`
2. Convert to RGB, resize to max 1536 px on the long side (Lanczos).
3. Save JPEG quality 90, progressive.
4. Store `original_width`, `original_height`.
5. Compute the image hash from the cleaned bytes.
Add a test with sample photos that have EXIF orientation 6 and 8 (BE-03).

**IM-02 [P0] Normalize every result to the original's shape.** After the provider returns bytes:
1. Decode, `exif_transpose` (some providers set tags).
2. Compare aspect ratios. If the difference is over 1%, centre-crop to the original ratio.
3. Resize to the original's size (Lanczos). If the result is smaller, upscale gently, never above the original size.
4. Save as JPEG q90. Store `width`, `height`.
Why: Part 1 R-03 shows before and after in one box. If the ratios differ, the picture shifts or crops and the "same room" promise looks false.

**IM-03 [P0] Thumbnails and formats (fixes slow phones).** On every save (original and results) also create:
- `thumb` 480 px wide WebP q75 (under ~40 KB),
- `medium` 960 px wide WebP q80,
- `full` the normalized JPEG.
Add columns for the keys plus `width`/`height` (API-01). Return `thumb_url`, `medium_url`, `full_url`, `width`, `height` in `VariationOut` and `ProjectOut` (keep `image_path` as `full`). Frontend uses `srcset` (Part 1 MOB-06). Remove the `?width=` trick from `resolveImageUrl` (B-10). Set `Cache-Control: public, max-age=31536000, immutable` on uploads (names contain UUIDs, so they never change). Backfill old rows with a one-off script.

**IM-04 [P2] Structure check (optional, cheap).**
Compare the original and the result with simple edge maps (Pillow `FIND_EDGES` on 256 px greyscale, numpy for the correlation). Only look at the ceiling band (top 15%) and the left and right 10% strips, where walls and windows are. Score 0 to 1. Save `structure_score`. If low, the UI shows: `Some walls or windows may have moved. Check the slider, or try another take.` Tune the threshold on the golden set (TS-04). It's a warning, never a block.

**IM-05 [P3] Subtle "photo match".** Optional step: match the result's average brightness and colour cast to the original's (simple per-channel mean/std match on the whole image, blended 30%), add very light grain, and re-encode as JPEG. Off by default behind `POSTPROCESS_PHOTO_MATCH=false`. Test on the golden set; keep only if it helps.

**IM-06 [P2] Private photos.** The bucket is public (`get_public_url`). File names are random UUIDs, so they're hard to guess, but anyone with a link can open a room photo. For v1 say so in the Privacy page. Better: private bucket + signed URLs (1 hour) returned by the API. The frontend already goes through `resolveImageUrl`, so one function change. Public share links (API-05) then use their own short-lived signed URLs.

---

## 7. Data model and API

**API-01 [P0] New columns (all nullable or with defaults; use Alembic).**
`Base.metadata.create_all` does not alter existing tables, and `requirements.txt` has no Alembic. Add `alembic`, create a baseline from the current models, then one migration for these:

| Table | Column | Type | Used for |
|---|---|---|---|
| generations | `root_id` | int, index | project root, no recursion (BE-06). Backfill: root rows = own id, children = their root. |
| generations | `title` | text | project name (BE-07) |
| generations | `favorite` | bool, default false | R-05 |
| generations | `notes` | text | R-13 |
| generations | `change_summary` | text | version label (R-08) |
| generations | `options_json` | text | the options used (CU-01) |
| generations | `scan_json` | text | PR-06 |
| generations | `design_json` | text | PR-07 shopping list |
| generations | `prompt_text`, `prompt_report_json` | text | PR-02 |
| generations | `stage`, `stage_started_at` | text, datetime | JB-01 |
| generations | `error_code`, `error_message`, `error_detail` | text | PV-05 |
| generations | `original_width`, `original_height`, `structure_score` | int, int, float | IM-01, IM-04 |
| generations | `take` | int, default 1 | PR-09 |
| generations | `share_token`, `shared_at` | text unique, datetime | API-05 |
| variations | `thumb_path`, `medium_path`, `width`, `height` | text, text, int, int | IM-03 |
| users | `preferences_json`, `currency`, `units`, `has_seen_tour` | text, text, text, bool | CU-08, K-03, T-01 |
| user_api_keys | `text_ok`, `image_ok`, `tested_at` | bool, bool, datetime | PV-06 |
| usage_daily (new) | `user_id`, `day`, `count` | | PV-03 (or Redis only) |
Make `Generation.model_used` and `redesign_prompt` nullable (today `nullable=False` forces the fake "deferred"/empty values).

**API-02 [P0] Project list with search, filters and paging.**
`GET /api/projects?q=&style=&room=&status=&favorite=&sort=updated_desc&limit=24&cursor=`
Returns `{ items: ProjectOut[], next_cursor }`. One query using `root_id` and a subquery for the latest completed version, `version_count`, and `in_progress` flag. `q` matches title, style, room type, notes. Keep `GET /api/history?limit=` as a thin alias for old clients. Cache per user for 15 s; invalidate when any task changes state (BE-10).

**API-03 [P1] Edit project details.** `PATCH /api/projects/{id}` with `title`, `favorite`, `notes`. Stop using `room_type_detected` for names. `POST /api/history/{id}/select/{variation}` stays but isn't used by the UI after Part 1 R-05.

**API-04 [P1] Generation response additions** (add, don't remove): `stage`, `stage_started_at`, `error_code`, `error_message`, `applied`, `dropped`, `change_summary`, `take`, `structure_score`, image URL fields from IM-03, `design` (parsed `design_json` or null while "listing").

**API-05 [P1] Public share link.**
`POST /api/projects/{id}/share` → `{ token, url }` (random 22-char token). `DELETE` turns it off. `GET /api/shared/{token}` (no sign-in) returns only: original and result URLs (signed if IM-06), style name, room type, created date. No email, notes, options or IDs. Rate limit by IP. The frontend page is `/s/:token` (Part 1 R-06).

**API-06 [P1] Usage.** `GET /api/usage` (PV-03).

**API-07 [P2] Your data.** `GET /api/me/export` (zip: images + JSON, streamed). `DELETE /api/me` deletes the user's rows and their storage files (the delete-all route should also remove storage files; check it does). Typed confirmation is done in the UI.

**API-08 [P1] Keep old clients working.** Version the options with `v`. Accept old payloads. Don't rename existing fields. Add an `X-API-Version: 2` response header so the frontend can detect a stale deploy.

---

## 8. New backend features

**FT-01 [P1] Shopping list from the final picture.** After the image is saved, stage `listing` runs PR-07 with the free text model. Store `design_json`. If it fails, the design is still `completed` and the tab shows "Couldn't make the list. [Try again]". Frontend R-11. Currency from `opts.currency` or user setting.

**FT-02 [P2] Design brief (PDF).** v1 = print stylesheet on a `/results/:id/brief` route (before/after, palette from the picture, shopping list, notes, measurements). No backend work except returning the data. Later: server PDF with `weasyprint` (heavy on free hosting, avoid).

**FT-03 [P3] Two options per request.** `options_count: 1|2` on `/generate`. Two image calls in parallel, two variations on one generation, a pick screen. Costs double and must count twice against caps. Off for the platform key.

**FT-04 [P2] Inspiration photo (Gemini only).** `POST /api/inspiration` stores a small JPEG (max 1024 px). `inspiration_image_id` in options. The Gemini image call adds it as a second image part with this line in the prompt: `The second image is a mood reference only. Take colours, materials and feeling from it. Do not copy its layout or objects.` Hide for Replicate. Count 1 design.

**FT-05 [P1] Currency and units.** `users.currency`, `users.units`. Backend only needs them for PR-07 and for rounding. Formatting happens in the frontend with `Intl.NumberFormat`.

**FT-06 [P0 for the demo] Showcase mode.**
- Env `SHOWCASE_MODE=true` (or per-user flag for the demo account).
- When the uploaded photo's hash matches one of the 3 built-in sample rooms (or the user picked "Try a sample room"), `/generate` returns a **pre-made result** for the chosen style (from `showcase/{sample}/{style}.jpg`) after a realistic 10 to 20 s delay, going through the same stages. No image-model call, no cost.
- Other photos: normal live path if a key is available; otherwise `NEEDS_KEY` with a link to the showcase.
- Label honestly in the UI: `Sample design (pre-made)`. Never present showcase output as live.
- Pre-make the 3 rooms × 10 styles with your own billed key once (30 images ≈ $1 to $2). These are the same files as the Part 1 S-03 example gallery.

---

## 9. Deploy: Render (API) + Vercel (web)

### OP-01 [P0] Health endpoints
- `GET /api/health` → cheap: DB `SELECT 1`, returns `{ ok, version }` in under 100 ms, no outside calls. Render's health check and the landing page "wake up" call use this.
- `GET /api/health/providers` → runs the provider checks, cached 10 minutes, for you only (hide behind an admin header or `DEBUG`).
- Remove `useHealth` polling every 30 s, or point it at the cheap one.
- Keep the self-ping but call the cheap one. Note: a sleeping service can't ping itself awake. For demo days add an outside ping (UptimeRobot free, every 5 min) to `/api/health`. Render's free web service sleeps after about 15 minutes idle and the first request after that can take up to a minute **(check current Render docs)**.

### OP-02 [P0] `render.yaml` (replace)
```yaml
services:
  - type: web
    name: roomcanvas-backend
    runtime: python
    region: singapore          # nearest to India; put Supabase/Upstash in the same area if you can
    plan: free
    rootDir: backend
    buildCommand: pip install -r requirements.txt
    startCommand: gunicorn -k uvicorn.workers.UvicornWorker app.main:app --workers 1 --timeout 120 --graceful-timeout 30 --bind 0.0.0.0:$PORT
    healthCheckPath: /api/health
    autoDeploy: true
    envVars:
      - { key: PYTHON_VERSION, value: 3.12.7 }
      - { key: DEBUG, value: "false" }
      - { key: FORWARDED_ALLOW_IPS, value: "*" }
      - { key: PUBLIC_BASE_URL, sync: false }
      - { key: ALLOWED_ORIGINS, sync: false }
      - { key: ALLOWED_ORIGIN_REGEX, value: "https://roomcanvas.*\\.vercel\\.app" }
      - { key: DATABASE_URL, sync: false }
      - { key: SUPABASE_URL, sync: false }
      - { key: SUPABASE_SERVICE_ROLE_KEY, sync: false }
      - { key: SUPABASE_BUCKET, value: roomcanvas }
      - { key: FERNET_SECRET_KEY, sync: false }
      - { key: FIREBASE_SERVICE_ACCOUNT_JSON, sync: false }
      - { key: UPSTASH_REDIS_URL, sync: false }
      - { key: UPSTASH_REDIS_TOKEN, sync: false }
      - { key: PLATFORM_GEMINI_API_KEY, sync: false }
      - { key: PLATFORM_ENABLED, value: "true" }
      - { key: PLATFORM_DAILY_PER_USER, value: "3" }
      - { key: PLATFORM_DAILY_GLOBAL, value: "40" }
      - { key: GEMINI_SCAN_MODEL, value: gemini-3.1-flash-lite }
      - { key: GEMINI_SCAN_FALLBACKS, value: "gemini-3.5-flash,gemini-2.5-flash-lite" }
      - { key: GEMINI_IMAGE_MODEL, value: gemini-3.1-flash-image }
      - { key: GEMINI_IMAGE_FALLBACKS, value: gemini-2.5-flash-image }
      - { key: GEMINI_TIMEOUT_SECONDS, value: "90" }
      - { key: SHOWCASE_MODE, value: "false" }
```
Notes: **one worker** (free tier has 512 MB RAM, and `BackgroundTasks` run in the web process). Keep `ALLOWED_ORIGINS` exact (your Vercel production URL). Add `allow_origin_regex` support in `main.py` CORS for preview URLs. Rename the root `.env.example` keys: it uses `UPSTASH_REDIS_REST_URL/TOKEN` but `config.py` reads `UPSTASH_REDIS_URL/TOKEN`. Keep one `.env.example` (in `backend/`) with every variable above and short comments. Pin Python in `runtime.txt` or `PYTHON_VERSION` to a real 3.12.x.

### OP-03 [P0] `frontend/vercel.json` (replace)
```json
{
  "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }],
  "headers": [
    { "source": "/assets/(.*)", "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }] },
    { "source": "/styles/(.*)", "headers": [{ "key": "Cache-Control", "value": "public, max-age=604800" }] },
    { "source": "/sw.js", "headers": [{ "key": "Cache-Control", "value": "no-cache" }] },
    { "source": "/(.*)", "headers": [
      { "key": "Cross-Origin-Opener-Policy", "value": "same-origin-allow-popups" },
      { "key": "X-Content-Type-Options", "value": "nosniff" },
      { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" }
    ] }
  ]
}
```
Vercel project: root directory `frontend`, Node 20 or 22, build `npm run build` (it runs `tsc`, so type errors fail the build; fix them locally first), output `dist`. Env vars: `VITE_API_BASE_URL=https://<your-service>.onrender.com` plus the Firebase `VITE_FIREBASE_*` values. Remove the real `VITE_SUPABASE_URL` from `.env.example` (use a placeholder).

### OP-04 [P0] Environment variables (one table)

| Where | Variable | Notes |
|---|---|---|
| Render | `DATABASE_URL` | Postgres, not SQLite (OP-05). |
| Render | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET` | Service-role key stays on the server only. |
| Render | `FERNET_SECRET_KEY` | Needed for saved user keys. Generate: `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`. Back it up: if you lose it, saved keys can't be read. |
| Render | `FIREBASE_SERVICE_ACCOUNT_JSON` | Paste the JSON as one line. |
| Render | `UPSTASH_REDIS_URL`, `UPSTASH_REDIS_TOKEN` | Rate limits, caps, caching. |
| Render | `PLATFORM_*`, `GEMINI_*`, `SHOWCASE_MODE` | Section 2 and FT-06. |
| Render | `ALLOWED_ORIGINS`, `ALLOWED_ORIGIN_REGEX`, `PUBLIC_BASE_URL`, `FORWARDED_ALLOW_IPS` | CORS and real client IP. |
| Vercel | `VITE_API_BASE_URL` | Your Render URL, no trailing slash. |
| Vercel | `VITE_FIREBASE_*` | From the Firebase web app config. |

Never put the platform Gemini key, service-role key or Fernet key in the frontend or the repo.

### OP-05 [P0] Database
SQLite on Render's free disk is wiped on every deploy. Use Postgres: **Supabase Postgres** or **Neon** (both have free plans). Notes for `asyncpg` (your driver):
- Use the host the dashboard gives for Render. Supabase's direct host can be IPv6-only; the **pooler** host works over IPv4. **(verify in Supabase → Connect)**
- If you use the transaction pooler (port 6543), set `connect_args={"statement_cache_size": 0}` on the engine, otherwise you get "prepared statement does not exist" errors. Add it in `session.py` when the URL contains `pooler` or port `6543`.
- `_make_async_url` already converts `postgresql://` to `postgresql+asyncpg://` and strips `sslmode`. Make sure SSL is on (`ssl=require` via `connect_args` if the host needs it).
- Run Alembic migrations as a **pre-deploy command** on Render (`alembic upgrade head`), not at app start.
- Keep `create_all` for local dev only (`if settings.DEBUG`).

### OP-06 [P0] Service settings people forget
- **Firebase → Authentication → Settings → Authorized domains:** add your Vercel domain (and the preview domain if you use previews). Without this, Google sign-in fails on the live site.
- **Firebase Google sign-in:** keep the `Cross-Origin-Opener-Policy: same-origin-allow-popups` header (already there).
- **Supabase Storage:** bucket `roomcanvas` exists, public for v1 (IM-06), file size limit 10 MB, allowed types image/jpeg, png, webp.
- **Upstash:** same region as Render if possible. The free plan has daily command limits; the daily caps and rate limits count against them, so use few Redis calls per request.
- **Google AI Studio / Cloud:** enable billing for the platform key's project, set a **budget alert** and, if available, a quota cap. Rotate the key if it ever appears in a log or chat.
- **Render:** set `PUBLIC_BASE_URL` to the real URL (the self-ping and a startup check use it).

### OP-07 [P1] Pin dependencies
`requirements.txt` uses `>=` everywhere. `google-genai`, `replicate`, `supabase` and `firebase-admin` change quickly, and a fresh Render build can pull a new version that behaves differently. After the app works locally, run `pip freeze` in a clean venv and commit exact versions (`google-genai==x.y.z`). Remove unused packages (`loguru`, `sse-starlette` if unused). Frontend: commit `package-lock.json`, use `npm ci` on Vercel.

### OP-08 [P1] Security and logging
- Never log keys, full prompts, or user notes at INFO (BE-15). Redact `Authorization`, `x-goog-api-key`, `AIza...`, `r8_...` patterns in the log formatter.
- Fail fast at startup if BYOK is on and `FERNET_SECRET_KEY` is missing.
- Max upload size is already checked; also limit pixel count (`Image.MAX_IMAGE_PIXELS`) to avoid decompression bombs.
- Return the `request_id` in error bodies (already done) and show it in the frontend's `Copy details`.
- CORS: exact origins plus the preview regex, `allow_credentials` only if you use cookies (you use bearer tokens, so you can turn it off).

### OP-09 [P1] Cost guard
- Platform caps (PV-03) + kill switch.
- Log one line per design: `user, model, stage timings, cost_estimate`. A tiny `GET /api/admin/usage` (protected) sums the day.
- Google Cloud budget alert at $5 and $10.
- A banner in the app when the kill switch is on: `Free designs are paused for today. Use your own key or try the sample designs.`

### OP-10 [P0] Deploy order (do it once, in this order)
1. Create Postgres, Supabase bucket, Upstash, Firebase project (web + admin key).
2. Local: run all migrations, pin dependencies, run the tests (TS-01 to TS-03).
3. Render: create from `render.yaml`, add every secret, deploy, open `/api/health`, then `/docs`.
4. Vercel: add env vars, deploy, copy the production URL.
5. Back on Render: put that URL in `ALLOWED_ORIGINS`, redeploy.
6. Firebase: add the Vercel domain to Authorized domains.
7. Smoke test on a phone: sign up → showcase sample → real photo (platform key) → compare → edit → download → delete.
8. Turn on the outside uptime ping for demo week.
9. Write the real release date into the changelog (Part 1 X-01) and tag `v1.0.0` in git.

---

## 10. Tests and the prompt lab

**TS-01 [P0] Backend unit tests (pytest, no network).**
- Prompt builder: for 20 random option sets, every set choice appears in `text`, `dropped` is empty, word count within budget for each provider; user notes appear inside quotes; instruction-injection strings are removed.
- Style packs: every style has `rooms._default`; every item is non-empty.
- Error mapper: fixtures of real Gemini/Replicate error bodies map to the right code (include the free-key image-model response from PV-05).
- Image: EXIF orientation 6 and 8 end up upright; a result with a different ratio is cropped to match; thumbnails exist and are small.
- Options: conflicts return 422; old `CustomizationOptions` payloads still work.

**TS-02 [P1] Provider contract test with a fake provider** (returns a gradient image). Runs the whole job: stages in order, cancel, sweeper, cap counting, history invalidation. This lets you test without spending money.

**TS-03 [P1] API tests** for `/projects` filters and paging (including in-progress and failed), rename not touching `room_type_detected`, share link exposing only allowed fields.

**TS-04 [P0] Prompt lab and golden set.**
- `scripts/prompt_lab.py --room living_room --style japandi --opts opts.json` prints the exact prompt for each provider and the `applied/dropped` report. No API call.
- `scripts/golden_run.py --model gemini-3.1-flash-image --out docs/golden/2026-xx-xx` runs 3 sample rooms × 2 styles (6 images). Saves before/after pairs and an `index.html` contact sheet with the prompt under each. Run it for each candidate model (about $0.25 to $0.40 each). Look at the sheets, pick the model, and keep the folder: it feeds your report and slides.
- Re-run after any prompt change. This is how you know a change helped.

**TS-05 [P2] Frontend smoke tests** are in Part 1 Q-02.

---

## 11. Demo plan (3 days)

- **Day -3:** deploy (OP-10). Make the 3 sample rooms × 10 styles with your billed key. Fill `public/styles/` and `showcase/`. Run the golden set for both picture models; choose one.
- **Day -2:** feature freeze. Fix only bugs. Test on your phone and a laptop (Part 1 Q-01). Check Firebase domain, CORS, quota. Set the budget alert.
- **Day -1:** rehearse the 5-minute flow twice (sample room → style Examples → details → create → compare → change something → library → measure). Record a backup screen video. Put the video and 6 result images on your phone.
- **Demo day:** start the uptime ping, open the site once to wake the server, sign in on both devices, check `GET /api/usage` shows free designs left, keep the showcase mode switch one click away (`SHOWCASE_MODE=true` env + redeploy takes ~2 minutes; or use the per-user flag).
- **Say honestly in the demo:** the scan is free and live; the picture step uses a paid model; there's a daily cap; sizes and prices are rough guesses; the AI can move small things.
- **For the report:** cost per design, the two-step pipeline, the golden-set comparison sheet, the error-code table, and the before/after of the prompt (old 20-line block vs new template).

---

## 12. Suggested phase order for `fixprompts.md`

1. **Safety and honesty:** Part 1 B-01..B-13 (text-only fixes first), BE-13, BE-15.
2. **Providers:** PV-02, PV-04, PV-05, BE-01, BE-02, BE-16 (Gemini image + scan working end to end with a billed key, errors mapped).
3. **Images:** IM-01, IM-02, IM-03 (+ backfill), BE-03, B-10.
4. **Data model:** API-01 migration (Alembic), BE-06, BE-07, API-02, API-03.
5. **Prompts:** PR-05 style packs, CU-01..CU-05, PR-02, PR-03, PR-04, PR-08, PR-11, TS-01, TS-04 (prompt lab).
6. **Jobs:** JB-01, JB-03, JB-04, JB-05, BE-10, G-01..G-05 in the frontend.
7. **Scan and choices:** PR-06, JB-02, CU-06, CU-07, then Part 1 C-01..C-05.
8. **Platform key and showcase:** PV-03, PV-06, PV-07, FT-06, Part 1 K-01, L-05, S-01..S-03.
9. **Results and library UI:** Part 1 R-01..R-13, H-01..H-09, N-xx, MOB-xx.
10. **Extras:** FT-01, FT-02, FT-05, API-05, M-04, changelog X-01, tour T-01/T-02.
11. **Deploy:** OP-01..OP-10, OP-07 pinning, TS-02, TS-03, demo plan.

Each phase ends with a build, a run, and one manual click path, as in Part 1 section 0.

---

*End of Part 2. Facts about Gemini pricing and free limits were checked against Google's pricing page and recent trackers in Nov 2026. They change often. Re-check `ai.google.dev/gemini-api/docs/pricing`, the deprecations page, and your own AI Studio rate-limit page before the demo.*
