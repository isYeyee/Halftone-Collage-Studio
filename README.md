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

Upload `dist/` to any static host. All URLs are relative, so a domain root and a sub-path both work.

For faster cutouts, send these two headers with every response:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

They let the cutout model use several CPU threads. `public/_headers` already sets them on Cloudflare Pages and Netlify. On Vercel, add them in `vercel.json`. GitHub Pages cannot set headers: the app still works there, but on one thread and at a smaller input size, so cutouts are slower and can miss some shop signs.

The first upload downloads about 48 MB (model and runtime), which the browser then caches.

## Structure

| Path | Purpose |
| --- | --- |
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
