/**
 * Panoptic segmentation → scissor-cut polygons.
 * Pure functions on a coarse label grid, so they run in the worker and are easy to test.
 */
import { clamp, makeRng, polyArea, simplifyLoop } from './geometry'
import type { CutoutKind, Pt } from './types'

export interface RawCutout {
  kind: CutoutKind
  label: string
  /** Polygon in normalized photo coordinates, 0–1. */
  poly: Pt[]
  area: number
}

/** COCO panoptic category ids. */
const STRUCTURE = new Set([95, 112, 128, 144, 151, 161, 166, 168, 171, 175, 176, 177, 180, 181, 186, 188, 197, 199])
const VEHICLE: Record<number, string> = { 2: 'bicycle', 3: 'car', 4: 'motorcycle', 6: 'bus', 7: 'train', 8: 'truck', 9: 'boat' }
const SIGN: Record<number, string> = {
  10: 'traffic light', 11: 'fire hydrant', 13: 'stop sign', 14: 'parking meter', 85: 'sign', 92: 'banner', 28: 'umbrella', 130: 'lamp', 72: 'screen',
}
const OTHER: Record<number, string> = {
  5: 'airplane', 15: 'bench', 16: 'bird', 17: 'cat', 18: 'dog', 19: 'horse', 37: 'sports ball', 38: 'kite', 64: 'plant', 119: 'flowers',
}
const GROUND = new Set([118, 125, 145, 147, 148, 149, 154, 155, 159, 178, 187, 190, 191, 193, 194])
const PERSON = 1

type Grid = Uint8Array<ArrayBuffer>

/** Connected components (8-neighbour), largest first. */
function components(m: Grid, w: number, h: number): { mask: Grid; area: number }[] {
  const seen = new Uint8Array(m.length)
  const out: { mask: Grid; area: number }[] = []
  const stack: number[] = []
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue
    const mask = new Uint8Array(m.length)
    let area = 0
    seen[s] = 1
    stack.push(s)
    while (stack.length) {
      const i = stack.pop()!
      mask[i] = 1
      area++
      const x = i % w
      const y = (i / w) | 0
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const j = ny * w + nx
          if (m[j] && !seen[j]) {
            seen[j] = 1
            stack.push(j)
          }
        }
    }
    out.push({ mask, area })
  }
  return out.sort((a, b) => b.area - a.area)
}

/** Separable square max (dilate) or min (erode) filter. */
function morph(m: Grid, w: number, h: number, r: number, grow: boolean): Grid {
  const hit = grow ? 1 : 0
  const pass = (src: Grid, sx: number, sy: number) => {
    const out = new Uint8Array(src.length)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = 1 - hit
        for (let k = -r; k <= r; k++) {
          const nx = clamp(x + k * sx, 0, w - 1)
          const ny = clamp(y + k * sy, 0, h - 1)
          if (src[ny * w + nx] === hit) {
            v = hit
            break
          }
        }
        out[y * w + x] = v
      }
    return out
  }
  return pass(pass(m, 1, 0), 0, 1)
}

function fillHoles(m: Grid, w: number, h: number): Grid {
  const inv = m.map((v) => 1 - v)
  const out = m.slice()
  for (const c of components(inv, w, h)) {
    let edge = false
    for (let x = 0; x < w && !edge; x++) edge = !!(c.mask[x] || c.mask[(h - 1) * w + x])
    for (let y = 0; y < h && !edge; y++) edge = !!(c.mask[y * w] || c.mask[y * w + w - 1])
    if (!edge) c.mask.forEach((v, i) => v && (out[i] = 1))
  }
  return out
}

/** Longest outline of a mask, walked along cell corners. */
function outline(m: Grid, w: number, h: number): Pt[] {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x]
  const W = w + 1
  const next = new Map<number, number[]>()
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    const k = y0 * W + x0
    const list = next.get(k)
    if (list) list.push(y1 * W + x1)
    else next.set(k, [y1 * W + x1])
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!at(x, y)) continue
      if (!at(x, y - 1)) add(x, y, x + 1, y)
      if (!at(x + 1, y)) add(x + 1, y, x + 1, y + 1)
      if (!at(x, y + 1)) add(x + 1, y + 1, x, y + 1)
      if (!at(x - 1, y)) add(x, y + 1, x, y)
    }
  let best: Pt[] = []
  while (next.size) {
    const start = next.keys().next().value!
    const loop: Pt[] = []
    let k = start
    do {
      loop.push([k % W, (k / W) | 0])
      const list = next.get(k)
      if (!list) break
      const n = list.pop()!
      if (!list.length) next.delete(k)
      k = n
    } while (k !== start)
    if (loop.length > best.length) best = loop
  }
  return best
}

interface Extent {
  x0: number
  y0: number
  x1: number
  y1: number
  area: number
}
function extent(m: Grid, w: number): Extent {
  const e = { x0: w, y0: Infinity, x1: -1, y1: -1, area: 0 }
  m.forEach((v, i) => {
    if (!v) return
    const x = i % w
    const y = (i / w) | 0
    e.area++
    e.x0 = Math.min(e.x0, x)
    e.x1 = Math.max(e.x1, x)
    e.y0 = Math.min(e.y0, y)
    e.y1 = Math.max(e.y1, y)
  })
  return e
}

/**
 * A facade that runs off the top of the photo would keep the photo's square corners.
 * Snip them with a few straight cuts so it reads as scissored paper.
 */
function snipTop(m: Grid, w: number, rng: ReturnType<typeof makeRng>): Grid {
  const e = extent(m, w)
  let onEdge = 0
  for (let x = e.x0; x <= e.x1; x++) onEdge += m[x]
  const bw = e.x1 - e.x0 + 1
  if (e.y0 > 0 || onEdge < bw * 0.45) return m
  const bh = e.y1 - e.y0 + 1
  const c = (lo: number, hi: number) => rng.range(lo, hi)
  const peak = c(0.3, 0.7)
  // Skyline as [x, y] fractions of the piece, left to right.
  const line: Pt[] = [
    [0, c(0.12, 0.26)],
    [c(0.1, 0.2), c(0.05, 0.12)],
    [peak, 0],
    [peak + 0.07, c(0.03, 0.07)],
    [c(0.82, 0.92), c(0.06, 0.13)],
    [1, c(0.18, 0.32)],
  ]
  return m.map((v, i) => {
    if (!v) return 0
    const fx = ((i % w) - e.x0 + 0.5) / bw
    const k = Math.max(1, line.findIndex((p) => p[0] >= fx))
    const [ax, ay] = line[k - 1]
    const [bx, by] = line[k]
    return ((i / w) | 0) >= e.y0 + bh * (ay + ((by - ay) * (fx - ax)) / (bx - ax)) ? 1 : 0
  })
}

/** Street or water across the middle of a structure means a reflection or a second scene below. Returns the last row to keep. */
function reflectionRow(m: Grid, cat: Int16Array, w: number, h: number): number {
  const e = extent(m, w)
  const rows = e.y1 - e.y0 + 1
  const solid = new Float32Array(rows)
  const ground = new Float32Array(rows)
  for (let y = 0; y < rows; y++)
    for (let x = e.x0; x <= e.x1; x++) {
      const i = (y + e.y0) * w + x
      if (STRUCTURE.has(cat[i])) solid[y]++
      else if (GROUND.has(cat[i]) && cat[i] !== 187) ground[y]++
    }
  const total = solid.reduce((a, b) => a + b, 0)
  const width = e.x1 - e.x0 + 1
  let above = 0
  for (let y = 0; y < rows; y++) {
    above += solid[y]
    if (ground[y] > width * 0.4 && solid[y] < width * 0.4 && above > total * 0.25 && above < total * 0.8)
      return y + e.y0
  }
  return h - 1
}

function toCutout(m: Grid, w: number, h: number, kind: CutoutKind, label: string): RawCutout | null {
  const e = extent(m, w)
  const loop = outline(m, w, h)
  if (loop.length < 4) return null
  const size = Math.hypot(e.x1 - e.x0, e.y1 - e.y0)
  const poly = simplifyLoop(loop, clamp(size * (kind === 'structure' ? 0.014 : 0.022), 0.9, 4)).map(([x, y]): Pt => [clamp(x / w, 0, 1), clamp(y / h, 0, 1)])
  return poly.length < 3 ? null : { kind, label, poly, area: polyArea(poly) }
}

/** A street corridor (high sides, low middle) is cut into two halves, as the Skill does. */
function splitCorridor(m: Grid, w: number, h: number): Grid[] {
  const e = extent(m, w)
  const width = e.x1 - e.x0 + 1
  if (width < w * 0.8) return [m]
  const top: number[] = []
  for (let x = e.x0; x <= e.x1; x++) {
    let y = e.y0
    while (y <= e.y1 && !m[y * w + x]) y++
    top.push(y)
  }
  let valley = -1
  let low = -1
  for (let i = Math.floor(width * 0.28); i < width * 0.72; i++) if (top[i] > low) [low, valley] = [top[i], i]
  const avg = (a: number, b: number) => top.slice(a, b).reduce((s, v) => s + v, 0) / Math.max(1, b - a)
  const sides = Math.max(avg(0, Math.floor(width * 0.2)), avg(Math.floor(width * 0.8), width))
  if (low - sides < h * 0.22) return [m]
  const cut = e.x0 + valley
  return [m.map((v, i) => (i % w < cut ? v : 0)), m.map((v, i) => (i % w >= cut ? v : 0))]
}

/**
 * @param seg   winning query per cell, or -1
 * @param cats  COCO panoptic category of each query
 */
export function labelsToCutouts(seg: Int16Array, cats: Int16Array, scores: Float32Array, w: number, h: number, seed: number): RawCutout[] {
  const rng = makeRng(seed)
  const n = w * h
  const out: RawCutout[] = []
  const cat = new Int16Array(n).map((_, i) => (seg[i] < 0 ? 0 : cats[seg[i]]))
  const push = (c: RawCutout | null) => c && out.push(c)

  // --- Structures: close small gaps, keep what stands in front of them, add a sliver of context.
  const struct = new Uint8Array(n)
  cat.forEach((c, i) => (struct[i] = STRUCTURE.has(c) ? 1 : 0))
  const closed = morph(morph(struct, w, h, 2, true), w, h, 2, false)
  for (const comp of components(closed, w, h).slice(0, 3)) {
    if (comp.area < n * 0.06) break
    const last = reflectionRow(comp.mask, cat, w, h)
    let m = comp.mask.map((v, i) => (((i / w) | 0) > last ? 0 : v))
    const sliver = Math.round(h * 0.025)
    for (let x = 0; x < w; x++) {
      let y = h - 1
      while (y >= 0 && !m[y * w + x]) y--
      if (y < 0) continue
      let d = y + 1
      for (; d <= last; d++) {
        const c = cat[d * w + x]
        if (GROUND.has(c) || c === 0 || c === 184) break
        m[d * w + x] = 1
      }
      for (let k = 0; k < sliver && d + k < h; k++) m[(d + k) * w + x] = 1
    }
    m = fillHoles(morph(m, w, h, 1, true), w, h)
    for (const half of splitCorridor(m, w, h)) push(toCutout(snipTop(components(half, w, h)[0].mask, w, rng), w, h, 'structure', 'building'))
  }

  // --- Objects: vehicles, signs, lamps, people.
  type Obj = { m: Grid; kind: CutoutKind; label: string; e: Extent; score: number }
  let objs: Obj[] = []
  cats.forEach((c, q) => {
    const kind: CutoutKind | null = VEHICLE[c] ? 'vehicle' : SIGN[c] ? 'sign' : c === PERSON ? 'person' : OTHER[c] ? 'other' : null
    if (!kind) return
    const raw = new Uint8Array(n)
    let any = 0
    seg.forEach((s, i) => s === q && ((raw[i] = 1), any++))
    if (any < n * 0.002) return
    const m = components(morph(raw, w, h, 1, true), w, h)[0].mask
    objs.push({ m, kind, label: VEHICLE[c] ?? SIGN[c] ?? OTHER[c] ?? 'person', e: extent(m, w), score: scores[q] })
  })
  // Touching signals or lamps of the same type become one cluster.
  objs = objs.reduce<Obj[]>((acc, o) => {
    const twin = acc.find(
      (p) => p.kind === 'sign' && p.label === o.label && o.e.x0 <= p.e.x1 + 1 && o.e.x1 >= p.e.x0 - 1 && o.e.y0 <= p.e.y1 + 1 && o.e.y1 >= p.e.y0 - 1,
    )
    if (!twin) return [...acc, o]
    o.m.forEach((v, i) => v && (twin.m[i] = 1))
    twin.m = components(twin.m, w, h)[0].mask
    twin.e = extent(twin.m, w)
    return acc
  }, [])
  const MIN: Record<CutoutKind, number> = { structure: 0.06, vehicle: 0.008, sign: 0.004, person: 0.025, other: 0.012 }
  for (const o of objs) {
    const span = Math.max((o.e.x1 - o.e.x0) / w, (o.e.y1 - o.e.y0) / h)
    if (o.e.area < n * MIN[o.kind] || span < 0.09) continue
    push(toCutout(fillHoles(morph(o.m, w, h, 1, true), w, h), w, h, o.kind, o.label))
  }

  // --- Nothing recognised: cut out whatever is not sky or ground, or failing that the whole photo.
  if (!out.length) {
    const any = new Uint8Array(n)
    cat.forEach((c, i) => (any[i] = GROUND.has(c) ? 0 : 1))
    const big = components(any, w, h)[0]
    const m = big && big.area > n * 0.1 ? fillHoles(big.mask, w, h) : new Uint8Array(n).fill(1)
    push(toCutout(snipTop(m, w, rng), w, h, 'structure', 'photo'))
  }
  return out
}

/** Stand-in for a photo that could not be segmented: the whole picture with a scissored top edge. */
export function wholePhoto(seed: number): RawCutout[] {
  const [w, h] = [64, 64]
  return labelsToCutouts(new Int16Array(w * h).fill(-1), new Int16Array(0), new Float32Array(0), w, h, seed)
}
