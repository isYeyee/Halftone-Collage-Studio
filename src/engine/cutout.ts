/**
 * Cutout provider interface.
 * V1 segments in the browser. A brand edition can pass another provider (for example a
 * vision API) to `extractCutouts`; layout and rendering only ever see `Cutout[]`.
 */
import { CRASHES, guarded, LITE, MODEL_SIDE, MODEL_SIDE_SMALL } from '../device'
import type { WorkerRequest, WorkerResponse } from './cutout.worker'
import { wholePhoto, type RawCutout } from './segment'
import type { Cutout, Photo, Pt } from './types'

export interface CutoutProvider {
  readonly id: string
  /** Load models or open connections. Progress runs 0–1. Safe to call repeatedly. */
  prepare(onProgress: (p: number) => void): Promise<void>
  /** Return one or more elements for a photo; polygons in normalized 0–1 coordinates. `light` asks for the least memory. */
  cut(photo: Photo, light: boolean): Promise<RawCutout[]>
  /** Free everything. The next `prepare` starts again. */
  release(): void
}

/** The model could not be downloaded, so trying again later may work. */
export class OfflineError extends Error {}

/** A worker the system has killed for memory never answers. */
const TIMEOUT = 120_000

class LocalModelProvider implements CutoutProvider {
  readonly id = 'local-detr-panoptic'
  private worker?: Worker
  private ready?: Promise<void>

  prepare(onProgress: (p: number) => void) {
    this.ready ??= (async () => {
      this.worker = new Worker(new URL('./cutout.worker.ts', import.meta.url), { type: 'module' })
      const base = new URL(`${import.meta.env.BASE_URL}models/`, document.baseURI).href
      await this.ask({ type: 'load', base, threads: !LITE }, [], onProgress)
    })().catch((e) => {
      this.release()
      throw e
    })
    return this.ready
  }

  async cut(photo: Photo, light: boolean) {
    await this.prepare(() => {})
    const bitmap = await createImageBitmap(photo.bitmap)
    const res = await this.ask({ type: 'cut', bitmap, side: light ? MODEL_SIDE_SMALL : MODEL_SIDE, seed: photo.width * 31 + photo.height }, [bitmap])
    return res.type === 'cut' ? res.cutouts : []
  }

  /** WebAssembly memory never shrinks, so ending the worker is the only way to give it back. */
  release() {
    this.worker?.terminate()
    this.worker = this.ready = undefined
  }

  /** Send one request and wait for its answer. Requests never overlap. */
  private ask(request: WorkerRequest, transfer: Transferable[], onProgress?: (p: number) => void): Promise<WorkerResponse> {
    const worker = this.worker!
    return new Promise<WorkerResponse>((resolve, reject) => {
      let timer = 0
      const wait = () => {
        clearTimeout(timer)
        timer = window.setTimeout(() => reject(new Error('The cutout took too long')), TIMEOUT)
      }
      wait()
      worker.onerror = (e) => {
        clearTimeout(timer)
        // An error without a message means the worker's own script could not be downloaded.
        reject(e.message ? new Error(e.message) : new OfflineError('worker script'))
      }
      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (data.type === 'progress') return wait(), onProgress?.(data.value)
        clearTimeout(timer)
        if (data.type !== 'error') resolve(data)
        else reject(data.offline ? new OfflineError(data.message) : new Error(data.message))
      }
      worker.postMessage(request, transfer)
    })
  }
}

export const localProvider: CutoutProvider = new LocalModelProvider()

/** In-memory result cache: a photo is only ever segmented once per session. */
const cache = new Map<string, Cutout[]>()
export const forgetCutouts = (photoId: string) => {
  for (const key of cache.keys()) if (key.endsWith(`/${photoId}`)) cache.delete(key)
}

const toCutouts = (photo: Photo, raw: RawCutout[]) =>
  raw.map((c, k): Cutout => ({
    id: `${photo.id}:${k}`,
    photoId: photo.id,
    kind: c.kind,
    label: c.label,
    area: c.area,
    poly: c.poly.map(([x, y]): Pt => [x * photo.width, y * photo.height]),
  }))

/** Lets the screen update and the browser collect the last photo's buffers. */
const breathe = () => new Promise((r) => setTimeout(r, 50))

/**
 * Cut the photos out strictly one after another.
 * A photo that fails is tried once more with less memory, then used whole, so one bad photo
 * never costs the poster. `failed` counts those.
 */
export const extractCutouts = (photos: Photo[], onProgress: (p: number) => void, provider: CutoutProvider = localProvider) =>
  guarded(() => extract(photos, onProgress, provider))

async function extract(
  photos: Photo[],
  onProgress: (p: number) => void,
  provider: CutoutProvider,
): Promise<{ cutouts: Cutout[]; failed: number }> {
  const key = (p: Photo) => `${provider.id}/${p.id}`
  const todo = photos.filter((p) => !cache.has(key(p)))
  const whole = new Map<string, Cutout[]>()
  const MODEL_SHARE = 0.3
  if (todo.length) {
    try {
      let works = CRASHES < 2 // it keeps killing the tab: do without
      if (works) await provider.prepare((p) => onProgress(p * MODEL_SHARE)).catch((e) => {
        if (e instanceof OfflineError) throw e
        console.warn('Cutout model could not start:', e)
        works = false
      })
      const attempt = async (photo: Photo, light: boolean) => {
        try {
          return await provider.cut(photo, light)
        } catch (e) {
          console.warn('Cutout failed:', e)
          provider.release()
        }
      }
      let done = 0
      for (const photo of todo) {
        const raw = works ? ((await attempt(photo, CRASHES > 0)) ?? (await attempt(photo, true))) : undefined
        if (raw) cache.set(key(photo), toCutouts(photo, raw))
        else whole.set(photo.id, toCutouts(photo, wholePhoto(photo.width * 31 + photo.height)))
        onProgress(MODEL_SHARE + (1 - MODEL_SHARE) * (++done / todo.length))
        await breathe()
      }
    } finally {
      provider.release()
    }
  }
  onProgress(1)
  return { cutouts: photos.flatMap((p) => cache.get(key(p)) ?? whole.get(p.id)!), failed: whole.size }
}
