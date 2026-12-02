import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import type { Player, SeasonSummary } from '../../lib/api'
import { AutodartsMappings } from './AutodartsMappings'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('maps league players and tournament-only entrants from one card', async () => {
  const league = new Map<number, string>()
  let guest: string | undefined
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    if (path === '/api/admin/autodarts-mappings') return Response.json({ season_id: 4, auto_submit_enabled: false, mappings: [...league].map(([player_id, username]) => ({ player_id, username })) })
    if (path === '/api/admin/player-identities') return Response.json({ entries: [
      { identity_id: 1, kind: 'league', entry_id: 11, scope: '4' },
      { identity_id: 2, kind: 'tournament', entry_id: 7, scope: 'cup' },
    ] })
    if (path === '/api/admin/tournaments') return Response.json([{ slug: 'cup', name: 'Cup' }])
    if (path === '/api/admin/tournaments/cup/entries') return Response.json([{ id: 7, display_name: 'Guest', registered_at: '', autodarts_username: guest }])
    if (path === '/api/admin/autodarts-mappings/11') {
      league.set(11, body.username)
      return Response.json({ player_id: 11, username: body.username })
    }
    guest = body.username ?? undefined
    return new Response(null, { status: 204 })
  })
  vi.stubGlobal('fetch', fetch)
  const season = { id: 4, name: 'Spring' } as SeasonSummary
  const players = [{ id: 11, admin_label: 'Ada' }] as Player[]
  render(<QueryClientProvider client={new QueryClient()}><AutodartsMappings season={season} players={players} /></QueryClientProvider>)

  const map = async (option: string, value: string, username: string) => {
    await screen.findByRole('option', { name: option })
    fireEvent.change(screen.getByLabelText('Player'), { target: { value } })
    fireEvent.change(screen.getByLabelText('Autodarts username'), { target: { value: username } })
    fireEvent.click(screen.getByRole('button', { name: 'Save mapping' }))
  }
  await screen.findByRole('option', { name: 'Guest' })
  expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual(['Select a player...', 'Ada', 'Guest'])
  expect(screen.getByRole('combobox').querySelector('optgroup')).toBeNull()

  await map('Ada', '1', 'ada180')
  expect(await screen.findByText('ada180')).toBeInTheDocument()
  await map('Guest', '2', ' guest180 ')
  expect(await screen.findByText('guest180')).toBeInTheDocument()
  expect(fetch).toHaveBeenCalledWith('/api/admin/tournaments/cup/entries/7/autodarts-username', expect.objectContaining({ method: 'PUT', body: '{"username":"guest180"}' }))

  fireEvent.click(screen.getByRole('button', { name: 'Remove mapping for Guest, guest180' }))
  await waitFor(() => expect(screen.queryByText('guest180')).not.toBeInTheDocument())
  expect(screen.getByText('ada180')).toBeInTheDocument()
})

it('shows linked registrations once and asks which conflicting username to keep', async () => {
  let leagueUsername = 'ada180'
  let tournamentUsername = 'oldada'
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/admin/autodarts-mappings') return Response.json({ season_id: 4, auto_submit_enabled: false, mappings: [{ player_id: 11, username: leagueUsername }] })
    if (path === '/api/admin/player-identities') return Response.json({ entries: [
      { identity_id: 1, kind: 'league', entry_id: 11, scope: '4' },
      { identity_id: 1, kind: 'tournament', entry_id: 7, scope: 'cup' },
      { identity_id: 1, kind: 'tournament', entry_id: 8, scope: 'other-cup' },
    ] })
    if (path === '/api/admin/tournaments') return Response.json([{ slug: 'cup' }, { slug: 'other-cup' }])
    if (path === '/api/admin/tournaments/cup/entries') return Response.json([{ id: 7, display_name: 'Ada L.', nickname: 'Flight', autodarts_username: tournamentUsername }])
    if (path === '/api/admin/tournaments/other-cup/entries') return Response.json([{ id: 8, display_name: 'Ada Lovelace' }])
    const { username } = JSON.parse(String(init?.body))
    leagueUsername = username
    tournamentUsername = username
    return new Response(null, { status: 204 })
  })
  vi.stubGlobal('fetch', fetch)
  const season = { id: 4, name: 'Spring' } as SeasonSummary
  const players = [{ id: 11, admin_label: 'Ada' }] as Player[]
  render(<QueryClientProvider client={new QueryClient()}><AutodartsMappings season={season} players={players} /></QueryClientProvider>)

  await screen.findByText('ada180, oldada')
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  expect(screen.getAllByRole('option')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: /Edit mapping for Ada/ }))
  const save = screen.getByRole('button', { name: 'Save mapping' })
  expect(save).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Autodarts username'), { target: { value: 'ada180' } })
  fireEvent.click(save)
  expect(await screen.findByText('Mapping saved. Pending results still require review.')).toBeInTheDocument()
  expect(fetch).toHaveBeenCalledWith('/api/admin/autodarts-mappings/identity/1', expect.objectContaining({ method: 'PUT', body: '{"season_id":4,"username":"ada180"}' }))
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  expect(screen.getByText('ada180')).toBeInTheDocument()
})
