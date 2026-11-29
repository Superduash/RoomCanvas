# RoomCanvas polishes — Part 1 of 2

**This part:** every screen, the words on it, the flows, mobile, and the look of the app.
**Part 2:** customization data, prompts, image quality, AI providers, jobs, APIs, new features, ops.

Both files were written after reading the full backend and frontend export and the three screenshots (sign in, upload page, advanced options on mobile). Anything marked **(verify)** is very likely true but should be checked in the running app before fixing.

---

## 0. Read this first (notes for the next chat)

**What happens with this file.** You will get this file plus the codebase. You will write `fixprompts.md`: a list of phases. Each phase is one prompt for Gemini Flash inside the Antigravity IDE. Gemini Flash follows small, exact prompts best, so:

- One phase = one goal. 5 to 15 minutes of work for a model. Never "fix the whole results page" in one phase.
- Every phase names the exact files to open and change, pastes the exact new text/copy, and says what NOT to touch.
- Every phase ends with a short check the model can run (`npm run build`, `tsc`, a manual click path, a `curl`).
- The app must still build and run after every phase. Order phases so nothing is half-done between them.
- Backend changes are additive: new nullable columns, new optional response fields, old fields kept. Frontend and backend phases that depend on each other must say so.
- Put all P0 items first, then the flow people use most (upload, customize, generate, results), then library/settings/mobile, then P3.

**Priority tags**
- **[P0]** Broken, fake or misleading. Fix before the demo.
- **[P1]** Big effect on how the app feels or how well it works.
- **[P2]** Polish.
- **[P3]** Later / nice to have.

**Do not break (keep as is)**
- Route paths (`/upload`, `/analysis`, `/results/:projectId`, `/history`, `/settings`, `/profile`, `/measure-live`, auth routes).
- Firebase auth flow and `RequireAuth`.
- The TanStack Query hooks in `frontend/src/api/queries.ts` (extend them, don't rename them).
- `CompareSlider` keyboard support (Left/Right arrows) and its `aria` attributes.
- Light and dark tokens in `styles/tokens.css`. Change values only through tokens.
- "Bring your own key" must keep working. It becomes one option, not the only way (see Part 2, PV-03).
- Current API response shapes. Add fields, don't remove them.

**Stack stays:** React 19, Vite, TypeScript, Tailwind 3, Zustand, TanStack Query, Radix, Framer Motion, lucide-react, Firebase auth, FastAPI, SQLAlchemy, Supabase storage, Upstash Redis.

---

## 1. Confirmed bugs and misleading things (frontend)

These come straight from the code. Fix these before adding anything new.

**B-01 [P0] The "Regenerate" button can never appear.**
`ResultsPage.tsx`: `const isRefinement = isCompleted;` and the button shows only when `!isRefinement && isCompleted`. Those two can never be true together.
Fix: remove the dead condition. Decide the real rule: "Try another take" shows on any completed version (see R-07). `isRefinement` should mean "this version has a parent", not "completed".

**B-02 [P0] Every user sees a yellow "Partial Analysis" warning.**
`AnalysisPage.tsx` shows it when `analysis.room_type === 'Unknown'`. The backend always returns `"Unknown"` because analysis is deferred (`analysis_service.py` returns empty data). So the warning is shown on every run and the "Analysis Results" card under the stepper is always empty.
Fix: delete the warning and the empty card now. Bring real analysis back properly in Part 2 (JB-02, CU-06).

**B-03 [P0] The progress steps are fake.**
`AnalysisPage.tsx` moves through 7 steps on a 2.5 second timer ("Calculating ambient daylight & interior lighting vectors...", "Segmenting movable furniture..."). None of that is what the server is doing. `RegeneratingState` in `ResultsPage.tsx` does the same.
Fix: show only real stages that the backend reports (see G-01 and Part 2 JB-01).

**B-04 [P0] Refreshing the page during generation loses everything.**
The photo lives only in Zustand (`pendingFile`). After a refresh the page says "Session Expired", but the server is still generating. The result lands in the library with no way to find it, because the library hides projects with no finished version (BE-06 in Part 2).
Fix: put the generation id in the URL (`/analysis/:generationId`), keep polling by id, and show in-progress projects in the library. Keep the photo draft in IndexedDB (`idb-keyval`) so a refresh on the upload page keeps it too.

**B-05 [P0] Changing the style in "Edit Design" does nothing.**
`DesignEditorPanel.tsx` sends `style_override` through `refine`. The refine prompt ignores it (`build_refinement_prompt`). A style change with no text creates a near-identical image.
Fix: a style change must call `/generate` on the original photo with the new style (a new branch), not `/refine`. See R-09.

**B-06 [P0] Footer and search "style" links do nothing.**
`Footer.tsx` links to `/upload?style=modern`, `minimalist`, `contemporary`. Those are not real style ids (real ones: `modern_minimalist`, `luxury_contemporary`, ...). `GlobalSearch.tsx` navigates with `state: { selectedStyle }`. `UploadPage.tsx` reads neither.
Fix: read `?style=` in `UploadPage` and preselect it (validate against `/api/styles`). Use real ids in links. Remove the footer style column (see N-08).

**B-07 [P0] AR fallback sends people to the wrong place.**
`ArUnsupportedFallback.tsx`: the "Use Photo Measure" button links to `/` (home).
Fix: link to the photo measure tool (see M-01).

**B-08 [P0] Share button copies a link only you can open.**
`handleShare` copies `window.location.href`. Every project route needs sign-in and the backend only returns your own projects.
Fix: real public share links (Part 2 API-05) or share the image file with the Web Share API (R-06). Until then, remove the button.

**B-09 [P0] Raw error text is shown to users.**
`generation.error` is a string like `Provider: replicate | Model: ... | Status: 500 | Elapsed: ... | Error: ...`. It is shown on the generating page and in the failed box on the results page.
Fix: backend sends `error_code` + a short human message (Part 2 PV-05). Frontend maps codes to the copy in V-06. Add "Copy details" for support.

**B-10 [P0] "Thumbnails" are full-size images.**
`resolveImageUrl(url, 400)` adds `?width=400` to a Supabase public URL. That does not resize (Supabase resizing uses a different URL and needs a plan that supports it, **verify**). The library grid downloads up to 50 full PNGs. This is the main reason big images are slow on phones.
Fix: backend makes real thumbnails when saving (Part 2 IM-03). Frontend uses `srcset`. See MOB-06.

**B-11 [P0] Numbers on the upload page are in the wrong order on phones.**
`UploadPage.tsx` uses `order-1`/`order-2` so on small screens "2 Upload photo" shows above "1 Select an aesthetic". The Generate button sits under the upload card, far from the style list.
Fix: a real 3-step flow on mobile (U-01).

**B-12 [P0] Claims that are not true.**
- Landing FAQ says "up to 5MB". The limit is 10 MB.
- Landing says "Zero Architecture Shift" and "Unlimited Refinements". Structure can shift, and refine is limited to 20 per hour.
- "Start designing — it's free" and "Sign up free". The app is free but you need your own AI key to use it.
- Twitter card says "in 90 seconds".
- `index.html` description promises "real furniture, dimension, and budget recommendations". Sizes and prices are guesses.
- Tour says "Both images are locked to the exact same rendered scale" and "Export high-resolution images for contractors".
Fix: use the honest copy in section V.

**B-13 [P0] Fake social proof and fake detection on the landing page.**
Three testimonials all named "Beta Tester". A static photo with boxes labelled "Window 99%", "Sofa 98%", "Table 97%" and a moving scan line. A progress bar fixed at 85%.
Fix: remove all of it (L-02, L-03).

**B-14 [P1] Compare and side-by-side crop the room.**
`CompareSlider objectFit="cover"` and `object-cover` with fixed aspect boxes cut off the edges. For an app whose promise is "same room, same size", you must be able to see the whole picture.
Fix: use the real aspect ratio of the original and `object-contain`. See R-03.

**B-15 [P1] Hover-only controls on touch screens.**
Version thumbnail delete is `opacity-0 group-hover:opacity-100` and the menu opens by right-click. It cannot be used on a phone.
Fix: always-visible `⋯` button. No right-click-only features anywhere.

**B-16 [P1] Edit suggestions are copied from the developer's test photo.**
`DesignEditorPanel.tsx` chips: "Remove the black laptop on the table". Every user sees this.
Fix: suggestions come from the scan (what is actually in the room). See R-10.

**B-17 [P1] Edit panel sends numbers the user never sees.**
Room width/length are filled from the AI's guess and sent with the request, but there are no inputs on screen.
Fix: show "Room size (optional)" fields, or stop sending the guess. See C-08.

**B-18 [P1] Prices are hard-coded in dollars.**
`RecommendationPanel.tsx` prints `$min–$max` everywhere.
Fix: currency setting (K-03) and `Intl.NumberFormat`.

**B-19 [P1] The tour shows to everyone, and is stored per browser.**
`OnboardingTour` is mounted in `AppShell`, opens after 1.2 s on any page, key `roomcanvas_tour_completed` in `localStorage`. It opens for visitors who are not signed in, and for existing users on a new device.
Fix: see T-01.

**B-20 [P1] "Save version" does not mean anything.**
Every generation is already saved. The button only sets `selected_variation_id`, and there is only ever one variation.
Fix: remove it, or turn it into a favourite heart (R-05).

**B-21 [P1] Google button spinner (verify).**
In the sign-in screenshot the "Continue with Google" button shows a spinner while idle. In `SignInPage.tsx`, if `signInWithGoogle` returns `null` (redirect flow), `googleLoading` is never reset. If the popup is closed without an error, same problem.
Fix: reset on window `focus`/`pageshow`, and after a 10 s timeout. Only show the spinner while a request is really running.

**B-22 [P1] Primary button looks disabled even when it is not (verify).**
In the screenshots the "Sign in" and "Generate Design" buttons are a washed brown/salmon. Disabled and enabled look too close.
Fix: disabled = grey surface + grey text + `cursor-not-allowed`. Enabled = full accent. See D-05.

**B-23 [P2] Page transitions slow every click.**
`AppShell.tsx` uses `AnimatePresence mode="wait"` with a 0.22 s exit, plus a scroll-progress bar on every page.
Fix: remove `mode="wait"` (fade in only, 120 ms) and delete the scroll bar.

**B-24 [P2] Service worker can reload the page mid-generation.**
`vite.config.ts` has `registerType: 'autoUpdate'`, `skipWaiting`, `clientsClaim`. A deploy can refresh an open tab.
Fix: `registerType: 'prompt'` and show "New version available. Reload" (never during a generation). Remove `orientation: 'portrait-primary'` from the manifest (it blocks landscape on tablets). Remove the unused Google Fonts caching rules (fonts come from `@fontsource`).

---

## V. Voice and copy

### V-01 [P1] Rules for every word in the app

The current text reads like a template. People skip it. Write like a helpful friend who knows interior design.

- Short sentences. Everyday words. Say what happens, what you need, what it costs.
- Sentence case for headings. Contractions are fine ("you'll", "don't").
- Say "AI" only when the user needs to know. Not in every title.
- No numbers or quotes that are not real.
- Tell the truth about limits. It builds trust.
- Error text = what happened, what to do, a button.

**Stop using these words** (use the plainer one):

| Don't write | Write |
|---|---|
| transform, reimagine, elevate | change, redo, update |
| photorealistic, architectural render | picture, photo-style image |
| spatial mapping, vectors, segmenting, harmonizing, synthesizing | looking at your room, designing |
| curated, bespoke, stunning, seamless, effortless | (just say what it is) |
| leverage, empower, unlock | use, let you, open |
| "Pro tips" | "Tips" or nothing |
| "locked", "preserved", "true architecture preservation" | "stay where they are" |
| "precision", "high-fidelity" | (drop it) |

**Look that also reads as "AI slop"** (remove): tiny ALL-CAPS labels with wide letter spacing on every card, a strip of three ticks under the hero, icon-in-a-circle feature cards, sparkle icons everywhere, glowing blurred blobs, scan-line animations, confidence percentages, "Trusted by ...".

### V-02 [P0] Landing page copy

```
Hero title:      See your room in a new style.
Hero text:       Upload a photo, pick a style, and get a new version of the same room.
                 Your walls, windows and doors stay where they are.
Primary button:  Try it with your room
Second button:   See examples
Small line:      Takes about a minute. Works on your phone.
Key line:        You'll need your own free Gemini key. We show you how.
                 (If you add free daily designs in Part 2 PV-03, change this to:
                  "3 free designs a day. No setup.")
```

How it works (3 steps, no icons in circles):
```
1  Take a photo
   Stand in a corner with the lights on. Hold your phone at chest height
   and get the whole room in.
2  Pick a style
   Look through the examples. Add a note if you want, like "keep my blue sofa".
3  Compare and tweak
   Drag the slider to see before and after. Ask for changes in plain words,
   like "make the rug round".
```

"Good to know" block (replaces the stats strip and testimonials):
```
It's a picture, not a plan.
Sizes and prices are rough guesses. Check with a tape and a shop before you buy.

Walls and windows usually stay put.
Sometimes small things move. Use the slider to check, and tell it what to fix.

Your photos are private.
Only you can see them. You can delete any design, or all of them, in Settings.
```

FAQ (6 questions):
```
What photos work best?
JPG, PNG or WebP, up to 10 MB. Stand in a corner, keep the camera level, turn
the lights on, and get the whole room in. Landscape photos work better than portrait.

How long does it take?
Usually 30 to 90 seconds. It depends on the AI service you use.

Will it change my walls and windows?
It tries not to. Sometimes small things shift. Use the before/after slider to
check. If something is wrong, use "Change something" and say what to fix.

Is it free?
RoomCanvas is free. The AI services bill you separately. Gemini has a free tier
with daily limits. Replicate charges per image. Check their pricing pages.

Can I change just one thing?
Yes. Type it in "Change something", like "make the walls light green". Each
change makes a new version. Your first design stays.

Are the sizes and prices right?
No. They are rough guesses from the photo. Treat them as a starting point.
```

Final call to action: title `Ready when you are.` button `Start with a photo`.

### V-03 [P1] Upload page copy
```
Title:     New design
Text:      Add a photo, pick a style, then tell us anything we should know.
Steps:     1 Photo   2 Style   3 Details (optional)
Dropzone:  Drop a photo here, or choose one
Hint:      JPG, PNG or WebP, up to 10 MB. Landscape photos work best.
Link:      How to take a good photo
Notes box: Anything we should know?
Placeholder: e.g. keep my brown sofa, I have a dog, no dark colours
Button:    Create my design
Disabled helper: Add a photo and pick a style first.
Key line:  Uses your Gemini key.  Change
```
Remove the "Select style →" line on every card, the "Using: Your Gemini Key & Your Replicate Key" line, and "Checking setup...".

### V-04 [P1] Generating screen copy
```
Title:  Making your design
Text:   This takes about a minute. You can leave this page. It will be in your
        library when it's done.
Stages: Uploading your photo
        Looking at your room
        Designing the new look
        Saving your pictures
Button: Cancel
After 3 minutes: This is taking longer than usual.  [Keep waiting]  [Start over]
```

### V-05 [P1] Results page copy
```
Slider labels:   Before / After
Main buttons:    Download   Share   Change something
In the ⋯ menu:   Rename   Duplicate   Measure this room   Delete
Edit box title:  Change something
Edit box text:   Describe one change, like "make the walls light green".
                 Each change makes a new version.
Versions title:  Versions        (Original photo, Version 1, Version 2 ...)
Panel tabs:      Change | Your room | Colours | Notes
Disclaimer:      Sizes and prices are rough guesses from the photo.
```

### V-06 [P0] Error messages (map from `error_code`)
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
Always two buttons: the fix action and `Try again`. Never show raw provider text.

### V-07 [P1] Other empty and small states
```
Library empty:    No designs yet.  Your designs show up here.  [Create a design]
Search no match:  Nothing matches "{search}".  [Clear search]
Offline banner:   You're offline. Some things won't work until you're back.
Sleeping server:  Waking up the server. The first request can take up to a minute.
404:              We can't find that page.  [Go home]
Delete project:   Delete "{name}"? All its versions will be deleted. This can't be undone.
Delete all:       Type DELETE to confirm.
```

### V-08 [P2] Auth copy
```
Sign in panel:   Welcome back.   Your designs are waiting.   (one before/after image, nothing else)
Sign up panel:   Make your first design today.   Create an account to save your designs.
Fields:          Name   Email   Password (8+ characters)
Name placeholder: Your name     (not "John Doe")
Remove:          the 4 tick points on the left panel, and "Powered by Gemini analysis and Flux Kontext rendering."
```

---

## L. Landing page (`LandingPage.tsx`)

**L-01 [P1] Show real work first.**
The hero slider uses `/originalroom.png` and `/redesignedroom.png` (PNG, probably large). Replace with an `Examples` gallery: 4 to 6 real before/after pairs (different rooms and styles), each a working compare slider or swipe card, with the style name under it. Source: S-03. Convert to WebP, add `width`/`height`, lazy-load below the hero.

**L-02 [P0] Remove the fake detection box** on the "Understands Your Room" card (labels, percentages, scan line). If you want a "what we look at" block, show a real scan result from one example (after Part 2 CU-06 exists).

**L-03 [P0] Remove** "Trusted by designers and homeowners" and the three "Beta Tester" quotes, the stats strip (`STATS`), and the 85% progress bar card.

**L-04 [P1] Cut the feature grid to what is real.** Three things worth saying: pick a style from real examples; tell it what to keep or avoid; change one thing at a time and keep every version. Use a photo or screenshot for each, not an icon.

**L-05 [P1] Add a "Try a sample room" path.** A button that loads one of 3 sample photos into the upload page (no camera needed, and good for demos). Samples live in `public/samples/`.

**L-06 [P1] Wake the backend early.** On landing mount, call `/api/health` once (cheap version, Part 2 OP-01). Render's free tier sleeps and the first request can take a minute. This hides most of that wait.

**L-07 [P2] Replace the copy** with V-02. Remove the three-tick strip and the pill badge above the title.

**L-08 [P2] Fix `index.html`.** Title: `RoomCanvas — try a new style for your room`. Description: `Upload a photo of your room, pick a style, and see a new version of it. Compare before and after.` Make `og:image` and `twitter:image` absolute URLs (relative URLs don't work in link previews). Remove "90 seconds".

---

## A. Sign in, sign up, first setup

**A-01 [P1] Left panel.** `AuthLayout.tsx` shows four check-mark claims and "Powered by Gemini ... Flux Kontext". Replace with V-08: one headline, one line, one before/after image. On sign-up show the same image. Hide the panel below `md` (already done).

**A-02 [P1] Fix the Google button state** (B-21). Use the Google logo when idle, spinner only while pending.

**A-03 [P1] Make the setup wizard one screen.** `SetupProfilePage.tsx` is a 4-step wizard (welcome, name + photo, username, "make it yours") with `window.confirm` on skip. For a design tool this is too much before the first photo.
New: one card, "What should we call you?" (name, optional photo), button `Continue`. Go straight to `/upload`.
- Remove the **username** step. Nothing in the app is public, so "this is how others can find you" is not true. If you want to keep usernames, give them a use first.
- Remove the **notifications** toggle until emails are really sent (nothing in the backend sends email). **(verify)**
- Real preferences (currency, units, favourite styles) are asked later, when they matter (K-03).

**A-04 [P2] Sign-up form.** Show password rules as you type (use `usePasswordStrength`, already there). Put "Terms" and "Privacy" links on one line. Keep errors next to fields, not only in toasts.

**A-05 [P2] After sign-up, go back to what the person was doing** (the code already stores `from`). Confirm it works when the person clicked Create my design before signing in: the photo and style must still be there (B-04 draft storage helps).

---

## T. First-time tour (`OnboardingTour.tsx`)

**T-01 [P1] Show it once, right after the first sign-up, and nowhere else.**
- Add `has_seen_tour` (bool, default false) to the user. Show only when `profile.has_seen_tour === false` and the account was created in this session (first sign-up, not sign-in).
- Not on the landing page, not for signed-out visitors, not on a new device for old users.
- `Settings → Show the tour again` can replay it.

**T-02 [P1] Replace the 5-step text popup with a real tour that points at the screen.** Use `driver.js` (small, no framework lock-in) or `react-joyride`. Highlight the actual element.

Upload page (4 stops):
```
1 (dropzone)    Start with a photo of your room. Stand in a corner with the lights on.
2 (style cards) Pick a style. Tap "Examples" on a card to see it in a real room.
3 (notes box)   Tell us what to keep or avoid. This really changes the result.
4 (create btn)  Then press here. It takes about a minute.
```
First results page (2 stops, shown once, when the first design finishes):
```
5 (slider)      Drag to compare before and after.
6 (change box)  Want a change? Type it here.
```
Every stop: max 20 words, `Skip` always visible, no "Pro tips", no step icons. Works with keyboard. On mobile the popover sits at the bottom.

**T-03 [P2] Remove false claims** from the old tour ("magnetic corner snapping", "locked to the exact same scale", "contractors", "warm 3000K", "compare style variations side-by-side").

---

## N. Navigation, search, footer

**N-01 [P1] Top navigation.** Signed-in: `Create · Library · Measure`. The logo goes to the library (or a small home with recent designs, N-02). Signed-out: `Examples · How it works · Sign in`. Remove the separate "Home" link for signed-in users.

**N-02 [P2] Signed-in home.** Replace the marketing landing page for signed-in users with: a big "New design" card, "Continue where you left off" (last 3 projects, with any in-progress one first), and a sample row. Keep the marketing page at `/` only for signed-out visitors.

**N-03 [P1] Mobile: bottom tab bar** instead of the right-hand hamburger drawer. Tabs: `Create (centre, highlighted) · Library · Measure · Me`. Search becomes an icon in a slim top bar. Details in MOB-01.

**N-04 [P1] One search, clear jobs.**
- `GlobalSearch` / command palette (⌘K): navigation and actions only. Items: New design, Open library, Open last design, Measure, Settings, Change theme, plus recent designs. Remove the "Pages" group and the double entries (`History` and `Library` both point to `/history`).
- Style rows must show the readable name (`Modern minimalist`), not the id (`modern_minimalist`), and must work (B-06).
- Library has its own search box (H-02). Both use the same matching function.
- On small screens, search must be reachable (icon button opens a full-screen search). **(verify)** that it is today.

**N-05 [P2] Keyboard help** (`ShortcutSheet`): keep, but make it reachable by `?` and from the avatar menu, and make sure every shortcut shown works.

**N-06 [P1] "Creating your design" pill.** If a generation is running and the person leaves the page, show a small pill in the top bar (`Creating... 0:42`) that links back. Save the running id in `localStorage` so it survives a refresh. When done: `Your design is ready  [Open]`. Also change the browser tab title while running.

**N-07 [P2] Offline and update banners** (V-07). One slim bar under the nav, never a modal.

**N-08 [P1] Footer.** Today: brand blurb, Product (4 links, 2 are already in the nav), Styles (6 links that don't work), More (About, Contact), 4 social icons, version, and a copyright line that repeats "AI-powered interior redesign" a second time.
New, one row on desktop, stacked on mobile:
```
RoomCanvas     Redesign a room from a photo.
App            New design · Library · Measure
About          About · What's new (v1.0.0) · Contact
Legal          Terms · Privacy
Bottom:        © 2026 RoomCanvas · Built by Ashwin as an internship project · GitHub
```
`v1.0.0` links to `/changelog` (X-01). Keep one GitHub link and the contact email. Drop the other icons.

**N-09 [P2] Error pages.** `NotFoundPage` and `RouterErrorBoundary`: plain copy from V-07, a `Go home` button, and a `Copy details` link in the error boundary.

---

## U. Upload and photo handling (`UploadPage.tsx`, `Dropzone.tsx`)

**U-01 [P0] Make it a real 3-step flow.**
Desktop: keep two columns but number them in the true order (1 Photo, 2 Style, 3 Details), with the Create button in a sticky summary card (photo thumb + chosen style + choices count).
Mobile: a wizard. Steps `Photo → Style → Details`, a progress bar on top, and a sticky bottom bar with `Back` and `Next` (last step: `Create my design`). The person never has to scroll to find the main button.

**U-02 [P1] Clean the photo in the browser before upload.**
- Fix rotation: read EXIF orientation (`exifr`) and draw to a canvas upright. Many phone photos are stored sideways with an orientation tag. The backend currently drops that tag and saves the picture sideways (BE-03 in Part 2).
- Resize to at most 2048 px on the long side, re-encode JPEG quality 0.9 (`browser-image-compression` does both). A 10 MB phone photo becomes about 1 MB. Faster upload, fewer "too large" errors.
- Show upload progress (use XHR or axios for the upload, since `fetch` can't report it).

**U-03 [P1] Accept iPhone HEIC.** If the file is `image/heic` or `image/heif`, convert in the browser (`heic2any`, loaded only when needed). Right now it fails with "Unsupported format".

**U-04 [P1] Photo tips and a quick check.**
- `How to take a good photo` opens a sheet with 4 tips and one good/bad example pair (S-03 sample images).
- Warn (don't block) when the photo is smaller than 800 px on the short side, very dark (average brightness check on a canvas), or very blurry (simple Laplacian variance check). Message: `This photo is a bit dark. It will still work, but a brighter one gives better results.`

**U-05 [P2] More ways to add a photo.** Paste from clipboard (`Ctrl/Cmd+V`), drag onto the whole page, and `Take photo` + `Choose photo` on mobile (already there). Remove the `isMobile` flash: decide with CSS/`pointer: coarse` media query, not `useEffect`, so the layout doesn't jump on load.

**U-06 [P1] Remember the draft.** Save the photo (IndexedDB), chosen style, and details. After refresh or sign-in redirect, restore them. Clear after a successful create.

**U-07 [P2] Photo preview.** Show the photo at its real aspect ratio (not cropped to 4:3), with `Replace` and `Remove` always visible on touch.

**U-08 [P2] Preselect style from URL** (`/upload?style=japandi`) and from search (B-06).

---

## S. Style picker

The style cards are text only. The description line is just the first two furniture items from the prompt data ("Low-profile platform sofa with hidden supports, Monolithic concrete or stone coffee table."), which reads like a shopping list, not a feel. Budget tags (`Mid`, `Budget`) also clash with the separate "Budget tier" option later. A normal person can't tell what "Industrial" or "Japandi" looks like.

**S-01 [P0] Give each style a real face.**
Each card shows: an example photo (the "after" image of a sample room), name, one-line feel, four colour dots, and an `Examples` button. Selected state is clear (ring + tick + "Selected").
Style data (add to `style_hints.py` and return from `/api/styles`):
```
id, name, tagline, best_for[], feel[3 words], palette[{name, hex}], key_items[4 plain items],
cost_feel ("Lower" | "Middle" | "Higher"), examples[{room, before, after, width, height}]
```
Writing rules: tagline = one plain sentence. Example: Scandinavian — `Light, calm and simple. Pale wood, soft whites, wool and linen.` Best for: `Small rooms, lots of daylight.` Never reuse the furniture list as the description.

**S-02 [P0] "Examples" button.**
Opens a modal (desktop) or bottom sheet (mobile, `vaul`) with a swipeable gallery (`embla-carousel-react`): 3 to 4 before/after pairs, the palette with names, the `key_items`, and `best_for`. Buttons: `Use this style` and `Close`. Keyboard and screen reader friendly.

**S-03 [P0] Make the example images properly (you said you'll add them).**
- Use the same 3 sample rooms for every style (a living room, a bedroom, a dining/work corner). Run each through the app once per style and keep the best result. This gives fair before/after pairs, and the same photos double as the "Try a sample room" images (L-05).
- Only use images you made or own. Do not download stock photos.
- Folder: `frontend/public/styles/{style_id}/{room}-before.webp` and `{room}-after.webp`, plus `{room}-thumb.webp` (480 px wide).
- Sizes: full 1280 px wide, quality 80, under 150 KB each. Thumb under 40 KB. Keep the exact same aspect ratio for before and after.
- Add a small `manifest` (`public/styles/index.json`) with width/height so the layout doesn't jump.
- Add alt text: `Living room in Scandinavian style: light oak table, wool chair, white walls`.

**S-04 [P1] Find a style quickly.**
- Filter chips on top: `All · Light & airy · Warm & cosy · Bold · Classic · Cultural`. (Map each style to one or two of these.)
- A search box ("Search styles").
- `Surprise me` picks a random style.
- Remove budget tags from the cards (cost feel goes inside Examples).

**S-05 [P1] More choice, with quality over count.**
You have 10 styles (5 in `STYLE_TEMPLATES`, 5 in `ADDITIONAL_STYLES`). Add 6 to 8 that people ask for, but only ship a style once it has good examples:
`Mid-century modern`, `Modern farmhouse`, `Rustic / cabin`, `Art deco`, `Tropical / resort`, `Wabi-sabi / Zen`, `Boho-Scandi`, `Classic French`.
Also add:
- `Describe your own` — free text ("like a small boutique hotel"). Uses `style_override` text.
- `Mix two styles` — a main style plus an accent style (Part 2 CU-04).

**S-06 [P1] Styles must depend on the room type.** The current style data talks about sofas and coffee tables. A bedroom or kitchen gets a sofa. See Part 2 PR-05. In the UI, show the room type chips (living, bedroom, ...) above the style list and filter examples by room.

---

## C. Customization panel (UI)

Current problems (from `AdvancedOptions.tsx`, `DesignEditorPanel.tsx`, and the mobile screenshot):
- Hidden inside "Advanced Customization". Most people never open it, yet it is the main way to control the result.
- Few options: 7 furniture chips, 3 "avoid" chips, 3 budget buttons, 3 lighting chips, 1 colour text box.
- The same code and the same lists are copied in two files.
- "Reset Options" shows even when nothing is set. Selected chips are hard to tell from unselected ones in dark mode. No `aria-pressed`.
- Budget tier repeats the style's budget tag.
- Nothing says whether the choices were actually used (and today some are silently dropped, see Part 2 PR-02).

**C-01 [P0] One shared component, three sections, visible by default.**
`<DesignOptions value onChange mode="create" | "edit" />` in `components/design-options/`. Delete the copies. Sections as cards, not an accordion:

1. **About the room** — room type chips (auto-detected if left empty), room size (optional, with `ft/m` switch and a `Measure it` link).
2. **How much should change?** — three big choices:
   - `Light refresh` — Same furniture and layout. New colours, fabrics and decor.
   - `Balanced` (default) — Keep the main furniture, move things around, swap a few pieces.
   - `Full redesign` — New furniture and a new layout. Walls, windows and doors stay.
3. **What we see** (after the quick scan, Part 2 CU-06) — list of items found. Each has `Keep · Change · Remove`. `Skip` goes straight on.
4. **Look and feel** — up to 3 mood chips (`Cosy, Bright and airy, Calm, Bold, Warm, Minimal, Luxurious`), up to 3 colours (swatches from the style palette + common colours + type your own), wall colour (`Keep` or pick), lighting (`Keep the original`, `Warm`, `Cool`, `Daylight`).
5. **Must have / Avoid** — room-aware chips + `Add your own` (type and press Enter to make a chip). Warn if the same thing is in both.
6. **Who uses the room** — `Kids · Pets · Works from home · Older people`. (Turns into practical choices like tougher fabrics and rounded corners.)
7. **Notes** — one text box, 300 characters, with a counter. Examples in the placeholder.

**C-02 [P1] Show how many choices are set and what will be sent.** A bar at the bottom: `6 choices set`. `See what we'll ask the AI` opens plain-language sentences (not the raw prompt): "Keep: brown sofa. Avoid: dark colours. Room: living room, about 12 by 14 ft."

**C-03 [P1] Selected state that works.** Selected chip: filled accent + check icon + `aria-pressed="true"`. Unselected: outline. Contrast ≥ 4.5:1 in both themes. Avoid chips use a different icon (minus) as well as colour.

**C-04 [P1] Remember choices.** Save the last used options per user (Part 2 CU-08). On create, prefill them with a small `Reset` link (only visible when something is set). On results, "Edit" starts from the choices used for that version.

**C-05 [P1] After the design: "Your choices" chips** on the results page, each marked `Used` or `Couldn't fit` using the backend's `applied_options` / `dropped_options` (Part 2 PR-02). Never silently ignore a choice.

**C-06 [P2] Presets.** `Save these choices as a preset` (e.g. "Cosy, no dark colours, has dog") and a `Presets` dropdown.

**C-07 [P2] Inspiration photo (Gemini only).** Optional second upload: `Add a photo you like`. Only shown when the chosen provider supports two images (Part 2 PV-04). Label it clearly: `The AI will use it as a mood guide, not copy it.`

**C-08 [P1] Room size.** Two number inputs with unit switch, validation (3–60 ft / 1–18 m), and a link to the measure tool. If empty, send nothing (don't send the AI's guess).

---

## G. Generating screen (`AnalysisPage.tsx`)

**G-01 [P0] Real stages only.** Show the stages the backend reports (`uploading`, `scanning`, `designing`, `saving`, `listing`), with a live timer. No timers faking progress. If the backend can't report a stage, show one honest line: `Working on it... 0:34`.

**G-02 [P0] Survive refresh and leaving** (B-04): route `/analysis/:id`, poll by id, `Leave this page` is safe and says so.

**G-03 [P1] Cancel.** `Cancel` button calls `POST /generate/{id}/cancel` (Part 2 JB-04), then returns to the upload page with everything still filled in.

**G-04 [P1] Useful waiting, not decoration.** Below the stages, rotate 5 or 6 real tips ("Open curtains and turn on the lights for better photos", "Use `Change something` for small edits instead of starting again"). No moving scan lines or pulsing sparkles. Respect `prefers-reduced-motion`.

**G-05 [P1] Failure screen.** Use V-06 copy, two buttons (fix action + `Try again`), `Back to upload` link, `Copy details`. `Try again` re-uses the same photo and choices and must not create a duplicate project (today `forceNew: true` makes a new child each time).

**G-06 [P2] Slow warning.** After 3 minutes show the V-04 line. After 10 minutes the backend marks the job failed (Part 2 JB-03).

**G-07 [P2] Done moment.** When ready, go straight to results. No 400 ms artificial wait. If the page is hidden, play a short sound only if the user turned sound on, and update the tab title to `Ready — RoomCanvas`.

---

## R. Results page (`ResultsPage.tsx`)

Today the page has 8+ buttons in one row (Rename, Duplicate, Download, Share, Measure Room, Regenerate, Save version, Delete), a long right column of stacked cards, and a "Current Edit" box that, for the first version, prints the AI's long internal prompt in italics (because `isRefinement === isCompleted`).

**R-01 [P0] Fewer buttons, clear order.**
Top bar: `← Library`, project name (click to rename, pencil icon), status. Buttons: `Download` (primary), `Share`, `Change something`, `⋯` (Rename, Duplicate, Measure this room, Delete). Delete never sits next to Download.

**R-02 [P0] Remove the "Current Edit" box** for first versions. For later versions show the short instruction the user typed (`change_summary`), not the AI's prompt.

**R-03 [P0] Compare the whole room.**
- Use the original's real aspect ratio (`width`/`height` from the API, Part 2 IM-03) and `object-contain`. No cropping.
- Both layers share one box and one zoom/pan.
- Add `Hold to see original` (press and hold button) and a fullscreen view with pinch-zoom (`react-zoom-pan-pinch`).
- Run the "reveal" animation only the first time a person sees a design, not on every visit.
- Make the handle bigger on touch (44 px hit area). Keep keyboard arrows.
- Labels `Before` / `After`.

**R-04 [P1] Layout.**
Desktop: image area on the left (compare by default; small `Compare / Side by side / After only` switch; fullscreen button), versions strip under the image, and on the right a tabbed panel: `Change · Your room · Colours · Notes`. Not a long wall of cards.
Mobile: image full width, sticky bottom bar `[Change] [Download] [Share] [⋯]`, tabs under the image, `Change` opens a bottom sheet (MOB-04).

**R-05 [P1] Favourite and "Use this version".** Replace `Save version` with a heart (`favourite`, Part 2 API-03). On the versions strip, `⋯` per version: `Use as current`, `Download`, `Delete`.

**R-06 [P0] Share and download that work.**
- Mobile: Web Share API with the image as a file (`navigator.share({ files })`, check `navigator.canShare`). Fallback: download.
- Public link (Part 2 API-05): `Create link`, `Copy link`, `Turn off link`. Public page `/s/:token` shows the slider and a `Try with your room` button.
- `Download`: JPG by default (filename like `roomcanvas-living-room-scandinavian.jpg`). `Download before and after` makes one stitched image (client canvas or `html-to-image`).

**R-07 [P1] "Try another take".** Same photo, same choices, new random result. Show it on every completed version. Name it `Try another take` (not "Regenerate"). Fix B-01.

**R-08 [P1] Versions strip.**
- Label by what changed: `Original photo`, `Walls light green`, `Another take`, not `Refinement N` (the current numbering also counts backwards).
- Show a date, and `Based on: {label}` when it came from an older version.
- Always-visible `⋯` (B-15). Delete asks first. No right-click-only menus.
- Show in-progress versions with a spinner and a `Cancel` link.

**R-09 [P0] "Change something" box behaviour.**
- One text box + contextual chips (R-10) + the shared `DesignOptions` for extra changes (C-01, `mode="edit"`).
- Style change = a button `Try a different style` that opens the style picker and creates a new branch from the original photo (B-05).
- Text edits always start from the version you are looking at.
- Show a short note: `Each change works on the current picture, so many small edits in a row can slowly blur details. For a clean start, use "Try another take".`
- Disable while a version is being made, and say why.

**R-10 [P1] Smart suggestions.** Chips are built from the scan result: `Remove the {object}`, `Make the {sofa} a different colour`, `Add plants`, `Make the room feel warmer`, `Change the rug`. If no scan exists, show 4 generic ones that are always safe (`Add plants`, `Warmer lighting`, `Cleaner look`, `New wall colour`). Never show a chip that doesn't match the room.

**R-11 [P1] "Your room" tab = a shopping list that matches the picture.**
Today the items and prices describe the old photo (analysis runs before the design exists), so they don't match the new picture. After the image is ready, the backend lists what is in the new design with rough price ranges in the user's currency (Part 2 FT-01). Show: item name, short description, price range, `Search online` link (opens a shopping search for that item). Say clearly: `Rough guesses.` Show a skeleton while it loads.

**R-12 [P2] "Colours" tab.** Take the palette from the generated picture in the browser (`colorthief` or `node-vibrant`), not from AI text. Show 5 swatches with names (nearest named colour) and hex. Tap to copy. A note: `Screens change colours. Check a paint sample before you buy.`

**R-13 [P2] "Notes" tab.** A text area saved with the project (Part 2 API-03). Placeholder: `Things to remember, like measurements or shop names.`

**R-14 [P2] Design brief.** `Save as PDF` button: before/after, palette, shopping list, notes, measurements. A print stylesheet (`window.print()`) is enough for v1. (Part 2 FT-02.)

**R-15 [P2] Units and currency** everywhere use the user's settings (K-03).

**R-16 [P2] Loading and error states.** Use skeletons that match the final layout. Failed version: the V-06 message + `Try again`.

---

## H. Library (`HistoryPage.tsx`, `HistoryCard.tsx`)

**H-01 [P1] Show every project, including in-progress and failed.** The backend skips projects with no completed version (Part 2 BE-06). In-progress cards show a spinner and `Making your design...`. Failed cards show the message and `Try again` / `Delete`.

**H-02 [P1] Toolbar that fits on a phone.**
Today: search + style select + status select + grid/list toggle + sort + `Clear All` in one wrapping row.
New: a search box (always visible), a `Filter` button (opens a sheet: Style, Room, Status, Favourites), a `Sort` dropdown, and a grid/list toggle on desktop only. Show active filters as removable chips under the bar. `Clear All` moves to `Settings → Your data` with typed confirmation (V-07).

**H-03 [P1] Search that does something.** Server-side (Part 2 API-02): matches name, style, room type, notes. Keep the URL in sync (`?q=&style=&room=&fav=1&sort=`) with `nuqs` or `useSearchParams`, so back/forward and links work.

**H-04 [P1] Real pagination.** Today it loads the first 50 and filters those in the browser. Use infinite scroll (`@tanstack/react-query` `useInfiniteQuery`) with `limit=24`, cursor from the API. `@tanstack/react-virtual` if the list gets long.

**H-05 [P1] Cards.** Consistent 4:3 box with `object-cover` (the card is a thumbnail; the full photo is on the results page), title, style chip, date, heart. A visible `⋯` button on every card, not only on hover. Use the real thumbnail (IM-03). `loading="lazy"`, `decoding="async"`, set `width`/`height`. The before/after toggle on a card stays but must work by tap.

**H-06 [P2] Names.** Replace "Untitled Design - 3" with `{Room type} · {Style}` ("Living room · Japandi") until the person renames it. Rename must not overwrite the detected room type (Part 2 BE-07, new `title` column).

**H-07 [P2] Group and organise.** Group by `Today / This week / Earlier`. Later: `Spaces` (e.g. "Flat 12B" with rooms inside) and tags.

**H-08 [P2] Bulk actions.** `Select` mode: delete or favourite several.

**H-09 [P2] Better empty states** (V-07) with one button.

---

## K. Settings, profile, API keys

**K-01 [P0] Make "connect your AI" easy.**
`ApiKeysSection.tsx` uses words like "Analysis Provider (Text)", "Generation Provider (Image)", "Provider Keys & Models". New people don't know what any of that means.
New card, `Connect your AI`:
```
Step 1  Get a free Gemini key.   [Open Google AI Studio]
Step 2  Paste it here.           [ key field ] [Save & test]
Status: ✓ Works   |   ✗ Rejected: check the key   |   Not set
```
- `Save & test` calls a test endpoint (Part 2 PV-06) and shows the result.
- Default path: **one Gemini key does everything** (it can read the photo and make the image). Replicate is an optional extra: `Use Replicate for higher quality edits (pay per image)`.
- Models and provider pickers go under `Advanced`.
- Plain cost note: `Gemini has a free tier with daily limits. Replicate charges per image. Check their pricing pages.`
- Show the key masked (`AIza••••7Qx2`), `Replace`, `Remove`.
- Add a `Where do I get a key?` link on the upload page and generating-failed page too (B-09, V-06).

**K-02 [P1] Settings page structure.** `Appearance · Units & currency · Your AI · Data · About`. Move Camera/AR permissions to the measure page (ask when needed). Remove the "Notifications" toggle unless email is really sent. Remove the duplicate "Interactive Guide" block (keep one `Show the tour again` link).

**K-03 [P1] Units and currency.** Settings: `Units` (feet / metres), `Currency` (default from `Intl`/`navigator.language`, user can change; INR, USD, EUR, GBP at least). Save to the user. Use in the options, results, shopping list. Pass `currency` and `units` to the backend (Part 2 FT-01).

**K-04 [P1] Your data.** `Export my designs` (zip of images + JSON), `Delete all my designs` (typed confirmation), `Delete my account` (removes storage files too, Part 2 API-07).

**K-05 [P2] Profile page.** Remove "Manage your public information" and "How others can find you". It is a private account. Keep name, photo, and the two stats. Say what happens to the photo: `Only you see this.`

**K-06 [P2] Theme.** Keep light/dark/system. Check every screen in both. See D-04.

---

## M. Measure tools

**M-01 [P1] One "Measure" page with two clear methods.** Route `/measure` (keep `/measure-live` as redirect).
- `Measure from a photo` — works on any phone or laptop. Upload a photo (or choose a project), pick a reference (credit card, A4 paper, door), tap its 4 corners, then tap two points to measure. Today this only exists inside a finished design; it must also work without one.
- `Live AR measure` — Android Chrome only. Detect support first and put the supported method first.
Fix B-07.

**M-02 [P1] Honest accuracy line.** `Rough measure. Check with a tape before you buy anything.` Remove "precision" claims (tour, AR page).

**M-03 [P2] Save measurements to the project** (`Wall A: 3.2 m`), and show them in the Notes tab and the design brief.

**M-04 [P1] "Will it fit?" tool.** Pure frontend. Pick or type a furniture size (sofa 210 × 90 cm), choose a measured wall/space, get `Fits with 40 cm spare` or `Too long by 15 cm`. Presets for common items (sofa, bed, wardrobe, dining table). Very useful in daily life and needs no AI.

**M-05 [P2] Units** follow the setting (K-03). Tap a line to edit its value.

---

## X. Changelog page (only v1.0.0)

**X-01 [P1] Add `/changelog`.**
- Data in `frontend/src/content/changelog.ts` as a typed array (`version`, `date`, `title`, `groups: { label: 'New' | 'Improved' | 'Fixed', items: string[] }[]`). Adding a version later = adding one object.
- Page: simple list, newest first, one card per version, same styles as the rest. Link from the footer (`v1.0.0`), the avatar menu (`What's new`) and Settings → About.
- Read the version number from `package.json` (Vite `define`) so the footer and page always match.
- v1.0.0 entry (use the real release date when you ship):
```
v1.0.0 — First release

New
- Upload a room photo and redesign it in one of 10 styles.
- Drag the slider to compare before and after.
- Change one thing at a time ("make the walls light green"). Every change keeps its own version.
- Measure from a photo, or use AR measure on supported Android phones.
- Library with search, rename, duplicate and download.
- Light and dark theme. Install it on your phone like an app.
- Use your own Gemini or Replicate key.
```
Keep it short and true. Later versions get their own block.

---

## O. Other pages

**O-01 [P2] About, Contact, Terms, Privacy** (not in the export as text, only routes). Check each one: plain language, says what you store (photos, generated images, email, name), where (Supabase, Firebase), how to delete it, and who to email. No legal-looking filler. Add the date it was last updated.

**O-02 [P2] Email verification banner** (`VerificationBanner`): keep, with one line of text and a `Resend` button. Don't block using the app unless the backend needs it.

---

## MOB. Phone plan

Design for **360 × 800 first**, then widen. Test at 360, 390, 412, 768, 1024, 1440.

**MOB-01 [P1] Navigation.** Bottom tab bar on `< md`: `Create` (centre, accent), `Library`, `Measure`, `Me`. Slim top bar: logo, search icon, generating pill (N-06). Remove the right-hand drawer. Respect `env(safe-area-inset-bottom)`. Hide the tab bar on the generating screen and in fullscreen compare.

**MOB-02 [P0] Create flow as a wizard** (U-01): one task per screen, sticky bottom bar with `Back` / `Next` / `Create my design`, 16 px inputs (stops iOS zoom), keyboard-aware (the notes box must stay visible when the keyboard opens; use `visualViewport`).

**MOB-03 [P1] Style picker on a phone.** A 2-column grid of image cards (not 1 column of text), with `Examples` opening a bottom sheet. Filter chips scroll sideways. Selected style shows as a small chip in the sticky bar.

**MOB-04 [P1] Bottom sheets** (`vaul`) for: Examples, Filters, Change something, share options, version menu. Drag to close, handle bar, focus trap, `Escape`/back button closes. Don't use centred modals for forms on phones.

**MOB-05 [P1] Results on a phone.** Image first, full width, no horizontal scroll; sticky action bar (R-04); tabs below; versions as a horizontal strip with snap; compare slider with a big handle and `Hold to see original`; fullscreen with pinch-zoom; analysis shown in tabs/accordions, not stacked cards.

**MOB-06 [P0] Images.**
- Real thumbnails and medium sizes (Part 2 IM-03). `srcset` + `sizes`: `<img srcset="{thumb} 480w, {medium} 960w, {full} 1600w" sizes="(min-width: 1024px) 33vw, 100vw">`.
- `loading="lazy"` and `decoding="async"` on everything except the single main image on a page. Remove `fetchPriority="high"` from the many images that have it now.
- Reserve space with `width`/`height` or `aspect-ratio` from the API to avoid jumping.
- Optional: a tiny blurred placeholder (ThumbHash/BlurHash) stored with each image.
- Library grid: 2 columns on phones, 24 per page, small thumbs only.
- Landing/examples: WebP, below-the-fold lazy.

**MOB-07 [P1] Touch rules.** Hit areas ≥ 44 × 44 px. No hover-only controls, no right-click-only menus (use `⋯` or long-press). Compare slider uses pointer events (already) and doesn't block page scroll outside the image. Use `100dvh`, not `100vh`. Toasts must not cover the bottom bar.

**MOB-08 [P1] Camera and photos.** `Take photo` and `Choose photo` big buttons (already there). Add a short tips link. Compress before upload (U-02). Handle HEIC (U-03). Warn on portrait orientation: `Landscape photos usually work better.`

**MOB-09 [P2] PWA.** Remove the orientation lock. Update prompt instead of auto reload (B-24). Offline page for the library: `You're offline`. Show an install hint (`Add to Home Screen`) only after the first finished design, once.

**MOB-10 [P2] Slow networks.** Retry with a short message on failed requests. The generating page must recover after the phone sleeps or loses signal (polling by id, G-02). Upload shows progress (U-02).

**MOB-11 [P2] Performance budget.** Landing JS under 200 KB gzipped, no `three`/`@react-three` outside the AR page (already lazy; confirm in the build output), Lighthouse mobile score 90+ on landing and upload. Check with the bundle visualizer (`rollup-plugin-visualizer`).

---

## D. Look and feel (so it doesn't look generic)

**D-01 [P1] Keep the warm terracotta accent** (`#B76E4D` light, `#E58A63` dark). It is the app's best identity. Use it for the main button, selected states and links only. Everything else is neutral.

**D-02 [P1] Type.** Keep Plus Jakarta Sans for the interface. Add one serif for big headings only (Fraunces, Newsreader or Instrument Serif via `@fontsource`) to get a magazine/interior feel. Sentence case. Remove tiny uppercase letter-spaced labels except in 1 or 2 places.

**D-03 [P1] Use pictures, not icons, to explain.** Examples, style photos, before/after. Icons only for actions (lucide, one stroke width 1.75, no sparkle on everything).

**D-04 [P1] Dark mode check.** In the screenshots, secondary text is low contrast on near-black and chips look the same selected or not. Check: body text ≥ 4.5:1, secondary text ≥ 4.5:1 (don't use `text-tertiary` for anything people must read), disabled controls clearly different, focus rings visible.

**D-05 [P1] Buttons.** Primary = solid accent. Secondary = outline. Ghost = text. Disabled = grey surface, grey text, no shadow. Loading = spinner + same width. One primary per screen. 

**D-06 [P2] Motion.** Remove: floating blurred blobs, scan lines, pulsing sparkles, scroll-progress bar, delayed page exit. Keep: fade in (120 to 180 ms), sheet slide, slider reveal on first view, count-up nowhere. Everything respects `prefers-reduced-motion` (already in `globals.css`; check every Framer Motion use).

**D-07 [P2] Spacing and shape.** Two corner radii (12 px for controls, 20 px for cards). One shadow level. Borders over shadows. Same page padding everywhere (`px-4 sm:px-6`). One max width for text pages (`max-w-3xl`) and one for app pages (`max-w-6xl`).

**D-08 [P2] Components.** Create `Chip`, `ChoiceCard`, `Sheet`, `EmptyState`, `ErrorState`, `StatusPill` in `components/primitives/`. Use them instead of repeating long `className` strings (the chip classes are pasted ~10 times today).

**D-09 [P2] Nice small libraries** (only what is used, lazy-load heavy ones): `vaul` (sheets), `embla-carousel-react` (carousels), `driver.js` (tour), `browser-image-compression` + `exifr` (photo prep), `heic2any` (HEIC, dynamic import), `react-zoom-pan-pinch` (zoom), `html-to-image` (share image), `colorthief` or `node-vibrant` (palette from image), `idb-keyval` (draft photo), `@tanstack/react-virtual` (long lists), `nuqs` (URL state), `react-error-boundary`. `lucide-react`, `cmdk`, `zod`, `date-fns`, `framer-motion` stay.

---

## Q. Quality checks (use as the test list)

**Q-01 [P1] Smoke test on real devices before the demo:** Android Chrome, iPhone Safari, one laptop. Flow: sign up → tour → upload → style examples → details → create → wait → compare → change something → versions → download → share → library search → delete → sign out/in → refresh in the middle of generation.

**Q-02 [P1] Add Playwright smoke tests** for: landing loads, sign-in page, upload validation, style preselect via URL, library empty state, 404 page, in two viewports (390 × 844 and 1280 × 800). Mock the API. These would have caught B-01, B-06, B-07.

**Q-03 [P2] Accessibility pass.** Every chip/toggle has `aria-pressed`; every image has useful alt (or `alt=""` if decorative); dialogs trap focus and restore it; the sheet and tour work with keyboard; form errors are announced (`role="alert"`); colour is never the only signal.

**Q-04 [P2] Text pass.** Read every string out loud. If a friend wouldn't say it, rewrite it. Search the code for the banned words in V-01 (`grep -rniE "transform|reimagin|photorealistic|spatial|curated|seamless|precision|locked"`).

**Q-05 [P2] Empty, loading, error, slow and offline** state exists for every screen that loads data.

---

*End of Part 1. Continue with Part 2 for customization data, prompts, image quality, AI providers, jobs, APIs, new features and ops.*
