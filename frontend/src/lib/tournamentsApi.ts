import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, request } from './api'
import { returningProfilesKey } from './playerDirectory'

export type TournamentMatchFormat = {
  game_variant: string
  legs_to_win: number
}

export type TournamentPairing = 'random' | 'manual'
export type TournamentPair = [number, number]

export type Tournament = TournamentMatchFormat & {
  slug: string
  name: string
  starts_on: string
  ends_on?: string
  registration_open: boolean
  pairing?: TournamentPairing
  pairs?: TournamentPair[]
  bracket?: BracketMatch[][]
  player_identities?: Record<number, number>
  bracket_teams?: Record<number, [BracketPlayer, BracketPlayer]>
}

export type TournamentSummary = Pick<Tournament, 'slug' | 'name' | 'starts_on' | 'ends_on' | 'registration_open' | 'pairing'> & {
  started: boolean
  finished?: boolean
}

export type BracketPlayer = { entry_id: number; name: string }
export type BracketSlot = { player?: string; entry_id?: number; winner_of?: number; bye?: true }
export type BracketMatch = { number: number; winner_id?: number; legs?: [number, number]; slots: [BracketSlot, BracketSlot] }

export type TournamentEntry = {
  id: number
  display_name: string
  nickname?: string
  autodarts_username?: string
  registered_at: string
}

const publicListPath = '/api/tournaments'
const publicPath = (slug: string) => `${publicListPath}/${encodeURIComponent(slug)}`
const adminPath = '/api/admin/tournaments'
const adminKey = ['admin', 'tournaments']
const publicListKey = ['tournaments']
const entryKey = (slug: string) => [...adminKey, 'entries', slug]
const eventKey = (slug: string) => ['tournament', slug]

export function useTournaments() {
  return useQuery({
    queryKey: publicListKey,
    queryFn: () => request<TournamentSummary[]>(publicListPath),
    retry: false,
  })
}

export function useTournament(slug: string) {
  return useQuery({
    queryKey: eventKey(slug),
    queryFn: () => request<Tournament>(publicPath(slug)),
    retry: false,
  })
}

export function useTournamentSignup(slug: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (entry: { display_name: string; nickname: string }) =>
      request<{ preferred_name: string }>(`${publicPath(slug)}/entries`, { method: 'POST', body: JSON.stringify(entry) }),
    onError: async (error) => {
      if (error instanceof ApiError && (error.code === 'registration_closed' || error.code === 'tournament_not_found')) {
        await client.invalidateQueries({ queryKey: eventKey(slug) })
      }
    },
    onSuccess: () => client.invalidateQueries({ queryKey: entryKey(slug) }),
  })
}

export const tournamentReturningEntry = (slug: string) => `${publicPath(slug)}/returning-entry`

export function useTournamentTeamSignup(slug: string) {
  const client = useQueryClient()
  const profilesKey = returningProfilesKey(tournamentReturningEntry(slug))
  return useMutation({
    mutationFn: (identities: [number, number]) =>
      request<{ preferred_names: [string, string] }>(`${publicPath(slug)}/teams`, {
        method: 'POST',
        body: JSON.stringify({ players: identities.map(identity_id => ({ identity_id })) }),
      }),
    onError: async (error) => {
      if (!(error instanceof ApiError)) return
      if (error.code === 'registration_closed' || error.code === 'tournament_not_found') {
        await client.invalidateQueries({ queryKey: eventKey(slug) })
      }
      if (error.status === 409) await client.invalidateQueries({ queryKey: profilesKey })
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: profilesKey }),
        client.invalidateQueries({ queryKey: entryKey(slug) }),
        client.invalidateQueries({ queryKey: adminKey, exact: true }),
      ])
    },
  })
}

export function useAdminTournaments() {
  return useQuery({
    queryKey: adminKey,
    queryFn: () => request<Tournament[]>(adminPath),
    retry: false,
  })
}

export function useCreateTournament() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (event: Pick<Tournament, 'name' | 'starts_on' | 'ends_on' | 'pairing'> & TournamentMatchFormat) =>
      request<Tournament>(adminPath, { method: 'POST', body: JSON.stringify(event) }),
    onSuccess: async (event) => {
      client.setQueryData<Tournament[]>(adminKey, (events) => [...(events ?? []), event])
      await Promise.all([
        client.invalidateQueries({ queryKey: adminKey, exact: true }),
        client.invalidateQueries({ queryKey: publicListKey }),
      ])
    },
  })
}

export type TournamentScoreCorrection = {
  record?: boolean
  legs: [number, number]
  previous_legs: [number, number]
  entrants: [number, number]
  clear_matches: number[]
  reason: string
}

export function useCorrectTournamentScore(slug: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ number, ...body }: TournamentScoreCorrection & { number: number }) =>
      request<Tournament>(`${adminPath}/${encodeURIComponent(slug)}/matches/${number}/score`, {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
    onSuccess: async (event) => {
      client.setQueryData(eventKey(slug), event)
      client.setQueryData<Tournament[]>(adminKey, events => events?.map(item => item.slug === slug ? event : item))
      await client.invalidateQueries({ queryKey: publicListKey })
    },
  })
}

export function useUpdateTournamentEndDate(slug: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (endsOn: string) =>
      request<Tournament>(`${adminPath}/${encodeURIComponent(slug)}/end-date`, {
        method: 'PUT',
        body: JSON.stringify({ ends_on: endsOn }),
      }),
    onSuccess: async (event) => {
      client.setQueryData(eventKey(slug), event)
      client.setQueryData<Tournament[]>(adminKey, (events) => events?.map((item) => item.slug === slug ? event : item))
      await client.invalidateQueries({ queryKey: publicListKey })
    },
  })
}

export function useUpdateTournamentFormat(slug: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (format: TournamentMatchFormat) =>
      request<Tournament>(`${adminPath}/${encodeURIComponent(slug)}/format`, {
        method: 'PUT',
        body: JSON.stringify(format),
      }),
    onSuccess: (event) => {
      client.setQueryData(eventKey(slug), event)
      client.setQueryData<Tournament[]>(adminKey, (events) => events?.map((item) => item.slug === slug ? event : item))
    },
    onSettled: () => client.invalidateQueries({ queryKey: adminKey, exact: true }),
  })
}

export function useStartTournament(slug: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => request<Tournament>(`${adminPath}/${encodeURIComponent(slug)}/start`, { method: 'POST' }),
    onSuccess: async (event) => {
      client.setQueryData(eventKey(slug), event)
      client.setQueryData<Tournament[]>(adminKey, (events) => events?.map((item) => item.slug === slug ? event : item))
      await client.invalidateQueries({ queryKey: publicListKey })
    },
    onSettled: () => client.invalidateQueries({ queryKey: adminKey, exact: true }),
  })
}

export function useDeleteTournament(slug: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => request<void>(`${adminPath}/${encodeURIComponent(slug)}`, { method: 'DELETE' }),
    onSuccess: async () => {
      client.setQueryData<Tournament[]>(adminKey, (events) => events?.filter((event) => event.slug !== slug))
      client.setQueryData<TournamentSummary[]>(publicListKey, (events) => events?.filter((event) => event.slug !== slug))
      client.removeQueries({ queryKey: entryKey(slug) })
      await Promise.all([
        client.invalidateQueries({ queryKey: publicListKey }),
        client.invalidateQueries({ queryKey: eventKey(slug) }),
      ])
    },
    onSettled: () => client.invalidateQueries({ queryKey: adminKey, exact: true }),
  })
}

export function useSetTournamentRegistration(slug: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (open: boolean) =>
      request<Tournament>(`${adminPath}/${encodeURIComponent(slug)}/registration`, {
        method: 'PUT',
        body: JSON.stringify({ registration_open: open }),
      }),
    onSuccess: async (event) => {
      client.setQueryData(eventKey(slug), event)
      client.setQueryData<Tournament[]>(adminKey, (events) => events?.map((item) => item.slug === slug ? event : item))
      await client.invalidateQueries({ queryKey: publicListKey })
    },
    onSettled: () => client.invalidateQueries({ queryKey: adminKey, exact: true }),
  })
}

export function useTournamentEntries(slug: string) {
  return useQuery({
    queryKey: entryKey(slug),
    queryFn: () => request<TournamentEntry[]>(`${adminPath}/${encodeURIComponent(slug)}/entries`),
    retry: false,
  })
}

export function useRemoveTournamentEntry(slug: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: number) =>
      request<void>(`${adminPath}/${encodeURIComponent(slug)}/entries/${id}`, { method: 'DELETE' }),
    onSettled: () => client.invalidateQueries({ queryKey: entryKey(slug) }),
  })
}

export function useAllTournamentEntries(slugs: readonly string[]) {
  return useQueries({
    queries: slugs.map(slug => ({ queryKey: entryKey(slug), queryFn: () => request<TournamentEntry[]>(`${adminPath}/${encodeURIComponent(slug)}/entries`), retry: false })),
  })
}

export function useSetTournamentEntryAutodartsUsername() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ slug, id, username }: { slug: string; id: number; username: string | null }) =>
      request<void>(`${adminPath}/${encodeURIComponent(slug)}/entries/${id}/autodarts-username`, { method: 'PUT', body: JSON.stringify({ username }) }),
    onSuccess: (_, { slug }) => Promise.all([client.invalidateQueries({ queryKey: entryKey(slug) }), client.invalidateQueries({ queryKey: ['admin', 'pending-results'] })]),
  })
}

export function useUpdateTournamentPair(slug: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ pair, remove }: { pair: TournamentPair; remove?: boolean }) =>
      request<Tournament>(`${adminPath}/${encodeURIComponent(slug)}/pair`, {
        method: 'PUT',
        body: JSON.stringify({ pair, remove }),
      }),
    onSuccess: (event) => {
      client.setQueryData<Tournament[]>(adminKey, events => events?.map(item => item.slug === slug ? event : item))
    },
    onSettled: () => client.invalidateQueries({ queryKey: adminKey, exact: true }),
  })
}
