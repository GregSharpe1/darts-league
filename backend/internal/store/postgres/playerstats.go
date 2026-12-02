package postgres

import (
	"context"

	"github.com/greg/darts-league/backend/internal/league"
	"github.com/jackc/pgx/v5"
)

func (s *Store) ListSeasons(ctx context.Context) ([]league.Season, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, name, status, timezone, started_at, game_variant, legs_to_win, games_per_week
		FROM seasons
		ORDER BY id DESC
	`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (league.Season, error) {
		var season league.Season
		err := row.Scan(&season.ID, &season.Name, &season.Status, &season.Timezone, &season.StartedAt, &season.GameVariant, &season.LegsToWin, &season.GamesPerWeek)
		return season, err
	})
}

// ListCareerFixtures includes all matches in the player's division, any of
// their matches outside it, and the earliest fixture in each season week.
// The latter preserves the public reveal calculation without reading every division.
func (s *Store) ListCareerFixtures(ctx context.Context, seasonID, divisionID, playerID int64) ([]league.Fixture, error) {
	rows, err := s.pool.Query(ctx, `
		WITH season_fixtures AS MATERIALIZED (
			SELECT id, season_id, division_id, week_number, scheduled_at, player_one_id, player_two_id, game_variant, legs_to_win, status
			FROM fixtures WHERE season_id = $1
		), week_start AS (
			SELECT DISTINCT ON (week_number) id FROM season_fixtures ORDER BY week_number, scheduled_at, id
		)
		SELECT * FROM season_fixtures
		WHERE division_id = $2 OR player_one_id = $3 OR player_two_id = $3 OR id IN (SELECT id FROM week_start)
		ORDER BY week_number, scheduled_at, id`, seasonID, divisionID, playerID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (league.Fixture, error) {
		var f league.Fixture
		err := row.Scan(&f.ID, &f.SeasonID, &f.DivisionID, &f.WeekNumber, &f.ScheduledAt, &f.PlayerOneID, &f.PlayerTwoID, &f.GameVariant, &f.LegsToWin, &f.Status)
		return f, err
	})
}
