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

  await map('Ada', 'league:11', 'ada180')
  expect(await screen.findByText('ada180')).toBeInTheDocument()
  await map('Guest', 'tournament:cup:7', ' guest180 ')
  expect(await screen.findByText('guest180')).toBeInTheDocument()
  expect(fetch).toHaveBeenCalledWith('/api/admin/tournaments/cup/entries/7/autodarts-username', expect.objectContaining({ method: 'PUT', body: '{"username":"guest180"}' }))

  fireEvent.click(screen.getByRole('button', { name: 'Remove mapping for Guest, guest180' }))
  await waitFor(() => expect(screen.queryByText('guest180')).not.toBeInTheDocument())
  expect(screen.getByText('ada180')).toBeInTheDocument()
})
