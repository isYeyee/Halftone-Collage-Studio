import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AdjustPanel } from './components/AdjustPanel'
import { DownloadButtons } from './components/DownloadButtons'
import { Stage } from './components/Stage'
import { TopBar } from './components/TopBar'
import { CRASHES } from './device'
import { extractCutouts, OfflineError } from './engine/cutout'
import { DEFAULT_PARAMS } from './engine/halftone'
import { generate } from './engine/layout'
import type { ExportKind, PosterRenderer } from './engine/renderer'
import type { Cutout, Layout, Photo, Ratio, RenderParams } from './engine/types'
import { TITLE_FONT } from './engine/typography'
import { loadWash, WASH_FILES, type WashAsset } from './engine/wash'
import { asset, loadSample, type UploadedPhoto } from './photos'
import { INKS } from './presets/colors'
import { SAMPLE_LAYOUT, SAMPLE_LOCATION } from './presets/sample'

interface Poster {
  photos: Photo[]
  cutouts: Cutout[]
  location: string
  layout: Layout
}

const newSeed = () => Math.floor(Math.random() * 2 ** 31)
const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'poster'
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function App() {
  const [washes, setWashes] = useState<WashAsset[]>()
  const [poster, setPoster] = useState<Poster>()
  const [ratio, setRatio] = useState<Ratio>('9:16')
  const [params, setParams] = useState<RenderParams>({ ...DEFAULT_PARAMS, ink: INKS[0].hex })
  const [progress, setProgress] = useState<number | null>(null)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState(CRASHES ? 'The browser ran out of memory and reloaded the page. Add your photos again; this time it will use less.' : '')
  const renderer = useRef<PosterRenderer>(null)

  useEffect(() => {
    let live = true
    Promise.all([loadSample(), Promise.all(WASH_FILES.map((f) => loadWash(asset(f)))), document.fonts.load(`900 40px ${TITLE_FONT}`)])
      .then(([sample, w]) => {
        if (!live) return
        setWashes(w)
        setPoster({ ...sample, location: SAMPLE_LOCATION, layout: SAMPLE_LAYOUT })
      })
      .catch((e) => live && setError(message(e)))
    return () => void (live = false)
  }, [])

  // Once the renderer has the new poster, free the photos only the old one used.
  const inUse = useRef<Photo[]>([])
  useEffect(() => {
    if (!poster) return
    for (const p of inUse.current) if (!poster.photos.includes(p)) p.bitmap.close()
    inUse.current = poster.photos
  }, [poster])
  const discard = useCallback((p: Photo) => {
    if (!inUse.current.includes(p)) p.bitmap.close()
  }, [])

  const scene = useMemo(() => poster && { layout: poster.layout, ratio, cutouts: poster.cutouts, photos: poster.photos }, [poster, ratio])

  const create = useCallback(
    async (photos: UploadedPhoto[], location: string) => {
      setError('')
      setProgress(0)
      try {
        const { cutouts, failed } = await extractCutouts(photos, setProgress)
        const layout = generate({ photoOrder: photos.map((p) => p.id), cutouts, location, ratio, seed: newSeed() })
        setPoster({ photos: [...photos], cutouts, location, layout })
        if (failed) setError(`${failed === 1 ? 'One photo' : `${failed} photos`} could not be cut out, so the whole picture was used.`)
        await new Promise((r) => setTimeout(r, 700)) // let the logo finish filling
        return true
      } catch (e) {
        console.error(e)
        setError(e instanceof OfflineError ? 'Could not download the cutout model. Check your connection and tap Confirm again.' : `Could not make the poster. ${message(e)}`)
        return false
      } finally {
        setProgress(null)
      }
    },
    [ratio],
  )

  const shuffle = () =>
    poster && setPoster({ ...poster, layout: generate({ photoOrder: poster.photos.map((p) => p.id), cutouts: poster.cutouts, location: poster.location, ratio, seed: newSeed() }) })

  const download = async (kind: ExportKind) => {
    if (!renderer.current || !poster) return
    setExporting(true)
    setError('')
    try {
      const url = URL.createObjectURL(await renderer.current.export(kind))
      const a = document.createElement('a')
      a.href = url
      a.download = `${slug(poster.location)}-${ratio.replace(':', 'x')}-${kind === 'background' ? 'white-bg' : 'transparent'}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 30_000) // iOS asks before it saves
    } catch (e) {
      setError(`Could not export the poster. ${message(e)}`)
    } finally {
      setExporting(false)
    }
  }

  const busy = progress !== null || !poster
  return (
    <>
      <div className="page-bg" />
      <div className="page mx-auto flex min-h-dvh flex-col gap-10 pt-4 pb-24 md:gap-16 md:py-12 short:gap-6 short:py-6">
        <TopBar />
        <main className="shell hairline relative grid gap-4 rounded-2xl p-4 md:grid-cols-[618fr_470fr] md:gap-8 md:p-8 short:p-6">
          <Stage
            rendererRef={renderer}
            washes={washes}
            scene={scene}
            params={params}
            progress={progress}
            location={poster?.location ?? ''}
            onCreate={create}
            onDiscard={discard}
            onError={setError}
          />
          <AdjustPanel ratio={ratio} onRatio={setRatio} params={params} onParams={setParams} onShuffle={shuffle} disabled={busy} />
        </main>
        <DownloadButtons disabled={busy || exporting} onDownload={download} />
      </div>
      {error && (
        <div role="alert" className="shell hairline fixed bottom-24 left-1/2 z-40 flex w-max max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-4 rounded-lg px-4 py-3 md:bottom-8">
          <span>{error}</span>
          <button onClick={() => setError('')} aria-label="Dismiss message" className="px-1 font-medium">
            ×
          </button>
        </div>
      )}
    </>
  )
}
