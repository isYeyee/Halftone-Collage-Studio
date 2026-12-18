/**
 * Poster renderer.
 *
 * setScene()  layout, ratio or photos changed: assemble the gray collage in a 2D canvas,
 *             upload it, fit the wash, draw the title.
 * draw()      sliders or ink changed: GPU passes only, so edits are instant.
 * export()    same shaders at 2× supersampling, then a PNG at the ratio's full resolution.
 *
 * On phones the preview and its layers are half size and no sprites are kept; the full-size layers
 * exist only while export() runs.
 */
import { LAYER_SCALE, LITE, PHONE, PREVIEW_MAX, PREVIEW_SCALE } from '../device'
import { freeCanvas } from '../photos'
import { BRAND_OVERLAY } from '../presets/colors'
import { clamp, fillPoly, type Mat } from './geometry'
import { BLUR, COMPOSITE, DEFAULT_PARAMS, dotPitch, PRESENT, PROBE, SMEAR, TITLE, toneCurve, VERT } from './halftone'
import { compose, lookup, type Composition } from './layout'
import { encodePng } from './png'
import type { Cutout, Layout, Photo, Placement, Pt, Ratio, RenderParams } from './types'
import { quadToUnit, textSprite } from './typography'
import { fitWash, type WashAsset, type WashPlacement } from './wash'
import { apply, bbox } from './geometry'

export const EXPORT_PPI = 144
const EXPORT_SCALE = 2
const MAX_SPRITE = 1500
const PAUSED = 'The browser paused the graphics to save memory. Wait a moment and try again.'

export interface Scene {
  layout: Layout
  ratio: Ratio
  cutouts: Cutout[]
  photos: Photo[]
}
export type ExportKind = 'background' | 'transparent'

interface Target {
  tex: WebGLTexture
  fbo: WebGLFramebuffer
  w: number
  h: number
}

const canvas2d = (w: number, h: number, read = false) => {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return { c, ctx: c.getContext('2d', { willReadFrequently: read })! }
}

// ------------------------------------------------------------------ cutout sprites

interface Sprite {
  canvas: HTMLCanvasElement
  /** Sprite px → photo px. */
  toPhoto: { x: number; y: number; k: number }
}

/** Gray, auto-levelled, scissor-cut image of one element. */
function makeSprite(cut: Cutout, photo: Photo, gamma?: number, contrast?: number): Sprite {
  const [x0, y0, x1, y1] = bbox(cut.poly)
  const k = Math.min(1, MAX_SPRITE / Math.max(x1 - x0, y1 - y0))
  const { c, ctx } = canvas2d((x1 - x0) * k, (y1 - y0) * k, true)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(photo.bitmap, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height)
  const img = ctx.getImageData(0, 0, c.width, c.height)
  const px = img.data
  const poly = cut.poly.map(([x, y]): Pt => [(x - x0) * k, (y - y0) * k])
  const gray = (i: number) => 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]

  const hist = new Uint32Array(256)
  let n = 0
  fillPoly(poly, c.width, c.height, (y, a, b) => {
    for (let x = a; x <= b; x++) (hist[gray((y * c.width + x) * 4) | 0]++, n++)
  })
  const pct = (p: number) => {
    let s = 0
    for (let v = 0; v < 256; v++) if ((s += hist[v]) >= n * p) return v / 255
    return 1
  }
  const lo = pct(0.01)
  const span = Math.max(0.05, pct(0.99) - lo)
  // Pale or glare-washed signs lose their lettering in coarse dots, so pull their mid-tones down.
  let mean = 0
  hist.forEach((c, v) => (mean += (c / Math.max(1, n)) * clamp((v / 255 - lo) / span, 0, 1)))
  const pale = cut.kind === 'sign' ? clamp(Math.log(0.5) / Math.log(clamp(mean, 0.05, 0.95)), 1, 2.6) : 1
  const g = gamma ?? pale
  const c2 = contrast ?? (pale > 1.2 ? 1.25 : 1)
  const curve = new Uint8Array(256).map((_, v) => {
    let t = clamp((v / 255 - lo) / span, 0, 1) ** g
    t = clamp((t - 0.5) * c2 + 0.5, 0, 1)
    return Math.round((t * 0.94 + 0.03) * 255)
  })
  for (let i = 0; i < px.length; i += 4) {
    px[i] = px[i + 1] = px[i + 2] = curve[gray(i) | 0]
    px[i + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  ctx.globalCompositeOperation = 'destination-in'
  ctx.beginPath()
  poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.fill()
  return { canvas: c, toPhoto: { x: x0, y: y0, k: 1 / k } }
}

// ------------------------------------------------------------------ renderer

export class PosterRenderer {
  readonly canvas: HTMLCanvasElement
  private gl: WebGL2RenderingContext
  private programs = new Map<string, { p: WebGLProgram; u: Map<string, WebGLUniformLocation | null> }>()
  private targets = new Map<string, Target>()
  private textures = new Map<string, WebGLTexture>()
  private sprites = new Map<string, Sprite>()
  private scene?: Scene
  private comp?: Composition
  private washFit?: WashPlacement
  private params: RenderParams = { ...DEFAULT_PARAMS, ink: '#252525' }
  private frame = 0

  constructor(canvas: HTMLCanvasElement, private washes: WashAsset[]) {
    this.canvas = canvas
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true })
    if (!gl) throw new Error('This browser does not support WebGL 2, which the poster renderer needs.')
    this.gl = gl
    canvas.addEventListener('webglcontextlost', this.onLost)
    canvas.addEventListener('webglcontextrestored', this.onRestored)
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.canvas.removeEventListener('webglcontextlost', this.onLost)
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored)
    this.reset()
  }

  /** Size, cover and margins of the current poster; used by the QA script. */
  get info() {
    return this.comp && { width: this.comp.width, height: this.comp.height, box: this.comp.collageBox, title: this.comp.titleQuads, wash: this.washFit }
  }

  setScene(scene: Scene) {
    this.scene = scene
    if (this.gl.isContextLost()) return // onRestored draws it
    const cuts = lookup(scene.cutouts)
    const comp = compose(scene.layout, cuts, scene.ratio)
    this.comp = comp
    for (const [key, s] of this.sprites) if (!cuts.has(key.split('|')[0])) (freeCanvas(s.canvas), this.sprites.delete(key))

    const asset = this.washes[scene.layout.wash.asset % this.washes.length]
    this.washFit = fitWash(asset, scene.layout.wash, comp.collageBox, this.coarseMask(comp))
    this.upload('wash', asset.bitmap)
    this.buildLayers('preview', LAYER_SCALE, Math.min(1, LAYER_SCALE))
    this.draw()
  }

  /** Collage, title and overlay textures for one output: `size` × poster size, the title at `titleSize`. */
  private buildLayers(name: 'preview' | 'export', size: number, titleSize: number) {
    const scene = this.scene!
    const comp = this.comp!
    const photos = new Map(scene.photos.map((p) => [p.id, p]))

    // 2. Cutout assembly
    const S = size
    const { c, ctx } = canvas2d(comp.width * S, comp.height * S)
    ctx.imageSmoothingQuality = 'high'
    ctx.save()
    if (comp.cutLine) {
      ctx.beginPath()
      ctx.moveTo(-10, -10)
      ctx.lineTo(c.width + 10, -10)
      ctx.lineTo(c.width + 10, comp.cutLine.at(-1)![1] * S)
      ;[...comp.cutLine].reverse().forEach(([x, y]) => ctx.lineTo(x * S, y * S))
      ctx.lineTo(-10, comp.cutLine[0][1] * S)
      ctx.clip()
    }
    for (const { placement, cutout, matrix } of comp.pieces) {
      const sp = this.sprite(cutout, photos.get(cutout.photoId)!, placement)
      const m = matrix.map((v) => v * S) as Mat
      ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5])
      ctx.drawImage(sp.canvas, sp.toPhoto.x, sp.toPhoto.y, sp.canvas.width * sp.toPhoto.k, sp.canvas.height * sp.toPhoto.k)
      if (LITE) freeCanvas(sp.canvas)
    }
    ctx.restore()
    this.upload(`collage-${name}`, c)
    freeCanvas(c)

    // 5. Title
    this.drawTitle(comp, scene.layout, `title-${name}`, titleSize)

    const overlay = BRAND_OVERLAY
    if (overlay) {
      const o = canvas2d(comp.width * S, comp.height * S)
      o.ctx.scale(S, S)
      overlay(o.ctx, { width: comp.width, height: comp.height, ink: this.params.ink })
      this.upload(`overlay-${name}`, o.c)
      freeCanvas(o.c)
    }
  }

  setParams(params: RenderParams) {
    this.params = params
    if (this.comp) this.draw()
  }

  /** Coalesces slider events into one render per frame. */
  private draw() {
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(() => this.drawNow())
  }

  drawNow() {
    const { gl, comp } = this
    if (!comp || gl.isContextLost()) return
    const art = this.render(PREVIEW_SCALE, 'preview', 'preview')
    gl.bindTexture(gl.TEXTURE_2D, art.tex)
    gl.generateMipmap(gl.TEXTURE_2D)
    const width = Math.min(comp.width * PREVIEW_SCALE, PREVIEW_MAX, Math.max(320, Math.round((this.canvas.clientWidth || 540) * (devicePixelRatio || 1))))
    const height = Math.round((width * comp.height) / comp.width)
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
    }
    this.pass(PRESENT, null, width, height, { uTex: art.tex, uWhite: true, uFlip: true })
  }

  async export(kind: ExportKind): Promise<Blob> {
    const { gl, comp } = this
    if (!comp) throw new Error('Nothing to export yet')
    if (gl.isContextLost()) throw new Error(PAUSED)
    const { width: w, height: h } = comp
    const layers = PHONE ? 'export' : 'preview'
    if (PHONE) this.buildLayers('export', 1, 1)
    const art = this.render(EXPORT_SCALE, 'export', layers)
    const out = this.target('out', w, h)
    this.pass(PRESENT, out, w, h, { uTex: art.tex, uWhite: kind === 'background', uFlip: false })
    const px = new Uint8ClampedArray(w * h * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    this.release('export')
    this.release('out')
    if (PHONE) this.dropLayers('export')
    if (gl.isContextLost()) throw new Error(PAUSED)
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3]
      if (a > 0 && a < 255) for (let k = 0; k < 3; k++) px[i + k] = Math.min(255, Math.round((px[i + k] * 255) / a))
    }
    return encodePng(px, w, h, EXPORT_PPI)
  }

  // ---------------------------------------------------------------- passes

  private render(scale: number, name: string, layers: 'preview' | 'export'): Target {
    const { gl, params } = this
    const comp = this.comp!
    const { width: w, height: h } = comp
    const collage = this.textures.get(`collage-${layers}`)!
    const pitch = dotPitch(params.dotSize)
    const curve = toneCurve(params.contrast)
    const screen = (params.angle * Math.PI) / 180

    // Local contrast at two scales, computed at reduced size.
    const blur = (key: string, k: number, sigmaPx: number) => {
      const bw = Math.round(w * k)
      const bh = Math.round(h * k)
      const a = this.target(`${key}-x`, bw, bh)
      const b = this.target(key, bw, bh)
      this.pass(BLUR, a, bw, bh, { uTex: collage, uDir: [1 / bw, 0], uSigma: sigmaPx * k, uFromCollage: true })
      this.pass(BLUR, b, bw, bh, { uTex: a.tex, uDir: [0, 1 / bh], uSigma: sigmaPx * k, uFromCollage: false })
      return b.tex
    }
    const near = blur('near', 1 / 4, pitch * 1.5)
    const wide = blur('wide', 1 / 8, pitch * 5)
    const shared = { uCollage: collage, uNear: near, uWide: wide, uLocal: [curve.local, curve.localWide] }

    // Percentile stretch, so every set of photos lands in the same tonal range.
    const pw = Math.round(w / 6)
    const ph = Math.round(h / 6)
    const probe = this.target('probe', pw, ph)
    this.pass(PROBE, probe, pw, ph, shared)
    const px = new Uint8Array(pw * ph * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, probe.fbo)
    gl.readPixels(0, 0, pw, ph, gl.RGBA, gl.UNSIGNED_BYTE, px)
    const hist = new Uint32Array(256)
    let n = 0
    for (let i = 0; i < px.length; i += 4) if (px[i + 3]) (hist[px[i]]++, n++)
    const pct = (p: number) => {
      let s = 0
      for (let v = 0; v < 256; v++) if ((s += hist[v]) >= n * p) return v / 255
      return 1
    }

    const ink = [1, 3, 5].map((i) => parseInt(params.ink.slice(i, i + 2), 16) / 255)
    const art = this.target(name, Math.round(w * scale), Math.round(h * scale))
    this.pass(COMPOSITE, art, art.w, art.h, {
      ...shared,
      uWash: this.textures.get('wash')!,
      uTitle: this.targets.get(`title-${layers}`)!.tex,
      uOverlay: this.textures.get(`overlay-${layers}`) ?? collage,
      uHasOverlay: this.textures.has(`overlay-${layers}`),
      uSize: [w, h],
      uPitch: pitch,
      uTitlePitch: (4 * pitch) / dotPitch(DEFAULT_PARAMS.dotSize),
      uTitleDensity: curve.title,
      uScreen: [Math.cos(screen), Math.sin(screen)],
      uDiamond: params.dotShape === 'diamond',
      uLevels: [pct(0.015), pct(0.985)],
      uCurve: [curve.contrast, curve.floor, curve.ceil],
      uInk: ink,
      uWashRect: this.washFit!.rect,
      uWashParams: [this.washFit!.opacity, this.scene!.layout.wash.flip ? 1 : 0],
      uSeed: (this.scene!.layout.seed % 97) / 97,
    })
    return art
  }

  private drawTitle(comp: Composition, layout: Layout, name: string, size: number) {
    const { gl } = this
    const poster = [comp.width, comp.height]
    const [w, h] = poster.map((v) => Math.round(v * size))
    const raw = this.target('title-raw', w, h)
    gl.bindFramebuffer(gl.FRAMEBUFFER, raw.fbo)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendEquation(gl.MAX)
    layout.title.pieces.forEach((p, i) => {
      this.upload('text', textSprite(p.text).canvas)
      this.pass(TITLE, raw, w, h, { uText: this.textures.get('text')!, uToUnit: quadToUnit(comp.titleQuads[i]), uSize: poster })
    })
    gl.blendEquation(gl.FUNC_ADD)
    gl.disable(gl.BLEND)
    const a = (layout.title.blurAngle * Math.PI) / 180
    const len = clamp(layout.title.blurLen, 15, 25)
    const step = [(Math.cos(a) * len) / poster[0], (-Math.sin(a) * len) / poster[1]]
    const once = this.target('title-once', w, h)
    const twice = this.target(name, w, h)
    this.pass(SMEAR, once, w, h, { uTex: raw.tex, uStep: step, uMix: 1 })
    this.pass(SMEAR, twice, w, h, { uTex: once.tex, uStep: step.map((v) => v / 2), uMix: 0.3 })
    this.release('title-raw')
    this.release('title-once')
  }

  private coarseMask(comp: Composition) {
    const scale = 1 / 5
    const w = Math.round(comp.width * scale)
    const h = Math.round(comp.height * scale)
    const data = new Uint8Array(w * h)
    for (const { cutout, matrix } of comp.pieces)
      fillPoly(apply(matrix, cutout.poly).map(([x, y]): Pt => [x * scale, y * scale]), w, h, (y, a, b) => data.fill(1, y * w + a, y * w + b + 1))
    const floor = comp.cutLine ? Math.max(...comp.cutLine.map((p) => p[1])) : comp.height
    data.fill(0, Math.min(h, Math.ceil(floor * scale)) * w)
    return { data, w, h, scale }
  }

  private sprite(cut: Cutout, photo: Photo, p: Placement): Sprite {
    const key = `${cut.id}|${p.gamma ?? ''}|${p.contrast ?? ''}`
    const hit = this.sprites.get(key)
    if (hit) return hit
    const s = makeSprite(cut, photo, p.gamma, p.contrast)
    if (!LITE) this.sprites.set(key, s)
    return s
  }

  // ---------------------------------------------------------------- WebGL plumbing

  private upload(name: string, source: HTMLCanvasElement | ImageBitmap) {
    const { gl } = this
    let tex = this.textures.get(name)
    if (!tex) this.textures.set(name, (tex = gl.createTexture()!))
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
    const mip = name === 'wash' || name === 'text'
    if (mip) gl.generateMipmap(gl.TEXTURE_2D)
    this.sampling(mip)
  }

  private sampling(mip: boolean) {
    const { gl } = this
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  private target(name: string, w: number, h: number): Target {
    const { gl } = this
    const old = this.targets.get(name)
    if (old && old.w === w && old.h === h) return old
    this.release(name)
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    const mip = name === 'preview'
    gl.texStorage2D(gl.TEXTURE_2D, mip ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, gl.RGBA8, w, h)
    this.sampling(mip)
    const fbo = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    const t = { tex, fbo, w, h }
    this.targets.set(name, t)
    return t
  }

  private dropLayers(name: string) {
    this.release(`title-${name}`)
    for (const key of [`collage-${name}`, `overlay-${name}`]) {
      this.gl.deleteTexture(this.textures.get(key) ?? null)
      this.textures.delete(key)
    }
  }

  private release(name: string) {
    const t = this.targets.get(name)
    if (!t) return
    this.gl.deleteFramebuffer(t.fbo)
    this.gl.deleteTexture(t.tex)
    this.targets.delete(name)
  }

  private program(src: string) {
    const hit = this.programs.get(src)
    if (hit) return hit
    const { gl } = this
    const p = gl.createProgram()!
    for (const [type, code] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, src]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, code)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`Shader: ${gl.getShaderInfoLog(s)}`)
      gl.attachShader(p, s)
    }
    gl.linkProgram(p)
    const entry = { p, u: new Map<string, WebGLUniformLocation | null>() }
    this.programs.set(src, entry)
    return entry
  }

  private pass(src: string, to: Target | null, w: number, h: number, uniforms: Record<string, WebGLTexture | ArrayLike<number> | number | boolean>) {
    const { gl } = this
    if (gl.isContextLost()) return // can happen at any moment under memory pressure
    const { p, u } = this.program(src)
    gl.useProgram(p)
    let unit = 0
    for (const [name, v] of Object.entries(uniforms)) {
      if (!u.has(name)) u.set(name, gl.getUniformLocation(p, name))
      const loc = u.get(name)!
      if (!loc) continue
      if (v instanceof WebGLTexture) {
        gl.activeTexture(gl.TEXTURE0 + unit)
        gl.bindTexture(gl.TEXTURE_2D, v)
        gl.uniform1i(loc, unit++)
      } else if (typeof v === 'boolean') gl.uniform1i(loc, v ? 1 : 0)
      else if (typeof v === 'number') gl.uniform1f(loc, v)
      else {
        const list = v as ArrayLike<number>
        if (list.length === 2) gl.uniform2f(loc, list[0], list[1])
        else if (list.length === 3) gl.uniform3f(loc, list[0], list[1], list[2])
        else if (list.length === 4) gl.uniform4f(loc, list[0], list[1], list[2], list[3])
        else gl.uniformMatrix3fv(loc, false, v as Float32Array)
      }
    }
    gl.activeTexture(gl.TEXTURE0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.fbo ?? null)
    gl.viewport(0, 0, w, h)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  private reset() {
    for (const name of [...this.targets.keys()]) this.release(name)
    this.textures.forEach((t) => this.gl.deleteTexture(t))
    this.programs.forEach(({ p }) => this.gl.deleteProgram(p))
    this.textures.clear()
    this.programs.clear()
    for (const s of this.sprites.values()) freeCanvas(s.canvas)
    this.sprites.clear()
  }
  private onLost = (e: Event) => e.preventDefault()
  private onRestored = () => {
    // The old handles died with the old context; deleting them would only raise errors.
    this.targets.clear()
    this.textures.clear()
    this.programs.clear()
    if (this.scene) this.setScene(this.scene)
  }
}
