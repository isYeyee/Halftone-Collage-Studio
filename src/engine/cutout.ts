/**
 * Cutout provider interface.
 * V1 segments in the browser. A brand edition can pass another provider (for example a
 * vision API) to `extractCutouts`; layout and rendering only ever see `Cutout[]`.
 */
import type { WorkerRequest, WorkerResponse } from './cutout.worker'
import type { RawCutout } from './segment'
import type { Cutout, Photo, Pt } from './types'

export interface CutoutProvider {
  readonly id: string
  /** Load models or open connections. Progress runs 0–1. Safe to call repeatedly. */
  prepare(onProgress: (p: number) => void): Promise<void>
  /** Return one or more elements for a photo; polygons in normalized 0–1 coordinates. */
  cut(photo: Photo): Promise<RawCutout[]>
}

class LocalModelProvider implements CutoutProvider {
  readonly id = 'local-detr-panoptic'
  private worker?: Worker
  private ready?: Promise<void>
  private onProgress: (p: number) => void = () => {}
  private jobs = new Map<number, { resolve: (c: RawCutout[]) => void; reject: (e: Error) => void }>()
  private nextId = 0

  prepare(onProgress: (p: number) => void) {
    this.onProgress = onProgress
    this.ready ??= new Promise<void>((resolve, reject) => {
      this.worker = new Worker(new URL('./cutout.worker.ts', import.meta.url), { type: 'module' })
      const fail = (message: string) => {
        const err = new Error(message)
        this.jobs.forEach((j) => j.reject(err))
        this.jobs.clear()
        this.worker?.terminate()
        this.worker = this.ready = undefined
        reject(err)
      }
      this.worker.onerror = (e) => fail(e.message || 'The cutout worker failed to start')
      this.worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (data.type === 'progress') this.onProgress(data.loaded / data.total)
        else if (data.type === 'ready') resolve()
        else if (data.type === 'cut') {
          this.jobs.get(data.id)?.resolve(data.cutouts)
          this.jobs.delete(data.id)
        } else if (data.id === undefined) fail(data.message)
        else {
          this.jobs.get(data.id)?.reject(new Error(data.message))
          this.jobs.delete(data.id)
        }
      }
      this.send({ type: 'load', base: new URL(`${import.meta.env.BASE_URL}models/`, document.baseURI).href })
    })
    return this.ready
  }

  async cut(photo: Photo) {
    await this.prepare(this.onProgress)
    const k = Math.min(1, 1400 / Math.max(photo.width, photo.height))
    const bitmap = await createImageBitmap(photo.bitmap, {
      resizeWidth: Math.round(photo.width * k),
      resizeHeight: Math.round(photo.height * k),
      resizeQuality: 'high',
    })
    const id = this.nextId++
    return new Promise<RawCutout[]>((resolve, reject) => {
      this.jobs.set(id, { resolve, reject })
      this.send({ type: 'cut', id, bitmap, seed: photo.width * 31 + photo.height }, [bitmap])
    })
  }

  private send(m: WorkerRequest, transfer: Transferable[] = []) {
    this.worker!.postMessage(m, transfer)
  }
}

export const localProvider: CutoutProvider = new LocalModelProvider()

/** In-memory result cache: a photo is only ever segmented once per session. */
const cache = new Map<string, Cutout[]>()
export const forgetCutouts = (photoId: string) => {
  for (const key of cache.keys()) if (key.endsWith(`/${photoId}`)) cache.delete(key)
}

export async function extractCutouts(photos: Photo[], onProgress: (p: number) => void, provider: CutoutProvider = localProvider): Promise<Cutout[]> {
  const key = (p: Photo) => `${provider.id}/${p.id}`
  const todo = photos.filter((p) => !cache.has(key(p)))
  const MODEL_SHARE = 0.4
  if (todo.length) {
    await provider.prepare((p) => onProgress(p * MODEL_SHARE))
    for (const [i, photo] of todo.entries()) {
      onProgress(MODEL_SHARE + (1 - MODEL_SHARE) * ((i + 0.3) / todo.length))
      const raw = await provider.cut(photo)
      cache.set(
        key(photo),
        raw.map((c, k): Cutout => ({
          id: `${photo.id}:${k}`,
          photoId: photo.id,
          kind: c.kind,
          label: c.label,
          area: c.area,
          poly: c.poly.map(([x, y]): Pt => [x * photo.width, y * photo.height]),
        })),
      )
      onProgress(MODEL_SHARE + (1 - MODEL_SHARE) * ((i + 1) / todo.length))
    }
  }
  onProgress(1)
  return photos.flatMap((p) => cache.get(key(p))!)
}
