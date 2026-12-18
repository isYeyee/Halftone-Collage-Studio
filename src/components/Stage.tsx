import { useCallback, useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { PosterRenderer, type Scene } from '../engine/renderer'
import { CANVAS } from '../engine/layout'
import type { RenderParams } from '../engine/types'
import type { WashAsset } from '../engine/wash'
import type { UploadedPhoto } from '../photos'
import { LiquidLogo } from './LiquidLogo'
import { UploadOverlay } from './UploadOverlay'

interface Props {
  rendererRef: RefObject<PosterRenderer | null>
  washes?: WashAsset[]
  scene?: Scene
  params: RenderParams
  progress: number | null
  location: string
  onCreate: (photos: UploadedPhoto[], location: string) => Promise<boolean>
  /** A photo left the upload grid. */
  onDiscard: (p: UploadedPhoto) => void
  onError: (m: string) => void
}

/** The fixed 1:1 preview square, the upload overlay and the loading animation. */
export function Stage({ rendererRef, washes, scene, params, progress, location, onCreate, onDiscard, onError }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const held = useRef(false)
  const [open, setOpen] = useState(false)
  const [photos, setPhotos] = useState<UploadedPhoto[]>([])
  const [draftName, setDraftName] = useState('')
  const loading = progress !== null
  const hold = useCallback((h: boolean) => void (held.current = h), [])

  useEffect(() => {
    if (!washes) return
    try {
      rendererRef.current = new PosterRenderer(canvas.current!, washes)
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e))
    }
    return () => {
      rendererRef.current?.dispose()
      rendererRef.current = null
    }
  }, [washes, rendererRef, onError])

  useEffect(() => {
    if (scene) rendererRef.current?.setScene(scene)
  }, [scene, washes, rendererRef])
  useEffect(() => rendererRef.current?.setParams(params), [params, washes, rendererRef])
  useEffect(() => {
    // Redraw at the new pixel size once a window resize or ratio change settles.
    let t = 0
    const o = new ResizeObserver(() => {
      clearTimeout(t)
      t = window.setTimeout(() => rendererRef.current?.drawNow(), 120)
    })
    o.observe(canvas.current!)
    return () => o.disconnect()
  }, [rendererRef])

  const size = CANVAS[scene?.ratio ?? '9:16']
  const fit = { width: `min(100cqw, 100cqh * ${size.w / size.h})`, height: `min(100cqh, 100cqw * ${size.h / size.w})` }
  const leave = (e: PointerEvent) => {
    const typing = document.activeElement instanceof HTMLInputElement && root.current?.contains(document.activeElement)
    if (e.pointerType === 'mouse' && !held.current && !typing) setOpen(false)
  }

  return (
    // On phones the overlay covers the whole workspace card, so positioning starts at <main>.
    <div ref={root} className="min-w-0 md:relative" onPointerEnter={(e) => e.pointerType === 'mouse' && !loading && setOpen(true)} onPointerLeave={leave} onDragEnter={(e) => e.dataTransfer.types.includes('Files') && !loading && setOpen(true)}>
      {/* Square at least; stretches with the grid row so it always ends level with the Adjust panel. */}
      <div aria-hidden className="hidden aspect-square md:block" />
      <div
        className="bg-well @container-size relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg md:absolute md:inset-0 md:aspect-auto md:rounded-2xl"
        onClick={() => !loading && setOpen(true)}
      >
        <div
          className="relative overflow-hidden bg-white transition-[width,height] duration-500 ease-[cubic-bezier(0.3,0.7,0.2,1)]"
          style={fit}
        >
          <canvas
            ref={canvas}
            role="img"
            aria-label={`Halftone collage poster: ${location}`}
            className={`absolute top-1/2 left-1/2 max-w-none -translate-1/2 transition-opacity duration-500 ${scene ? 'opacity-100' : 'opacity-0'}`}
            style={fit}
          />
        </div>
      </div>

      <button onClick={() => setOpen(true)} className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-10 focus:rounded-lg focus:bg-black focus:px-3 focus:py-2">
        Upload photos
      </button>

      <div
        inert={!open || loading}
        onClick={(e) => e.target === e.currentTarget && (e.nativeEvent as globalThis.PointerEvent).pointerType !== 'mouse' && setOpen(false)}
        className={`absolute -inset-px z-20 flex justify-center rounded-2xl bg-[#1b1b1b]/90 p-[30px] backdrop-blur-md transition-opacity duration-300 max-md:items-start max-md:pt-24 md:items-center md:p-6 ${open && !loading ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
      >
        <UploadOverlay
          photos={photos}
          setPhotos={setPhotos}
          location={draftName}
          setLocation={setDraftName}
          onHold={hold}
          onDiscard={onDiscard}
          onError={onError}
          onClose={() => setOpen(false)}
          onConfirm={async () => {
            ;(document.activeElement as HTMLElement | null)?.blur()
            setOpen(false)
            if (!(await onCreate(photos, draftName.trim()))) setOpen(true)
          }}
        />
      </div>

      {loading && (
        <div className="absolute inset-x-4 top-4 z-20 grid aspect-square place-items-center rounded-lg bg-[#777]/55 backdrop-blur-xl md:inset-0 md:rounded-2xl">
          <LiquidLogo progress={progress} />
        </div>
      )}
    </div>
  )
}
