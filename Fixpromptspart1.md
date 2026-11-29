# RoomCanvas — Fix prompts, Part 1

Source of truth: `polishes-part-1.md` (item IDs like B-01, R-03 come from it).
For: Antigravity IDE, Gemini Flash. One phase = one prompt. Run phases **in order**. The app must build and run after every phase.

## How to use this file

1. Open a new Antigravity chat for each phase.
2. Paste the **Global rules** block first, then paste one phase.
3. Let the agent finish and run the checks. Only then start the next phase.
4. If a phase says **Depends on Part 2**, the backend piece is not built yet. Build the frontend so it works without it (the phase says how) and hides anything that needs it.

## Global rules (paste before every phase)

```
GLOBAL RULES
- Open and read every file named in the phase before editing. Make the smallest change that meets the goal. No big rewrites.
- Do NOT rename or remove: routes (/upload, /analysis, /results/:projectId, /history, /settings, /profile, /measure-live, all auth routes), the Firebase auth flow, RequireAuth, the hooks in frontend/src/api/queries.ts (you may add new hooks, never rename old ones), CompareSlider keyboard support (Left/Right) and its aria attributes, "bring your own key", or any current API response field.
- Colours and sizes change only through frontend/src/styles/tokens.css and tailwind.config.ts.
- Backend changes are additive only: new nullable columns, new optional response fields. Keep old fields. Add a database migration the same way earlier columns were added (see the comment at the top of backend/app/database/models.py). Never delete user data, rows or stored images.
- No new dependency unless the phase names it. Heavy libraries are loaded lazily (dynamic import).
- Stack stays: React 19, Vite, TypeScript, Tailwind 3, Zustand, TanStack Query, Radix, Framer Motion, lucide-react, Firebase auth, FastAPI, SQLAlchemy, Supabase storage, Upstash Redis.
- When done: run `cd frontend && npm run build` and `npx tsc --noEmit`. For backend changes also start the API and call the changed endpoint. Fix every error before you finish.
- Finish with a short report: files changed, what you checked, what you could not check.
```

## Phase map

| Group | Phases | What |
|---|---|---|
| A. Truth and quick fixes | 0 – 6 | Baseline, fake content, dead links, errors, buttons, images |
| B. Generation that survives refresh | 7 – 11 | Draft, run by id, real stages, cancel, pill |
| C. Upload page | 12 – 15 | Layout, mobile wizard, photo prep, HEIC and tips |
| D. Styles | 16 – 19 | Style data, cards, examples, more styles |
| E. Customization | 20 – 22 | Shared options, remembering, user preferences |
| F. Results | 23 – 30 | Actions, compare, share, versions, edit box, layout, tabs |
| G. Landing, auth, tour, navigation | 31 – 39 | Landing, auth, setup, tour, nav, search, footer |
| H. Library | 40 – 41 | Cards, filters, search, paging |
| I. Settings and tools | 42 – 47 | AI key setup, settings, measure, fit tool, changelog, static pages |
| J. Polish and checks | 48 – 54 | PWA, look and feel, mobile, copy, a11y, tests, device test |

---

# GROUP A — Truth and quick fixes

### Phase 0 — Baseline and "verify" items (no code changes)

**Covers:** Section 0 rules, all "(verify)" notes (B-10, B-21, B-22, A-03, N-04), start of Q-01.
**Goal:** know what works today before changing anything.
**Do:**
1. Run `cd frontend && npm install && npm run build` and `npx tsc --noEmit`. Write the result at the top of a new file `docs/phase-notes.md` (create the `docs` folder if missing).
2. Start backend and frontend with the commands in `README.md` / `start-all.bat`.
3. Check each item below by reading code and, where possible, by running the app. Write one line per item in `docs/phase-notes.md`:
   - **B-10:** does `resolveImageUrl(url, 400)` in `frontend/src/api/client.ts` really resize? (Look at the network tab for one library image: is it the full size?)
   - **B-21:** in `frontend/src/pages/SignInPage.tsx`, is `googleLoading` ever reset when `signInWithGoogle` returns `null` or the popup is closed?
   - **B-22:** in `components/primitives/Button.tsx` and the raw `<button>` in `UploadPage.tsx`, does the disabled state (`disabled:opacity-50`) look too close to the enabled one in light and dark theme?
   - **A-03:** does anything in the backend send email? (search `backend/app` for smtp, sendgrid, resend, mail.)
   - **N-04:** on a 390 px wide screen, can you open global search? How?
   - What URL does `AnalysisPage.tsx` navigate to after a generation completes? (It uses `gen.project_id`, which the backend `GenerationOut` does not return. Confirm what happens.)
4. Do not change source code in this phase.
**Verify:** `docs/phase-notes.md` exists and answers every bullet.

### Phase 1 — Add a `features` object to `/api/config`

**Covers:** support for every "Depends on Part 2" item (flags).
**Goal:** the frontend can ask "is this backend feature available?" instead of guessing.
**Open:** `backend/app/cache/__init__.py` (`get_cached_config`), `backend/app/routers/config.py`, `frontend/src/api/types.ts` (`AppConfig`), `frontend/src/api/queries.ts` (`useConfig`).
**Do:**
1. Backend: add `features` to the config response. All values `false` for now:
   `generation_stages, generation_cancel, public_share, key_test, favourites, notes, export, delete_account, mix_styles, reference_image, scan_items, shopping_list, thumbnails, cursor_pagination`.
2. Frontend: add `features?: Record<string, boolean>` to `AppConfig`. Add a tiny hook `useFeature(name: string): boolean` in a new file `frontend/src/hooks/useFeature.ts` (reads `useConfig().data?.features?.[name] ?? false`). Do not rename `useConfig`.
**Don't touch:** cache TTL, existing config fields.
**Edge cases:** config not loaded yet → `useFeature` returns `false`.
**Verify:** `curl <api>/api/config` shows `features`; build passes.

### Phase 2 — Remove fake and misleading UI

**Covers:** B-02, B-13, L-02, L-03.
**Goal:** delete things that are fake. Rewrites come later.
**Open:** `frontend/src/pages/AnalysisPage.tsx`, `frontend/src/pages/LandingPage.tsx`.
**Do:**
1. `AnalysisPage.tsx`: delete the yellow "Partial Analysis" block (`analysis?.room_type === 'Unknown'`) and the "Analysis Results" card (the `AnimatePresence` block that starts with `currentStep >= 2`). Remove imports that become unused.
2. `LandingPage.tsx`: delete
   - the fake detection box on the "Understands Your Room" card (labels like "Window 99%", "Sofa 98%", "Table 97%" and the moving scan line),
   - the "Trusted by designers and homeowners" section and the three "Beta Tester" quotes,
   - the `STATS` strip and its data,
   - the progress bar card fixed at 85%.
   Leave the rest of the page working. Remove unused imports and constants.
**Don't touch:** the hero slider and the rest of the landing page (rebuilt in Phase 31).
**Edge cases:** no empty gaps or leftover headings; mobile layout still fine.
**Verify:** build passes; open `/` and `/analysis` (with a file chosen on `/upload`); none of the removed items show.

### Phase 3 — Style links, `?style=` and search style rows

**Covers:** B-06, U-08, N-04 (style rows part).
**Goal:** every style link actually preselects the style.
**Open:** `frontend/src/pages/UploadPage.tsx`, `frontend/src/components/layout/GlobalSearch.tsx`, `frontend/src/components/layout/Footer.tsx`, `frontend/src/lib/utils.ts` (`titleCase`).
**Do:**
1. `UploadPage.tsx`: on mount read `?style=` with `useSearchParams` **and** `location.state?.selectedStyle`. Validate against the loaded `useStyles()` ids. If valid, call `setSelectedStyle(id)`. If not valid, ignore it silently. Do this once, only after styles are loaded, and do not overwrite a style the person already picked.
2. `GlobalSearch.tsx`: style rows navigate to `/upload?style=<real id>`. Show a readable name (`Modern minimalist`, not `modern_minimalist`) using a helper `styleLabel(id)` in `lib/utils.ts` (sentence case, underscores to spaces).
3. `Footer.tsx`: change the style links to real ids (`modern_minimalist`, `luxury_contemporary`, ...) read from `useStyles()` so none are made up. (The footer style column is removed completely in Phase 39; this keeps links valid until then.)
**Don't touch:** Footer layout in this phase.
**Edge cases:** unknown `?style=banana` → page loads normally with nothing selected; refresh keeps working; signed-out visitors can open the link.
**Verify:** open `/upload?style=japandi` (use a real id from `/api/styles`) → that style is selected. Click a style row in search → same. Click a footer style link → same.

### Phase 4 — Plain error messages

**Covers:** B-09, V-06.
**Goal:** users never see raw provider text.
**Open:** `frontend/src/utils/errors.ts`, `frontend/src/pages/AnalysisPage.tsx`, `frontend/src/pages/ResultsPage.tsx` (failed box), `frontend/src/api/types.ts` (`GenerationOut`).
**Do:**
1. Add optional `error_code?: string | null` to `GenerationOut` in `types.ts`.
2. In `utils/errors.ts` add `getGenerationErrorInfo(error: string | null, errorCode?: string | null)` returning `{ code, message, fix?: { label, to } }`. If `errorCode` is missing, guess the code from the raw text:
   - contains `429`, `rate`, `quota`, `resource_exhausted` → `RATE_LIMIT`
   - contains `402`, `insufficient credit`, `billing` → `NO_CREDIT`
   - contains `401`, `403`, `invalid api key`, `api key not valid`, `permission` → `KEY_INVALID`
   - contains `timeout`, `timed out`, `deadline` → `TIMEOUT`
   - contains `safety`, `blocked`, `nsfw` → `SAFETY_BLOCKED`
   - contains `cannot identify image`, `unsupported image`, `decode` → `BAD_IMAGE`
   - contains `500`, `502`, `503`, `unavailable` → `PROVIDER_DOWN`
   - otherwise `UNKNOWN`
3. Use exactly this copy:
```
RATE_LIMIT       The AI service is busy, or you've used its free limit. Wait a minute and try again.
NO_CREDIT        Your Replicate account has no credit left. Add credit there, or switch to Gemini in Settings.
KEY_INVALID      Your API key was rejected. Check it in Settings.   [Open Settings]
TIMEOUT          That took too long. Try again. A smaller photo can help.
SAFETY_BLOCKED   The AI wouldn't use this photo. Try a different one.
BAD_IMAGE        We couldn't read this photo. Try a JPG or PNG.
PROVIDER_DOWN    The AI service isn't answering right now. Try again in a few minutes.
APP_LIMIT        You've reached the hourly limit in RoomCanvas. Try again in {n} minutes.
UNKNOWN          Something went wrong on our side. Try again.   [Copy details]
```
   `APP_LIMIT` is used when the API returns HTTP 429 from RoomCanvas itself (see `api/client.ts`).
4. Add a small `CopyDetailsButton` (new file in `components/common/`) that copies the raw error text, generation id and time to the clipboard. Raw text is never shown on screen.
5. In `AnalysisPage.tsx` and the failed box in `ResultsPage.tsx` replace `generation.error` / `generateError` text with the mapped message. Show two buttons: the fix action (when one exists) and `Try again`.
**Don't touch:** how errors are logged; the backend.
**Edge cases:** `error` is null; `error_code` unknown; very long raw text; clipboard blocked (show a toast "Couldn't copy").
**Verify:** force a failure (use an invalid key) → friendly message, fix button, `Copy details` works, raw text never appears.

### Phase 5 — Buttons and the Google sign-in spinner

**Covers:** B-21, B-22, A-02, D-05, D-04 (button and disabled parts).
**Goal:** enabled and disabled buttons look clearly different; the Google button never spins forever.
**Open:** `frontend/src/components/primitives/Button.tsx`, `frontend/src/pages/SignInPage.tsx`, `frontend/src/pages/SignUpPage.tsx`, `frontend/src/components/auth/SocialAuthButton.tsx`, `frontend/src/auth/AuthProvider.tsx`, `frontend/src/styles/tokens.css`.
**Do:**
1. `Button.tsx`: primary = solid accent; secondary = outline; ghost = text; **disabled = grey surface, grey text, no shadow, `cursor-not-allowed`** (do not use opacity only). Loading = spinner and same width. Add the same disabled style to the raw `<button>` in `UploadPage.tsx` (or switch it to `Button`).
2. Check contrast in both themes: body and secondary text ≥ 4.5:1. If a token fails, change the token value in `tokens.css` only.
3. Google button: show the Google logo when idle; show a spinner only while a request is really running. Reset `googleLoading` when the window regains focus (`focus`, `pageshow`), when the popup closes without an error, when `signInWithGoogle` returns `null`, and after a 10 second timeout.
**Don't touch:** the Firebase sign-in logic itself.
**Edge cases:** popup blocked; user closes popup; redirect flow returns `null`.
**Verify:** open sign-in in light and dark → no spinner at rest; disabled "Sign in" is visibly grey; open and close the Google popup → button returns to normal.

### Phase 6 — Real image sizes and responsive images

**Covers:** B-10, MOB-06 (frontend side).
**Goal:** stop pretending thumbnails exist; load small images where we can.
**Depends on Part 2:** IM-03 (real thumbnails and `width`/`height`). Until then the frontend falls back to the full image.
**Open:** `frontend/src/api/client.ts` (`resolveImageUrl`), `frontend/src/components/history/HistoryCard.tsx`, `frontend/src/pages/ResultsPage.tsx`, `frontend/src/api/types.ts`.
**Do:**
1. Add optional fields to `Variation` and `GenerationOut` types: `thumb_url?`, `medium_url?`, `width?`, `height?`, `blurhash?`.
2. In `client.ts` stop adding `?width=` to Supabase URLs (it does not resize). Keep the function name; make `width` a no-op unless the URL is already a real resized URL.
3. Create `components/common/ResponsiveImage.tsx`: props `src`, optional `thumb`, `medium`, `width`, `height`, `alt`, `sizes`, `priority`. It renders `<img srcset="thumb 480w, medium 960w, full 1600w" sizes=...>` only when those URLs exist; otherwise plain `src`. Always set `loading="lazy"` and `decoding="async"` unless `priority`. Reserve space with `aspect-ratio` from `width`/`height` when known. Fade in on load.
4. Use `ResponsiveImage` in the library card and in the version thumbnails. Remove `fetchPriority="high"` from images that are not the single main image on a page.
**Don't touch:** the backend; image URLs stored in the database.
**Edge cases:** missing fields; broken image (show a neutral placeholder, not a broken icon).
**Verify:** library page: images are lazy (network tab shows them loading as you scroll); nothing appends `?width=`; build passes.
