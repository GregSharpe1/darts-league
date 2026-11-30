import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { StateNotice } from '../../components/StateNotice'
import { request } from '../../lib/api'
import { returningProfilesKey, sortPlayerProfiles, useReturningProfiles, type ReturningProfile } from '../../lib/playerDirectory'
import { tournamentReturningEntry, useTournament, useTournamentTeamSignup, type Tournament } from '../../lib/tournamentsApi'
import { readError } from '../../lib/utils'
import { PlayerSignupForm } from '../register/PlayerSignupForm'

type TeamSelection = { player?: number; partner?: number }
type TeamSlot = keyof TeamSelection

function tournamentPath(slug: string) {
  return `/tournaments/${encodeURIComponent(slug)}`
}

export function TournamentTeamSignup({ event }: { event: Tournament }) {
  const location = useLocation()
  const [selection, setSelection] = useState<TeamSelection>(location.state?.teamSelection ?? {})
  const directory = useReturningProfiles(tournamentReturningEntry(event.slug))
  const signup = useTournamentTeamSignup(event.slug)
  const profiles = sortPlayerProfiles(directory.data ?? [])
  const player = profiles.find(profile => profile.identity_id === selection.player)
  const partner = profiles.find(profile => profile.identity_id === selection.partner)

  return (
    <>
      <form className="form-preview" onSubmit={submission => {
        submission.preventDefault()
        if (!player || !partner || player.identity_id === partner.identity_id || signup.isPending) return
        signup.mutate([player.identity_id, partner.identity_id], { onSuccess: () => setSelection({}) })
      }}>
        {directory.isPending ? <p role="status">Loading player profiles...</p> : null}
        {directory.isError ? (
          <div>
            <StateNotice tone="error" message="Player profiles could not be loaded." compact />
            <button type="button" className="secondary-button" onClick={() => { void directory.refetch() }}>Try again</button>
          </div>
        ) : null}
        {(['player', 'partner'] as const).map(slot => (
          <TeamProfileField
            key={slot}
            slot={slot}
            profiles={profiles}
            selection={selection}
            path={tournamentPath(event.slug)}
            busy={signup.isPending}
            onSelect={id => {
              signup.reset()
              setSelection(current => ({ ...current, [slot]: id }))
            }}
          />
        ))}
        <button type="submit" disabled={!player || !partner || player.identity_id === partner.identity_id || signup.isPending}>
          {signup.isPending ? 'Registering...' : 'Enter team'}
        </button>
      </form>
      {signup.error ? <StateNotice tone="error" message={readError(signup.error)} compact /> : null}
      {signup.data ? <StateNotice message={`${signup.data.preferred_names.join(' & ')} are registered as a team for ${event.name}.`} compact /> : null}
    </>
  )
}

function TeamProfileField({ slot, profiles, selection, path, busy, onSelect }: {
  slot: TeamSlot
  profiles: ReturningProfile[]
  selection: TeamSelection
  path: string
  busy: boolean
  onSelect: (id: number | undefined) => void
}) {
  const label = slot === 'player' ? 'First player' : 'Partner'
  const other = selection[slot === 'player' ? 'partner' : 'player']
  const options = profiles.filter(profile => profile.identity_id !== other)
  const value = selection[slot] ?? ''
  return (
    <div className="field">
      <label htmlFor={`team-${slot}`}>{label}</label>
      <select id={`team-${slot}`} required value={value} disabled={busy} onChange={event => onSelect(Number(event.target.value) || undefined)}>
        <option value="">Choose a player</option>
        {value && !options.some(profile => profile.identity_id === value) ? (
          <option value={value} disabled>Profile unavailable. Choose another player.</option>
        ) : null}
        {options.map(profile => <option key={profile.identity_id} value={profile.identity_id}>{profile.name} / {profile.competition}</option>)}
      </select>
      {busy ? null : (
        <Link className="text-link" aria-label={`Add a new player for ${label.toLowerCase()}`}
          to={`${path}/players/new/${slot}`} state={{ teamSelection: selection }}>Add a new player</Link>
      )}
    </div>
  )
}

export function TournamentPlayerSignupPage() {
  const { slug = '', slot } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const event = useTournament(slug)
  const path = tournamentPath(slug)
  const selection: TeamSelection = location.state?.teamSelection ?? {}
  const create = useMutation({
    mutationFn: (player: { display_name: string; nickname: string }) =>
      request<{ identity_id: number }>('/api/players/profiles', { method: 'POST', body: JSON.stringify(player) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: returningProfilesKey() }),
  })

  return (
    <section className="content-panel">
      <Link className="text-link" to={path} state={{ teamSelection: selection }}>Back to tournament signup</Link>
      <h1>Add a new player</h1>
      {event.isPending ? <StateNotice message="Loading tournament..." compact /> : null}
      {event.error ? <StateNotice tone="error" message={readError(event.error)} compact /> : null}
      {event.data && event.data.pairing === 'manual' && event.data.registration_open && (slot === 'player' || slot === 'partner') ? (
        <>
          <p>Create a profile you can use for future league and tournament signups.</p>
          <PlayerSignupForm action="Save player profile" busy={create.isPending} error={create.error} onRegister={async data => {
            const { identity_id } = await create.mutateAsync(data)
            navigate(path, { replace: true, state: { teamSelection: { ...selection, [slot]: identity_id } } })
            return 'Player profile saved.'
          }} />
        </>
      ) : event.data ? <StateNotice message="Player creation is unavailable for this tournament." compact /> : null}
    </section>
  )
}
