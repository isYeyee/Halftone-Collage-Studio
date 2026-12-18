/**
 * Default poster: the curated SoHo example from halftone-collage-skill (examples/soho/plan.json).
 * Its cutouts are stored as polygons, so the first poster appears without loading the AI model.
 */
import type { Cutout, Layout, Pt } from '../engine/types'

export const SAMPLE_LOCATION = 'SoHo'
export const SAMPLE_PHOTOS = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `s${n}`, url: `assets/samples/soho/${n}.webp` }))

/** Polygons in normalized photo coordinates. */
export const SAMPLE_CUTOUTS: (Omit<Cutout, 'area'> & { poly: Pt[] })[] = [
  { id: 'wedge', photoId: 's1', kind: 'structure', role: 'hero', label: "wedge-shaped corner tenement + pedestrian",
    poly: [[0.165, 0.27], [0.225, 0.262], [0.235, 0.285], [0.33, 0.29], [0.335, 0.215], [0.4, 0.13], [0.47, 0.062], [0.53, 0.058], [0.6, 0.1], [0.7, 0.13], [0.83, 0.158], [0.825, 0.3], [0.83, 0.51], [0.8, 0.53], [0.8, 0.585], [0.62, 0.595], [0.35, 0.585], [0.165, 0.575]] },
  { id: 'castiron', photoId: 's3', kind: 'structure', role: 'secondary', label: "cast-iron facade with fire escapes",
    poly: [[0.0, 0.225], [0.08, 0.215], [0.1, 0.225], [0.4, 0.195], [0.69, 0.162], [0.71, 0.165], [0.78, 0.215], [0.78, 0.2], [0.86, 0.198], [0.865, 0.245], [0.9, 0.29], [0.905, 0.94], [0.3, 0.9], [0.12, 0.84], [0.0, 0.79]] },
  { id: 'taxi', photoId: 's2', kind: 'vehicle', role: 'secondary', label: "NYC taxi van",
    poly: [[0.345, 0.74], [0.37, 0.73], [0.505, 0.73], [0.51, 0.7], [0.645, 0.705], [0.65, 0.735], [0.76, 0.745], [0.8, 0.79], [0.84, 0.83], [0.855, 0.87], [0.855, 0.915], [0.82, 0.93], [0.6, 0.965], [0.52, 0.965], [0.35, 0.925], [0.34, 0.9]] },
  { id: 'corridor_r', photoId: 's6', kind: 'structure', role: 'secondary', label: "right half of Broadway corridor (food truck, bus sign)",
    poly: [[0.56, 0.05], [0.62, 0.0], [1.0, 0.0], [1.0, 0.8], [0.85, 0.83], [0.74, 0.8], [0.68, 0.62], [0.57, 0.56]] },
  { id: 'jazz', photoId: 's5', kind: 'sign', role: 'sticker', label: "Soho Jazz & Soul hanging sign",
    poly: [[0.3, 0.27], [0.68, 0.262], [0.71, 0.705], [0.305, 0.695]] },
  { id: 'lamp', photoId: 's4', kind: 'sign', role: 'sticker', label: "hanging street lamp",
    poly: [[0.392, 0.02], [0.408, 0.02], [0.41, 0.13], [0.465, 0.185], [0.46, 0.235], [0.43, 0.262], [0.37, 0.262], [0.335, 0.23], [0.335, 0.185], [0.39, 0.13]] },
  { id: 'signals', photoId: 's2', kind: 'sign', role: 'sticker', label: "traffic signal cluster",
    poly: [[0.335, 0.075], [0.395, 0.075], [0.41, 0.035], [0.435, 0.0], [0.445, 0.06], [0.52, 0.06], [0.52, 0.2], [0.47, 0.2], [0.4, 0.22], [0.37, 0.22], [0.335, 0.2]] },
  { id: 'banner', photoId: 's6', kind: 'sign', role: 'sticker', label: "SoHo street banner",
    poly: [[0.205, 0.325], [0.255, 0.32], [0.258, 0.436], [0.205, 0.438]] },
]

export const SAMPLE_LAYOUT: Layout = {
  seed: 11,
  placements: [
    { cutout: 'castiron', role: 'secondary', cx: 390, cy: 700, height: 980, sx: 0.8, sy: 1, rot: -3, flip: false, z: 0 },
    { cutout: 'corridor_r', role: 'secondary', cx: 770, cy: 1000, height: 600, sx: 0.7, sy: 1.2, rot: 1, flip: true, z: 1 },
    { cutout: 'wedge', role: 'hero', cx: 620, cy: 700, height: 960, sx: 1, sy: 1, rot: 2, flip: false, z: 2 },
    { cutout: 'jazz', role: 'sticker', cx: 340, cy: 1050, height: 300, sx: 1, sy: 1, rot: 8, flip: false, z: 3, gamma: 3.0, contrast: 1.3 },
    { cutout: 'lamp', role: 'sticker', cx: 905, cy: 300, height: 190, sx: 1, sy: 1, rot: -4, flip: false, z: 3 },
    { cutout: 'banner', role: 'sticker', cx: 890, cy: 830, height: 220, sx: 1, sy: 1.15, rot: -8, flip: false, z: 4 },
    { cutout: 'signals', role: 'sticker', cx: 290, cy: 190, height: 175, sx: 1, sy: 1, rot: -18, flip: true, z: 4 },
    { cutout: 'taxi', role: 'secondary', cx: 590, cy: 1110, height: 250, sx: 1.2, sy: 1, rot: 0, flip: false, z: 5 },
  ],
  title: { pieces: [{ text: 'SOHO', x: 0.4, y: 0.95, w: 0.55, hl: 0.07, hr: 0.115, rise: 0.03 }], blurAngle: 29, blurLen: 22 },
  wash: { asset: 1, flip: false, cover: 0.14, opacity: 0.7 },
  lift: 0.4,
}
