/**
 * Memory budget. Phone browsers kill a tab at roughly 1 GB or less, then reload it, so phones
 * and tablets get smaller working copies and release them sooner.
 */
/** Phones and tablets. Screen size alone would also match small or scaled-up laptop screens. */
export const LITE = matchMedia('(pointer: coarse)').matches
export const PHONE = LITE && Math.min(screen.width, screen.height) < 768

/** Longest side of a photo kept in memory. Halftone dots are 11–18 px, so more detail is never visible. */
export const PHOTO_SIDE = LITE ? 1024 : 1400
/** Short side of the cutout model's input. 800 is its native size; 640 can miss a small sign. */
export const MODEL_SIDE = LITE ? 640 : 800
/** For a second attempt after the first ran out of memory. */
export const MODEL_SIDE_SMALL = 480

/** Widest preview canvas on phones, in px: half the poster. */
export const PREVIEW_MAX = PHONE ? 540 : Infinity
/** Size at which the preview's dots are drawn before scaling down, relative to the poster. At 0.5 they turn jagged. */
export const PREVIEW_SCALE = PHONE ? 1 : 1.5
/** Collage and title layers behind the preview, relative to the poster. */
export const LAYER_SCALE = PHONE ? 0.5 : 1.5

const KEY = 'cutout-crashes'
const read = () => {
  try {
    return Number(sessionStorage.getItem(KEY)) || 0
  } catch {
    return 0 // storage is blocked in some private windows
  }
}
const write = (n: number) => {
  try {
    sessionStorage.setItem(KEY, String(n))
  } catch {
    // the crash notice is optional
  }
}
/** How often in a row the browser killed and reloaded this tab during a cutout. */
export const CRASHES = read()

/**
 * Wraps the memory-heavy step. A killed tab gets no chance to clean up, so the raised count
 * survives the reload; finishing, failing normally or leaving the page all reset it.
 */
export async function guarded<T>(work: () => Promise<T>): Promise<T> {
  const reset = () => write(0)
  write(CRASHES + 1)
  addEventListener('pagehide', reset)
  try {
    return await work()
  } finally {
    removeEventListener('pagehide', reset)
    reset()
  }
}
