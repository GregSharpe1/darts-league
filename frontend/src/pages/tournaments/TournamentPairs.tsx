import { useState } from 'react'
import { StateNotice } from '../../components/StateNotice'
import { type Tournament, type TournamentEntry, useUpdateTournamentPair } from '../../lib/tournamentsApi'
import { readError } from '../../lib/utils'

export function TournamentPairs({ event, entries, disabled }: { event: Tournament; entries: TournamentEntry[]; disabled: boolean }) {
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const update = useUpdateTournamentPair(event.slug)
  const pairs = event.pairs ?? []
  const unpaired = entries.filter(entry => !pairs.some(pair => pair.includes(entry.id)))
  const started = Boolean(event.bracket?.length)
  const busy = disabled || update.isPending
  const canAdd = first !== second && [first, second].every(id => unpaired.some(entry => String(entry.id) === id))
  const name = (id: number) => entries.find(entry => entry.id === id)?.display_name

  return (
    <section className="tournament-registration-actions" aria-labelledby="doubles-pairs-heading">
      <h2 id="doubles-pairs-heading">Doubles partners</h2>
      {!started && event.pairing === 'random' ? <p>Partners are drawn at random when you start the tournament.</p> : null}
      {pairs.length > 0 ? (
        <ul className="check-list">
          {pairs.map(pair => (
            <li key={pair[0]}>
              <strong>{pair.map(name).join(' & ')}</strong>
              {!started ? (
                <button type="button" className="ghost-button" disabled={busy} aria-label={`Unpair ${pair.map(name).join(' and ')}`} onClick={() => update.mutate({ pair, remove: true })}>Unpair</button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {!started && event.pairing === 'manual' ? (
        <>
          <p role="status">{unpaired.length} of {entries.length} entrants still need a partner.</p>
          {unpaired.length >= 2 ? (
            <form className="form-preview" onSubmit={submission => {
              submission.preventDefault()
              if (!canAdd || busy) return
              update.mutate({ pair: [Number(first), Number(second)] }, {
                onSuccess: () => {
                  setFirst('')
                  setSecond('')
                },
              })
            }}>
              <div className="field">
                <label htmlFor="doubles-first">First player</label>
                <select id="doubles-first" value={first} disabled={busy} onChange={change => setFirst(change.target.value)}>
                  <option value="">Select a player</option>
                  {unpaired.filter(entry => String(entry.id) !== second).map(entry => (
                    <option key={entry.id} value={entry.id}>{entry.display_name}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="doubles-second">Second player</label>
                <select id="doubles-second" value={second} disabled={busy} onChange={change => setSecond(change.target.value)}>
                  <option value="">Select a player</option>
                  {unpaired.filter(entry => String(entry.id) !== first).map(entry => (
                    <option key={entry.id} value={entry.id}>{entry.display_name}</option>
                  ))}
                </select>
              </div>
              <button type="submit" disabled={busy || !canAdd}>Add pair</button>
            </form>
          ) : null}
          {update.error ? <StateNotice tone="error" message={readError(update.error)} compact /> : null}
        </>
      ) : null}
    </section>
  )
}
