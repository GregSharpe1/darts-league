import { Link } from 'react-router-dom'
import type { Division, Player } from '../../lib/api'
import { formatWhen } from '../../lib/api'

export function PlayerRoster({
  seasonId,
  players,
  divisions,
  canAssign,
  canDelete,
  onDelete,
  onAssign,
  isDeleting,
  isAssigning,
}: {
  seasonId: number | undefined
  players: Player[]
  divisions: Division[]
  canAssign: boolean
  canDelete: boolean
  onDelete: (playerId: number) => Promise<unknown>
  onAssign: (playerId: number, divisionId?: number) => Promise<unknown>
  isDeleting: boolean
  isAssigning: boolean
}) {
  const divisionNameByID = new Map(divisions.map((division) => [division.id, division.name]))

  return (
    <ul className="check-list">
      {players.map((player) => (
        <li key={player.id}>
          <div>
            <strong>{seasonId ? <Link className="text-link" to={`/admin/seasons/${seasonId}/players/${player.id}`}>{player.admin_label}</Link> : player.admin_label}</strong>
            <div className="fixture-meta">Registered {player.registered_at ? formatWhen(player.registered_at) : 'recently'}</div>
            <div className="fixture-meta">
              {player.division_id ? `Assigned to ${divisionNameByID.get(player.division_id) ?? 'division'}` : 'Waitlist / inactive'}
            </div>
          </div>
          {canAssign || canDelete ? (
            <div className="toolbar-actions">
              {canAssign ? (
                <div className="field roster-assignment-field">
                  <select
                    className="roster-assignment-select"
                    aria-label={`${player.admin_label} division`}
                    value={player.division_id ?? ''}
                    onChange={(event) => onAssign(player.id, event.target.value ? Number(event.target.value) : undefined)}
                    disabled={isAssigning}
                  >
                    <option value="">Waitlist / inactive</option>
                    {divisions.map((division) => (
                      <option key={division.id} value={division.id}>{division.name}</option>
                    ))}
                  </select>
                </div>
              ) : null}
              {canDelete ? (
                <button className="ghost-button" type="button" onClick={() => onDelete(player.id)} disabled={isDeleting}>{isDeleting ? 'Deleting...' : 'Delete'}</button>
              ) : null}
            </div>
          ) : (
            <span className="fixture-meta">Roster locked</span>
          )}
        </li>
      ))}
    </ul>
  )
}
