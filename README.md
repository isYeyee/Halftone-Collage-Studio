# Halftone Collage Studio

Turn 4–7 neighborhood photos and a place name into a print-style halftone collage poster, entirely in the browser. It is a web port of the [halftone-collage-skill](https://github.com/isYeyee/halftone-collage-skill).

No backend, no API keys. Photos never leave the visitor's device.

## Run

```bash
npm install
npm run dev
```

`npm run build` writes the static site to `dist/`; `npm run preview` serves that build locally.

## Deploy

### GitHub Pages

`.github/workflows/deploy.yml` builds and publishes the site on every push to `main`. One-time setup: in the repository's **Settings → Pages**, set **Source** to **GitHub Actions**. On GitHub's free plan the repository must be public.

To use a custom domain, enter it under **Settings → Pages → Custom domain** and point your DNS at GitHub. Nothing in the code changes: all URLs are relative, so the same build works under `/Halftone-Collage-Studio/` and at a domain root.

### Other hosts

Upload `dist/` to any static host.

For faster cutouts, send these two headers with every response:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

They let the cutout model use several CPU threads. `public/_headers` already sets them on Cloudflare Pages and Netlify. On Vercel, add them in `vercel.json`.

GitHub Pages cannot send headers, so there `public/sw.js`, a small service worker, adds them in the browser. This reloads the page once on a visitor's first visit. Where service workers are unavailable (some private windows), the app runs on one thread, which is slower.

With these headers on, the browser blocks scripts and images from other sites unless they opt in. Keep that in mind before adding analytics or embeds.

Phones and tablets always use one thread and a smaller model input to save memory, so they skip that reload. They are slower and can miss some shop signs. All memory limits are in `src/device.ts`.

The first upload downloads about 48 MB (model and runtime), which the browser then caches.

## Structure

| Path | Purpose |
| --- | --- |
| `src/device.ts` | Photo, model and preview sizes for phones and computers |
| `src/engine/cutout.ts` | Cutout provider interface. Pass another `CutoutProvider` to swap the model |
| `src/engine/segment.ts` | Model output to scissor-cut shapes |
| `src/engine/layout.ts` | Seeded collage layouts, scored against the Skill's composition rules |
| `src/engine/halftone.ts` | Dot shapes, screen angle, contrast and ink shaders; slider ranges and defaults |
| `src/engine/renderer.ts` | Live preview and PNG export |
| `src/presets/colors.ts` | Inks, and the brand overlay hook (off in this build) |
| `src/presets/sample.ts` | The default poster |
| `scripts/` | Rebuild the model files and prepare wash or sample images |
| `design/` | Mockups and reference posters; not shipped |

## Third-party

- [DETR ResNet-50 panoptic](https://huggingface.co/facebook/detr-resnet-50-panoptic), Apache-2.0, converted to int8 weights
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime), MIT
- Inter and Libre Franklin, SIL Open Font License
