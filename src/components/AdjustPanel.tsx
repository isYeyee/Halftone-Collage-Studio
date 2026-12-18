import type { ReactNode } from 'react'
import { MAX_ANGLE } from '../engine/halftone'
import type { DotShape, Ratio, RenderParams } from '../engine/types'
import { INKS } from '../presets/colors'
import { HalftoneSlider } from './HalftoneSlider'
import { Segmented } from './Segmented'

const RATIOS = (['1:1', '2:3', '9:16'] as const).map((r) => ({ value: r, label: r }))
const SHAPES: { value: DotShape; label: string }[] = [
  { value: 'circle', label: 'Circle' },
  { value: 'diamond', label: 'Diamond' },
]

/** Desktop shows titled cards; phones show the bare controls, as in design/phone-main. */
function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="md:hairline md:bg-card md:rounded-lg md:p-4 short:p-3">
      <h2 className="mb-2 hidden leading-5 font-medium md:block">{title}</h2>
      {children}
    </section>
  )
}

interface Props {
  ratio: Ratio
  onRatio: (r: Ratio) => void
  params: RenderParams
  onParams: (p: RenderParams) => void
  onShuffle: () => void
  disabled: boolean
}

export function AdjustPanel({ ratio, onRatio, params, onParams, onShuffle, disabled }: Props) {
  const set = (p: Partial<RenderParams>) => onParams({ ...params, ...p })
  const slider = 'md:flex-1'
  return (
    <div className="flex min-w-0 flex-col gap-4 short:gap-3">
      <Card title="Ratio">
        <Segmented label="Ratio" options={RATIOS} value={ratio} onChange={onRatio} />
      </Card>
      <Card title="Dot Shape">
        <Segmented label="Dot Shape" options={SHAPES} value={params.dotShape} onChange={(dotShape) => set({ dotShape })} />
      </Card>
      <HalftoneSlider label="Dot Size" mode="size" shape={params.dotShape} value={params.dotSize} onChange={(dotSize) => set({ dotSize })} className={slider} />
      <HalftoneSlider
        label="Angle"
        mode="angle"
        shape={params.dotShape}
        max={MAX_ANGLE}
        unit="°"
        value={params.angle / MAX_ANGLE}
        onChange={(v) => set({ angle: Math.round(v * MAX_ANGLE) })}
        className={slider}
      />
      <HalftoneSlider label="Contrast" mode="tone" shape={params.dotShape} value={params.contrast} onChange={(contrast) => set({ contrast })} className={slider} />
      <Card title="Color">
        <div role="radiogroup" aria-label="Ink color" className="grid grid-cols-5 gap-4">
          {INKS.map(({ name, hex }) => (
            <button
              key={hex}
              role="radio"
              aria-checked={params.ink === hex}
              aria-label={name}
              title={name}
              onClick={() => set({ ink: hex })}
              className={`h-10 rounded-lg border transition-[border-color,scale] duration-200 active:scale-95 ${params.ink === hex ? 'border-white' : 'border-white/15 hover:border-white/50'}`}
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>
      </Card>
      <button
        onClick={onShuffle}
        disabled={disabled}
        className="h-11 shrink-0 rounded-lg bg-white font-medium text-black transition-[opacity,scale] hover:opacity-90 active:scale-[0.99] disabled:opacity-60 max-md:order-first md:h-[50px] short:h-11"
      >
        Shuffle Layout
      </button>
    </div>
  )
}
