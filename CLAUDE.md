### 1. Project Overview & Hosting Requirement

**Halftone Collage Studio** is a public, responsive, real-time web workbench built directly on top of the upstream Claude Code Skill repository isYeyee/halftone-collage-skill. It ports the Skill's visual system, cutout/composition rules, and rendering logic into a browser-based interactive studio that transforms 4–7 neighborhood photos and a location name into print-inspired halftone collage posters (`With Background` and `Transparent` PNG exports).

- **Self-Hosted Static Codebase (No Platform Lock-In):** Build as a clean, standard static web application (**Vite + React + TypeScript + Tailwind CSS**). Local development uses `npm run dev` for preview and testing; `npm run build` must output pure static HTML/CSS/JS files in `dist/` that can be deployed to any custom domain, GitHub Pages, Vercel, or Cloudflare Pages—**never rely on Claude-hosted domains or proprietary hosting runtimes**.
- **Zero-Backend / 100% Client-Side V1:** All AI cutout segmentation and canvas rendering run directly in the browser with zero server or paid API dependencies.
- **Future Extensibility (Step 3 Ready):** Keep two modules cleanly decoupled for future brand editions (e.g., 3361 Edition):
    1. `src/presets/` — ink palettes and optional micro-caption/brand watermark overlays (disabled in this public generic build—do NOT render any `3361` caption here).
    2. `src/engine/cutout.ts` — cutout provider interface (V1 uses free browser-side ONNX/WASM segmentation; future editions can swap in a vision API).

### 2. Repository & Asset Structure

```
.
├── CLAUDE.md
├── README.md
├── index.html
├── package.json
├── public/
│   └── assets/
│       ├── logo.svg                 # Custom halftone dot-gradient brand logo
│       ├── bg/                      # Fixed page background image
│       ├── fonts/                   # LibreFranklin-Black.ttf, Inter (Light/Medium)
│       ├── wash/                    # Hand-torn paper wash assets (100% opaque sources)
│       └── samples/                 # Built-in default sample poster photos (e.g., Bushwick)
├── design/                          # UI mockup screenshots exported from Figma/Notion
│   ├── desktop-main.png
│   ├── desktop-upload-hover.png
│   ├── phone-main.png
│   ├── phone-adjust.png
│   └── phone-upload.png
└── src/
    ├── engine/
    │   ├── cutout.ts                # Client-side AI subject cutout + in-memory cache
    │   ├── layout.ts                # Asymmetric 5–8 element collage layout & shuffle seed
    │   ├── halftone.ts              # Circle/Diamond dot halftone, screen angle, global contrast, ink tinting
    │   ├── wash.ts                  # Torn-paper wash placement (<= 15%, 65–95% opacity)
    │   ├── typography.ts            # Libre Franklin Black + ±29° (15–25px) motion blur + halftone
    │   └── renderer.ts              # Offscreen high-res canvas + live preview pipeline
    ├── presets/
    │   └── colors.ts                # 5 curated ink swatches + optional brand overlay hooks
    └── components/                  # Responsive Desktop/Mobile glassmorphic UI components
```

### 3. UI Design System & Exact Tokens

Implement pixel-accurate dark glassmorphism matching the reference mockups in `design/`. All layouts must be fully responsive (fluid auto-layout).

**Typography (`Inter` for UI; `Libre Franklin Black` for poster title):**

- **Desktop (`1440 × 1024` reference, fluid responsive):**
    - Top bar: Logo `32 × 32 px`, title `Halftone Collage Studio` at `16 px Light`, `align-items: center`, `gap: 8 px`, vertical padding `16 px`.
    - Outer page horizontal margin: `128 px` at `1440 px` desktop width (fluidly scales on narrower viewports).
    - Main workspace container: `padding: 32 px`, `gap: 32 px`, side-by-side (Left: canvas container; Right: Adjust panel).
    - **Equal height:** the left canvas container's height always exactly matches the right Adjust panel's height (same grid row, stretched). At the `1440 × 1024` reference both are `618 px`, so the container is `1:1`.
    - Right Adjust panel: vertical stack, `gap: 16 px`, in this order: `Ratio` → `Dot Shape` → `Dot Size` → `Angle` → `Contrast` → `Color` → `Shuffle Layout`.
    - Download row: the very last row of the page, **below** the main workspace container and the same width as it. Two equal buttons, `50 px` high, `gap: 48 px`: `Download PNG (With Background)` and `Download PNG (Transparent)`.
    - Windows up to `1015 px` high use tighter spacing (container padding and page gaps `24 px`, cards `12 px`) so the download row stays on screen.
    - Inner control cards: `padding: 16 px`, `gap: 8 px`.
    - Section titles (`Ratio`, `Dot Shape`, `Color`): `16 px Medium`, `#FFFFFF`.
    - Button / control labels: `16 px Light`, `#FFFFFF`.
    - Slider value readouts (`%` for `Dot Size` and `Contrast`, `°` for `Angle`; right-aligned): `12 px Light`, `rgba(255, 255, 255, 0.60)`.
- **Mobile (`< 768 px`, Vertical Top-Bottom Layout):**
    - Top bar: Logo `24 × 24 px`, title `12 px Light`.
    - Body / labels: `14 px`.
    - Primary padding & gaps: `16 px`; compact gaps: `8 px`.
    - Layout: 1:1 poster canvas container on top, then `Shuffle Layout`, `Ratio`, `Dot Shape`, `Dot Size`, `Angle`, `Contrast`, `Color` in the same glass card, without section titles.
    - Download row: `With Background` and `Transparent` pinned to the bottom edge of the screen.

**Glassmorphism Surfaces & Exact Color Tokens:**
Apply frosted glass styling (`backdrop-filter: blur(...)` + subtle hairline specular border) to all card surfaces:

- **Page Background:** Fixed background image from `public/assets/bg/` (`background-size: cover`, `background-position: center`, `background-attachment: fixed`).
- **Outer Main Container & Top Bar:** `#353535` at `65%` opacity (`rgba(53, 53, 53, 0.65)`).
- **Right Control Cards & Selected/Active Buttons:** `#505050` at `50%` opacity (`rgba(80, 80, 80, 0.50)`).
- **Unselected Buttons, Slider Track Background & Left Canvas Background:** `#1B1B1B` at `65%` opacity (`rgba(27, 27, 27, 0.65)`).
- **Upload Overlay (Hover on Desktop / Tap on Mobile):** `#CDCDCD` at `50%` opacity (`rgba(205, 205, 205, 0.50)`), `Inter 16 px Light`, `#FFFFFF`.
- **Shuffle Layout Button:** Solid `#FFFFFF` background, `#000000` centered text.

**5 Curated Ink Color Swatches (Recolors BOTH halftone collage dots AND location display title together):**

| Name | Hex |
| --- | --- |
| Charcoal Black (Default) | `#252525` |
| Red | `#4F2626` |
| Blue | `#27274F` |
| Purple | `#3E274F` |
| Green | `#304639` |

### 4. Interactive States & Micro-Interactions

1. **Default Loaded State:** Immediately display a built-in sample poster (from `public/assets/samples/`, e.g., Bushwick) on initial load so visitors can test Ratio, Dot Shape, Dot Size, Angle, Contrast, Color, Shuffle, and Download right away.
2. **Upload & Reorder Overlay:**
    - **Desktop:** Hovering over the left poster canvas smoothly reveals the `#CDCDCD (50%)` glass upload overlay.
    - **Mobile:** Tapping the poster canvas toggles the upload overlay open/closed.
    - **8-Slot Thumbnail Grid:** Render an 8-slot grid (`Upload 4-7 photos`). Uploaded images appear as thumbnails inside the slots; each thumbnail has a top-right `×` delete button and supports **drag-and-drop reordering** across slots (slot #1 serves as Hero priority).
    - **Location Input & Confirm:** Below the grid, provide a `Location name` text input and `Confirm` button. Clicking `Confirm` triggers cutout processing and poster generation.
3. **Liquid-Fill Logo Loading Animation:** While loading the client-side cutout model and segmenting photos, show a centered frosted overlay displaying `public/assets/logo.svg`, animated vertically from **black to white like water rising/pouring** (`0% → 100%` progress; full white = complete).
4. **Halftone-Filled Sliders (`Dot Size`, `Angle` & `Contrast`):** Smooth, tactile drag animation with a **halftone dot pattern fill** on the active/filled portion of the track. The pattern uses the selected Dot Shape, and on `Angle` it rotates with the value.
5. **Dot Shape Selector:** `Circle` (default) / `Diamond` segmented control, styled like `Ratio`.
6. **Direct Download Buttons:** Clicking `With Background` or `Transparent` immediately exports and downloads the corresponding full-resolution PNG.

### 5. Canvas & Real-Time Rendering Engine Spec

- **Preview Container:** On desktop the left container (`#1B1B1B` at `65%`) always spans the full height of the Adjust panel: `1:1` at the reference size, taller than wide when the panel needs more height. On mobile it is always `1:1`. Switching Ratio never resizes the container; only the inner poster scales smoothly to fit inside it.
- **Memory Budget (phones kill a tab at roughly 1 GB):** limits live in `src/device.ts`.
    - Uploads are read one at a time and shrunk on arrival: longest edge `1024 px` on phones and tablets, `1400 px` on desktop.
    - Cutouts run strictly one after another, masks one object at a time, on one thread on phones and tablets. The worker is ended after each `Confirm` to free its memory.
    - On phones the preview canvas is at most `540 px` wide. Full-size export layers exist only during a download.
- **Aspect Ratios & Resolutions (`144 PPI`):**
    - `9:16` (Default): `1080 × 1920 px` — Strict vertical margins: Top `160–360 px`, Bottom `440–480 px` (top noticeably smaller than bottom).
    - `2:3`: `1080 × 1620 px` — Collage more centered with balanced margins on all sides.
    - `1:1`: `1080 × 1080 px` — Collage centered with even margins on all sides.
- **Slider Parameter Mapping:**
    - **Dot Size:** UI range `0%–100%`, default **`60%`**. Linearly maps `0% → 100%` to internal halftone dot scale **`180% → 300%`** (~80% subject recognizability).
    - **Angle:** UI range `0°–90°`, default **`45°`**. Rotates the halftone screen (grid and dots together) live.
    - **Contrast:** UI range `0%–100%`, default **`40%`**. Applies **globally to the whole poster**: the halftone collage **and** the Location Name move together along one tone curve. The default is deliberately soft; the title stays only slightly darker than the collage's darkest tone, so it is legible without looking harsh or disconnected.
- **Dot Shape:** `Circle` (default) or `Diamond`, used by both the collage and the title. Diamonds stand on their point at `45°` and turn with the screen angle.
- **Layer Stack (Bottom → Top):**
    1. **Base Background:** Pure `#FFFFFF` (omitted in `Transparent` PNG export).
    2. **Cutout Composition (5–8 Elements):** Browser-side AI background removal cached in memory on `Confirm`. Hard-edged cutouts, zero drop shadows, zero feathering, dense asymmetric overlap, non-uniform distortion, rotation up to `±90°` (Hero `40–60%`), even/balanced bottom silhouette (no sharp downward protrusions). Fallback reuse: max `2` uses per element with mandatory distortion.
    3. **Unified Halftone + Ink Tint:** Model the halftone rendering algorithm and visual behavior after Ditther Halftone (classic single-screen print halftone with `Circle` or `Diamond` dots, at the traditional `45°` grid angle by default, where dot size scales with local luminance—merging in shadows and shrinking to fine specks in highlights—with responsive real-time `Dot Shape`, `Dot Size`, `Angle`, `Contrast`, and active **Ink Color** tinting).
    4. **Automatic Torn-Paper Wash (`public/assets/wash/`):** Automatically composited along the lower collage edge (transformed to fit), opacity reduced from `100%` to **`65%–95%`**, covering **`≤ 15%`** of the collage area. Clipped/feathered cleanly to the collage mask in `Transparent` PNG export (no hard rectangular white edges).
    5. **Display Typography (Location Name):** `Libre Franklin Black`, tinted with the **same active Ink Color** (slightly darker than the collage body, following the same global `Contrast`), **Motion Blur (`±29°`, offset `15–25 px`) → Halftone**. Adaptive layout: long single word scales down; long multi-word splits across lines/diagonally (e.g., *East Village*); short name scales up with non-uniform stretch/distortion.
    6. **Brand-Neutral Output:** Do **not** include any `3361` micro-caption in this public build.