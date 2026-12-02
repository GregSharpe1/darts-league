import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ConfirmPendingRequest, ExpectedResult } from './pendingReview'
import { parsePendingDetail } from './pendingDetail'

export class ApiError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export type SeasonSummary = {
  id: number
  instance_name: string
  name: string
  status: string
  timezone: string
  started_at?: string
  registration_open: boolean
  season_started: boolean
  admin_locked: boolean
  can_start_season: boolean
  can_close_season: boolean
  can_create_next_season: boolean
  remaining_fixtures: number
  can_edit_settings: boolean
  can_edit_division_channel: boolean
  can_edit_divisions: boolean
  can_assign_players: boolean
  player_count: number
  week_count: number
  final_week_starts_at?: string
  fixtures_due_at?: string
  game_variant: string
  legs_to_win: number
  games_per_week: number
  total_fixtures: number
  division_count: number
  assigned_count: number
  waitlist_count: number
}

export type Division = {
  id: number
  name: string
  slug: string
  position: number
  slack_public_channel_id?: string
}

export type PublicFixture = {
  id: number
  player_one: string
  player_two: string
  scheduled_at?: string
  game_variant?: string
  legs_to_win?: number
  result?: {
    player_one_legs: number
    player_two_legs: number
    player_one_average?: number | null
    player_two_average?: number | null
    winner_id: number
  }
}

export type PublicFixtureWeek = {
  week_number: number
  status: 'locked' | 'unlocked'
  reveal_at: string
  fixtures: PublicFixture[]
}

export type PublicFixturesResponse = {
  current_week: number
  weeks: PublicFixtureWeek[]
}

export type StandingRow = {
  identity_id?: number
  player_id?: number
  player: string
  display_name: string
  played: number
  won: number
  lost: number
  legs_for: number
  legs_against: number
  leg_difference: number
  average?: number | null
  points: number
}

export type Player = {
  id: number
  display_name: string
  nickname?: string
  preferred_name: string
  admin_label: string
  division_id?: number
  status: 'waitlist' | 'assigned'
  registered_at?: string
}

export type AdminFixture = {
  id: number
  player_one_id?: number
  player_two_id?: number
  expected_result?: ExpectedResult | null
  player_one: string
  player_two: string
  scheduled_at: string
  game_variant: string
  legs_to_win: number
  status: string
  result?: {
    player_one_legs: number
    player_two_legs: number
    player_one_average?: number | null
    player_two_average?: number | null
    winner_id: number
  }
}

export type AdminFixtureWeek = {
  week_number: number
  reveal_at: string
  fixtures: AdminFixture[]
}

export type AuditEntry = {
  id: number
  fixture_id: number
  fixture_label?: string
  action: string
  actor: string
  created_at: string
  old_result?: {
    player_one_legs: number
    player_two_legs: number
    player_one_average?: number | null
    player_two_average?: number | null
    winner_id: number
  }
  new_result?: {
    player_one_legs: number
    player_two_legs: number
    player_one_average?: number | null
    player_two_average?: number | null
    winner_id: number
  }
}

type LoginRequest = {
  username: string
  password: string
}

type UpdateSeasonRequest = {
  name: string
}

type UpdateSeasonConfigRequest = {
  game_variant: string
  legs_to_win: number
  games_per_week: number
}

type UpdateDivisionRequest = {
  id: number
  name: string
  slug: string
  slack_public_channel_id?: string
}

export type GamesPerWeekPreset = {
  games_per_week: number
  week_count: number
}

export type SchedulePreview = {
  player_count: number
  game_variant: string
  legs_to_win: number
  games_per_week: number
  week_count: number
  total_fixtures: number
}

export type VersionResponse = {
  version: string
}

type RegisterRequest = {
  display_name: string
  nickname?: string
}

type ResultRequest = {
  fixtureId: number
  playerOneLegs: number
  playerTwoLegs: number
  playerOneAverage?: number
  playerTwoAverage?: number
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  })

  if (response.status === 204) {
    return undefined as T
  }

  const text = await response.text()
  const data = text ? JSON.parse(text) : null

  if (!response.ok) {
    const code = data?.error?.code ?? 'request_failed'
    const message = data?.error?.message ?? 'Request failed.'
    throw new ApiError(response.status, code, message)
  }

  return data as T
}

function divisionPath(slug: string, suffix: 'fixtures' | 'standings') {
  return `/api/divisions/${slug}/${suffix}`
}

export function useSeasonSummary() {
  return useQuery({ queryKey: ['season'], queryFn: () => request<SeasonSummary>('/api/season') })
}

export function useDivisions() {
  return useQuery({
    queryKey: ['divisions'],
    queryFn: async () => (await request<{ divisions: Division[] }>('/api/divisions')).divisions,
  })
}

export function useBackendVersion() {
  return useQuery({ queryKey: ['version'], queryFn: () => request<VersionResponse>('/api/version') })
}

export function useDivisionFixtures(slug: string) {
  return useQuery({
    queryKey: ['division', slug, 'fixtures'],
    queryFn: () => request<PublicFixturesResponse>(divisionPath(slug, 'fixtures')),
    enabled: Boolean(slug),
  })
}

export function useDivisionStandings(slug: string) {
  return useQuery({
    queryKey: ['division', slug, 'standings'],
    queryFn: async () => (await request<{ standings: StandingRow[] }>(divisionPath(slug, 'standings'))).standings,
    enabled: Boolean(slug),
  })
}

export function useAdminPlayers(enabled = true) {
  return useQuery({
    queryKey: ['admin', 'players'],
    queryFn: async () => (await request<{ players: Player[] }>('/api/admin/players')).players,
    retry: false,
    enabled,
  })
}

export function useAdminDivisions(enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'divisions'],
    queryFn: async () => (await request<{ divisions: Division[] }>('/api/admin/divisions')).divisions,
    enabled,
  })
}

export function useAdminDivisionFixtures(slug: string, enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'division', slug, 'fixtures'],
    queryFn: async () => (await request<{ weeks: AdminFixtureWeek[] }>(`/api/admin/divisions/${slug}/fixtures`)).weeks,
    enabled: enabled && Boolean(slug),
  })
}

export function useAuditLog(slug: string, enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'division', slug, 'audit'],
    queryFn: async () => (await request<{ entries: AuditEntry[] }>(`/api/admin/divisions/${slug}/audit`)).entries,
    enabled: enabled && Boolean(slug),
  })
}

export function useRegisterPlayer() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: RegisterRequest) => request<Player>('/api/players/register', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['season'] })
      await queryClient.invalidateQueries({ queryKey: ['admin', 'players'] })
    },
  })
}

export function useAdminLogin() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: LoginRequest) => request<{ authenticated: boolean; actor: string }>('/api/admin/login', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin'] })
    },
  })
}

export function useAdminLogout() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => request<{ authenticated: boolean }>('/api/admin/logout', { method: 'POST' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin'] })
    },
  })
}

export function useSeasonStart() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => request<SeasonSummary>('/api/admin/season/start', { method: 'POST' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['season'] })
      await queryClient.invalidateQueries({ queryKey: ['divisions'] })
      await queryClient.invalidateQueries({ queryKey: ['division'] })
      await queryClient.invalidateQueries({ queryKey: ['admin'] })
    },
  })
}

export function useUpdateSeason() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: UpdateSeasonRequest) => request<SeasonSummary>('/api/admin/season', { method: 'PUT', body: JSON.stringify(payload) }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['season'] })
    },
  })
}

export function useSeasonLifecycle(action: 'close' | 'next') {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: { season_id: number; name?: string }) => request<SeasonSummary>(`/api/admin/season/${action}`, { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: async () => {
      await Promise.all(['season', 'divisions', 'division', 'admin'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
    },
  })
}

export function useUpdateSeasonConfig() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: UpdateSeasonConfigRequest) => request<SeasonSummary>('/api/admin/season/config', { method: 'PUT', body: JSON.stringify(payload) }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['season'] })
      await queryClient.invalidateQueries({ queryKey: ['admin', 'presets'] })
      await queryClient.invalidateQueries({ queryKey: ['admin', 'preview'] })
    },
  })
}

export function useGamesPerWeekPresets(enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'presets'],
    queryFn: async () => (await request<{ presets: GamesPerWeekPreset[] }>('/api/admin/season/presets')).presets,
    enabled,
  })
}

export function useSchedulePreview(enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'preview'],
    queryFn: () => request<SchedulePreview>('/api/admin/season/preview'),
    enabled,
  })
}

export function useDeletePlayer() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (playerId: number) => request<void>(`/api/admin/players/${playerId}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'players'] })
      await queryClient.invalidateQueries({ queryKey: ['season'] })
    },
  })
}

export function useProvisionDivisions() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (count: number) => request<{ divisions: Division[] }>('/api/admin/divisions/provision', { method: 'POST', body: JSON.stringify({ count }) }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['divisions'] })
      await queryClient.invalidateQueries({ queryKey: ['admin', 'divisions'] })
      await queryClient.invalidateQueries({ queryKey: ['admin', 'players'] })
      await queryClient.invalidateQueries({ queryKey: ['season'] })
    },
  })
}

export function useUpdateDivision() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: UpdateDivisionRequest) => request<Division>(`/api/admin/divisions/${payload.id}`, { method: 'PUT', body: JSON.stringify(payload) }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['divisions'] })
      await queryClient.invalidateQueries({ queryKey: ['admin', 'divisions'] })
      await queryClient.invalidateQueries({ queryKey: ['division'] })
    },
  })
}

export function useAssignPlayer() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ playerId, divisionId }: { playerId: number; divisionId?: number }) => request<Player>(`/api/admin/players/${playerId}/assignment`, { method: 'PUT', body: JSON.stringify({ division_id: divisionId ?? null }) }),
    onSuccess: async (updatedPlayer) => {
      queryClient.setQueryData<Player[] | undefined>(['admin', 'players'], (players) =>
        players?.map((player) => (player.id === updatedPlayer.id ? updatedPlayer : player)),
      )
      await queryClient.invalidateQueries({ queryKey: ['admin', 'players'] })
      await queryClient.invalidateQueries({ queryKey: ['season'] })
      await queryClient.invalidateQueries({ queryKey: ['division'] })
      await queryClient.invalidateQueries({ queryKey: ['admin', 'division'] })
    },
  })
}

export function useSaveResult() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (payload: ResultRequest) => {
      const body = JSON.stringify({
        player_one_legs: payload.playerOneLegs,
        player_two_legs: payload.playerTwoLegs,
        player_one_average: payload.playerOneAverage,
        player_two_average: payload.playerTwoAverage,
      })
      try {
        return await request(`/api/admin/fixtures/${payload.fixtureId}/result`, { method: 'POST', body })
      } catch (error) {
        if (error instanceof ApiError && error.code === 'result_exists') {
          return request(`/api/admin/fixtures/${payload.fixtureId}/result`, { method: 'PUT', body })
        }
        throw error
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['division'] })
      await queryClient.invalidateQueries({ queryKey: ['admin', 'division'] })
      await queryClient.invalidateQueries({ queryKey: ['season'] })
    },
  })
}

export function useUndoResult() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (fixtureId: number) => request<void>(`/api/admin/fixtures/${fixtureId}/result`, { method: 'DELETE' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['season'] })
      await queryClient.invalidateQueries({ queryKey: ['division'] })
      await queryClient.invalidateQueries({ queryKey: ['admin', 'division'] })
    },
  })
}

export type CompetitionType = 'league' | 'tournament'

export type PendingResult = {
  competition_type?: CompetitionType
  pending_reason?: string
  id: number
  external_match_id: string
  player_one_name: string
  player_one_legs: number
  player_one_average?: number | null
  player_two_name: string
  player_two_legs: number
  player_two_average?: number | null
  status: 'pending' | 'review_blocked' | 'confirmed' | 'rejected'
  received_at: string
}

export function useAdminPendingResults(enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'pending-results'],
    queryFn: async () => (await request<{ pending_results: PendingResult[] }>('/api/admin/pending-results')).pending_results,
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

export type AutodartsMapping = { readonly player_id: number; readonly username: string }
export type AutodartsMappings = { readonly season_id: number; readonly auto_submit_enabled: boolean; readonly mappings: readonly AutodartsMapping[] }

export function useAutodartsMappings(seasonId: number) {
  return useQuery({ queryKey: ['admin', 'autodarts-mappings', seasonId], queryFn: () => request<AutodartsMappings>('/api/admin/autodarts-mappings'), retry: false })
}

export function useSaveAutodartsMapping() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ playerId, seasonId, username }: { readonly playerId: number; readonly seasonId: number; readonly username: string | null }) =>
      request<AutodartsMapping | void>(`/api/admin/autodarts-mappings/${playerId}`, { method: username === null ? 'DELETE' : 'PUT', body: JSON.stringify({ season_id: seasonId, ...(username === null ? {} : { username }) }) }),
    onSuccess: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: ['admin', 'autodarts-mappings'] }), client.invalidateQueries({ queryKey: ['admin', 'pending-results'] })])
    },
  })
}

export function usePendingDetail(pendingId: number | undefined) {
  return useQuery({
    queryKey: ['admin', 'pending-results', pendingId],
    queryFn: async () => parsePendingDetail(await request<unknown>(`/api/admin/pending-results/${pendingId}`)),
    enabled: pendingId !== undefined,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

export function usePollResults() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => request<void>('/api/admin/results/poll', { method: 'POST' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'pending-results'] })
    },
  })
}

export function useConfirmPendingResult() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ pendingId, payload }: { pendingId: number; payload: ConfirmPendingRequest }) =>
      request(`/api/admin/pending-results/${pendingId}/confirm`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: async (_result, { payload }) => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'pending-results'] })
      await queryClient.invalidateQueries({ queryKey: ['division'] })
      await queryClient.invalidateQueries({ queryKey: ['admin', 'division'] })
      await queryClient.invalidateQueries({ queryKey: ['season'] })
      if ('tournament_slug' in payload) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['tournament', payload.tournament_slug] }),
          queryClient.invalidateQueries({ queryKey: ['tournaments'] }),
          queryClient.invalidateQueries({ queryKey: ['admin', 'tournaments'] }),
        ])
      }
    },
  })
}

export function useRejectPendingResult() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ pendingId, reason }: { pendingId: number; reason: string }) => request<void>(`/api/admin/pending-results/${pendingId}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'pending-results'] })
      await queryClient.invalidateQueries({ queryKey: ['division'] })
      await queryClient.invalidateQueries({ queryKey: ['admin', 'division'] })
      await queryClient.invalidateQueries({ queryKey: ['season'] })
    },
  })
}

export function formatAverage(value?: number | null) {
  return value?.toFixed(1) ?? ''
}

export function formatWhen(value?: string, options?: { year: 'numeric' }) {
  if (!value) {
    return ''
  }
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...options,
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/London',
  }).format(new Date(value))
}
