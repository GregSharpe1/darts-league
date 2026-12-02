import { useEffect, useRef, useState } from 'react'
import { useAutodartsMappings, useSaveAutodartsMapping } from '../../lib/api'
import type { Player, SeasonSummary } from '../../lib/api'
import { useAdminTournaments, useAllTournamentEntries, useSetTournamentEntryAutodartsUsername } from '../../lib/tournamentsApi'
import { readError } from '../../lib/utils'
import { StateNotice } from '../../components/StateNotice'

type Target = { readonly key: string; readonly label: string; readonly context: string; readonly username?: string; readonly slug?: string; readonly id: number }

export function AutodartsMappings({ season, players }: { readonly season: SeasonSummary; readonly players: readonly Player[] }) {
  const query = useAutodartsMappings(season.id)
  const tournaments = useAdminTournaments()
  const events = tournaments.data ?? []
  const entryQueries = useAllTournamentEntries(events.map(event => event.slug))
  const leagueMutation = useSaveAutodartsMapping()
  const tournamentMutation = useSetTournamentEntryAutodartsUsername()
  const [targetKey, setTargetKey] = useState('')
  const [editingKey, setEditingKey] = useState<string>()
  const [username, setUsername] = useState('')
  const [message, setMessage] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const data = query.data
  const current = data !== undefined && data.season_id === season.id
  const usernames = new Map((current ? data.mappings : []).map(mapping => [mapping.player_id, mapping.username]))
  const leagueBlocked = !current || query.isFetching || query.isError
  const busy = leagueMutation.isPending || tournamentMutation.isPending
  const groups = [
    { name: `League: ${season.name}`, targets: leagueBlocked ? [] : players.map((player): Target => ({ key: `league:${player.id}`, label: player.admin_label, context: 'League', username: usernames.get(player.id), id: player.id })) },
    ...events.map((event, index) => ({ name: `Tournament: ${event.name}`, targets: (entryQueries[index]?.data ?? []).map((entry): Target => ({
      key: `tournament:${event.slug}:${entry.id}`,
      label: entry.nickname && entry.nickname !== entry.display_name ? `${entry.display_name} (${entry.nickname})` : entry.display_name,
      context: event.name, username: entry.autodarts_username, slug: event.slug, id: entry.id,
    })) })),
  ]
  const targets = groups.flatMap(group => group.targets)
  const mapped = targets.filter(target => target.username)
  const available = groups.map(group => ({ ...group, targets: group.targets.filter(target => !target.username) })).filter(group => group.targets.length > 0)
  const selected = targets.find(target => target.key === (editingKey ?? targetKey) && (editingKey !== undefined || !target.username))
  const trimmed = username.trim()
  const valid = trimmed.length > 0 && [...trimmed].length <= 80 && ![...trimmed].some(char => char.charCodeAt(0) < 32 || (char.charCodeAt(0) >= 127 && char.charCodeAt(0) <= 159))
  const entriesError = entryQueries.find(entries => entries.error)?.error
  const mutationError = leagueMutation.error ?? tournamentMutation.error
  useEffect(() => {
    if (editingKey !== undefined) input.current?.focus()
  }, [editingKey])

  const resetForm = () => {
    setTargetKey('')
    setEditingKey(undefined)
    setUsername('')
  }
  const save = (target: Target, name: string | null) => {
    if (busy || (target.slug === undefined && leagueBlocked)) return
    setMessage('')
    leagueMutation.reset()
    tournamentMutation.reset()
    const onSuccess = () => {
      setMessage(name === null ? 'Mapping removed. Pending results still require review.' : 'Mapping saved. Pending results still require review.')
      if (name !== null || editingKey === target.key) resetForm()
    }
    if (target.slug === undefined) leagueMutation.mutate({ playerId: target.id, seasonId: season.id, username: name }, { onSuccess })
    else tournamentMutation.mutate({ slug: target.slug, id: target.id, username: name }, { onSuccess })
  }
  return <section className="admin-card autodarts-mappings" aria-labelledby="autodarts-mappings-title">
    <span className="eyebrow">Source identities</span><h2 id="autodarts-mappings-title">Autodarts mappings</h2>
    <p>Current season: {season.name}. Automatic approval: {query.data ? query.data.auto_submit_enabled ? 'enabled' : 'disabled' : 'loading'}.</p>
    <p>Enter a unique Autodarts username for league players or tournament entrants before the first import. Use exact, case-sensitive spelling; surrounding spaces are trimmed. Tournament entrants linked to a league player also match that player's league mapping. Mapping edits never publish pending results.</p>
    {(query.isPending || tournaments.isPending) && <StateNotice message="Loading Autodarts mappings..." compact />}
    {query.error && <StateNotice tone="error" message={readError(query.error)} compact />}
    {tournaments.error && <StateNotice tone="error" message={readError(tournaments.error)} compact />}
    {entriesError && <StateNotice tone="error" message={readError(entriesError)} compact />}
    {query.data && !current && <p role="alert">The current season changed. Reload the admin page before saving.</p>}
    {query.isError && <button type="button" className="secondary-button" onClick={() => void query.refetch()}>Retry mappings</button>}
    <form className="admin-login" onSubmit={event => { event.preventDefault(); if (valid && selected) save(selected, trimmed) }}>
      <div className="field">
        <label htmlFor="mapping-player">Player</label>
        {editingKey !== undefined ? (
          <input id="mapping-player" value={selected ? `${selected.label} · ${selected.context}` : ''} readOnly />
        ) : (
          <select id="mapping-player" value={selected ? targetKey : ''} disabled={busy || available.length === 0} required onChange={event => setTargetKey(event.target.value)}>
            <option value="">Select league player or tournament entrant...</option>
            {available.map(group => <optgroup key={group.name} label={group.name}>
              {group.targets.map(target => <option key={target.key} value={target.key}>{target.label}</option>)}
            </optgroup>)}
          </select>
        )}
      </div>
      <div className="field">
        <label htmlFor="mapping-username">Autodarts username</label>
        <input ref={input} id="mapping-username" value={username} disabled={busy || (editingKey === undefined && available.length === 0)} required autoComplete="off" aria-describedby="mapping-help" onChange={event => setUsername(event.target.value)} />
        <small id="mapping-help">1-80 characters, no control characters.</small>
      </div>
      <button type="submit" disabled={busy || !selected || !valid}>{busy ? 'Saving...' : 'Save mapping'}</button>
      {editingKey !== undefined ? <div className="toolbar-actions"><button type="button" className="secondary-button" disabled={busy} onClick={resetForm}>Cancel edit</button></div> : null}
    </form>
    {mutationError && <p role="alert" className="form-error">{readError(mutationError)}</p>}
    {message && <p role="status">{message}</p>}
    {current && mapped.length === 0 && <p>No usernames mapped yet.</p>}
    {targets.length > 0 && available.length === 0 && editingKey === undefined && <p>All league players and tournament entrants have an Autodarts mapping.</p>}
    {mapped.length > 0 && <ul className="check-list autodarts-mapping-list" aria-label="Mapped players">
      {mapped.map(target => {
        const blocked = busy || (target.slug === undefined && leagueBlocked)
        return <li key={target.key}>
          <div className="tournament-list-label"><strong>{target.label}</strong><div className="fixture-meta">{target.username} · {target.context}</div></div>
          <div className="toolbar-actions">
            <button type="button" className="secondary-button" aria-label={`Edit mapping for ${target.label} (${target.context})`} disabled={blocked} onClick={() => {
              setMessage('')
              setEditingKey(target.key)
              setUsername(target.username ?? '')
            }}>Edit</button>
            <button type="button" className="secondary-button" aria-label={`Remove mapping for ${target.label} (${target.context})`} disabled={blocked} onClick={() => save(target, null)}>Remove</button>
          </div>
        </li>
      })}
    </ul>}
  </section>
}
