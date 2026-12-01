import { useState } from 'react'
import { request } from '../../lib/api'
import { PhotoCropDialog } from './PhotoCropDialog'

export function PlayerPhoto({ endpoint, name, admin = false }: {
  readonly endpoint: string; readonly name: string; readonly admin?: boolean
}) {
  const [revision, setRevision] = useState(0)
  const photoUrl = `${endpoint}?v=${revision}`
  const [loaded, setLoaded] = useState('')
  const [failed, setFailed] = useState('')
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reset, setReset] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  async function updatePhoto(photo?: Blob) {
    await request<void>(endpoint, {
      method: photo ? 'PUT' : 'DELETE',
      body: photo,
      headers: photo ? { 'Content-Type': photo.type } : undefined,
    })
    setRevision(value => value + 1)
    setNotice(photo ? 'Profile photo saved.' : 'Default photo restored.')
  }

  async function removePhoto() {
    setBusy(true)
    setError('')
    try {
      await updatePhoto()
      setReset(false)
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
    </div>
    <div className="player-photo-controls">
      <div className="toolbar-actions player-photo-actions">
        {reset ? <>
          <p>Remove the profile photo for {name}?</p>
          <button type="button" disabled={busy} onClick={() => { void removePhoto() }}>Remove photo</button>
          <button className="secondary-button" type="button" disabled={busy} onClick={() => { setReset(false); setError('') }}>Cancel</button>
        </> : <>
          {!admin && <button type="button" onClick={() => {
            setNotice('')
            setError('')
            setEditing(true)
          }}>Upload photo</button>}
          {loaded === photoUrl && <button className="secondary-button" type="button" disabled={busy}
            onClick={() => { setReset(true); setNotice(''); setError('') }}>Reset to default</button>}
        </>}
      </div>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </div>
    {editing && <PhotoCropDialog onSave={updatePhoto} onClose={() => setEditing(false)} />}
  </>
}
