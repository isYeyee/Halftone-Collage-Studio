import { closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core'
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { forgetCutouts } from '../engine/cutout'
import { readUpload, type UploadedPhoto } from '../photos'

const SLOTS = 8
export const MIN_PHOTOS = 4
export const MAX_PHOTOS = 7

function Thumb({ photo, index, onRemove }: { photo: UploadedPhoto; index: number; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: photo.id })
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={`relative aspect-square ${isDragging ? 'z-10' : ''}`}>
      <div
        {...attributes}
        {...listeners}
        role="button"
        aria-label={`Photo ${index + 1}${index === 0 ? ', hero' : ''}: ${photo.name}. Drag to reorder.`}
        className={`size-full cursor-grab touch-manipulation overflow-hidden rounded-lg border border-white/40 bg-cover bg-center select-none [-webkit-touch-callout:none] active:cursor-grabbing ${isDragging ? 'shadow-2xl ring-2 ring-white' : ''}`}
        style={{ backgroundImage: `url(${photo.thumb})` }}
      >
        {index === 0 && <span className="absolute bottom-1 left-1 rounded bg-black/65 px-1.5 py-0.5 text-[11px]">Hero</span>}
      </div>
      <button
        type="button" // without it, removing a photo would submit the form
        onClick={onRemove}
        aria-label={`Remove photo ${index + 1}`}
        className="absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-black/70 leading-none transition-colors before:absolute before:-inset-1.5 hover:bg-black"
      >
        ×
      </button>
    </li>
  )
}

interface Props {
  photos: UploadedPhoto[]
  setPhotos: Dispatch<SetStateAction<UploadedPhoto[]>>
  location: string
  setLocation: (s: string) => void
  onConfirm: () => void
  onClose: () => void
  /** Keeps the overlay open while a drag or the file picker is active. */
  onHold: (held: boolean) => void
  onDiscard: (p: UploadedPhoto) => void
  onError: (m: string) => void
}

const MAX_LOCATION = 40

export function UploadOverlay({ photos, setPhotos, location, setLocation, onConfirm, onClose, onHold, onDiscard, onError }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState('')
  const [hint, setHint] = useState('')
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 160, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  useEffect(() => {
    // React has no onCancel for file inputs: the picker was dismissed without a choice.
    const el = input.current!
    const cancel = () => onHold(false)
    el.addEventListener('cancel', cancel)
    return () => el.removeEventListener('cancel', cancel)
  }, [onHold])

  const add = async (files: File[]) => {
    onHold(false)
    if (reading) return
    const images = files.filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name))
    const take = images.slice(0, MAX_PHOTOS - photos.length)
    if (!take.length) return
    // One at a time: a single 48 MP photo takes about 190 MB while it is being decoded.
    const bad: string[] = []
    for (const [i, file] of take.entries()) {
      setReading(`Reading photo ${i + 1} of ${take.length}…`)
      try {
        const photo = await readUpload(file)
        setPhotos((p) => [...p, photo])
      } catch (e) {
        console.warn(file.name, e)
        bad.push(file.name)
      }
      await new Promise((r) => setTimeout(r)) // show the thumbnail, free the original
    }
    setReading('')
    if (bad.length) onError(`Could not read ${bad.join(', ')}. ${bad.some((n) => /\.hei[cf]$/i.test(n)) ? 'This browser cannot open HEIC photos; save them as JPG first.' : 'Try JPG, PNG or WebP.'}`)
    setHint(images.length > take.length ? `Only ${MAX_PHOTOS} photos fit, so the rest were skipped` : '')
  }

  const pick = () => {
    if (reading) return
    onHold(true)
    input.current!.click()
  }
  const confirm = () => {
    if (reading) return
    if (photos.length < MIN_PHOTOS) return setHint(`Add ${MIN_PHOTOS - photos.length} more photo${MIN_PHOTOS - photos.length > 1 ? 's' : ''} to continue`)
    if (!location.trim()) return setHint('Enter a location name to continue')
    setHint('')
    onConfirm()
  }

  const counted = photos.length ? `${photos.length} of ${MIN_PHOTOS}–${MAX_PHOTOS} photos. Drag to reorder; the first is the hero.` : `Upload ${MIN_PHOTOS}-${MAX_PHOTOS} photos`
  const status = hint || reading || counted

  return (
    <form
      // Only the keyboard's Enter or Done key gets here; no button submits the form.
      onSubmit={(e) => {
        e.preventDefault()
        confirm()
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        void add([...e.dataTransfer.files])
      }}
      className="flex w-full flex-col gap-4 md:gap-[clamp(12px,3vw,40px)]"
    >
      <div className="hairline bg-card rounded-lg p-2 md:p-4">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={() => onHold(true)}
          onDragCancel={() => onHold(false)}
          onDragEnd={({ active, over }) => {
            onHold(false)
            if (over && active.id !== over.id)
              setPhotos((p) => arrayMove(p, p.findIndex((q) => q.id === active.id), p.findIndex((q) => q.id === over.id)))
          }}
        >
          <SortableContext items={photos.map((p) => p.id)} strategy={rectSortingStrategy}>
            <ul className="grid grid-cols-4 gap-2">
              {photos.map((p, i) => (
                <Thumb
                  key={p.id}
                  photo={p}
                  index={i}
                  onRemove={() => {
                    forgetCutouts(p.id)
                    onDiscard(p)
                    setPhotos((all) => all.filter((q) => q.id !== p.id))
                    setHint('')
                  }}
                />
              ))}
              {Array.from({ length: SLOTS - photos.length }, (_, i) => {
                const open = i === 0 && photos.length < MAX_PHOTOS
                return (
                  <li key={`empty-${i}`} className="bg-well aspect-square rounded-lg">
                    {photos.length < MAX_PHOTOS ? (
                      <button
                        type="button"
                        tabIndex={open ? 0 : -1}
                        aria-hidden={!open}
                        aria-label="Add photos"
                        onClick={pick}
                        className="grid size-full place-items-center rounded-lg border border-dashed border-white/70 transition-colors hover:bg-white/10"
                      >
                        {open && (
                          <svg viewBox="0 0 72 72" className="w-[56%] fill-white/60" aria-hidden>
                            <path d="M28 0h16v28h28v16H44v28H28V44H0V28h28z" />
                          </svg>
                        )}
                      </button>
                    ) : (
                      <div className="size-full rounded-lg border border-dashed border-white/25" />
                    )}
                  </li>
                )
              })}
            </ul>
          </SortableContext>
        </DndContext>
        <p role="status" className={`flex h-8 items-center text-xs ${hint ? 'font-medium text-white' : 'text-white/75'}`}>
          {status}
        </p>
        <input
          value={location}
          onChange={(e) => {
            const typing = (e.nativeEvent as InputEvent).isComposing
            setLocation(typing ? e.target.value : e.target.value.slice(0, MAX_LOCATION))
            setHint('')
          }}
          // Not `maxLength`: with it, iOS Safari drops words typed on a pinyin keyboard.
          onCompositionEnd={(e) => setLocation(e.currentTarget.value.slice(0, MAX_LOCATION))}
          placeholder="Location name"
          aria-label="Location name"
          autoComplete="off"
          enterKeyHint="done"
          className="bg-well h-11 w-full rounded-lg border border-white/10 px-4 text-base outline-none placeholder:text-white/60 focus:border-white/60 md:h-12"
        />
      </div>
      <div className="flex gap-3 max-md:flex-col md:gap-8">
        <button type="button" onClick={confirm} disabled={!!reading} className="btn-glass hairline h-11 flex-1 rounded-lg max-md:flex-none md:h-[50px]">
          Confirm
        </button>
        <button type="button" onClick={onClose} aria-label="Close upload panel" className="hairline bg-card h-11 rounded-lg transition-colors hover:bg-white/20 md:h-[50px] md:w-[50px]">
          <span className="md:hidden">Cancel</span>
          <span className="hidden md:inline">×</span>
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*" // naming HEIC here would stop iOS from converting it to JPEG
        multiple
        hidden
        onChange={(e) => {
          void add([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
    </form>
  )
}
