import type { Cutout, Photo } from './engine/types'
import { polyArea } from './engine/geometry'
import { SAMPLE_CUTOUTS, SAMPLE_PHOTOS } from './presets/sample'

export const asset = (path: string) => new URL(`${import.meta.env.BASE_URL}${path}`, document.baseURI).href

/** Halftone dots are 11–18 px, so more source detail than this is never visible. */
const MAX_SIDE = 2400

export interface UploadedPhoto extends Photo {
  thumb: string
  name: string
}

async function decode(blob: Blob): Promise<ImageBitmap> {
  const full = await createImageBitmap(blob, { imageOrientation: 'from-image' })
  const k = MAX_SIDE / Math.max(full.width, full.height)
  if (k >= 1) return full
  const small = await createImageBitmap(full, { resizeWidth: Math.round(full.width * k), resizeHeight: Math.round(full.height * k), resizeQuality: 'high' })
  full.close()
  return small
}

export async function readUpload(file: File): Promise<UploadedPhoto> {
  const bitmap = await decode(file)
  const side = 280
  const k = side / Math.min(bitmap.width, bitmap.height)
  const c = document.createElement('canvas')
  c.width = c.height = side
  const [w, h] = [bitmap.width * k, bitmap.height * k]
  c.getContext('2d')!.drawImage(bitmap, (side - w) / 2, (side - h) / 2, w, h)
  return { id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, name: file.name, bitmap, width: bitmap.width, height: bitmap.height, thumb: c.toDataURL('image/jpeg', 0.8) }
}

export async function loadSample(): Promise<{ photos: Photo[]; cutouts: Cutout[] }> {
  const photos = await Promise.all(
    SAMPLE_PHOTOS.map(async ({ id, url }): Promise<Photo> => {
      const res = await fetch(asset(url))
      if (!res.ok) throw new Error(`Could not load ${url}`)
      const bitmap = await decode(await res.blob())
      return { id, bitmap, width: bitmap.width, height: bitmap.height }
    }),
  )
  const byId = new Map(photos.map((p) => [p.id, p]))
  const cutouts = SAMPLE_CUTOUTS.map((c): Cutout => {
    const p = byId.get(c.photoId)!
    return { ...c, area: polyArea(c.poly), poly: c.poly.map(([x, y]) => [x * p.width, y * p.height]) }
  })
  return { photos, cutouts }
}
