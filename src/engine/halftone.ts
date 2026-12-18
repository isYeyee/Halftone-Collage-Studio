/**
 * Halftone parameters and GLSL.
 * Classic single-screen print halftone: dots on a rotatable grid (45° by default) whose size
 * follows luminance, touching in the shadows and shrinking to specks in the highlights.
 * The round dot is the rank-linear spot function from halftone.py in halftone-collage-skill;
 * the diamond is its square counterpart, which stands on its point at 45°.
 */
import { clamp, lerp } from './geometry'
import type { RenderParams } from './types'

/** 100 % dot scale = 6 px screen pitch at 1080 px poster width. */
export const REFERENCE_PITCH = 6
export const DOT_SCALE: [number, number] = [1.8, 3.0]
export const MAX_ANGLE = 90
export const DEFAULT_PARAMS: Omit<RenderParams, 'ink'> = { dotSize: 0.6, contrast: 0.4, dotShape: 'circle', angle: 45 }

/** UI 0–100 % → 180–300 % dot scale, in output px. */
export const dotPitch = (slider: number) => REFERENCE_PITCH * lerp(DOT_SCALE[0], DOT_SCALE[1], clamp(slider, 0, 1))

/** Tone of the whole poster at 0 %, at the default and at 100 % contrast. */
const TONES = {
  contrast: [0.58, 0.76, 1.54],
  /** Lightness of the darkest collage tone: keeps shadows as open dots, never solid ink. */
  floor: [0.4, 0.31, 0.19],
  ceil: [0.93, 0.955, 0.99],
  local: [1.0, 1.4, 1.88],
  localWide: [0.65, 1.0, 1.32],
  /** Ink coverage of the location name: always a little above the collage's darkest tone. */
  title: [0.64, 0.74, 0.98],
}

/** UI contrast → tone curve, applied to the collage and the location name together. */
export function toneCurve(slider: number) {
  const c = clamp(slider, 0, 1)
  const mid = DEFAULT_PARAMS.contrast
  const at = ([lo, def, hi]: number[]) => (c < mid ? lerp(lo, def, c / mid) : lerp(def, hi, (c - mid) / (1 - mid)))
  return { contrast: at(TONES.contrast), floor: at(TONES.floor), ceil: at(TONES.ceil), local: at(TONES.local), localWide: at(TONES.localWide), title: at(TONES.title) }
}

export const VERT = /* glsl */ `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  uv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`

const HEAD = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 frag;
`

/** Collage texture: r = gray, a = cutout mask. Outside the mask counts as white paper. */
export const BLUR = HEAD + /* glsl */ `
uniform sampler2D uTex;
uniform vec2 uDir;      // uv step per tap
uniform float uSigma;   // in taps
uniform bool uFromCollage;
float at(vec2 p) {
  vec4 s = texture(uTex, p);
  return uFromCollage ? mix(1.0, s.r, s.a) : s.r;
}
void main() {
  float sum = at(uv), total = 1.0;
  int n = int(ceil(uSigma * 2.6));
  for (int i = 1; i <= n && i < 64; i++) {
    float w = exp(-0.5 * float(i * i) / (uSigma * uSigma));
    sum += w * (at(uv + uDir * float(i)) + at(uv - uDir * float(i)));
    total += 2.0 * w;
  }
  frag = vec4(sum / total, 0.0, 0.0, 1.0);
}`

const BOOST = /* glsl */ `
uniform sampler2D uCollage, uNear, uWide;
uniform vec2 uLocal;    // local contrast at ~1.5 and ~5 dot cells
float boosted(vec2 p, float g) {
  float t = g + uLocal.x * (g - texture(uNear, p).r);
  return clamp(t + uLocal.y * (t - texture(uWide, p).r), 0.0, 1.0);
}`

/** Small probe read back by the CPU to find the tone percentiles. */
export const PROBE = HEAD + BOOST + /* glsl */ `
void main() {
  vec4 s = texture(uCollage, uv);
  frag = vec4(boosted(uv, s.r), 0.0, 0.0, s.a > 0.5 ? 1.0 : 0.0);
}`

/** One word of the title, warped into its quad. */
export const TITLE = HEAD + /* glsl */ `
uniform sampler2D uText;
uniform mat3 uToUnit;
uniform vec2 uSize;
void main() {
  vec3 q = uToUnit * vec3(uv * uSize, 1.0);
  vec2 t = q.xy / q.z;
  vec2 d = fwidth(t);
  vec2 in2 = smoothstep(vec2(0.0), d, t) * smoothstep(vec2(0.0), d, 1.0 - t);
  frag = vec4(textureGrad(uText, t, dFdx(t), dFdy(t)).a * in2.x * in2.y, 0.0, 0.0, 1.0);
}`

/** Uniform motion smear along uStep (uv offset over the full distance). */
export const SMEAR = HEAD + /* glsl */ `
uniform sampler2D uTex;
uniform vec2 uStep;
uniform float uMix;     // < 1 blends the unsmeared input back in
void main() {
  float sum = 0.0;
  const int N = 25;
  for (int i = 0; i < N; i++) sum += texture(uTex, uv + uStep * (float(i) / float(N - 1) - 0.5)).r;
  frag = vec4(mix(texture(uTex, uv).r, sum / float(N), uMix), 0.0, 0.0, 1.0);
}`

/** Layers 2–5: halftone ink, torn-paper wash, title, optional overlay. Premultiplied output. */
export const COMPOSITE = HEAD + BOOST + /* glsl */ `
uniform sampler2D uWash, uTitle, uOverlay;
uniform vec2 uSize;        // poster px
uniform float uPitch, uTitlePitch, uTitleDensity;
uniform vec2 uLevels;      // percentile stretch
uniform vec3 uCurve;       // contrast, floor, ceil
uniform vec3 uInk;
uniform vec4 uWashRect;    // x, y, w, h in poster px
uniform vec2 uWashParams;  // opacity, flip
uniform vec2 uScreen;      // cos, sin of the screen angle
uniform float uSeed;
uniform bool uHasOverlay, uDiamond;
const float PI = 3.14159265;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973) + uSeed);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

/** Ink coverage at which a point of the cell turns black: discs until they touch, then shrinking holes; or squares. */
float spot(vec2 f) {
  if (uDiamond) {
    float d = max(abs(f.x), abs(f.y));
    return d * d;
  }
  float r2 = dot(f, f), r = sqrt(r2);
  if (r <= 1.0) return PI * r2 / 4.0;
  return sqrt(r2 - 1.0) + r2 * (PI / 4.0 - acos(1.0 / r));
}

float tone(vec2 p) {
  vec4 s = texture(uCollage, p);
  float t = (boosted(p, s.r) - uLevels.x) / max(0.001, uLevels.y - uLevels.x);
  t = clamp((clamp(t, 0.0, 1.0) - 0.5) * uCurve.x + 0.5, 0.0, 1.0);
  return mix(uCurve.y, uCurve.z, t);
}

/** Average over a small disc, ignoring samples outside the cutouts. */
float softTone(vec2 px, float r) {
  float sum = 0.0, total = 0.0;
  for (int i = 0; i < 9; i++) {
    float a = float(i) * 0.7853982;
    vec2 p = (px + (i == 8 ? vec2(0.0) : vec2(cos(a), sin(a)) * r)) / uSize;
    float w = texture(uCollage, p).a * (i == 8 ? 2.0 : 1.0) + 1e-4;
    sum += w * tone(p);
    total += w;
  }
  return sum / total;
}

void main() {
  mat2 ROT = mat2(uScreen.x, -uScreen.y, uScreen.y, uScreen.x);
  vec2 px = uv * uSize;
  float mask = step(0.5, texture(uCollage, uv).a);  // hard scissor edge

  // 3. Halftone. Blending in the tone at the dot center keeps dots round while edges stay readable.
  vec2 cell = ROT * px / uPitch;
  vec2 f = fract(cell) * 2.0 - 1.0;
  vec2 center = (transpose(ROT) * ((floor(cell) + 0.5) * uPitch));
  float t = softTone(px, uPitch * 0.17);
  float tc = softTone(center, uPitch * 0.3);
  float inside = texture(uCollage, center / uSize).a;
  t = mix(t, tc, 0.45 * inside);
  float grain = (hash(floor(px * 2.0)) + hash(floor(px * 2.0) + 71.7) - 1.0) * 0.13;
  float ink = clamp(((1.0 - t) * 0.97 + grain - spot(f)) / 0.07 + 0.5, 0.0, 1.0) * mask;

  // 4. Torn-paper wash, clipped to the collage so the transparent export has no white box.
  vec2 w = (px - uWashRect.xy) / uWashRect.zw;
  float wash = 0.0, paper = 1.0;
  if (w.x > 0.0 && w.y > 0.0 && w.x < 1.0 && w.y < 1.0) {
    vec4 s = texture(uWash, vec2(uWashParams.y > 0.5 ? 1.0 - w.x : w.x, w.y));
    wash = s.a * uWashParams.x * mask;
    paper = s.r;
  }

  // 5. Title: smeared letters, then a fine screen of the same dots, broken up by grit.
  float m = texture(uTitle, uv).r;
  vec2 g = fract(ROT * px / uTitlePitch) * 2.0 - 1.0;
  float threshold = 0.55 * spot(g) + 0.45 * hash(floor(px * 2.0) + 13.1);
  float title = clamp((m * uTitleDensity - threshold) / 0.1 + 0.5, 0.0, 1.0) * clamp(m * 4.0, 0.0, 1.0);

  vec4 c = vec4(uInk * ink, ink);
  c = vec4(vec3(paper) * wash, wash) + c * (1.0 - wash);
  c = vec4(uInk * title, title) + c * (1.0 - title);
  if (uHasOverlay) {
    vec4 o = texture(uOverlay, uv);
    c = vec4(o.rgb * o.a, o.a) + c * (1.0 - o.a);
  }
  frag = c;
}`

/** Final pass: optional white base, optional vertical flip for the screen. */
export const PRESENT = HEAD + /* glsl */ `
uniform sampler2D uTex;
uniform bool uWhite, uFlip;
void main() {
  vec4 c = texture(uTex, uFlip ? vec2(uv.x, 1.0 - uv.y) : uv);
  frag = uWhite ? vec4(c.rgb + (1.0 - c.a), 1.0) : c;
}`
