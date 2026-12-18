import type { ExportKind } from '../engine/renderer'

const KINDS: { kind: ExportKind; label: string }[] = [
  { kind: 'background', label: 'With Background' },
  { kind: 'transparent', label: 'Transparent' },
]

/** The last row of the page, below the workspace card; pinned to the bottom edge on phones. */
export function DownloadButtons({ disabled, onDownload }: { disabled: boolean; onDownload: (k: ExportKind) => void }) {
  return (
    <section
      aria-label="Download"
      className="grid grid-cols-2 gap-4 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:bg-linear-to-t max-md:from-[#1b1b1b] max-md:to-[#1b1b1b]/85 max-md:px-4 max-md:pb-[max(16px,env(safe-area-inset-bottom))] md:gap-12"
    >
      {/* Fades the controls out above the buttons; they can still be touched through it. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-full h-6 bg-linear-to-t from-[#1b1b1b]/85 to-transparent md:hidden" />
      {KINDS.map(({ kind, label }) => (
        <button
          key={kind}
          disabled={disabled}
          onClick={() => onDownload(kind)}
          aria-label={`Download PNG: ${label}`}
          className="btn-glass hairline h-11 rounded-lg px-2 whitespace-nowrap backdrop-blur-md md:h-[50px] short:h-11"
        >
          <span className="md:hidden">{label}</span>
          <span className="hidden md:inline">Download PNG ({label})</span>
        </button>
      ))}
    </section>
  )
}
