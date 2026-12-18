export type Pt = [number, number]
export type Box = [x0: number, y0: number, x1: number, y1: number]
export type Ratio = '1:1' | '2:3' | '9:16'
export type Role = 'hero' | 'secondary' | 'sticker'
export type CutoutKind = 'structure' | 'vehicle' | 'sign' | 'person' | 'other'

/** A decoded source photo. `bitmap` never leaves the browser. */
export interface Photo {
  id: string
  bitmap: ImageBitmap
  width: number
  height: number
}

/** One scissor-cut element: a hard-edged polygon in source-photo pixels. */
export interface Cutout {
  id: string
  photoId: string
  kind: CutoutKind
  label: string
  poly: Pt[]
  /** Share of the source photo covered by the polygon, 0–1. */
  area: number
  /** Only set for curated plans; otherwise the layout engine assigns roles. */
  role?: Role
}

export interface Placement {
  cutout: string
  role: Role
  cx: number
  cy: number
  height: number
  sx: number
  sy: number
  rot: number
  flip: boolean
  z: number
  gamma?: number
  contrast?: number
}

/** x, w: fractions of the collage width. y, hl, hr, rise: fractions of its height. */
export interface TitlePiece {
  text: string
  x: number
  y: number
  w: number
  hl: number
  hr: number
  rise: number
}

export interface Layout {
  seed: number
  placements: Placement[]
  title: { pieces: TitlePiece[]; blurAngle: number; blurLen: number }
  wash: { asset: number; flip: boolean; cover: number; opacity: number }
  /** Where the collage sits between the minimum and maximum top margin, 0–1. */
  lift: number
}

export type DotShape = 'circle' | 'diamond'

export interface RenderParams {
  /** UI sliders, 0–1. */
  dotSize: number
  contrast: number
  dotShape: DotShape
  /** Screen angle in degrees, 0–90. */
  angle: number
  /** Ink as #rrggbb. */
  ink: string
}
