/** Runs DETR panoptic segmentation off the main thread. No network calls except loading its own files. */
import * as ort from 'onnxruntime-web/wasm'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { labelsToCutouts, type RawCutout } from './segment'

export type WorkerRequest = { type: 'load'; base: string } | { type: 'cut'; id: number; bitmap: ImageBitmap; seed: number }
export type WorkerResponse =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready' }
  | { type: 'cut'; id: number; cutouts: RawCutout[] }
  | { type: 'error'; id?: number; message: string }

const post = (m: WorkerResponse) => (self as unknown as Worker).postMessage(m)
/** WASM threads need cross-origin isolation (see public/_headers). */
const THREADS = self.crossOriginIsolated ? Math.min(8, Math.ceil((navigator.hardwareConcurrency || 2) * 0.66)) : 1
/** 800 is DETR's native input size. 640 is about 40% less work but misses some shop signs, so it is only for single-thread hosts. */
const SHORT_SIDE = THREADS > 1 ? 800 : 640
const LONG_SIDE = SHORT_SIDE * 1.666
const MEAN = [0.485, 0.456, 0.406]
const STD = [0.229, 0.224, 0.225]
const MIN_SCORE = 0.5

let session: Promise<ort.InferenceSession> | undefined

async function loadModel(base: string): Promise<Uint8Array> {
  const manifest = (await (await fetch(new URL('manifest.json', base))).json()) as { name: string; version: number; bytes: number; parts: string[] }
  // Cache Storage needs a secure context; without it the browser's HTTP cache still applies.
  const cache = 'caches' in self ? await caches.open(`${manifest.name}-v${manifest.version}`).catch(() => undefined) : undefined
  const model = new Uint8Array(manifest.bytes)
  let offset = 0
  for (const part of manifest.parts) {
    const url = new URL(part, base).href
    let res = await cache?.match(url)
    const cached = !!res
    res ??= await fetch(url)
    if (!res.ok || !res.body) throw new Error(`Could not load ${part} (${res.status})`)
    const start = offset
    const reader = res.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      model.set(value, offset)
      offset += value.length
      post({ type: 'progress', loaded: offset, total: manifest.bytes })
    }
    if (!cached) await cache?.put(url, new Response(model.slice(start, offset))).catch(() => undefined)
  }
  if (offset !== manifest.bytes) throw new Error('The cutout model download is incomplete')
  return model
}

async function createSession(base: string) {
  ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href }
  ort.env.wasm.numThreads = THREADS
  ort.env.logLevel = 'error'
  return ort.InferenceSession.create(await loadModel(base), { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 })
}

async function cut(bitmap: ImageBitmap, seed: number): Promise<RawCutout[]> {
  const s = await session!
  const k = Math.min(SHORT_SIDE / Math.min(bitmap.width, bitmap.height), LONG_SIDE / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(32, Math.round(bitmap.width * k))
  const h = Math.max(32, Math.round(bitmap.height * k))
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  const px = ctx.getImageData(0, 0, w, h).data
  const x = new Float32Array(3 * w * h)
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) x[c * w * h + i] = (px[i * 4 + c] / 255 - MEAN[c]) / STD[c]

  const out = await s.run({
    pixel_values: new ort.Tensor('float32', x, [1, 3, h, w]),
    pixel_mask: new ort.Tensor('int64', new BigInt64Array(64 * 64).fill(1n), [1, 64, 64]),
  })
  const logits = out.logits.data as Float32Array
  const masks = out.pred_masks.data as Float32Array
  const [, queries, classes] = out.logits.dims
  const [, , mh, mw] = out.pred_masks.dims

  const cats = new Int16Array(queries).fill(-1)
  const scores = new Float32Array(queries)
  for (let q = 0; q < queries; q++) {
    const row = logits.subarray(q * classes, (q + 1) * classes)
    const max = Math.max(...row)
    let sum = 0
    let best = 0
    for (let c = 0; c < classes; c++) {
      sum += Math.exp(row[c] - max)
      if (c < classes - 1 && row[c] > row[best]) best = c // last class = "no object"
    }
    scores[q] = Math.exp(row[best] - max) / sum
    if (scores[q] > MIN_SCORE) cats[q] = best
  }
  const n = mw * mh
  const seg = new Int16Array(n).fill(-1)
  const top = new Float32Array(n).fill(-Infinity)
  for (let q = 0; q < queries; q++) {
    if (cats[q] < 0) continue
    for (let i = 0, o = q * n; i < n; i++) if (masks[o + i] > top[i]) (top[i] = masks[o + i]), (seg[i] = q)
  }
  return labelsToCutouts(seg, cats, scores, mw, mh, seed)
}

async function handle({ data }: MessageEvent<WorkerRequest>) {
  try {
    if (data.type === 'load') {
      session ??= createSession(data.base)
      await session
      post({ type: 'ready' })
    } else {
      post({ type: 'cut', id: data.id, cutouts: await cut(data.bitmap, data.seed) })
    }
  } catch (e) {
    if (data.type === 'load') session = undefined // allow a retry after a failed download
    post({ type: 'error', id: data.type === 'cut' ? data.id : undefined, message: e instanceof Error ? e.message : String(e) })
  }
}

// In the production bundle ONNX Runtime starts its helper threads from this same file, under
// this name. They install their own message handler, which must not be replaced.
if (!self.name?.startsWith('em-pthread')) self.onmessage = handle
