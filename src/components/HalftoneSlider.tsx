import { useEffect, useId, useRef } from 'react'
import type { DotShape } from '../engine/types'

interface Props {
  label: string
  /** `size`: dots grow with the value. `angle`: the screen turns. `tone`: dots get denser and brighter. */
  mode: 'size' | 'angle' | 'tone'
  shape: DotShape
  /** 0–1, shown as 0–`max` with `unit`. */
  value: number
  max?: number
  unit?: string
  onChange: (v: number) => void
  className?: string
}

/** Fills the track up to the value with a small halftone screen of the current dot shape. */
function paint(canvas: HTMLCanvasElement, v: number, mode: Props['mode'], shape: DotShape) {
  const dpr = devicePixelRatio || 1
  const { clientWidth: w, clientHeight: h } = canvas
  if (!w) return
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  const edge = v * w
  const pitch = mode === 'size' ? 5 + 4.3 * v : 6.8
  const full = pitch * (mode === 'size' ? 0.56 : mode === 'angle' ? 0.46 : 0.32 + 0.35 * v) * (shape === 'diamond' ? 0.72 : 1)
  const a = mode === 'angle' ? (v * Math.PI) / 2 : Math.PI / 4
  const [cos, sin] = [Math.cos(a), Math.sin(a)]
  ctx.fillStyle = `rgb(255 255 255 / ${mode === 'tone' ? 0.12 + 0.2 * v : 0.26})`
  ctx.beginPath()
  // Walk the rotated grid around the track's center line.
  const n = Math.ceil(Math.hypot(w, h) / pitch) + 1
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++) {
      const x = (i * cos - j * sin) * pitch
      const y = h / 2 + (i * sin + j * cos) * pitch
      if (x < -pitch || x >= edge || y < -pitch || y > h + pitch) continue
      const r = full * Math.sqrt(Math.min(1, (edge - x) / 56)) // dots shrink to specks at the leading edge
      if (r < 0.3) continue
      if (shape === 'circle') {
        ctx.moveTo(x + r, y)
        ctx.arc(x, y, r, 0, 7)
      } else {
        const [p, q] = [r * (cos - sin), r * (cos + sin)] // square aligned with the grid
        ctx.moveTo(x + p, y + q)
        ctx.lineTo(x - q, y + p)
        ctx.lineTo(x - p, y - q)
        ctx.lineTo(x + q, y - p)
        ctx.closePath()
      }
    }
  ctx.fill()
}

export function HalftoneSlider({ label, mode, shape, value, max = 100, unit = '%', onChange, className = '' }: Props) {
  const id = useId()
  const canvas = useRef<HTMLCanvasElement>(null)
  const handle = useRef<HTMLDivElement>(null)
  const shown = useRef(0)

  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    let frame = 0
    const show = () => {
      paint(canvas.current!, shown.current, mode, shape)
      handle.current!.style.left = `${shown.current * 100}%`
    }
    const tick = () => {
      const d = value - shown.current
      shown.current = still || Math.abs(d) < 0.002 ? value : shown.current + d * 0.3
      show()
      if (shown.current !== value) frame = requestAnimationFrame(tick)
    }
    tick()
    const resize = new ResizeObserver(show)
    resize.observe(canvas.current!)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
    }
  }, [value, mode, shape])

  return (
    <div className={`hairline bg-well group h-[47px] shrink-0 overflow-hidden rounded-lg has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-white md:h-auto md:min-h-[49px] short:min-h-[38px] ${className}`}>
      <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full" />
      <div ref={handle} aria-hidden className="absolute inset-y-2 w-0.5 -translate-x-1/2 rounded-full bg-white/45 transition-colors group-hover:bg-white group-active:bg-white" />
      <div className="pointer-events-none absolute inset-0 flex items-center justify-between px-4">
        <label htmlFor={id} className="[text-shadow:0_0_6px_rgb(27_27_27/0.9)]">
          {label}
        </label>
        <output htmlFor={id} className={`-mr-2 rounded px-2 py-1 text-xs tabular-nums transition-colors ${value > 0.8 ? 'bg-[#1b1b1b]/85 text-white/90' : 'text-white/60'}`}>
          {Math.round(value * max)}
          {unit}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={max}
        value={Math.round(value * max)}
        aria-valuetext={`${Math.round(value * max)}${unit}`}
        onChange={(e) => onChange(Number(e.target.value) / max)}
        className="absolute inset-0 size-full touch-pan-y appearance-none opacity-0"
      />
    </div>
  )
}
