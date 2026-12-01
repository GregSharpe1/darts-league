import { useState } from 'react'
import './playerAvatar.css'

export function PlayerAvatar({ src, alt = '', className, onLoad, lazy = false }: {
  readonly src: string
  readonly alt?: string
  readonly className?: string
  readonly onLoad?: () => void
  readonly lazy?: boolean
}) {
  const [loaded, setLoaded] = useState('')
  const [failed, setFailed] = useState('')

  return <span className={className ? `player-avatar ${className}` : 'player-avatar'}>
    <span className="player-avatar-board" aria-hidden="true"><span /></span>
    {failed !== src && <img key={src} src={src} alt={alt} loading={lazy ? 'lazy' : undefined}
      className={loaded === src ? undefined : 'player-avatar-pending'}
      onLoad={() => { setLoaded(src); onLoad?.() }} onError={() => setFailed(src)} />}
  </span>
}
