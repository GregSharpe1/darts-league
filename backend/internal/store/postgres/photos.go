package postgres

import (
	"context"
	"errors"

	"github.com/greg/darts-league/backend/internal/league"
	"github.com/greg/darts-league/backend/internal/playerstats"
	"github.com/jackc/pgx/v5"
)

func photoIdentityQuery(ref playerstats.PhotoEntry) (string, any) {
	if ref.TournamentSlug != "" {
		return `SELECT e.identity_id FROM tournament_entries e JOIN tournaments t ON t.slug = e.tournament_slug
			WHERE e.tournament_slug = $1 AND e.id = $2 AND t.bracket NOT IN ('[]'::jsonb, 'null'::jsonb)`, ref.TournamentSlug
	}
	return `SELECT e.identity_id FROM players e WHERE e.season_id = $1 AND e.id = $2`, ref.SeasonID
}

func (s *Store) ProfilePhoto(ctx context.Context, ref playerstats.PhotoEntry) ([]byte, error) {
	query, scope := photoIdentityQuery(ref)
	var photo []byte
	err := s.pool.QueryRow(ctx, `
		SELECT f.photo FROM (`+query+`) e LEFT JOIN player_profile_photos f USING (identity_id)
	`, scope, ref.EntryID).Scan(&photo)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, league.ErrPlayerNotFound
	}
	return photo, err
}

func (s *Store) SetProfilePhoto(ctx context.Context, ref playerstats.PhotoEntry, photo []byte) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var id int64
	query, scope := photoIdentityQuery(ref)
	err = tx.QueryRow(ctx, query+" FOR SHARE OF e", scope, ref.EntryID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return league.ErrPlayerNotFound
	}
	if err != nil {
		return err
	}
	if photo == nil {
		_, err = tx.Exec(ctx, `DELETE FROM player_profile_photos WHERE identity_id = $1`, id)
	} else {
		_, err = tx.Exec(ctx, `INSERT INTO player_profile_photos (identity_id, photo) VALUES ($1, $2)
			ON CONFLICT (identity_id) DO UPDATE SET photo = EXCLUDED.photo`, id, photo)
	}
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}
