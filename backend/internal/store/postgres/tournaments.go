package postgres

import (
	"context"
	"errors"

	"github.com/greg/darts-league/backend/internal/league"
	"github.com/greg/darts-league/backend/internal/tournament"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const tournamentColumns = `slug, name, to_char(starts_on, 'YYYY-MM-DD'), COALESCE(to_char(ends_on, 'YYYY-MM-DD'), ''), registration_open, bracket, game_variant, legs_to_win, pairing, pairs`
const tournamentEntryColumns = `id, display_name, nickname, registered_at, COALESCE(autodarts_username, '')`

func scanTournament(row pgx.Row) (tournament.Event, error) {
	var event tournament.Event
	err := row.Scan(&event.Slug, &event.Name, &event.StartsOn, &event.EndsOn, &event.RegistrationOpen, &event.Bracket, &event.GameVariant, &event.LegsToWin, &event.Pairing, &event.Pairs)
	if errors.Is(err, pgx.ErrNoRows) {
		err = tournament.ErrNotFound
	}
	return event, err
}

func (s *Store) CreateTournament(ctx context.Context, event tournament.Event) (tournament.Event, error) {
	created, err := scanTournament(s.pool.QueryRow(ctx, `
		INSERT INTO tournaments (slug, name, starts_on, ends_on, game_variant, legs_to_win, pairing)
		VALUES ($1, $2, $3::text::date, NULLIF($4, '')::date, $5, $6, $7) ON CONFLICT (slug) DO NOTHING
		RETURNING `+tournamentColumns, event.Slug, event.Name, event.StartsOn, event.EndsOn, event.GameVariant, event.LegsToWin, event.Pairing))
	if errors.Is(err, tournament.ErrNotFound) {
		err = tournament.ErrDuplicateSlug
	}
	return created, err
}

func (s *Store) GetTournament(ctx context.Context, slug string) (tournament.Event, error) {
	return scanTournament(s.pool.QueryRow(ctx, `
		SELECT `+tournamentColumns+` FROM tournaments WHERE slug = $1`, slug))
}

func (s *Store) ListTournaments(ctx context.Context) ([]tournament.Event, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+tournamentColumns+` FROM tournaments ORDER BY starts_on DESC, slug COLLATE "C"`)
	if err != nil {
		return nil, err
	}
	events, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (tournament.Event, error) { return scanTournament(row) })
	if events == nil && err == nil {
		events = []tournament.Event{}
	}
	return events, err
}

func (s *Store) DeleteTournament(ctx context.Context, slug string) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	event, err := lockTournament(ctx, tx, slug)
	if err != nil {
		return err
	}
	if !event.CanDelete() {
		return tournament.ErrDeleteLocked
	}
	if _, err := tx.Exec(ctx, `DELETE FROM tournament_entries WHERE tournament_slug = $1`, slug); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM tournaments WHERE slug = $1`, slug); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *Store) SetTournamentRegistration(ctx context.Context, slug string, open bool) (tournament.Event, error) {
	event, err := scanTournament(s.pool.QueryRow(ctx, `
		UPDATE tournaments SET registration_open = $2 WHERE slug = $1 AND bracket IS NULL
		RETURNING `+tournamentColumns, slug, open))
	if errors.Is(err, tournament.ErrNotFound) {
		if _, lookupErr := s.GetTournament(ctx, slug); lookupErr == nil {
			return tournament.Event{}, tournament.ErrTournamentStarted
		} else {
			return tournament.Event{}, lookupErr
		}
	}
	return event, err
}

func (s *Store) StartTournament(ctx context.Context, slug string) (tournament.Event, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return tournament.Event{}, err
	}
	defer tx.Rollback(ctx)
	event, err := lockTournament(ctx, tx, slug)
	if err != nil || len(event.Bracket) != 0 {
		return event, err
	}
	entries, err := listTournamentEntries(ctx, tx, slug)
	if err != nil {
		return tournament.Event{}, err
	}
	event, err = event.Publish(entries)
	if err != nil {
		return tournament.Event{}, err
	}
	event, err = scanTournament(tx.QueryRow(ctx, `
		UPDATE tournaments SET bracket = $2, pairs = $3 WHERE slug = $1
		RETURNING `+tournamentColumns, slug, event.Bracket, event.Pairs))
	if err != nil {
		return tournament.Event{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return tournament.Event{}, err
	}
	return event, nil
}

func (s *Store) UpdateTournamentFormat(ctx context.Context, slug string, format tournament.MatchFormat) (tournament.Event, error) {
	event, err := scanTournament(s.pool.QueryRow(ctx, `
		UPDATE tournaments SET game_variant = $2, legs_to_win = $3 WHERE slug = $1 AND bracket IS NULL
		RETURNING `+tournamentColumns, slug, format.GameVariant, format.LegsToWin))
	if errors.Is(err, tournament.ErrNotFound) {
		if _, err := s.GetTournament(ctx, slug); err != nil {
			return tournament.Event{}, err
		}
		return tournament.Event{}, tournament.ErrFormatLocked
	}
	return event, err
}

func (s *Store) UpdateTournamentEndDate(ctx context.Context, slug, endsOn string) (tournament.Event, error) {
	return scanTournament(s.pool.QueryRow(ctx, `
		UPDATE tournaments SET ends_on = NULLIF($2, '')::date WHERE slug = $1
		RETURNING `+tournamentColumns, slug, endsOn))
}

func lockTournament(ctx context.Context, tx pgx.Tx, slug string) (tournament.Event, error) {
	return scanTournament(tx.QueryRow(ctx, `
		SELECT `+tournamentColumns+` FROM tournaments WHERE slug = $1 FOR UPDATE`, slug))
}

func scanTournamentEntry(row pgx.Row) (tournament.Entry, error) {
	var entry tournament.Entry
	err := row.Scan(&entry.ID, &entry.DisplayName, &entry.Nickname, &entry.RegisteredAt, &entry.AutodartsUsername)
	entry.RegisteredAt = entry.RegisteredAt.UTC()
	return entry, err
}

func (s *Store) CreateTournamentEntry(ctx context.Context, slug string, entry tournament.Entry) (tournament.Entry, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return tournament.Entry{}, err
	}
	defer tx.Rollback(ctx)

	// Keep the registration check and entry insert ordered with admin open/close updates.
	event, err := lockTournament(ctx, tx, slug)
	if err != nil {
		return tournament.Entry{}, err
	}
	if err := event.CheckIndividualRegistration(); err != nil {
		return tournament.Entry{}, err
	}

	created, err := insertTournamentEntry(ctx, tx, slug, entry)
	if err != nil {
		return tournament.Entry{}, err
	}
	return created, tx.Commit(ctx)
}

func (s *Store) CreateTournamentTeam(ctx context.Context, slug string, entries [2]tournament.Entry) ([2]tournament.Entry, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return [2]tournament.Entry{}, err
	}
	defer tx.Rollback(ctx)
	event, err := lockTournament(ctx, tx, slug)
	if err != nil {
		return [2]tournament.Entry{}, err
	}
	if err := event.CheckTeamRegistration(); err != nil {
		return [2]tournament.Entry{}, err
	}
	var created [2]tournament.Entry
	for i, entry := range entries {
		created[i], err = insertTournamentEntry(ctx, tx, slug, entry)
		if err != nil {
			return [2]tournament.Entry{}, err
		}
	}
	event.Pairs = append(event.Pairs, tournament.Pair{created[0].ID, created[1].ID})
	if _, err := tx.Exec(ctx, `UPDATE tournaments SET pairs = $2 WHERE slug = $1`, slug, event.Pairs); err != nil {
		return [2]tournament.Entry{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return [2]tournament.Entry{}, err
	}
	return created, nil
}

func insertTournamentEntry(ctx context.Context, tx pgx.Tx, slug string, entry tournament.Entry) (tournament.Entry, error) {
	if entry.ReturningIdentityID > 0 {
		if err := verifyReturningIdentity(ctx, tx, entry.ReturningIdentityID, 0, slug); err != nil {
			return tournament.Entry{}, err
		}
	}
	created, err := scanTournamentEntry(tx.QueryRow(ctx, `
		INSERT INTO tournament_entries (tournament_slug, display_name, display_name_normalized, nickname, registered_at, identity_id)
		VALUES ($1, $2, $3, $4, $5, COALESCE(NULLIF($6::bigint, 0), nextval('player_identity_id_seq')))
		ON CONFLICT DO NOTHING
		RETURNING `+tournamentEntryColumns, slug, entry.DisplayName, league.NormalizeDisplayName(entry.DisplayName), entry.Nickname, entry.RegisteredAt, entry.ReturningIdentityID))
	if errors.Is(err, pgx.ErrNoRows) {
		return tournament.Entry{}, league.ErrDuplicatePlayerName
	}
	return created, err
}

func (s *Store) ListTournamentEntries(ctx context.Context, slug string) ([]tournament.Entry, error) {
	if _, err := s.GetTournament(ctx, slug); err != nil {
		return nil, err
	}
	return listTournamentEntries(ctx, s.pool, slug)
}

func listTournamentEntries(ctx context.Context, db database, slug string) ([]tournament.Entry, error) {
	rows, err := db.Query(ctx, `
		SELECT `+tournamentEntryColumns+` FROM tournament_entries WHERE tournament_slug = $1 ORDER BY id`, slug)
	if err != nil {
		return nil, err
	}
	entries, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (tournament.Entry, error) { return scanTournamentEntry(row) })
	if entries == nil && err == nil {
		entries = []tournament.Entry{}
	}
	return entries, err
}

func (s *Store) SetTournamentEntryAutodartsUsername(ctx context.Context, slug string, id int64, username *string) error {
	if _, err := s.GetTournament(ctx, slug); err != nil {
		return err
	}
	tag, err := s.pool.Exec(ctx, `UPDATE tournament_entries SET autodarts_username = $3 WHERE tournament_slug = $1 AND id = $2`, slug, id, username)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return league.ErrAutodartsUsernameConflict
	}
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return tournament.ErrEntryNotFound
	}
	return nil
}

func (s *Store) DeleteTournamentEntry(ctx context.Context, slug string, id int64) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	event, err := lockTournament(ctx, tx, slug)
	if err != nil {
		return err
	}
	if len(event.Bracket) != 0 {
		return tournament.ErrTournamentStarted
	}
	tag, err := tx.Exec(ctx, `DELETE FROM tournament_entries WHERE tournament_slug = $1 AND id = $2`, slug, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return tournament.ErrEntryNotFound
	}
	if len(event.Pairs) != 0 {
		event.RemoveEntryPair(id)
		if _, err := tx.Exec(ctx, `UPDATE tournaments SET pairs = $2 WHERE slug = $1`, slug, event.Pairs); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (s *Store) UpdateTournamentPair(ctx context.Context, slug string, pair tournament.Pair, remove bool) (tournament.Event, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return tournament.Event{}, err
	}
	defer tx.Rollback(ctx)
	event, err := lockTournament(ctx, tx, slug)
	if err != nil {
		return tournament.Event{}, err
	}
	entries, err := listTournamentEntries(ctx, tx, slug)
	if err != nil {
		return tournament.Event{}, err
	}
	if err := event.UpdatePair(entries, pair, remove); err != nil {
		return tournament.Event{}, err
	}
	if _, err := tx.Exec(ctx, `UPDATE tournaments SET pairs = $2 WHERE slug = $1`, slug, event.Pairs); err != nil {
		return tournament.Event{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return tournament.Event{}, err
	}
	return event, nil
}
