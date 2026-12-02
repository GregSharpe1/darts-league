import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, NavLink, useParams } from 'react-router-dom'
import { ApiError, request } from '../../lib/api'
import { PlayerPhoto } from './PlayerPhoto'

type Placement = {
  position: number
  competition: string
  division?: string
  tournament_slug?: string
  tied?: boolean
}

type LeagueSeason = {
  season_id: number
  player_id: number
  name: string
}

export type Placements = {
  name: string
  display_name?: string
  league: Placement | null
  tournament: Placement | null
  tournament_formats?: Partial<Record<'singles' | 'doubles', Placement | null>>
  league_seasons?: LeagueSeason[]
}

function usePlacements(path: string) {
  return useQuery({
    queryKey: ['player-placements', path],
    queryFn: ({ signal }) => request<Placements>(path, { signal, cache: 'no-store' }),
    retry: false,
  })
}

function ordinal(position: number) {
  const lastTwo = position % 100
  const suffix = lastTwo >= 11 && lastTwo <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[position % 10] ?? 'th')
  return `${position}${suffix}`
}

function PlacementCard({ label, placement, empty }: {
  label: string
  placement: Placement | null
  empty: string
}) {
  return <div className="player-metric">
    <h3>{label}</h3>
    {placement ? <>
      <strong>{placement.tied ? 'Tied ' : ''}{ordinal(placement.position)}</strong>
      <p>{placement.tournament_slug
        ? <Link className="text-link" to={`/tournaments/${placement.tournament_slug}`}>{placement.competition}</Link>
        : <>{placement.competition} / {placement.division}</>}</p>
    </> : <p>{empty}</p>}
  </div>
}

export function PlacementSection({ placements }: { placements: Placements }) {
  const { singles, doubles } = placements.tournament_formats ?? {}
  const hasBothFormats = singles !== undefined && doubles !== undefined
  return <section className="content-panel" aria-labelledby="player-placements-title">
    <h2 id="player-placements-title">Best placements</h2>
    <div className={hasBothFormats ? 'player-best-placements player-best-placements--three' : 'player-best-placements'}>
      <PlacementCard label="League" placement={placements.league} empty="No final league placement yet." />
      {singles !== undefined ? <PlacementCard label="Tournament Singles" placement={singles} empty="No recorded singles finish yet." /> : null}
      {doubles !== undefined ? <PlacementCard label="Tournament Doubles" placement={doubles} empty="No recorded doubles finish yet." /> : null}
      {singles === undefined && doubles === undefined ? (
        <PlacementCard label="Tournament" placement={placements.tournament} empty="No recorded tournament finish yet." />
      ) : null}
    </div>
  </section>
}

function LeagueSeasonNavigation({ seasons, admin = false }: { seasons: LeagueSeason[]; admin?: boolean }) {
  return <nav className="content-panel" aria-labelledby="player-seasons-title">
    <h2 id="player-seasons-title">League seasons</h2>
    <ul className="player-season-links">
      {seasons.map(season => <li key={season.season_id}>
        <NavLink end to={`${admin ? '/admin' : ''}/seasons/${season.season_id}/players/${season.player_id}`}>
          {({ isActive }) => <>
            <span>{season.name}</span>
            {isActive ? <span className="player-season-status" aria-hidden="true">Viewing</span> : null}
          </>}
        </NavLink>
      </li>)}
    </ul>
  </nav>
}

export function LeaguePlayerPlacements({ seasonId, playerId, admin }: { seasonId: string; playerId: string; admin: boolean }) {
  const query = usePlacements(`/api/seasons/${seasonId}/players/${playerId}/placements`)
  if (query.isPending) return <p className="content-panel" role="status">Loading best placements...</p>
  if (query.isError) return <p className="content-panel" role="status">Best placements could not be loaded.</p>
  const seasons = query.data.league_seasons ?? []
  return <>
    {seasons.some(season => String(season.season_id) !== seasonId) ? <LeagueSeasonNavigation seasons={seasons} admin={admin} /> : null}
    <PlacementSection placements={query.data} />
  </>
}

export function PlayerDisplayName({ name, displayName }: { name: string; displayName?: string }) {
  if (!displayName || name.toLowerCase() === displayName.toLowerCase()) return null
  return <p className="player-display-name">{displayName}</p>
}

export function TournamentPlayerPage() {
  const { slug = '', entryId = '' } = useParams()
  const profile = `/api/tournaments/${encodeURIComponent(slug)}/players/${encodeURIComponent(entryId)}`
  const query = usePlacements(`${profile}/placements`)
  const latestSeason = query.data?.league_seasons?.at(-1)
  if (latestSeason) {
    return <Navigate replace to={`/seasons/${latestSeason.season_id}/players/${latestSeason.player_id}`} />
  }
  return <div className="player-page">
    <header className="player-page-heading"><Link className="text-link" to="/players">Player stats</Link></header>
    {query.isPending ? <p className="content-panel" role="status">Loading player statistics...</p> :
      query.isError ? <div className="content-panel" role="status">
        <h1>{query.error instanceof ApiError && query.error.status === 404 ? 'Player not found' : 'Player statistics unavailable'}</h1>
      </div> : <>
        <div className="player-hero content-panel">
          <div className="player-hero-heading">
            <div className="player-hero-title">
              <h1>{query.data.name}</h1>
              <PlayerDisplayName name={query.data.name} displayName={query.data.display_name} />
            </div>
            <PlayerPhoto key={profile} endpoint={`${profile}/photo`} name={query.data.name} />
          </div>
        </div>
        <PlacementSection placements={query.data} />
      </>}
  </div>
}
