package postgres

import (
	"context"
	"errors"

	"github.com/greg/darts-league/backend/internal/league"
	"github.com/jackc/pgx/v5"
)

func (s *Store) ProfilePhoto(ctx context.Context, seasonID, playerID int64) ([]byte, error) {
	var photo []byte
	err := s.pool.QueryRow(ctx, `
		SELECT f.photo FROM players p LEFT JOIN player_profile_photos f USING (identity_id)
		WHERE p.season_id = $1 AND p.id = $2
	`, seasonID, playerID).Scan(&photo)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, league.ErrPlayerNotFound
	}
	return photo, err
}

func (s *Store) SetProfilePhoto(ctx context.Context, seasonID, playerID int64, photo []byte) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var id int64
	err = tx.QueryRow(ctx, `SELECT identity_id FROM players WHERE season_id = $1 AND id = $2 FOR SHARE`, seasonID, playerID).Scan(&id)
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
