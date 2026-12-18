/** Ink presets. Each ink recolors the halftone collage and the title together. */
export interface InkPreset {
  name: string
  hex: string
}
export const INKS: readonly InkPreset[] = [
  { name: 'Charcoal Black', hex: '#252525' },
  { name: 'Red', hex: '#4F2626' },
  { name: 'Blue', hex: '#27274F' },
  { name: 'Purple', hex: '#3E274F' },
  { name: 'Green', hex: '#304639' },
]

/**
 * Optional brand overlay (micro-caption, watermark) for future editions, drawn crisply above
 * every other layer in both exports. Coordinates are output px, e.g. 1080 × 1920.
 */
export type BrandOverlay = (ctx: CanvasRenderingContext2D, poster: { width: number; height: number; ink: string }) => void

/** Off in the public edition: posters carry no caption. */
export const BRAND_OVERLAY: BrandOverlay | null = null
