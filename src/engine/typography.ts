/** Display title: Libre Franklin Black, adaptive lockups per name length (SKILL.md §5.5). */
import { clamp, type Rng } from './geometry'
import type { Box, Layout, Pt, TitlePiece } from './types'

export const TITLE_FONT = '"Libre Franklin Black"'
const SIZE = 420

export interface TextSprite {
  canvas: HTMLCanvasElement
  aspect: number
}
const sprites = new Map<string, TextSprite>()

/** The word drawn white on transparent and cropped to its ink. */
export function textSprite(text: string): TextSprite {
  const hit = sprites.get(text)
  if (hit) return hit
  const font = `900 ${SIZE}px ${TITLE_FONT}, "Arial Black", sans-serif`
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  ctx.font = font
  const m = ctx.measureText(text)
  const w = Math.max(1, m.actualBoundingBoxLeft + m.actualBoundingBoxRight)
  const h = Math.max(1, m.actualBoundingBoxAscent + m.actualBoundingBoxDescent)
  const k = Math.min(1, 4000 / w)
  canvas.width = Math.ceil(w * k)
  canvas.height = Math.ceil(h * k)
  ctx.scale(k, k)
  ctx.font = font
  ctx.fillStyle = '#fff'
  ctx.fillText(text, m.actualBoundingBoxLeft, m.actualBoundingBoxAscent)
  const sprite = { canvas, aspect: w / h }
  sprites.set(text, sprite)
  return sprite
}

/** Corners TL, TR, BR, BL. The baseline rises by `rise`; letter height runs hl → hr. */
export function pieceQuad(p: TitlePiece, [x0, y0, x1, y1]: Box): Pt[] {
  const w = x1 - x0
  const h = y1 - y0
  const left = x0 + p.x * w
  const right = left + p.w * w
  const yl = y0 + p.y * h
  const yr = yl - p.rise * h
  return [[left, yl - p.hl * h], [right, yr - p.hr * h], [right, yr], [left, yl]]
}

/** Split a long name into lines of similar length. */
function lines(words: string[], max: number): string[] {
  if (words.length <= max) return words
  let best: string[] = [words.join(' ')]
  let cost = Infinity
  for (let i = 1; i < words.length; i++) {
    const rest = max > 2 ? lines(words.slice(i), max - 1) : [words.slice(i).join(' ')]
    const all = [words.slice(0, i).join(' '), ...rest]
    const c = Math.max(...all.map((l) => l.length))
    if (c < cost) [cost, best] = [c, all]
  }
  return best
}

export function autoTitle(location: string, rng: Rng, aspect: number): Layout['title'] {
  const name = location.trim().replace(/\s+/g, ' ').toUpperCase() || 'UNTITLED'
  const words = name.split(' ')
  /** Letter height (fraction of collage height) for a width, times a vertical stretch. */
  const height = (text: string, w: number, stretch: number, cap = 0.2) => clamp((w / textSprite(text).aspect / aspect) * stretch, 0.035, cap)
  const atLeft = rng.chance(0.5)
  const side = (w: number) => (atLeft ? rng.range(-0.02, 0.04) : 1 - w + rng.range(-0.04, 0.02))
  let pieces: TitlePiece[]

  if (words.length === 1) {
    const n = name.length
    const w = n <= 5 ? rng.range(0.56, 0.72) : n <= 9 ? rng.range(0.66, 0.84) : rng.range(0.86, 1)
    const h = height(name, w, n <= 5 ? rng.range(0.95, 1.25) : n <= 9 ? rng.range(1.05, 1.5) : rng.range(1.2, 1.7), n <= 5 ? 0.2 : 0.16)
    const x = n > 9 ? (1 - w) / 2 : side(w)
    const style = rng.pick(['upright', 'taper', 'expand'] as const)
    pieces = [
      style === 'upright'
        ? { text: name, x, y: rng.range(0.985, 1.015), w, hl: h, hr: h, rise: 0 }
        : style === 'taper'
          ? { text: name, x, y: rng.range(1, 1.02), w, hl: h * 1.3, hr: h * 0.78, rise: rng.range(0.03, 0.075) }
          : { text: name, x, y: rng.range(0.98, 1), w, hl: h * 0.72, hr: h * 1.25, rise: rng.range(-0.01, 0.03) },
    ]
  } else {
    const ls = lines(words, name.length > 22 ? 3 : 2)
    if (ls.length === 2 && rng.chance(0.3)) {
      // Diagonal split: first word top corner, second word at the base of the opposite side.
      const w0 = rng.range(0.4, 0.5)
      const w1 = rng.range(0.66, 0.84)
      const h0 = height(ls[0], w0, rng.range(1.1, 1.4), 0.13)
      const h1 = height(ls[1], w1, rng.range(1, 1.35), 0.14)
      pieces = [
        { text: ls[0], x: atLeft ? 1 - w0 + 0.02 : -0.02, y: h0 * 1.1, w: w0, hl: h0 * 0.8, hr: h0 * 1.15, rise: 0.02 },
        { text: ls[1], x: atLeft ? -0.02 : 1 - w1 + 0.02, y: 0.99, w: w1, hl: h1 * 1.25, hr: h1 * 0.8, rise: rng.range(-0.01, 0.02) },
      ]
    } else {
      // Stack: tall narrow line over a wide flat one, all sharing one edge.
      const warp = rng.chance(0.5)
      let y = rng.range(0.99, 1.015)
      pieces = []
      for (let i = ls.length - 1; i >= 0; i--) {
        const last = i === ls.length - 1
        const w = last ? rng.range(0.74, 0.94) : rng.range(0.4, 0.56) * clamp(ls[i].length / 5, 0.9, 1.5)
        const h = height(ls[i], w, last ? rng.range(0.65, 1) : rng.range(1.1, 1.5), last ? 0.1 : 0.13)
        const k = warp ? (last ? 1.22 : 0.84) : 1
        pieces.unshift({ text: ls[i], x: atLeft ? 0.02 : 0.98 - w, y, w, hl: h * k, hr: h * (2 - k), rise: 0 })
        y -= h * (warp ? 1.2 : 1) + 0.012
      }
    }
  }
  return { pieces, blurAngle: 29 * rng.sign(), blurLen: rng.range(17, 24) }
}

/** Homography mapping canvas px to the quad's unit square, as a column-major mat3 for GLSL. */
export function quadToUnit(q: Pt[]): Float32Array {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q
  const sx = x0 - x1 + x2 - x3
  const sy = y0 - y1 + y2 - y3
  const dx1 = x1 - x2
  const dx2 = x3 - x2
  const dy1 = y1 - y2
  const dy2 = y3 - y2
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9
  const g = (sx * dy2 - dx2 * sy) / det
  const h = (dx1 * sy - sx * dy1) / det
  const a = x1 - x0 + g * x1
  const b = x3 - x0 + h * x3
  const c = x0
  const d = y1 - y0 + g * y1
  const e = y3 - y0 + h * y3
  const f = y0
  // inverse of [a b c; d e f; g h 1]
  const A = e - f * h
  const B = c * h - b
  const C = b * f - c * e
  const Dd = f * g - d
  const E = a - c * g
  const F = c * d - a * f
  const G = d * h - e * g
  const H = b * g - a * h
  const I = a * e - b * d
  return new Float32Array([A, Dd, G, B, E, H, C, F, I])
}
