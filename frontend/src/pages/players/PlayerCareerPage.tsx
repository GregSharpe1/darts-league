import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { ApiError, request } from '../../lib/api'
import type { PlayerProfile } from '../../lib/playerDirectory'
import type { PlayerTotals } from '../../lib/playerStatistics'
import { PlacementSection, PlayerDisplayName, type Placements } from './PlayerPlacements'
import { PlayerPhoto } from './PlayerPhoto'
import { PlayerScoringMetrics } from './PlayerStatisticsView'
import './PlayerPage.css'

type CompetitionSummary = {
  competition: string
  totals: PlayerTotals
  placement: { position: number; tied?: boolean } | null
} & ({ season_id: number; player_id: number } | { tournament_slug: string; entry_id: number })

type Career = {
  profile: PlayerProfile
  totals: PlayerTotals
  placements: Placements
  competitions: CompetitionSummary[]
}

export function PlayerCareerPage() {
  const { identityId = '' } = useParams()
  const career = useQuery({
    queryKey: ['player-career', identityId],
    queryFn: ({ signal }) => request<Career>(`/api/players/${encodeURIComponent(identityId)}`, { signal, cache: 'no-store' }),
    retry: false,
  })
  const data = career.data
  const missing = career.error instanceof ApiError && career.error.status === 404
  return <section className="player-page" aria-label="Player career statistics">
    <div className="player-page-heading"><Link className="text-link" to="/players">Player stats</Link></div>
    {career.isPending ? <p role="status" className="content-panel">Loading player statistics...</p> : data ? (
      <>
        <div className="player-hero content-panel">
          <div className="player-hero-heading">
            <div className="player-hero-title">
              <h1>{data.profile.name}</h1>
              <PlayerDisplayName name={data.profile.name} displayName={data.profile.display_name} />
              <p>Career stats across leagues and tournaments.</p>
            </div>
            <PlayerPhoto name={data.profile.name} endpoint={'season_id' in data.profile
              ? `/api/seasons/${data.profile.season_id}/players/${data.profile.player_id}/photo`
              : `/api/tournaments/${encodeURIComponent(data.profile.tournament_slug)}/players/${data.profile.entry_id}/photo`} />
          </div>
          <dl className="player-record">
            {([
              ['Played', data.totals.played], ['Won', data.totals.won], ['Lost', data.totals.lost],
              ['League points', data.totals.points], ['Legs for', data.totals.legs_for],
              ['Legs against', data.totals.legs_against], ['Leg difference', data.totals.leg_difference],
            ] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </div>
        <PlacementSection placements={data.placements} />
        <PlayerScoringMetrics totals={data.totals} />
        <section className="content-panel" aria-labelledby="career-competitions">
          <h2 id="career-competitions">Competitions</h2>
          <ul className="player-directory-results">
            {data.competitions.map(competition => {
              const path = 'season_id' in competition
                ? `/seasons/${competition.season_id}/players/${competition.player_id}`
                : `/tournaments/${encodeURIComponent(competition.tournament_slug)}`
              const { played, won, lost } = competition.totals
              return <li key={path}>
                <Link className="text-link" to={path}>
                  <strong>{competition.competition}</strong>
                  <span>{played} played / {won} won / {lost} lost</span>
                </Link>
              </li>
            })}
          </ul>
        </section>
      </>
    ) : <div className="content-panel" role="status">
      <h1>{missing ? 'Player not found' : 'Player statistics unavailable'}</h1>
      {missing ? null : <button type="button" onClick={() => void career.refetch()}>Try again</button>}
    </div>}
  </section>
}
