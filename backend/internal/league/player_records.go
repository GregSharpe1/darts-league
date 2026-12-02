package league

import (
	"context"
	"time"
)

// publicStatisticsFixtures enforces both the week's reveal and each fixture's
// reveal, even when older schedules contain inconsistent dates within a week.
func publicStatisticsFixtures(fixtures []Fixture, now time.Time, loc *time.Location) map[int64]bool {
	visible := make(map[int64]bool, len(fixtures))
	currentWeek := CurrentPublicWeek(fixtures, now, loc)
	for _, week := range GroupFixturesByWeek(fixtures, loc) {
		if week.WeekNumber > currentWeek || now.Before(week.RevealAt) {
			continue
		}
		for _, fixture := range week.Fixtures {
			if CurrentPublicWeek([]Fixture{fixture}, now, loc) >= fixture.WeekNumber {
				visible[fixture.ID] = true
			}
		}
	}
	return visible
}

// VisitPublicRecordMatches streams publicly revealed league scores and matches
// them to active import evidence using the same checks as player history.
func VisitPublicRecordMatches(ctx context.Context, store Store, seasonID int64, now time.Time, visit func(Fixture, Result, *ImportRecord)) error {
	fixtures, err := store.ListFixturesBySeason(ctx, seasonID)
	if err != nil {
		return err
	}
	results, err := store.ListResultsBySeason(ctx, seasonID)
	if err != nil {
		return err
	}
	return visitPublicMatches(ctx, store, fixtures, results, now, func(f Fixture) bool {
		return f.SeasonID == seasonID
	}, visit)
}
