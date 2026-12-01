import { useEffect, useId, useRef, useState } from 'react'
import ReactCrop, { centerCrop, makeAspectCrop, type PercentCrop } from 'react-image-crop'
import 'react-image-crop/dist/ReactCrop.css'

const photoSize = 256
const maxFileBytes = 5 * 1024 * 1024
const maxPixels = 16_000_000

export function PhotoCropDialog({ onSave, onClose }: {
  readonly onSave: (photo: Blob) => Promise<void>
  readonly onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const titleId = useId()
  const [source, setSource] = useState('')
  const [crop, setCrop] = useState<PercentCrop>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const modal = dialog.current
    modal?.showModal()
    return () => { modal?.close() }
  }, [])

  useEffect(() => {
    if (source) return () => URL.revokeObjectURL(source)
  }, [source])

  function selectPhoto(file: File) {
    setCrop(undefined)
    setError('')
    if (file.size > maxFileBytes || !['image/jpeg', 'image/png'].includes(file.type)) {
      setSource('')
      setError('Choose a JPEG or PNG photo under 5 MB.')
      return
    }
    setSource(URL.createObjectURL(file))
  }

  function prepareCrop(photo: HTMLImageElement) {
    const { naturalWidth: width, naturalHeight: height } = photo
    if (!width || !height || width * height > maxPixels) {
      setSource('')
      setError('Choose a photo up to 16 megapixels.')
      return
    }
    const size = Math.min(width, height) * 0.8
    setCrop(centerCrop(makeAspectCrop({ unit: '%', width: size * 100 / width }, 1, width, height), width, height))
  }

  function dismiss() {
    dialog.current?.close()
    onClose()
  }

  async function save() {
    const photo = image.current
    if (!photo || !crop?.width || !crop.height || busy) return
    setBusy(true)
    setError('')
    try {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = photoSize
      const context = canvas.getContext('2d', { alpha: false })
      if (!context) throw new Error('The crop could not be saved.')
      const { naturalWidth: width, naturalHeight: height } = photo
      context.drawImage(photo, crop.x * width / 100, crop.y * height / 100,
        crop.width * width / 100, crop.height * height / 100, 0, 0, photoSize, photoSize)
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.94))
      if (!blob) throw new Error('The crop could not be saved.')
      await onSave(blob)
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
      <button className={crop ? 'secondary-button' : undefined} type="button" disabled={busy}
        onClick={() => picker.current?.click()}>{crop ? 'Choose another photo' : 'Choose photo'}</button>
      <input ref={picker} type="file" accept="image/jpeg,image/png" hidden onChange={event => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file) selectPhoto(file)
      }} />
    </div>
    {source && <>
      <p>Drag the frame to move it. Drag a corner to resize.</p>
      <div className="player-photo-crop">
        <ReactCrop key={source} crop={crop} aspect={1} keepSelection ruleOfThirds disabled={busy}
          onChange={(_, percentCrop) => setCrop(percentCrop)}>
          <img ref={image} src={source} alt="Photo to crop"
            onLoad={event => prepareCrop(event.currentTarget)} onError={() => {
              setSource('')
              setError('This photo could not be opened.')
            }} />
        </ReactCrop>
      </div>
    </>}
    {error && <p role="alert">{error}</p>}
    <div className="toolbar-actions player-photo-dialog-actions">
      <button type="button" disabled={!crop?.width || !crop.height || busy} onClick={() => { void save() }}>{busy ? 'Saving...' : 'Save photo'}</button>
      <button className="secondary-button" type="button" disabled={busy} onClick={dismiss}>Cancel</button>
    </div>
  </dialog>
}
