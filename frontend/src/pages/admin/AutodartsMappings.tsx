import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { request, useAutodartsMappings, useSaveAutodartsMapping } from '../../lib/api'
import type { Player, SeasonSummary } from '../../lib/api'
import { useAdminTournaments, useAllTournamentEntries, useSetTournamentEntryAutodartsUsername } from '../../lib/tournamentsApi'
import { readError } from '../../lib/utils'
import { StateNotice } from '../../components/StateNotice'

type Entry = { readonly key: string; readonly label: string; readonly username?: string; readonly slug?: string; readonly id: number }
type IdentityEntry = { identity_id: number; kind: string; entry_id: number; scope: string }
type Target = { id: number; label: string; aliases: string[]; entries: Entry[]; usernames: string[] }

export function AutodartsMappings({ season, players }: { readonly season: SeasonSummary; readonly players: readonly Player[] }) {
  const query = useAutodartsMappings(season.id)
  const tournaments = useAdminTournaments()
  const events = tournaments.data ?? []
  const entryQueries = useAllTournamentEntries(events.map(event => event.slug))
  const leagueMutation = useSaveAutodartsMapping()
  const tournamentMutation = useSetTournamentEntryAutodartsUsername()
  const identities = useQuery({
    queryKey: ['admin-player-identities'],
    queryFn: ({ signal }) => request<{ entries: IdentityEntry[] }>('/api/admin/player-identities', { signal, cache: 'no-store' }),
    retry: false,
    gcTime: 0,
  })
  const client = useQueryClient()
  const identityMutation = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string | null }) =>
      request<void>(`/api/admin/autodarts-mappings/identity/${id}`, {
        method: 'PUT', body: JSON.stringify({ season_id: season.id, username: name }),
      }),
    onSettled: () => Promise.all([
      client.invalidateQueries({ queryKey: ['admin', 'autodarts-mappings'] }),
      client.invalidateQueries({ queryKey: ['admin', 'pending-results'] }),
      client.invalidateQueries({ queryKey: ['admin', 'tournaments', 'entries'] }),
      client.invalidateQueries({ queryKey: ['admin-player-identities'] }),
    ]),
  })
  const [targetKey, setTargetKey] = useState('')
  const [editingKey, setEditingKey] = useState<number>()
  const [username, setUsername] = useState('')
  const [message, setMessage] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const data = query.data
  const current = data !== undefined && data.season_id === season.id
  const usernames = new Map((current ? data.mappings : []).map(mapping => [mapping.player_id, mapping.username]))
  const leagueBlocked = !current || query.isFetching || query.isError
  const busy = leagueMutation.isPending || tournamentMutation.isPending || identityMutation.isPending
  const entries = [
    ...(leagueBlocked ? [] : players.map((player): Entry => ({
      key: `league:${player.id}`, label: player.admin_label, username: usernames.get(player.id), id: player.id,
    }))),
    ...events.flatMap((event, index) => (entryQueries[index]?.data ?? []).map((entry): Entry => ({
      key: `tournament:${event.slug}:${entry.id}`,
      label: entry.nickname && entry.nickname !== entry.display_name ? `${entry.display_name} (${entry.nickname})` : entry.display_name,
      username: entry.autodarts_username, slug: event.slug, id: entry.id,
    }))),
  ]
  const identityByEntry = new Map((identities.data?.entries ?? []).map(entry => [
    entry.kind === 'league' ? `league:${entry.entry_id}` : `tournament:${entry.scope}:${entry.entry_id}`,
    entry.identity_id,
  ]))
  const grouped = new Map<number, Entry[]>()
  for (const entry of entries) {
    const id = identityByEntry.get(entry.key)
    if (id === undefined) continue
    const group = grouped.get(id)
    if (group) group.push(entry)
    else grouped.set(id, [entry])
  }
  const targets: Target[] = Array.from(grouped, ([id, entries]) => ({
    id,
    label: entries[0].label,
    aliases: [...new Set(entries.slice(1).map(entry => entry.label))].filter(label => label !== entries[0].label),
    entries,
    usernames: [...new Set(entries.flatMap(entry => entry.username ? [entry.username] : []))].sort(),
  })).sort((a, b) => a.label.localeCompare(b.label))
  const mapped = targets.filter(target => target.usernames.length > 0)
  const available = targets.filter(target => target.usernames.length === 0)
  const selected = editingKey === undefined
    ? available.find(target => String(target.id) === targetKey)
    : mapped.find(target => target.id === editingKey)
  const entriesError = entryQueries.find(entries => entries.error)?.error
  const loading = leagueBlocked || identities.isFetching || tournaments.isFetching || entryQueries.some(entries => entries.isFetching)
  const blocked = busy || loading || Boolean(identities.error || tournaments.error || entriesError)
  const trimmed = username.trim()
  const valid = trimmed.length > 0 && [...trimmed].length <= 80 && ![...trimmed].some(char => char.charCodeAt(0) < 32 || (char.charCodeAt(0) >= 127 && char.charCodeAt(0) <= 159))
  const mutationError = identityMutation.error ?? leagueMutation.error ?? tournamentMutation.error
  useEffect(() => {
    if (editingKey !== undefined) input.current?.focus()
  }, [editingKey])

  const resetForm = () => {
    setTargetKey('')
    setEditingKey(undefined)
    setUsername('')
  }
  const save = (target: Target, name: string | null) => {
    if (blocked) return
    setMessage('')
    leagueMutation.reset()
    tournamentMutation.reset()
    identityMutation.reset()
    const onSuccess = () => {
      setMessage(name === null ? 'Mapping removed. Pending results still require review.' : 'Mapping saved. Pending results still require review.')
      if (name !== null || editingKey === target.id) resetForm()
    }
    const [entry] = target.entries
    if (target.entries.length > 1) identityMutation.mutate({ id: target.id, name }, { onSuccess })
    else if (entry.slug === undefined) leagueMutation.mutate({ playerId: entry.id, seasonId: season.id, username: name }, { onSuccess })
    else tournamentMutation.mutate({ slug: entry.slug, id: entry.id, username: name }, { onSuccess })
  }
  return <section className="admin-card autodarts-mappings" aria-labelledby="autodarts-mappings-title">
    <span className="eyebrow">Source identities</span><h2 id="autodarts-mappings-title">Autodarts mappings</h2>
    <p>Current season: {season.name}. Automatic approval: {query.data ? query.data.auto_submit_enabled ? 'enabled' : 'disabled' : 'loading'}.</p>
    <p>Enter each player's Autodarts username before their first import. Use exact, case-sensitive spelling. Mapping edits never publish pending results.</p>
    {(query.isPending || identities.isPending || tournaments.isPending) && <StateNotice message="Loading Autodarts mappings..." compact />}
    {query.error && <StateNotice tone="error" message={readError(query.error)} compact />}
    {identities.error && <StateNotice tone="error" message={readError(identities.error)} compact />}
    {tournaments.error && <StateNotice tone="error" message={readError(tournaments.error)} compact />}
    {entriesError && <StateNotice tone="error" message={readError(entriesError)} compact />}
    {query.data && !current && <p role="alert">The current season changed. Reload the admin page before saving.</p>}
    {query.isError && <button type="button" className="secondary-button" onClick={() => void query.refetch()}>Retry mappings</button>}
    <form className="admin-login" onSubmit={event => { event.preventDefault(); if (valid && selected) save(selected, trimmed) }}>
      <div className="field">
        <label htmlFor="mapping-player">Player</label>
        {editingKey !== undefined ? (
          <input id="mapping-player" value={selected?.label ?? ''} readOnly />
        ) : (
          <select id="mapping-player" value={selected ? targetKey : ''} disabled={blocked || available.length === 0} required onChange={event => setTargetKey(event.target.value)}>
            <option value="">Select a player...</option>
            {available.map(target => <option key={target.id} value={target.id}>{target.label}</option>)}
          </select>
        )}
      </div>
      <div className="field">
        <label htmlFor="mapping-username">Autodarts username</label>
        {selected && selected.usernames.length > 1 ? (
          <select id="mapping-username" value={username} required disabled={blocked} onChange={event => setUsername(event.target.value)}>
            <option value="">Choose the username to keep...</option>
            {selected.usernames.map(name => <option key={name}>{name}</option>)}
          </select>
        ) : (
        <input ref={input} id="mapping-username" value={username} disabled={blocked || (editingKey === undefined && available.length === 0)} required autoComplete="off" aria-describedby="mapping-help" onChange={event => setUsername(event.target.value)} />
        )}
        <small id="mapping-help">1-80 characters, no control characters.</small>
      </div>
      <button type="submit" disabled={blocked || !selected || !valid}>{busy ? 'Saving...' : 'Save mapping'}</button>
      {editingKey !== undefined ? <div className="toolbar-actions"><button type="button" className="secondary-button" disabled={busy} onClick={resetForm}>Cancel edit</button></div> : null}
    </form>
    {mutationError && <p role="alert" className="form-error">{readError(mutationError)}</p>}
    {message && <p role="status">{message}</p>}
    {current && mapped.length === 0 && <p>No usernames mapped yet.</p>}
    {targets.length > 0 && available.length === 0 && editingKey === undefined && <p>All players have an Autodarts mapping.</p>}
    {mapped.length > 0 && <ul className="check-list autodarts-mapping-list" aria-label="Mapped players">
      {mapped.map(target => (
        <li key={target.id}>
          <div className="tournament-list-label">
            <strong>{target.label}</strong>
            {target.aliases.length > 0 && <div className="fixture-meta">{target.aliases.join(', ')}</div>}
            <div className="fixture-meta">{target.usernames.join(', ')}</div>
            {target.usernames.length > 1 && <div>Choose which username to keep.</div>}
          </div>
          <div className="toolbar-actions">
            <button type="button" className="secondary-button" aria-label={`Edit mapping for ${target.label}, ${target.usernames.join(', ')}`} disabled={blocked} onClick={() => {
              setMessage('')
              setEditingKey(target.id)
              setUsername(target.usernames.length === 1 ? target.usernames[0] : '')
            }}>{target.usernames.length > 1 ? 'Resolve' : 'Edit'}</button>
            {target.usernames.length === 1 && (
              <button type="button" className="secondary-button" aria-label={`Remove mapping for ${target.label}, ${target.usernames[0]}`} disabled={blocked} onClick={() => save(target, null)}>Remove</button>
            )}
          </div>
        </li>
      ))}
    </ul>}
  </section>
}
