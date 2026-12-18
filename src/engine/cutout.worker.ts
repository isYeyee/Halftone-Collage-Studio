/** Runs DETR panoptic segmentation off the main thread. No network calls except loading its own files. */
import * as ort from 'onnxruntime-web/wasm'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { labelsToCutouts, wholePhoto, type RawCutout } from './segment'

export type WorkerRequest =
  | { type: 'load'; base: string; threads: boolean }
  | { type: 'cut'; bitmap: ImageBitmap; side: number; seed: number }
export type WorkerResponse =
  | { type: 'progress'; value: number }
  | { type: 'ready' }
  | { type: 'cut'; cutouts: RawCutout[] }
  | { type: 'error'; message: string; offline: boolean }

const post = (m: WorkerResponse) => (self as unknown as Worker).postMessage(m)
const MAX_ASPECT = 1.666
const MEAN = [0.485, 0.456, 0.406]
const STD = [0.229, 0.224, 0.225]
const MIN_SCORE = 0.5

class DownloadError extends Error {}

/**
 * ONNX Runtime asks for shared memory that may grow to 4 GB. iOS Safari reserves that up front and
 * can refuse ("Out of memory"), so ask for less; the model needs under 0.4 GB.
 */
const PAGES = [16384, 8192] // 1 GB, 512 MB
const NativeMemory = WebAssembly.Memory
WebAssembly.Memory = function (d: WebAssembly.MemoryDescriptor) {
  for (const maximum of PAGES) {
    try {
      return new NativeMemory({ ...d, maximum: Math.min(d.maximum ?? maximum, maximum) })
    } catch {
      // try the next smaller limit
    }
  }
  return new NativeMemory(d)
} as unknown as typeof WebAssembly.Memory
WebAssembly.Memory.prototype = NativeMemory.prototype

interface Manifest {
  name: string
  version: number
  /** Photo → object list. */
  find: { bytes: number; parts: string[] }
  /** One object → its mask. */
  mask: { bytes: number; parts: string[] }
}
let sessions: Promise<{ find: ort.InferenceSession; mask: ort.InferenceSession }> | undefined

async function openCache({ name, version }: Manifest) {
  // Cache Storage needs a secure context; without it the browser's HTTP cache still applies.
  if (!('caches' in self)) return undefined
  try {
    const current = `${name}-v${version}`
    for (const key of await caches.keys()) if (key.startsWith(name) && key !== current) await caches.delete(key)
    return await caches.open(current)
  } catch {
    return undefined
  }
}

async function download(file: Manifest['find'], base: string, cache: Cache | undefined, onBytes: (n: number) => void): Promise<Uint8Array> {
  const data = new Uint8Array(file.bytes)
  let offset = 0
  for (const part of file.parts) {
    const url = new URL(part, base).href
    let res = await cache?.match(url)
    const cached = !!res
    res ??= await fetch(url)
    if (!res.ok || !res.body) throw new Error(`${part}: ${res.status}`)
    const start = offset
    const reader = res.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      data.set(value, offset)
      offset += value.length
      onBytes(value.length)
    }
    if (!cached) await cache?.put(url, new Response(data.subarray(start, offset))).catch(() => undefined)
  }
  if (offset !== file.bytes) throw new Error('incomplete file')
  return data
}

async function createSessions(base: string, threads: boolean) {
  // Threads need SharedArrayBuffer, which browsers only allow on cross-origin isolated pages.
  ort.env.wasm.numThreads = threads && self.crossOriginIsolated ? Math.min(8, Math.ceil((navigator.hardwareConcurrency || 2) * 0.66)) : 1
  ort.env.logLevel = 'error'
  let manifest: Manifest
  let cache: Cache | undefined
  let loaded = 0
  const load = async (stage: 'find' | 'mask') => {
    const total = manifest.find.bytes + manifest.mask.bytes
    const data = await download(manifest[stage], base, cache, (n) => post({ type: 'progress', value: (loaded += n) / total })).catch((e) => {
      throw new DownloadError(e instanceof Error ? e.message : String(e))
    })
    return ort.InferenceSession.create(data, { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 })
  }
  try {
    const res = await fetch(new URL('manifest.json', base))
    if (!res.ok) throw new Error(`manifest.json: ${res.status}`)
    manifest = await res.json()
    cache = await openCache(manifest)
    const wasm = await fetch(new URL(wasmUrl, self.location.href))
    if (!wasm.ok) throw new Error(`WebAssembly runtime: ${wasm.status}`)
    ort.env.wasm.wasmBinary = await wasm.arrayBuffer()
  } catch (e) {
    throw new DownloadError(e instanceof Error ? e.message : String(e))
  }
  const mask = await load('mask')
  ort.env.wasm.wasmBinary = undefined // compiled now
  return { mask, find: await load('find') }
}

async function cut(bitmap: ImageBitmap, side: number, seed: number): Promise<RawCutout[]> {
  const { find, mask } = await sessions!
  const k = Math.min(side / Math.min(bitmap.width, bitmap.height), (side * MAX_ASPECT) / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(32, Math.round(bitmap.width * k))
  const h = Math.max(32, Math.round(bitmap.height * k))
  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  const px = ctx.getImageData(0, 0, w, h).data
  canvas.width = canvas.height = 0
  const x = new Float32Array(3 * w * h)
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) x[c * w * h + i] = (px[i * 4 + c] / 255 - MEAN[c]) / STD[c]

  const { logits, query, ...shared } = await find.run({
    pixel_values: new ort.Tensor('float32', x, [1, 3, h, w]),
    pixel_mask: new ort.Tensor('int64', new BigInt64Array(64 * 64).fill(1n), [1, 64, 64]),
  })
  const scoresOf = logits.data as Float32Array
  const [, queries, classes] = logits.dims
  const hidden = query.data as Float32Array
  const width = query.dims[2]

  const cats = new Int16Array(queries).fill(-1)
  const scores = new Float32Array(queries)
  let seg = new Int16Array(0)
  let top = new Float32Array(0)
  let mw = 0
  let mh = 0
  for (let q = 0; q < queries; q++) {
    const row = scoresOf.subarray(q * classes, (q + 1) * classes)
    const max = Math.max(...row)
    let sum = 0
    let best = 0
    for (let c = 0; c < classes; c++) {
      sum += Math.exp(row[c] - max)
      if (c < classes - 1 && row[c] > row[best]) best = c // last class = "no object"
    }
    scores[q] = Math.exp(row[best] - max) / sum
    if (scores[q] <= MIN_SCORE) continue
    cats[q] = best

    // One mask at a time: drawing all 100 together took 1.5 GB and crashed phones.
    const out = await mask.run({ query: new ort.Tensor('float32', hidden.slice(q * width, (q + 1) * width), [1, 1, width]), ...shared })
    const m = out.mask.data as Float32Array
    if (!seg.length) {
      ;[, , mh, mw] = out.mask.dims
      seg = new Int16Array(mw * mh).fill(-1)
      top = new Float32Array(mw * mh).fill(-Infinity)
    }
    for (let i = 0; i < m.length; i++) if (m[i] > top[i]) (top[i] = m[i]), (seg[i] = q)
  }
  return seg.length ? labelsToCutouts(seg, cats, scores, mw, mh, seed) : wholePhoto(seed)
}

async function handle({ data }: MessageEvent<WorkerRequest>) {
  try {
    if (data.type === 'load') {
      await (sessions = createSessions(data.base, data.threads))
      post({ type: 'ready' })
    } else post({ type: 'cut', cutouts: await cut(data.bitmap, data.side, data.seed) })
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e), offline: e instanceof DownloadError })
  }
}

// In the production bundle ONNX Runtime starts its helper threads from this same file, under
// this name. They install their own message handler, which must not be replaced.
if (!self.name?.startsWith('em-pthread')) self.onmessage = handle
