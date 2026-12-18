import type { Box, Pt } from './types'

/** 2D affine as [a, b, c, d, e, f], same order as CanvasRenderingContext2D.setTransform. */
export type Mat = [number, number, number, number, number, number]

export const mul = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
]
export const translate = (x: number, y: number): Mat => [1, 0, 0, 1, x, y]
export const scale = (x: number, y: number): Mat => [x, 0, 0, y, 0, 0]
/** Positive degrees turn counter-clockwise on screen (y points down). */
export const rotate = (deg: number): Mat => {
  const a = (deg * Math.PI) / 180
  return [Math.cos(a), -Math.sin(a), Math.sin(a), Math.cos(a), 0, 0]
}
export const apply = (m: Mat, pts: readonly Pt[]): Pt[] =>
  pts.map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]])

export function bbox(pts: readonly Pt[]): Box {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of pts) {
    if (x < b[0]) b[0] = x
    if (y < b[1]) b[1] = y
    if (x > b[2]) b[2] = x
    if (y > b[3]) b[3] = y
  }
  return b
}
export const union = (boxes: readonly Box[]): Box => bbox(boxes.flatMap((b): Pt[] => [[b[0], b[1]], [b[2], b[3]]]))

export function polyArea(p: readonly Pt[]): number {
  let s = 0
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1]
  return Math.abs(s) / 2
}

/** Even-odd scanline fill: calls `row` with inclusive pixel spans inside a w × h grid. */
export function fillPoly(pts: readonly Pt[], w: number, h: number, row: (y: number, x0: number, x1: number) => void) {
  const b = bbox(pts)
  const xs: number[] = []
  for (let y = Math.max(0, Math.floor(b[1])); y <= Math.min(h - 1, Math.ceil(b[3])); y++) {
    const yc = y + 0.5
    xs.length = 0
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i]
      const [xj, yj] = pts[j]
      if (yi > yc !== yj > yc) xs.push(xi + ((yc - yi) / (yj - yi)) * (xj - xi))
    }
    xs.sort((p, q) => p - q)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil(xs[k] - 0.5))
      const z = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5))
      if (z >= a) row(y, a, z)
    }
  }
}

/** Douglas–Peucker on a closed loop: turns a pixel outline into straight scissor cuts. */
export function simplifyLoop(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 5) return pts
  const line = (a: number, b: number): Pt[] => {
    const [ax, ay] = pts[a]
    const [bx, by] = pts[b % pts.length]
    const len = Math.hypot(bx - ax, by - ay) || 1e-9
    let best = -1
    let far = eps
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i]
      const d = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len
      if (d > far) [far, best] = [d, i]
    }
    return best < 0 ? [pts[a]] : [...line(a, best), ...line(best, b)]
  }
  let opp = 0
  let far = -1
  pts.forEach((p, i) => {
    const d = Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1])
    if (d > far) [far, opp] = [d, i]
  })
  return [...line(0, opp), ...line(opp, pts.length)]
}

/** Seeded PRNG (mulberry32) so every layout can be reproduced from its seed. */
export function makeRng(seed: number) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    range: (lo: number, hi: number) => lo + (hi - lo) * next(),
    sign: () => (next() < 0.5 ? -1 : 1),
    chance: (p: number) => next() < p,
    pick: <T,>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)],
  }
}
export type Rng = ReturnType<typeof makeRng>
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
