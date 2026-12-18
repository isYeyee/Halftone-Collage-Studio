interface Props<T extends string> {
  label: string
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
}

/** Pill selector with a sliding highlight. */
export function Segmented<T extends string>({ label, options, value, onChange }: Props<T>) {
  const n = options.length
  const index = options.findIndex((o) => o.value === value)
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="hairline bg-well relative grid h-[47px] rounded-lg p-2 md:h-12 short:h-10 short:p-1.5"
      style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}
    >
      <div
        aria-hidden
        className="hairline bg-card absolute! inset-y-2 left-2 rounded-md transition-transform duration-300 ease-out short:inset-y-1.5"
        style={{ width: `calc((100% - 16px) / ${n})`, transform: `translateX(${index * 100}%)` }}
      />
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)} className="relative rounded-md">
          {o.label}
        </button>
      ))}
    </div>
  )
}
