/**
 * Torn-paper wash along the lower edge of the collage (SKILL.md §5.4).
 * The scans are opaque, so opacity is always applied here; together they may cover
 * at most 15 % of the collage.
 */
import { PHONE } from '../device'
import { clamp } from './geometry'
import type { Box, Layout } from './types'

export const WASH_FILES = ['assets/wash/clean/wash-01.png', 'assets/wash/clean/wash-02.png']
export const WASH_OPACITY: [number, number] = [0.65, 0.95]
export const WASH_COVER_MAX = 0.15
const SAFETY = 0.005 // allowance for the coarse measuring grid
const OVERHANG = 0.04 // pushes the scan's straight crop edges outside the collage
const VISIBLE = 0.02

export interface WashAsset {
  bitmap: ImageBitmap
  /** Coarse alpha map for measuring coverage. */
  alpha: Uint8ClampedArray
  w: number
  h: number
}

export async function loadWash(url: string): Promise<WashAsset> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Could not load ${url}`)
  // The wash spans about the poster's width, so half the scan is enough on phones.
  const bitmap = await createImageBitmap(await res.blob(), PHONE ? { resizeWidth: 1024, resizeQuality: 'high' } : {})
  const w = 256
  const h = Math.round((bitmap.height / bitmap.width) * w)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bitmap, 0, 0, w, h)
  const px = ctx.getImageData(0, 0, w, h).data
  canvas.width = canvas.height = 0
  return { bitmap, w, h, alpha: new Uint8ClampedArray(w * h).map((_, i) => px[i * 4 + 3]) }
}

export interface WashPlacement {
  rect: [x: number, y: number, w: number, h: number]
  opacity: number
  /** Measured share of the collage covered. */
  cover: number
}

/** Find the band height whose visible paper covers the target share of the collage. */
export function fitWash(asset: WashAsset, spec: Layout['wash'], box: Box, mask: { data: Uint8Array; w: number; h: number; scale: number }): WashPlacement {
  const opacity = clamp(spec.opacity, ...WASH_OPACITY)
  const target = Math.min(spec.cover, WASH_COVER_MAX - SAFETY)
  const bw = box[2] - box[0]
  const bh = box[3] - box[1]
  const pad = OVERHANG * bw
  const x = box[0] - pad
  const w = bw + 2 * pad
  const bottom = box[3] + pad
  let area = 0
  for (const v of mask.data) area += v

  const coverAt = (h: number) => {
    let hit = 0
    const top = bottom - h
    for (let j = Math.max(0, Math.floor(top * mask.scale)); j < mask.h; j++) {
      const v = Math.floor((((j + 0.5) / mask.scale - top) / h) * asset.h)
      if (v < 0 || v >= asset.h) continue
      for (let i = 0; i < mask.w; i++) {
        if (!mask.data[j * mask.w + i]) continue
        let u = ((i + 0.5) / mask.scale - x) / w
        if (u < 0 || u >= 1) continue
        if (spec.flip) u = 1 - u - 1e-6
        if ((asset.alpha[v * asset.w + Math.floor(u * asset.w)] / 255) * opacity > VISIBLE) hit++
      }
    }
    return hit / Math.max(1, area)
  }
  let lo = 0.02 * bh
  let hi = 1.3 * bh
  for (let k = 0; k < 14; k++) {
    const mid = (lo + hi) / 2
    if (coverAt(mid) > target) hi = mid
    else lo = mid
  }
  return { rect: [x, bottom - lo, w, lo], opacity, cover: coverAt(lo) }
}
