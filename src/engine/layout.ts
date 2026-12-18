/**
 * Collage layout.
 *
 * `compose`  turns a layout into canvas geometry (port of layout.py in halftone-collage-skill:
 *            tighten, level bottom edge, fit to the ratio's safe area).
 * `generate` replaces the Skill's AI art direction: it builds many seeded candidates from
 *            composition patterns found in the reference posters and keeps the best one
 *            according to the Skill's QA rules.
 */
import { apply, bbox, clamp, fillPoly, lerp, makeRng, mul, rotate, scale, translate, union, type Mat, type Rng } from './geometry'
import { autoTitle, pieceQuad } from './typography'
import type { Box, Cutout, CutoutKind, Layout, Placement, Pt, Ratio, Role } from './types'

export const CANVAS: Record<Ratio, { w: number; h: number }> = {
  '1:1': { w: 1080, h: 1080 },
  '2:3': { w: 1080, h: 1620 },
  '9:16': { w: 1080, h: 1920 },
}

/** Margins in output px. 9:16 pins the bottom margin (440–480) and keeps the top at 160–360. */
const SAFE: Record<Ratio, { top: [number, number]; bottom: number; side: number; pinBottom: boolean; aspect: number }> = {
  '9:16': { top: [190, 300], bottom: 460, side: 36, pinBottom: true, aspect: 1.2 },
  '2:3': { top: [130, 170], bottom: 150, side: 64, pinBottom: false, aspect: 1.28 },
  '1:1': { top: [84, 84], bottom: 84, side: 84, pinBottom: false, aspect: 1.0 },
}
const MIN_OVERLAP = 0.08
const BOTTOM_TOLERANCE = 0.015

type Lookup = Map<string, Cutout>
export const lookup = (cutouts: readonly Cutout[]): Lookup => new Map(cutouts.map((c) => [c.id, c]))

export function placementMatrix(c: Cutout, p: Placement): Mat {
  const [x0, y0, x1, y1] = bbox(c.poly)
  const k = p.height / Math.max(1, y1 - y0)
  return [translate(p.cx, p.cy), rotate(p.rot), scale((p.flip ? -1 : 1) * k * p.sx, k * p.sy), translate(-(x0 + x1) / 2, -(y0 + y1) / 2)].reduce(mul)
}
const polyOf = (p: Placement, cuts: Lookup) => {
  const c = cuts.get(p.cutout)!
  return apply(placementMatrix(c, p), c.poly)
}

// ------------------------------------------------------------------ coarse rasters

interface Raster {
  w: number
  h: number
  scale: number
  box: Box
  masks: Uint8Array[]
}
function raster(polys: Pt[][], size: number): Raster {
  const box = union(polys.map(bbox))
  const s = size / Math.max(box[2] - box[0], box[3] - box[1])
  const w = Math.ceil((box[2] - box[0]) * s) + 2
  const h = Math.ceil((box[3] - box[1]) * s) + 2
  const masks = polys.map((p) => {
    const m = new Uint8Array(w * h)
    fillPoly(p.map(([x, y]): Pt => [(x - box[0]) * s, (y - box[1]) * s]), w, h, (y, a, b) => m.fill(1, y * w + a, y * w + b + 1))
    return m
  })
  return { w, h, scale: s, box, masks }
}
function count(r: Raster): Uint8Array {
  const n = new Uint8Array(r.w * r.h)
  for (const m of r.masks) for (let i = 0; i < n.length; i++) n[i] += m[i]
  return n
}

/** Pull pieces toward the hero until each overlaps the rest by at least 8 % of its area. */
function tighten(placements: Placement[], cuts: Lookup): Placement[] {
  const ps = placements.map((p) => ({ ...p }))
  const hero = ps.find((p) => p.role === 'hero')!
  for (let iter = 0; iter < 60; iter++) {
    const r = raster(ps.map((p) => polyOf(p, cuts)), 140)
    const n = count(r)
    let moved = false
    ps.forEach((p, k) => {
      if (p === hero) return
      let area = 0
      let shared = 0
      r.masks[k].forEach((v, i) => v && (area++, n[i] > 1 && shared++))
      if (shared / Math.max(1, area) >= MIN_OVERLAP) return
      const dx = hero.cx - p.cx
      const dy = hero.cy - p.cy
      const d = Math.hypot(dx, dy) || 1
      const step = Math.max(4, d * 0.06)
      p.cx += (dx / d) * step
      p.cy += (dy / d) * step
      moved = true
    })
    if (!moved) break
  }
  return ps
}

/** Median bottom edge over the central 84 % of the collage, in plan units. */
function baseline(r: Raster): number {
  const n = count(r)
  const ys: number[] = []
  for (let x = Math.floor(r.w * 0.08); x < r.w * 0.92; x++)
    for (let y = r.h - 1; y >= 0; y--)
      if (n[y * r.w + x]) {
        ys.push(y)
        break
      }
  ys.sort((a, b) => a - b)
  return r.box[1] + ((ys[ys.length >> 1] ?? r.h) + 1) / r.scale
}

// ------------------------------------------------------------------ plan → canvas

export interface Composition {
  width: number
  height: number
  pieces: { placement: Placement; cutout: Cutout; matrix: Mat }[]
  /** Everything below this line is trimmed with a hard scissor cut. */
  cutLine: Pt[] | null
  collageBox: Box
  titleQuads: Pt[][]
}

export function compose(layout: Layout, cuts: Lookup, ratio: Ratio): Composition {
  const { w, h } = CANVAS[ratio]
  const safe = SAFE[ratio]
  const ps = tighten(layout.placements, cuts)
  const polys = ps.map((p) => polyOf(p, cuts))
  const r = raster(polys, 320)
  const box: Box = [...r.box]
  const ch = box[3] - box[1]
  const rng = makeRng(layout.seed ^ 0x51ed)

  let line: Pt[] | null = null
  const cutY = baseline(r) + BOTTOM_TOLERANCE * ch
  if (box[3] > cutY) {
    const N = 14
    const tilt = rng.range(-0.004, 0.004) * ch
    line = Array.from({ length: N }, (_, i): Pt => [
      lerp(box[0] - 80, box[2] + 80, i / (N - 1)),
      cutY + rng.range(-0.005, 0.005) * ch + lerp(-tilt, tilt, i / (N - 1)),
    ])
    box[3] = Math.min(box[3], Math.max(...line.map((p) => p[1])))
  }

  const quads = layout.title.pieces.map((p) => pieceQuad(p, box))
  const all = union([box, ...quads.map(bbox)])
  const cw = all[2] - all[0]
  const chh = all[3] - all[1]
  const top = lerp(safe.top[0], safe.top[1], layout.lift)
  const s = Math.min((h - top - safe.bottom) / chh, (w - 2 * safe.side) / cw)
  // Too wide for 9:16 → stretch vertically (distortion is part of the style) to keep the top margin ≤ 360.
  // Elsewhere a small stretch helps the collage fill its even margins.
  const sy = s * (safe.pinBottom ? clamp((h - 350 - safe.bottom) / (chh * s), 1, 1.3) : clamp((h - top - safe.bottom) / (chh * s), 1, 1.08))
  const ty = safe.pinBottom ? h - safe.bottom - all[3] * sy : (h - chh * sy) / 2 - all[1] * sy
  const fit = mul(translate((w - cw * s) / 2 - all[0] * s, ty), scale(s, sy))
  const corners = apply(fit, [[box[0], box[1]], [box[2], box[3]]])
  return {
    width: w,
    height: h,
    pieces: ps
      .map((placement) => {
        const cutout = cuts.get(placement.cutout)!
        return { placement, cutout, matrix: mul(fit, placementMatrix(cutout, placement)) }
      })
      .sort((a, b) => a.placement.z - b.placement.z),
    cutLine: line && apply(fit, line),
    collageBox: [...corners[0], ...corners[1]] as Box,
    titleQuads: quads.map((q) => apply(fit, q)),
  }
}

// ------------------------------------------------------------------ generation

interface Slot {
  role: Role
  /** Center x; y is the center, or the bottom edge when `base` is set. Fractions of the plan box. */
  x: number
  y: number
  base?: boolean
  w: number
  h: number
  rot: number
  z: number
  want: CutoutKind[]
}
const S: CutoutKind[] = ['structure']
const V: CutoutKind[] = ['vehicle']
const D: CutoutKind[] = ['sign', 'other', 'person']

/** Composition patterns distilled from references/INDEX.md. Every one may also be mirrored. */
const PATTERNS: Slot[][] = [
  // Pyramid with a sign as its peak (Bushwick)
  [
    { role: 'hero', x: 0.6, y: 0.97, base: true, w: 0.68, h: 0.84, rot: 3, z: 3, want: S },
    { role: 'secondary', x: 0.24, y: 1, base: true, w: 0.5, h: 0.5, rot: 6, z: 4, want: S },
    { role: 'sticker', x: 0.34, y: 0.17, w: 0.26, h: 0.34, rot: 8, z: 5, want: D },
    { role: 'secondary', x: 0.6, y: 1, base: true, w: 0.56, h: 0.32, rot: 4, z: 7, want: V },
    { role: 'secondary', x: 0.84, y: 0.99, base: true, w: 0.38, h: 0.52, rot: 5, z: 2, want: S },
    { role: 'sticker', x: 0.14, y: 0.47, w: 0.24, h: 0.26, rot: 14, z: 5, want: D },
    { role: 'sticker', x: 0.93, y: 0.42, w: 0.2, h: 0.24, rot: 20, z: 6, want: D },
    { role: 'sticker', x: 0.4, y: 0.66, w: 0.2, h: 0.2, rot: 12, z: 8, want: D },
  ],
  // Tall stack with a jagged skyline (Williamsburg)
  [
    { role: 'hero', x: 0.55, y: 0.45, w: 0.72, h: 0.8, rot: 3, z: 3, want: S },
    { role: 'secondary', x: 0.42, y: 1, base: true, w: 0.84, h: 0.4, rot: 5, z: 5, want: S },
    { role: 'sticker', x: 0.84, y: 0.15, w: 0.26, h: 0.3, rot: 12, z: 2, want: D },
    { role: 'sticker', x: 0.16, y: 0.34, w: 0.28, h: 0.3, rot: 14, z: 4, want: D },
    { role: 'secondary', x: 0.66, y: 1, base: true, w: 0.56, h: 0.3, rot: 3, z: 7, want: V },
    { role: 'secondary', x: 0.28, y: 0.38, w: 0.46, h: 0.56, rot: 4, z: 1, want: S },
    { role: 'sticker', x: 0.9, y: 0.6, w: 0.22, h: 0.24, rot: 16, z: 6, want: D },
    { role: 'sticker', x: 0.24, y: 0.64, w: 0.24, h: 0.18, rot: 10, z: 8, want: D },
  ],
  // Stepped tenements with one round or bright sign against the boxes (East Village)
  [
    { role: 'hero', x: 0.42, y: 0.94, base: true, w: 0.66, h: 0.94, rot: 2, z: 3, want: S },
    { role: 'secondary', x: 0.78, y: 0.99, base: true, w: 0.5, h: 0.66, rot: 4, z: 2, want: S },
    { role: 'sticker', x: 0.86, y: 0.3, w: 0.32, h: 0.32, rot: 10, z: 5, want: D },
    { role: 'secondary', x: 0.3, y: 1, base: true, w: 0.58, h: 0.33, rot: 3, z: 6, want: V },
    { role: 'sticker', x: 0.5, y: 0.72, w: 0.34, h: 0.2, rot: 9, z: 7, want: D },
    { role: 'secondary', x: 0.12, y: 0.98, base: true, w: 0.34, h: 0.5, rot: 4, z: 4, want: S },
    { role: 'sticker', x: 0.08, y: 0.4, w: 0.18, h: 0.26, rot: 12, z: 5, want: D },
    { role: 'sticker', x: 0.64, y: 0.08, w: 0.18, h: 0.2, rot: 16, z: 1, want: D },
  ],
  // Corner building grounded by a vehicle (SoHo)
  [
    { role: 'hero', x: 0.64, y: 0.93, base: true, w: 0.72, h: 0.86, rot: 3, z: 2, want: S },
    { role: 'secondary', x: 0.26, y: 0.96, base: true, w: 0.5, h: 0.78, rot: 4, z: 1, want: S },
    { role: 'secondary', x: 0.5, y: 1, base: true, w: 0.68, h: 0.34, rot: 2, z: 7, want: V },
    { role: 'sticker', x: 0.24, y: 0.12, w: 0.24, h: 0.3, rot: 12, z: 5, want: D },
    { role: 'sticker', x: 0.22, y: 0.62, w: 0.28, h: 0.26, rot: 10, z: 5, want: D },
    { role: 'sticker', x: 0.95, y: 0.24, w: 0.18, h: 0.24, rot: 8, z: 4, want: D },
    { role: 'secondary', x: 0.88, y: 0.99, base: true, w: 0.34, h: 0.46, rot: 5, z: 3, want: S },
    { role: 'sticker', x: 0.9, y: 0.6, w: 0.18, h: 0.22, rot: 14, z: 6, want: D },
  ],
]
const PLAN_W = 1000

const aspectOf = (c: Cutout) => {
  const b = bbox(c.poly)
  return (b[2] - b[0]) / Math.max(1, b[3] - b[1])
}

/** Fit a cutout into a slot, stretching it up to about ±40 % toward the slot's proportions. */
function place(c: Cutout, slot: Slot, H: number, mirror: boolean, reused: boolean, rng: Rng, cuts: Lookup): Placement {
  const a = aspectOf(c)
  const bw = slot.w * PLAN_W * rng.range(0.92, 1.1)
  const bh = slot.h * H * rng.range(0.92, 1.1)
  const limit = c.kind === 'structure' ? [0.68, 1.45] : c.kind === 'vehicle' ? [0.85, 1.25] : [0.82, 1.25]
  let sx = clamp((bw / bh / a) * rng.range(0.9, 1.1), limit[0], limit[1])
  if (reused) sx *= rng.chance(0.5) ? 1.25 : 0.8
  const contain = Math.min(bh, bw / (a * sx))
  const cover = Math.max(bh, bw / (a * sx))
  const height = Math.min(Math.sqrt(contain * cover), contain * 1.3)
  const maxRot = slot.role === 'hero' ? Math.min(slot.rot, 6) : c.kind === 'vehicle' ? Math.min(slot.rot, 5) : slot.rot
  const p: Placement = {
    cutout: c.id,
    role: slot.role,
    cx: ((mirror ? 1 - slot.x : slot.x) + rng.range(-0.035, 0.035)) * PLAN_W,
    cy: 0,
    height,
    sx,
    sy: 1,
    rot: rng.range(-maxRot, maxRot) + (reused ? 10 * rng.sign() : 0),
    flip: c.kind !== 'sign' && rng.chance(0.4), // keep lettering readable
    z: slot.z + rng.range(0, 0.4),
  }
  if (reused) p.flip = !p.flip
  if (slot.base) p.cy = slot.y * H - bbox(polyOf(p, cuts))[3]
  else p.cy = (slot.y + rng.range(-0.03, 0.03)) * H
  return p
}

function candidate(cutouts: readonly Cutout[], hero: Cutout, aspect: number, rng: Rng, cuts: Lookup): Placement[] {
  const H = PLAN_W * aspect
  const slots = rng.pick(PATTERNS)
  const mirror = rng.chance(0.5)
  const uses = new Map<string, number>([[hero.id, 1]])
  const photosUsed = new Set([hero.photoId])
  const placed = [place(hero, slots[0], H, mirror, false, rng, cuts)]
  const unique = cutouts.length
  const total = unique >= 6 ? Math.round(rng.range(6, Math.min(8, unique))) : unique === 5 ? 5 : Math.min(6, Math.max(5, unique))

  for (const slot of slots.slice(1)) {
    if (placed.length >= total) break
    let best: Cutout | null = null
    let top = -Infinity
    for (const c of cutouts) {
      const used = uses.get(c.id) ?? 0
      if (used >= 2 || (used === 1 && (unique >= 5 || c.kind === 'sign'))) continue
      const fit = slot.want.includes(c.kind) ? 3 : c.kind === 'person' ? -1 : slot.role === 'sticker' && c.kind === 'vehicle' ? 1 : 0
      const s = fit + (photosUsed.has(c.photoId) ? 0 : 1.6) - used * 4 + Math.sqrt(c.area) + rng.range(0, 1.3)
      if (s > top) [top, best] = [s, c]
    }
    if (!best) continue
    const used = uses.get(best.id) ?? 0
    uses.set(best.id, used + 1)
    photosUsed.add(best.photoId)
    placed.push(place(best, slot, H, mirror, used > 0, rng, cuts))
  }
  // Very few cutouts: reuse distorted duplicates (max. 2 uses each) until there are five pieces.
  for (const slot of slots.slice(1)) {
    if (placed.length >= 5) break
    const c = cutouts.find((q) => (uses.get(q.id) ?? 0) < 2)
    if (!c) break
    uses.set(c.id, (uses.get(c.id) ?? 0) + 1)
    placed.push(place(c, { ...slot, role: 'secondary', z: 0.5 }, H, !mirror, true, rng, cuts))
  }
  return placed
}

/** Penalty score from the Skill's QA checklist; 0 is ideal. */
export function penalty(ps: Placement[], cuts: Lookup, aspect: number): number {
  const order = [...ps].sort((a, b) => a.z - b.z)
  const polys = order.map((p) => polyOf(p, cuts))
  const r = raster(polys, 96)
  const base = baseline(r)
  const floor = Math.min(r.h, Math.ceil((base - r.box[1]) * r.scale + r.h * BOTTOM_TOLERANCE))
  const label = new Int8Array(r.w * r.h).fill(-1)
  const full = new Float32Array(order.length)
  const below = new Float32Array(order.length)
  r.masks.forEach((m, k) =>
    m.forEach((v, i) => {
      if (!v) return
      full[k]++
      if (i >= floor * r.w) below[k]++
      else label[i] = k
    }),
  )
  const seen = new Float32Array(order.length)
  let total = 0
  label.forEach((k) => k >= 0 && (seen[k]++, total++))
  const share: Record<Role, number> = { hero: 0, secondary: 0, sticker: 0 }
  order.forEach((p, k) => (share[p.role] += seen[k] / total))
  const outside = (v: number, lo: number, hi: number) => Math.max(0, lo - v, v - hi)

  // Denser collages look richer: six is fine, seven or eight are better.
  let bad = 0.12 * Math.max(0, 8 - ps.length) + 9 * outside(share.hero, 0.4, 0.6) + 5 * outside(share.secondary, 0.2, 0.38) + 5 * outside(share.sticker, 0.05, 0.22)
  order.forEach((p, k) => {
    const visible = seen[k] / Math.max(1, full[k])
    bad += 2.5 * Math.max(0, (p.role === 'sticker' ? 0.75 : 0.4) - visible) // hidden pieces waste a photo
    bad += 2 * Math.max(0, below[k] / Math.max(1, full[k]) - 0.2) // recompose instead of trimming
  })

  // Silhouette: one mass, not a box, level base, varied skyline.
  const W = r.box[2] - r.box[0]
  const Hh = base - r.box[1]
  bad += 2.5 * Math.abs(Math.log(Hh / W / aspect))
  bad += 4 * outside(total / (r.w * floor), 0.62, 0.86)
  const tops: number[] = []
  const bots: number[] = []
  for (let x = 0; x < r.w; x++) {
    let t = -1
    let b = -1
    for (let y = 0; y < floor; y++) if (label[y * r.w + x] >= 0) (t < 0 && (t = y), (b = y))
    if (t >= 0) tops.push(t / r.h), bots.push(b / r.h)
  }
  const mid = bots.slice(Math.floor(bots.length * 0.06), Math.ceil(bots.length * 0.94)).sort((a, b) => a - b)
  bad += 5 * Math.max(0, mid[Math.floor(mid.length * 0.9)] - mid[Math.floor(mid.length * 0.1)] - 0.05)
  const mean = tops.reduce((s, v) => s + v, 0) / tops.length
  const spread = Math.sqrt(tops.reduce((s, v) => s + (v - mean) ** 2, 0) / tops.length)
  bad += 6 * outside(spread, 0.06, 0.2)
  return bad
}

export interface GenerateInput {
  /** In slot order: photo 1 provides the hero. */
  photoOrder: string[]
  cutouts: Cutout[]
  location: string
  ratio: Ratio
  seed: number
}

export function generate({ photoOrder, cutouts, location, ratio, seed }: GenerateInput): Layout {
  const rng = makeRng(seed)
  const cuts = lookup(cutouts)
  const rank = (c: Cutout) => (c.kind === 'structure' ? 2 : c.kind === 'vehicle' ? 1 : 0) + c.area
  const bySize = [...cutouts].sort((a, b) => rank(b) - rank(a))
  const hero = photoOrder.map((id) => bySize.find((c) => c.photoId === id)).find(Boolean) ?? bySize[0]
  // At most a dozen pieces are in play, the largest first, but every photo keeps its best one.
  const firsts = new Set(photoOrder.map((id) => bySize.find((c) => c.photoId === id)?.id))
  const pool = [...bySize.filter((c) => firsts.has(c.id)), ...bySize.filter((c) => !firsts.has(c.id))].slice(0, 14)
  const aspect = SAFE[ratio].aspect

  const tries = Array.from({ length: 90 }, () => {
    const ps = candidate(pool, hero, aspect, rng, cuts)
    return { ps, bad: penalty(ps, cuts, aspect) }
  }).sort((a, b) => a.bad - b.bad)
  const finalists = tries.slice(0, 6).map(({ ps }) => {
    const tight = tighten(ps, cuts)
    return { ps: tight, bad: penalty(tight, cuts, aspect) }
  })
  finalists.sort((a, b) => a.bad - b.bad)
  return {
    seed,
    placements: finalists[0].ps,
    title: autoTitle(location, rng, aspect),
    wash: { asset: rng.chance(0.5) ? 0 : 1, flip: rng.chance(0.5), cover: rng.range(0.11, 0.143), opacity: rng.range(0.68, 0.82) },
    lift: rng.range(0, 1),
  }
}
