import { PHOTO_SIDE } from './device'
import type { Cutout, Photo } from './engine/types'
import { polyArea } from './engine/geometry'
import { SAMPLE_CUTOUTS, SAMPLE_PHOTOS } from './presets/sample'

export const asset = (path: string) => new URL(`${import.meta.env.BASE_URL}${path}`, document.baseURI).href

export interface UploadedPhoto extends Photo {
  thumb: string
  name: string
}

/** Free a canvas's pixels now instead of whenever the garbage collector runs. */
export const freeCanvas = (c: HTMLCanvasElement) => void (c.width = c.height = 0)

/**
 * Decode and shrink in one step, then drop the full-size image at once. Call it for one photo at a
 * time. An <img> lets iOS decode large photos at reduced size and read HEIC.
 */
async function decode(blob: Blob): Promise<ImageBitmap> {
  const url = URL.createObjectURL(blob)
  const img = new Image()
  const canvas = document.createElement('canvas')
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('This browser cannot read this image'))
      img.src = url
    })
    const k = Math.min(1, PHOTO_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Out of memory')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await createImageBitmap(canvas)
  } finally {
    img.onload = img.onerror = null
    img.src = ''
    URL.revokeObjectURL(url)
    freeCanvas(canvas)
  }
}

function makeThumb(bitmap: ImageBitmap): string {
  const side = 280
  const k = side / Math.min(bitmap.width, bitmap.height)
  const c = document.createElement('canvas')
  c.width = c.height = side
  const [w, h] = [bitmap.width * k, bitmap.height * k]
  c.getContext('2d')!.drawImage(bitmap, (side - w) / 2, (side - h) / 2, w, h)
  const url = c.toDataURL('image/jpeg', 0.8)
  freeCanvas(c)
  return url
}

export async function readUpload(file: File): Promise<UploadedPhoto> {
  const bitmap = await decode(file)
  return { id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, name: file.name, bitmap, width: bitmap.width, height: bitmap.height, thumb: makeThumb(bitmap) }
}

export async function loadSample(): Promise<{ photos: Photo[]; cutouts: Cutout[] }> {
  // Download together, decode one at a time.
  const files = SAMPLE_PHOTOS.map(async ({ url }) => {
    const res = await fetch(asset(url))
    if (!res.ok) throw new Error(`Could not load ${url}`)
    return res.blob()
  })
  const blobs = await Promise.all(files)
  const photos: Photo[] = []
  for (const [i, { id }] of SAMPLE_PHOTOS.entries()) {
    const bitmap = await decode(blobs[i])
    photos.push({ id, bitmap, width: bitmap.width, height: bitmap.height })
  }
  const byId = new Map(photos.map((p) => [p.id, p]))
  const cutouts = SAMPLE_CUTOUTS.map((c): Cutout => {
    const p = byId.get(c.photoId)!
    return { ...c, area: polyArea(c.poly), poly: c.poly.map(([x, y]) => [x * p.width, y * p.height]) }
  })
  return { photos, cutouts }
}
