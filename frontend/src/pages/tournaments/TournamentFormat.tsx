import type { Tournament } from '../../lib/tournamentsApi'

export function TournamentFormat({ format }: { format: Pick<Tournament, 'pairing' | 'game_variant' | 'legs_to_win'> }) {
  return <p>{format.pairing ? 'Doubles | ' : ''}{format.game_variant}, first to {format.legs_to_win} {format.legs_to_win === 1 ? 'leg' : 'legs'}</p>
}
