# RoomCanvas AI — Polish & Enhancement Master Plan (`polish.md`)

This specification details the comprehensive polish and quality enhancement plan for **RoomCanvas AI**. It covers two non-breaking phases: **Phase 1: Frontend Polish, Content & AR Improvements** and **Phase 2: Backend AI Prompting, Analysis & Generation Polish**.

---

## Executive Summary

| Phase | Core Objective | Key Deliverables | Risk Level |
|---|---|---|---|
| **Phase 1 (Frontend)** | Zero-glitch UI/UX, unified image sizing, responsive AR measurement, touch/mobile optimization, themed interactive tour, and human-crafted copy. | • Identical 1:1 Before/After image sizing<br>• Responsive AR measurement lines & draggable endpoints<br>• Native Framer Motion Onboarding Tour<br>• Mobile touch improvements<br>• Complete copy overhaul (zero AI slop) | Minimal (No breaking changes to store/API) |
| **Phase 2 (Backend)** | Photorealistic redesign prompts, smarter architectural preservation, enhanced room analysis, and realistic styling hints. | • Refined `prompt_builder.py` with spatial lighting anchors<br>• Upgraded `analysis_service.py` feature prompts<br>• Improved variation descriptors & quality clauses<br>• Backward-compatible prompt contracts | Zero (Preserves JSON schema & endpoints) |

---

## Phase 1: Frontend Polish, UX & AR Measurement

### 1. Image Sizing & Alignment Synchronization (CompareSlider & Side-by-Side)
#### Root Cause Analysis
- In `CompareSlider.tsx`, container aspect ratio was driven solely by `afterImgRef.naturalWidth / afterImgRef.naturalHeight`.
- When an uploaded user photo (e.g., 4:3 or original camera sensor ratio) differs slightly from AI output (e.g., 1024x1024 or 1344x768), `object-contain` letterboxes the original image independently from the redesigned image.
- Consequently, the Original image renders physically smaller with extra padding inside `beforeWrapperRef`, causing misalignment during comparison wipes.
- In `ResultsPage.tsx` side-by-side mode, cards use `max-h-[75vh] w-full h-auto object-contain`, which causes uneven heights between the two columns if aspect ratios differ.

#### Implementation Blueprint
1. **`CompareSlider.tsx` Sizing Engine Overhaul:**
   - Detect both `beforeImgRef` and `afterImgRef` natural dimensions upon loading.
   - When in compare mode, ensure both images share the identical rendered bounding box:
     - Use `object-cover` for unified full-bleed comparison (default for professional sliders), OR
     - If `objectFit="contain"` is selected, constrain both images to a shared synchronized inner canvas box computed from `Math.min(aspectRatioBefore, aspectRatioAfter)` so neither image has asymmetric letterboxing.
   - Remove `fillParent` aspect ratio distortion by applying a consistent wrapper with matched dimensions.
2. **`ResultsPage.tsx` Side-by-Side Viewport Alignment:**
   - Standardize side-by-side containers to a fixed uniform aspect ratio frame (`aspect-[4/3]` or `aspect-[16/10]`) with subtle ambient blurred backdrops.
   - Guarantee that both Original and Redesigned images occupy identical visual dimensions side by side on both desktop and mobile viewports.

---

### 2. AR Measurement Enhancements (Apple Measure App Fidelity)
#### Current Limitations
- Line thickness is hardcoded to `THREE.CylinderGeometry(0.0032, 0.0032, 1, 10)` regardless of whether viewing on a 4K desktop monitor or a 6-inch mobile phone.
- Measurements are currently static points; once Point A and Point B are placed, any inaccuracy requires pressing "Undo" and re-measuring from scratch.

#### Implementation Blueprint
1. **Dynamic Responsive Line Thickness:**
   - Device & screen DPI awareness:
     - **Mobile devices (`window.innerWidth < 768`):** Radius `0.0024m` (2.4mm) — razor-sharp, unobstructed view of corners and baseboards.
     - **Desktop/Tablets (`window.innerWidth >= 768`):** Radius `0.0042m` (4.2mm) — bold, clean visual clarity for previewing.
   - Dynamic vertex-shader or distance-attenuated scaling: maintain constant perceptible line weight regardless of camera distance from the wall.
2. **Draggable & Extensible Endpoints (No More Frantic Undoing):**
   - **Interactive Handles:** Render slightly larger, soft-glowing spherical grab handles (`SphereGeometry(0.014m)`) at `pointA` and `pointB` for completed measurements.
   - **Tap-to-Select / Drag Mode:**
     - Tapping any completed measurement or endpoint highlights it as "active".
     - Raycast pointer/reticle movement updates the selected endpoint in real-time, dynamically recalculating the live distance read-out.
     - Re-tapping or releasing locks the new endpoint position with micro-haptic feedback (on supported devices).
3. **Smart Magnetic Snapping:**
   - Add subtle snapping when the reticle is within 5cm of an existing measurement point (useful for measuring perimeter walls or room corners continuously).

---

### 3. Themed Onboarding Tour (Framer Motion Native)
#### Design & UX Specifications
- **Zero Heavy External Dependencies:** Built using native `framer-motion` and React Portals, flawlessly matching RoomCanvas dark luxury theme (`--color-surface`, `--color-accent`, glassmorphism).
- **Interactive Spotlight Overlay:** Dynamic SVG mask with smooth spring animations highlighting targeted UI elements with a darkened backdrop.
- **Guided Flow (5 Strategic Steps):**
  1. **Upload & Photo Tips:** Explains taking eye-level photos, keeping lights on, and supported formats.
  2. **Style Selector:** Explains aesthetic options, material palettes, and architectural preservation.
  3. **Customization & Budget:** Explains room dimensions, color preferences, and must-have furniture.
  4. **Interactive Compare Slider:** Shows how to drag slider, toggle side-by-side, and inspect details.
  5. **Timeline & Refinements:** Shows how to prompt AI to swap specific furniture or re-render without losing history.
- **Persistence & Controls:**
  - Auto-starts on first visit to `/upload`.
  - Stored in `localStorage` (`roomcanvas_tour_completed: "true"`).
  - Restartable anytime via the Help icon in the navbar or Settings page.
  - "Skip Tour" and keyboard navigation (`Escape`, `ArrowRight`, `ArrowLeft`).

---

### 4. Text & Content Overhaul (Eliminating AI Slop)
#### Content Philosophy
Replace generic, repetitive buzzwords ("AI understands your room", "stunning transformations") with tangible interior design terminology and actionable user guidance.

#### Page-by-Page Rewrites:
1. **Landing Page:**
   - **Hero:** "Architectural-grade interior redesigns. Keep your walls, floors, and windows — reimagine everything else."
   - **Value Badges:** "True Architectural Preservation", "Accurate Spatial Lighting", "Iterative Design Timeline".
   - **Steps:**
     - Step 1: *Capture* — "Photograph your space from a corner at eye level for optimal spatial depth."
     - Step 2: *Configure* — "Select a curated aesthetic palette, specify room dimensions, or set budget constraints."
     - Step 3: *Reimagine & Refine* — "Generate photorealistic renders and refine specific furniture items in natural language."
   - **FAQ:** Concrete answers regarding image resolution, privacy, commercial rights, and render timelines.
2. **Upload & Setup Hints:**
   - Provide concrete photography tips: "Shoot from chest height", "Include visible floor-to-wall boundaries", "Turn on ambient room lights".
3. **Analysis & Generation Stepper:**
   - Replace generic strings with precise architectural milestones:
     - "Detecting structural boundaries and load-bearing walls..."
     - "Calculating ambient and directional lighting vectors..."
     - "Segmenting movable furniture and identifying floor plane..."
     - "Composing materials, textiles, and proportional furniture..."
     - "Synthesizing high-fidelity architectural render..."
4. **Results & Refinement Hints:**
   - Add prompt suggestion chips: "Replace sofa with low-profile beige linen sectional", "Add recessed ceiling lighting", "Swap coffee table for walnut oval table".

---

### 5. Mobile & Touch Polish
1. **Touch-Safe Slider Dragging:**
   - Prevent any link preview dragging, text selection, or page scroll while dragging the comparison slider handle.
   - Maintain a minimum 48px touch target area around the slider pill.
2. **Context Menus & Long-Press:**
   - Ensure right-click context menus on library cards also open seamlessly on mobile via 3-dots button and touch long-press.
3. **Responsive Breakpoints:**
   - Fine-tune Results page layout on screens `< 640px`: floating action bar for quick download/share, sticky version timeline, and full-width side-by-side stack.

---

## Phase 2: Backend AI Prompting & Generation Quality

### 1. `prompt_builder.py` Modernization
#### Improvements:
1. **Enhanced Architectural Preservation Anchor:**
   - Strengthen negative guidance: forbid warping ceiling lines, changing window mullion patterns, altering doorway heights, or curving straight walls.
2. **Photorealistic Lighting Integration:**
   - Instruct the model to analyze the light source in the original photo (e.g. "Maintain the primary natural light direction from the left window, casting soft directional shadows consistent with 3000K warm interior illumination").
3. **Material & Texture Realism Prompts:**
   - Upgrade style descriptors with tactile materials: bouclé wool, matte oiled oak, honed travertine, brushed brass, natural linen, and fluted acoustic wood paneling.
4. **Intelligent Inpainting & Object Removal:**
   - Refine removal clauses to enforce correct perspective texture continuation across baseboards and floor joints.

---

### 2. `analysis_service.py` & Hints Refinement
1. **Spatial Depth & Occupancy Analysis:**
   - Instruct Gemini vision prompt to extract room depth, ceiling height estimation, and primary window orientation.
2. **Actionable Recommendations:**
   - Produce structured design rationales that explain *why* specific furniture layouts and color palettes were selected for the space's dimensions.
3. **Zero Breaking Changes:**
   - Maintain the exact `AnalyzeResponse` JSON schema (`room_type`, `style_detected`, `movable_objects`, `palette`, etc.) to preserve full frontend and mobile compatibility.

---

## Verification & Quality Assurance Strategy

```powershell
# 1. Backend Verification
cd backend
.\venv\Scripts\python.exe test_imports.py
.\venv\Scripts\python.exe -c "from app.ai.prompt_builder import build_full_prompt; print('Prompt builder OK')"
cd ..

# 2. Frontend Verification
cd frontend
npx tsc --noEmit
npm run build
cd ..
```

- **Manual Testing Scenarios:**
  1. Compare Slider with different aspect-ratio images (portrait original vs landscape redesign) -> verify both are identical size and align without distortion.
  2. Mobile device emulation (375px & 412px) -> test slider dragging, measure line handles, and tour steps.
  3. AR scene inspection -> verify line thickness on desktop vs simulated mobile, test endpoint dragging.
  4. Generation test -> verify prompt compilation, token count limit (< 480 tokens), and clean image output.
