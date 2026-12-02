import { Link } from 'react-router-dom'
import type { BracketMatch, BracketSlot, Tournament } from '../../lib/tournamentsApi'
import { PlayerAvatar } from '../players/PlayerAvatar'
import './tournamentBracket.css'

function slotLabel(slot: BracketSlot) {
  if (slot.bye) return 'Bye'
  if (slot.player) return slot.player
  if (slot.winner_of) return `Winner of match ${slot.winner_of}`
  return undefined
}

function roundLabel(matchCount: number) {
  if (matchCount === 1) return 'Final'
  if (matchCount === 2) return 'Semi-finals'
  if (matchCount === 4) return 'Quarter-finals'
  return `Round of ${matchCount * 2}`
}

export function TournamentBracket({ slug, rounds, pairing, teams, identities }: {
  slug: string
  rounds: BracketMatch[][]
  pairing?: Tournament['pairing']
  teams?: Tournament['bracket_teams']
  identities?: Tournament['player_identities']
}) {
  const tournamentPath = `/tournaments/${encodeURIComponent(slug)}`
  const final = rounds.at(-1)?.[0]
  const champion = final?.winner_id ? final.slots.find(slot => slot.entry_id === final.winner_id) : undefined

  function renderSlot(slot: BracketSlot) {
    if (!slot.entry_id || !slot.player) return slotLabel(slot)
    const players = pairing ? teams?.[slot.entry_id] : [{ entry_id: slot.entry_id, name: slot.player }]
    if (!players) return slot.player
    return <span className="tournament-bracket-entrants">
      {players.map(player => (
        <Link key={player.entry_id} className="text-link tournament-bracket-entrant"
          to={identities?.[player.entry_id] ? `/players/${identities[player.entry_id]}` : `/players${tournamentPath}/${player.entry_id}`}>
          <PlayerAvatar src={`/api${tournamentPath}/players/${player.entry_id}/photo`}
            className="tournament-bracket-avatar" lazy />
          <span>{player.name}</span>
        </Link>
      ))}
    </span>
  }

  return (
    <section className="content-panel tournament-bracket-panel" aria-labelledby="knockout-bracket">
      <h2 id="knockout-bracket">Knockout bracket</h2>
      {champion && <div className="tournament-bracket-winner"><strong>Winner:</strong>{renderSlot(champion)}</div>}
      {rounds.length > 1 ? <p className="tournament-bracket-scroll-note">Scroll across to see later rounds.</p> : null}
      <div className="tournament-bracket" role="region" aria-label="Knockout rounds" tabIndex={0}>
        {rounds.map((round) => (
          <section className="tournament-bracket-round" key={round[0].number}>
            <h3>{roundLabel(round.length)}</h3>
            <ol>
              {round.map((match) => (
                <li key={match.number}>
                  <span className="tournament-bracket-match-label">{match.slots.some((slot) => slot.bye) ? 'Automatic advance' : `Match ${match.number}`}</span>
                  {match.slots.map((slot, index) => (
                    <div className={slot.player ? 'tournament-bracket-player' : 'fixture-meta'} key={index}><span>{renderSlot(slot)}</span>{match.legs && <b>{match.legs[index]}</b>}</div>
                  ))}
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </section>
  )
}
