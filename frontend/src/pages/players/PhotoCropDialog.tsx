import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'

const photoSize = 256
const maxFileBytes = 5 * 1024 * 1024
const maxPixels = 16_000_000
const center = 50
const clamp = (position: number) => Math.min(100, Math.max(0, position))

export function PhotoCropDialog({ onSave, onClose }: {
  readonly onSave: (photo: Blob) => Promise<void>
  readonly onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ id: number; clientX: number; clientY: number; x: number; y: number } | null>(null)
  const titleId = useId()
  const hintId = useId()
  const [file, setFile] = useState<File | null>(null)
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null)
  const [zoom, setZoom] = useState(100)
  const [position, setPosition] = useState({ x: center, y: center })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const side = bitmap ? Math.min(bitmap.width, bitmap.height) * 100 / zoom : 0
  const extraX = bitmap ? bitmap.width - side : 0
  const extraY = bitmap ? bitmap.height - side : 0

  useEffect(() => {
    const modal = dialog.current
    modal?.showModal()
    return () => { modal?.close() }
  }, [])

  useEffect(() => {
    if (!file) return
    let active = true
    let decoded: ImageBitmap | undefined
    void createImageBitmap(file).then(image => {
      if (!active) {
        image.close()
        return
      }
      if (image.width * image.height > maxPixels) {
        image.close()
        setError('Choose a photo up to 16 megapixels.')
        return
      }
      decoded = image
      setBitmap(image)
    }).catch(() => {
      if (active) setError('This photo could not be opened.')
    })
    return () => {
      active = false
      decoded?.close()
    }
  }, [file])

  useLayoutEffect(() => {
    if (!bitmap) return
    const context = canvas.current?.getContext('2d', { alpha: false })
    if (!context) return
    context.clearRect(0, 0, photoSize, photoSize)
    context.drawImage(bitmap, extraX * position.x / 100, extraY * position.y / 100, side, side, 0, 0, photoSize, photoSize)
  }, [bitmap, extraX, extraY, position, side])

  function selectPhoto(next: File) {
    setBitmap(null)
    setZoom(100)
    setPosition({ x: center, y: center })
    setError('')
    if (next.size > maxFileBytes || !['image/jpeg', 'image/png'].includes(next.type)) {
      setFile(null)
      setError('Choose a JPEG or PNG photo under 5 MB.')
      return
    }
    setFile(next)
  }

  function moveImage(event: PointerEvent<HTMLCanvasElement>) {
    const start = drag.current
    if (!start || start.id !== event.pointerId) return
    const { width } = event.currentTarget.getBoundingClientRect()
    setPosition({
      x: extraX ? clamp(start.x - (event.clientX - start.clientX) * side * 100 / (width * extraX)) : start.x,
      y: extraY ? clamp(start.y - (event.clientY - start.clientY) * side * 100 / (width * extraY)) : start.y,
    })
  }

  function dismiss() {
    dialog.current?.close()
    onClose()
  }

  async function save() {
    const preview = canvas.current
    if (!preview || busy) return
    setBusy(true)
    setError('')
    try {
      const photo = await new Promise<Blob | null>(resolve => preview.toBlob(resolve, 'image/jpeg', 0.94))
      if (!photo) throw new Error('The crop could not be saved.')
      await onSave(photo)
      dismiss()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The profile photo could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  return <dialog ref={dialog} className="player-photo-dialog" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); if (!busy) dismiss() }}>
    <h2 id={titleId}>Crop profile photo</h2>
    <div className="toolbar-actions">
      <button className={bitmap ? 'secondary-button' : undefined} type="button" disabled={busy}
        onClick={() => picker.current?.click()}>{bitmap ? 'Choose another photo' : 'Choose photo'}</button>
      <input ref={picker} type="file" accept="image/jpeg,image/png" hidden onChange={event => {
        const next = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (next) selectPhoto(next)
      }} />
    </div>
    {bitmap ? <>
      <p id={hintId}>Drag the photo or use the sliders to adjust the square crop.</p>
      <div className="player-photo-crop">
        <canvas ref={canvas} width={photoSize} height={photoSize} role="img" aria-label="Square photo preview" aria-describedby={hintId}
          onPointerDown={event => {
            if (busy || event.button !== 0 || !event.isPrimary) return
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current = { id: event.pointerId, clientX: event.clientX, clientY: event.clientY, ...position }
          }}
          onPointerMove={moveImage}
          onLostPointerCapture={() => { drag.current = null }} />
        <div className="player-photo-sliders">
          <label>Zoom
            <input type="range" min={100} max={300} step={5} value={zoom} aria-valuetext={`${zoom}%`} disabled={busy}
              onChange={event => setZoom(event.currentTarget.valueAsNumber)} />
          </label>
          <label>Horizontal position
            <input type="range" min={0} max={100} value={position.x} disabled={busy || extraX === 0}
              onChange={event => setPosition({ ...position, x: event.currentTarget.valueAsNumber })} />
          </label>
          <label>Vertical position
            <input type="range" min={0} max={100} value={position.y} disabled={busy || extraY === 0}
              onChange={event => setPosition({ ...position, y: event.currentTarget.valueAsNumber })} />
          </label>
        </div>
      </div>
    </> : file && !error ? <p role="status">Opening photo...</p> : null}
    {error && <p role="alert">{error}</p>}
    <div className="toolbar-actions player-photo-dialog-actions">
      <button type="button" disabled={!bitmap || busy} onClick={() => { void save() }}>{busy ? 'Saving...' : 'Save photo'}</button>
      <button className="secondary-button" type="button" disabled={busy} onClick={dismiss}>Cancel</button>
    </div>
  </dialog>
}
