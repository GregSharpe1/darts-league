import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import App from '../App'
import type { TournamentSummary } from '../lib/tournamentsApi'

export function renderApp(route: string) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[route]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

export function response(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (status === 204 ? '' : JSON.stringify(body)),
  }
}

export type AppState = {
  authenticated: boolean
  seasonStarted: boolean
  seasonCompleted?: boolean
  remainingFixtures?: number
  seasonId?: number
  lifecycleError?: boolean
  firstWeekReleased?: boolean
  seasonName: string
  playerCount?: number
  assignedCount?: number
  tournaments?: TournamentSummary[]
}

export function createMockFetch(state: AppState) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = typeof input === 'string' ? input : input.toString()
    const method = init?.method ?? 'GET'

    if (path === '/api/tournaments') return response(state.tournaments ?? [])
    if (path === '/api/admin/player-identities') return response({ entries: [], suggestions: [] })
    if (path === '/api/admin/tournaments') return response([])

    if (path === '/api/season') {
      return response({
        id: state.seasonId ?? 1,
        instance_name: 'Cardiff Office - Darts League',
        name: state.seasonName,
        status: state.seasonCompleted ? 'completed' : state.seasonStarted ? 'started' : 'registration_open',
        timezone: 'Europe/London',
        registration_open: !state.seasonStarted,
        season_started: state.seasonStarted,
        admin_locked: Boolean(state.firstWeekReleased || state.seasonCompleted),
        can_close_season: state.seasonStarted && !state.seasonCompleted && state.remainingFixtures === 0,
        can_create_next_season: Boolean(state.seasonCompleted),
        remaining_fixtures: state.remainingFixtures ?? 5,
        can_start_season: !state.seasonStarted,
        can_edit_settings: !state.firstWeekReleased && !state.seasonCompleted,
        can_edit_division_channel: !state.firstWeekReleased && !state.seasonCompleted,
        can_edit_divisions: !state.firstWeekReleased && !state.seasonCompleted,
        can_assign_players: !state.firstWeekReleased && !state.seasonCompleted,
        player_count: state.playerCount ?? (state.seasonId === 2 ? 0 : 4),
        week_count: state.seasonStarted ? 3 : 0,
        final_week_starts_at: state.seasonStarted ? '2026-04-06T08:00:00Z' : undefined,
        fixtures_due_at: state.seasonStarted ? '2026-04-20T08:00:00Z' : undefined,
        game_variant: '501',
        legs_to_win: 3,
        games_per_week: 1,
        total_fixtures: state.seasonStarted ? 6 : 0,
        division_count: 2,
        assigned_count: state.assignedCount ?? (state.seasonId === 2 ? 0 : state.seasonStarted ? 4 : 2),
        waitlist_count: state.seasonStarted ? 0 : 2,
      })
    }

    if (path === '/api/divisions' || path === '/api/admin/divisions') {
      if (state.seasonId === 2) return response({ divisions: [] })
      return response({
        divisions: [
          { id: 1, name: 'Premier Division', slug: 'premier', position: 1, slack_public_channel_id: 'CPREMIER' },
          { id: 2, name: 'Challenger Division', slug: 'challenger', position: 2, slack_public_channel_id: 'CCHALLENGER' },
        ],
      })
    }

    if (path === '/api/divisions/premier/fixtures') {
      return response({
        current_week: 1,
        weeks: [
          {
            week_number: 1,
            status: 'unlocked',
            reveal_at: 'Mon, 23 Mar 2026 09:00:00 GMT',
            fixtures: [
              { id: 1, player_one: 'The Freeze (Luke Humphries)', player_two: 'Bully Boy (Michael Smith)', scheduled_at: 'Mon, 23 Mar 2026 19:30:00 GMT', game_variant: '501', legs_to_win: 3, result: { player_one_legs: 3, player_two_legs: 1, player_one_average: 96.4, player_two_average: 89.3, winner_id: 1 } },
              { id: 4, player_one: 'The Asp (Nathan Aspinall)', player_two: 'The Ferret (Jonny Clayton)', scheduled_at: 'Tue, 24 Mar 2026 19:30:00 GMT', game_variant: '501', legs_to_win: 3 },
            ],
          },
          {
            week_number: 2,
            status: 'unlocked',
            reveal_at: 'Mon, 30 Mar 2026 09:00:00 GMT',
            fixtures: [
              { id: 3, player_one: 'Voltage (Rob Cross)', player_two: 'Snakebite (Peter Wright)', scheduled_at: 'Mon, 30 Mar 2026 19:30:00 GMT', game_variant: '501', legs_to_win: 3 },
              { id: 5, player_one: 'The Freeze (Luke Humphries)', player_two: 'The Ferret (Jonny Clayton)', scheduled_at: 'Mon, 30 Mar 2026 20:00:00 GMT', game_variant: '501', legs_to_win: 3, result: { player_one_legs: 3, player_two_legs: 2, winner_id: 1 } },
              { id: 6, player_one: 'The Asp (Nathan Aspinall)', player_two: 'Bully Boy (Michael Smith)', scheduled_at: 'Mon, 30 Mar 2026 20:30:00 GMT', game_variant: '501', legs_to_win: 3, result: { player_one_legs: 3, player_two_legs: 2, winner_id: 4 } },
            ],
          },
          {
            week_number: 3,
            status: 'locked',
            reveal_at: 'Mon, 06 Apr 2026 09:00:00 GMT',
            fixtures: [{ id: 2, player_one: "I knew you'd look", player_two: 'Nothing to see here' }],
          },
        ],
      })
    }

    if (path === '/api/divisions/premier/standings') {
      return response({
        standings: [
          { player: 'The Freeze', display_name: 'Luke Humphries', played: 1, won: 1, lost: 0, legs_for: 3, legs_against: 1, leg_difference: 2, average: 95.4, points: 2 },
          { player: 'Snakebite', display_name: 'Peter Wright', played: 0, won: 0, lost: 0, legs_for: 0, legs_against: 0, leg_difference: 0, average: null, points: 0 },
          { player: 'Voltage', display_name: 'Rob Cross', played: 0, won: 0, lost: 0, legs_for: 0, legs_against: 0, leg_difference: 0, average: null, points: 0 },
          { player: 'The Asp', display_name: 'Nathan Aspinall', played: 0, won: 0, lost: 0, legs_for: 0, legs_against: 0, leg_difference: 0, average: null, points: 0 },
        ],
      })
    }

    if (path === '/api/version') {
      return response({ version: 'v0.0.6' })
    }

    if (path === '/api/admin/login' && method === 'POST') {
      state.authenticated = true
      return response({ authenticated: true, actor: 'admin' })
    }

    if (path === '/api/admin/logout' && method === 'POST') {
      state.authenticated = false
      return response({ authenticated: false })
    }

    if (path === '/api/admin/players') {
      if (!state.authenticated) {
        return response({ error: { code: 'unauthorized', message: 'Admin login is required.' } }, 401)
      }
      if (state.seasonId === 2 || state.playerCount === 0) return response({ players: [] })
      return response({
        players: [
          { id: 1, display_name: 'Luke Humphries', preferred_name: 'The Freeze', admin_label: 'The Freeze (Luke Humphries)', status: 'waitlist', registered_at: 'Mon, 16 Mar 2026 19:00:00 GMT' },
          { id: 2, display_name: 'Michael Smith', preferred_name: 'Bully Boy', admin_label: 'Bully Boy (Michael Smith)', status: 'waitlist', registered_at: 'Mon, 16 Mar 2026 19:05:00 GMT' },
        ],
      })
    }

    if (path === '/api/admin/divisions/premier/fixtures') {
      return response({
        weeks: [
          { week_number: 1, reveal_at: 'Mon, 23 Mar 2026 09:00:00 GMT', fixtures: [{ id: 1, player_one: 'The Freeze (Luke Humphries)', player_two: 'Bully Boy (Michael Smith)', scheduled_at: 'Mon, 23 Mar 2026 19:30:00 GMT', game_variant: '501', legs_to_win: 3, status: 'scheduled', result: { player_one_legs: 3, player_two_legs: 1, winner_id: 1 } }] },
        ],
      })
    }

    if (path === '/api/admin/divisions/premier/audit') {
      return response({ entries: [{ id: 1, fixture_id: 1, fixture_label: 'The Freeze (Luke Humphries) vs Bully Boy (Michael Smith)', action: 'result_edited', actor: 'admin', created_at: 'Mon, 23 Mar 2026 20:45:00 GMT', old_result: { player_one_legs: 3, player_two_legs: 0, winner_id: 1 }, new_result: { player_one_legs: 3, player_two_legs: 1, winner_id: 1 } }] })
    }

    if (path === '/api/admin/season/close' && method === 'POST') {
      if (state.lifecycleError) return response({ error: { code: 'season_incomplete', message: 'Results are still missing.' } }, 409)
      state.seasonCompleted = true
      return response({})
    }

    if (path === '/api/admin/season/next' && method === 'POST') {
      const body: unknown = JSON.parse(String(init?.body ?? '{}'))
      if (typeof body !== 'object' || body === null || !('name' in body) || typeof body.name !== 'string') throw new TypeError('Expected season name')
      state.seasonName = body.name
      state.seasonId = 2
      state.seasonCompleted = false
      state.seasonStarted = false
      state.firstWeekReleased = false
      return response({}, 201)
    }

    if (path === '/api/admin/season/start' && method === 'POST') {
      state.seasonStarted = true
      state.firstWeekReleased = false
      return response({ id: 1, instance_name: 'Cardiff Office - Darts League', name: state.seasonName, status: 'started', timezone: 'Europe/London', registration_open: false, season_started: true, admin_locked: false, can_start_season: false, can_edit_settings: true, can_edit_division_channel: true, can_edit_divisions: true, can_assign_players: true, player_count: 4, week_count: 3, game_variant: '501', legs_to_win: 3, games_per_week: 1, total_fixtures: 6, division_count: 2, assigned_count: 4, waitlist_count: 0 })
    }

    if (path === '/api/admin/season' && method === 'PUT') {
      const body = JSON.parse(String(init?.body ?? '{}'))
      state.seasonName = body.name
      return response({ id: 1, instance_name: 'Cardiff Office - Darts League', name: state.seasonName, status: state.seasonStarted ? 'started' : 'registration_open', timezone: 'Europe/London', registration_open: !state.seasonStarted, season_started: state.seasonStarted, admin_locked: Boolean(state.firstWeekReleased), can_start_season: !state.seasonStarted, can_edit_settings: !state.firstWeekReleased, can_edit_division_channel: !state.firstWeekReleased, can_edit_divisions: !state.firstWeekReleased, can_assign_players: !state.firstWeekReleased, player_count: 4, week_count: state.seasonStarted ? 3 : 0, game_variant: '501', legs_to_win: 3, games_per_week: 1, total_fixtures: state.seasonStarted ? 6 : 0, division_count: 2, assigned_count: state.seasonStarted ? 4 : 2, waitlist_count: state.seasonStarted ? 0 : 2 })
    }

    if (path === '/api/admin/season/config' && method === 'PUT') {
      return response({ id: 1, instance_name: 'Cardiff Office - Darts League', name: state.seasonName, status: state.seasonStarted ? 'started' : 'registration_open', timezone: 'Europe/London', registration_open: !state.seasonStarted, season_started: state.seasonStarted, admin_locked: Boolean(state.firstWeekReleased), can_start_season: !state.seasonStarted, can_edit_settings: !state.firstWeekReleased, can_edit_division_channel: !state.firstWeekReleased, can_edit_divisions: !state.firstWeekReleased, can_assign_players: !state.firstWeekReleased, player_count: 4, week_count: state.seasonStarted ? 3 : 0, game_variant: '501', legs_to_win: 3, games_per_week: 1, total_fixtures: state.seasonStarted ? 6 : 0, division_count: 2, assigned_count: state.seasonStarted ? 4 : 2, waitlist_count: state.seasonStarted ? 0 : 2 })
    }

    if (path === '/api/admin/season/presets') {
      return response({ presets: [{ games_per_week: 1, week_count: 3 }, { games_per_week: 2, week_count: 2 }, { games_per_week: 3, week_count: 1 }] })
    }

    if (path === '/api/admin/season/preview') {
      return response({ player_count: 4, game_variant: '501', legs_to_win: 3, games_per_week: 1, week_count: 3, total_fixtures: 6 })
    }

    if (path === '/api/admin/divisions/provision' && method === 'POST') {
      return response({ divisions: [{ id: 1, name: 'Division 1', slug: 'division-1', position: 1 }, { id: 2, name: 'Division 2', slug: 'division-2', position: 2 }] }, 201)
    }

    if (path.startsWith('/api/admin/divisions/') && method === 'PUT') {
      const body = JSON.parse(String(init?.body ?? '{}'))
      return response({ id: body.id, name: body.name, slug: body.slug, position: 1, slack_public_channel_id: body.slack_public_channel_id ?? '' })
    }

    if (path.includes('/assignment') && method === 'PUT') {
      return response({})
    }

    if (path.startsWith('/api/admin/players/') && method === 'DELETE') {
      return response({}, 204)
    }

    if (path.startsWith('/api/admin/fixtures/1/result') && method === 'PUT') {
      return response({ id: 1, fixture_id: 1, player_one_legs: 3, player_two_legs: 2, winner_id: 1 })
    }

    if (path.startsWith('/api/admin/fixtures/1/result') && method === 'DELETE') {
      return response({}, 204)
    }

    if (path.startsWith('/api/admin/fixtures/1/result') && method === 'POST') {
      return response({ error: { code: 'result_exists', message: 'This fixture already has a recorded result.' } }, 409)
    }

    return response({})
  })
}
