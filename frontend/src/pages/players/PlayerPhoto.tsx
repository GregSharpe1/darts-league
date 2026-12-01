import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { request } from '../../lib/api'

const photoSize = 256
const maxFileBytes = 5 * 1024 * 1024

async function preparePhoto(file: File): Promise<Blob> {
  if (file.size > maxFileBytes || !['image/jpeg', 'image/png'].includes(file.type)) {
    throw new Error('Choose a JPEG or PNG photo under 5 MB.')
  }
  const image = await createImageBitmap(file)
  try {
    if (image.width * image.height > 16_000_000) throw new Error('Choose a photo up to 16 megapixels.')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = photoSize
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Photo preview is unavailable.')
    const side = Math.min(image.width, image.height)
    context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, photoSize, photoSize)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(photo => photo ? resolve(photo) : reject(new Error('Photo preview is unavailable.')), 'image/jpeg', 0.94)
    })
  } finally {
    image.close()
  }
}

export function PlayerPhoto({ seasonId, playerId, name, admin }: {
  readonly seasonId: number; readonly playerId: number; readonly name: string; readonly admin: boolean
}) {
  const path = `/seasons/${seasonId}/players/${playerId}/photo`
  const picker = useRef<HTMLInputElement>(null)
  const [revision, setRevision] = useState(0)
  const photoUrl = `/api${path}?v=${revision}`
  const [loaded, setLoaded] = useState('')
  const [failed, setFailed] = useState('')
  const [draft, setDraft] = useState<{ photo: Blob; url: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [reset, setReset] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (draft) return () => URL.revokeObjectURL(draft.url)
  }, [draft])

  async function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    setBusy(true)
    setNotice('')
    setError('')
    setDraft(null)
    try {
      const photo = await preparePhoto(file)
      setDraft({ photo, url: URL.createObjectURL(photo) })
    } catch (err) {
      setError(err instanceof Error && !(err instanceof DOMException) ? err.message : 'This photo could not be opened.')
    } finally {
      setBusy(false)
    }
  }

  async function save(photo?: Blob) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await request<void>(`/api${path}`, {
        method: photo ? 'PUT' : 'DELETE',
        body: photo,
        headers: photo ? { 'Content-Type': photo.type } : undefined,
      })
      setRevision(value => value + 1)
      setDraft(null)
      setReset(false)
      setNotice(photo ? 'Profile photo saved.' : 'Default photo restored.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The profile photo could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <div className="player-photo-frame">
      <span className="player-photo-board" aria-hidden="true"><span /></span>
      {failed !== photoUrl && <img key={photoUrl} src={photoUrl} alt={`${name}'s profile photo`}
        hidden={loaded !== photoUrl} onLoad={() => setLoaded(photoUrl)} onError={() => setFailed(photoUrl)} />}
      {draft && <img src={draft.url} alt="Square photo preview" />}
    </div>
    <div className="player-photo-controls">
      <div className="toolbar-actions player-photo-actions">
        {reset ? <>
          <p>Remove the profile photo for {name}?</p>
          <button type="button" disabled={busy} onClick={() => { void save() }}>Remove photo</button>
          <button className="secondary-button" type="button" disabled={busy} onClick={() => { setReset(false); setError('') }}>Cancel</button>
        </> : draft ? <>
          <button type="button" disabled={busy} onClick={() => { void save(draft.photo) }}>Save photo</button>
          <button className="secondary-button" type="button" disabled={busy} onClick={() => { setDraft(null); setError('') }}>Cancel</button>
        </> : <>
          {!admin && <>
            <button type="button" disabled={busy} onClick={() => picker.current?.click()}>Upload photo</button>
            <input ref={picker} type="file" accept="image/jpeg,image/png" hidden onChange={event => { void selectPhoto(event) }} />
          </>}
          {loaded === photoUrl && <button className="secondary-button" type="button" disabled={busy}
            onClick={() => { setReset(true); setNotice(''); setError('') }}>Reset to default</button>}
        </>}
      </div>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </div>
  </>
}
