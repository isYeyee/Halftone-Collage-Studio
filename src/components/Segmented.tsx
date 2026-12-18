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
      className="hairline bg-well relative grid gap-2 rounded-lg p-2"
      style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}
    >
      <div
        aria-hidden
        className="hairline bg-card absolute! inset-y-2 left-2 rounded-md transition-transform duration-300 ease-out"
        style={{ width: `calc((100% - 16px - ${(n - 1) * 8}px) / ${n})`, transform: `translateX(calc(${index} * (100% + 8px)))` }}
      />
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)} className="relative rounded-md py-2 leading-[15px] md:leading-5">
          {o.label}
        </button>
      ))}
    </div>
  )
}
