import { rm, readdir } from 'node:fs/promises'
import { join, relative } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vite'

/** `public/assets/` holds full font families and raw scans; ship only what the app loads. */
const SHIPPED_FONTS = ['Inter_18pt-Light.ttf', 'Inter_18pt-Medium.ttf', 'LibreFranklin-Black.ttf', 'OFL.txt']

function pruneUnusedAssets(): Plugin {
  let outDir = 'dist'
  return {
    name: 'prune-unused-assets',
    apply: 'build',
    configResolved: (c) => void (outDir = c.build.outDir),
    async closeBundle() {
      const entries = await readdir(outDir, { recursive: true, withFileTypes: true })
      for (const e of entries) {
        if (!e.isFile()) continue
        const file = join(e.parentPath, e.name)
        const rel = relative(outDir, file).replaceAll('\\', '/')
        const unusedFont = rel.startsWith('assets/fonts/') && !SHIPPED_FONTS.includes(e.name)
        const rawWash = /^assets\/wash\/[^/]+$/.test(rel)
        if (unusedFont || rawWash || e.name === '.DS_Store') await rm(file)
      }
    },
  }
}

// Optional: lets the cutout model use several CPU threads. The app also works without these headers.
const isolation = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }

export default defineConfig({
  // Relative on purpose: the same build works at isyeyee.github.io/Halftone-Collage-Studio/ and at the
  // root of a custom domain, so adding a CNAME later needs no change here and no rebuild.
  base: './',
  plugins: [react(), tailwindcss(), pruneUnusedAssets()],
  worker: { format: 'es' },
  // Serve the ONNX runtime as is; pre-bundling it on first use would reload the page mid-upload.
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  build: { target: 'es2022', assetsDir: 'build' },
  server: { headers: isolation },
  preview: { headers: isolation },
})
