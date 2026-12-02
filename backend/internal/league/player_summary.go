package league

import (
	"context"
	"errors"
	"time"
)

// PlayerSummary combines raw match evidence before calculating ratios.
type PlayerSummary struct {
	acc playerStatisticsAccumulator
}

func NewPlayerSummary() *PlayerSummary {
	return &PlayerSummary{acc: playerStatisticsAccumulator{result: &PlayerStatistics{}, summaryOnly: true}}
}

func (s *PlayerSummary) AddMatch(playerID int64, won bool, legsFor, legsAgainst int, average *float64, source *ImportRecord) {
	if source != nil {
		s.acc.result.PlayerID = playerID
		if average == nil {
			for _, player := range source.Import.Players {
				if source.Mapping[player.ID] == playerID {
					average = player.Average()
					break
				}
			}
		}
		s.acc.addImport(*source, 0)
	}
	s.acc.addMatch(PlayerStatisticsMatch{Won: won, LegsFor: legsFor, LegsAgainst: legsAgainst, MatchAverage: average})
}

func (s *PlayerSummary) Totals() PlayerTotals {
	s.acc.finish()
	return s.acc.result.PlayerTotals
}

// VisitPublicPlayerMatches reads only this player's import evidence. The full
// schedule is still used to enforce the existing weekly reveal rules.
func VisitPublicPlayerMatches(ctx context.Context, store Store, playerID int64, fixtures []Fixture, results []Result, now time.Time, visit func(Fixture, Result, *ImportRecord)) error {
	return visitPublicMatches(ctx, store, fixtures, results, now, func(f Fixture) bool {
		return f.PlayerOneID == playerID || f.PlayerTwoID == playerID
	}, visit)
}

func visitPublicMatches(ctx context.Context, store Store, fixtures []Fixture, results []Result, now time.Time, include func(Fixture) bool, visit func(Fixture, Result, *ImportRecord)) error {
	imports, ok := store.(ApprovalStore)
	if !ok {
		return ErrImportStoreRequired
	}
	loc, err := time.LoadLocation("Europe/London")
	if err != nil {
		return err
	}
	visible := publicStatisticsFixtures(fixtures, now, loc)
	byFixture := make(map[int64]Result, len(results))
	for _, result := range results {
		byFixture[result.FixtureID] = result
	}
	for _, fixture := range fixtures {
		if !include(fixture) || !visible[fixture.ID] {
			continue
		}
		result, ok := byFixture[fixture.ID]
		if !ok {
			continue
		}
		source, err := imports.ImportByFixture(ctx, fixture.ID)
		switch {
		case errors.Is(err, ErrPendingResultNotFound):
			visit(fixture, result, nil)
		case err != nil:
			return err
		case statisticsSourceMatches(source, fixture, result):
			visit(fixture, result, &source)
		}
	}
	return nil
}
