package playerstats

import (
	"context"
	"errors"
	"slices"
	"strconv"

	"github.com/greg/darts-league/backend/internal/league"
	"github.com/greg/darts-league/backend/internal/tournament"
)

type Career struct {
	Profile      Profile              `json:"profile"`
	Totals       league.PlayerTotals  `json:"totals"`
	Placements   Placements           `json:"placements"`
	Competitions []CompetitionSummary `json:"competitions"`
}

type CompetitionSummary struct {
	Competition    string              `json:"competition"`
	SeasonID       int64               `json:"season_id,omitempty"`
	PlayerID       int64               `json:"player_id,omitempty"`
	TournamentSlug string              `json:"tournament_slug,omitempty"`
	EntryID        int64               `json:"entry_id,omitempty"`
	Totals         league.PlayerTotals `json:"totals"`
	Placement      *Placement          `json:"placement"`
}

type careerSnapshotStore interface {
	ReadCareerSnapshot(context.Context, func(league.Store, tournament.Store, IdentityStore) error) error
}

type identityEntriesStore interface {
	EntriesForIdentity(context.Context, int64) ([]IdentityEntry, error)
}

func (s Service) ForIdentity(ctx context.Context, identityID int64) (Career, error) {
	if identityID <= 0 {
		return Career{}, league.ErrPlayerNotFound
	}
	if snapshot, ok := s.League.(careerSnapshotStore); ok {
		var career Career
		err := snapshot.ReadCareerSnapshot(ctx, func(leagues league.Store, tournaments tournament.Store, identities IdentityStore) error {
			var err error
			career, err = (Service{League: leagues, Tournament: tournaments, Identities: identities, Now: s.Now}).readCareer(ctx, identityID)
			return err
		})
		return career, err
	}
	return s.readCareer(ctx, identityID)
}

func (s Service) careerEntries(ctx context.Context, id int64) ([]IdentityEntry, error) {
	if store, ok := s.Identities.(identityEntriesStore); ok {
		return store.EntriesForIdentity(ctx, id)
	}
	snapshot, err := s.Identities.IdentitySnapshot(ctx)
	if err != nil {
		return nil, err
	}
	return slices.DeleteFunc(snapshot.Entries, func(entry IdentityEntry) bool { return entry.IdentityID != id }), nil
}

func (s Service) readCareer(ctx context.Context, id int64) (Career, error) {
	entries, err := s.careerEntries(ctx, id)
	if err != nil {
		return Career{}, err
	}
	if len(entries) == 0 {
		return Career{}, league.ErrPlayerNotFound
	}
	result := Career{
		Placements:   Placements{LeagueSeasons: []LeagueSeasonLink{}, TournamentFormats: make(map[string]*Placement)},
		Competitions: []CompetitionSummary{},
	}
	total := league.NewPlayerSummary()
	if err := s.addCareerLeagues(ctx, id, entries, total, &result); err != nil {
		return Career{}, err
	}
	leaguePoints := total.Totals().Points
	if err := s.addCareerTournaments(ctx, id, entries, total, &result); err != nil {
		return Career{}, err
	}
	if result.Profile.IdentityID == 0 {
		return Career{}, league.ErrPlayerNotFound
	}
	result.Totals = total.Totals()
	result.Totals.Points = leaguePoints
	result.Placements.Name, result.Placements.DisplayName = result.Profile.Name, result.Profile.DisplayName
	return result, nil
}

func (s Service) addCareerLeagues(ctx context.Context, id int64, entries []IdentityEntry, career *league.PlayerSummary, result *Career) error {
	playerIDs := make(map[string]int64)
	for _, entry := range entries {
		if entry.Kind == "league" {
			playerIDs[entry.Scope] = entry.EntryID
		}
	}
	if len(playerIDs) == 0 {
		return nil
	}
	seasons, err := s.League.ListSeasons(ctx)
	if err != nil {
		return err
	}
	now := s.Now()
	for _, season := range seasons {
		playerID := playerIDs[strconv.FormatInt(season.ID, 10)]
		if playerID == 0 || season.RegistrationOpen() {
			continue
		}
		players, err := s.League.ListPlayersBySeason(ctx, season.ID)
		if err != nil {
			return err
		}
		i := slices.IndexFunc(players, func(p league.Player) bool { return p.ID == playerID })
		if i < 0 || players[i].Status != league.PlayerStatusAssigned || players[i].DivisionID == nil {
			continue
		}
		player := players[i]
		fixtures, err := s.careerFixtures(ctx, season.ID, *player.DivisionID, playerID)
		if err != nil {
			return err
		}
		results, err := s.League.ListResultsByDivision(ctx, *player.DivisionID)
		if err == nil && slices.ContainsFunc(fixtures, func(f league.Fixture) bool {
			return f.DivisionID != *player.DivisionID && (f.PlayerOneID == playerID || f.PlayerTwoID == playerID)
		}) {
			results, err = s.League.ListResultsBySeason(ctx, season.ID)
		}
		if err != nil {
			return err
		}
		summary := league.NewPlayerSummary()
		err = league.VisitPublicPlayerMatches(ctx, s.League, playerID, fixtures, results, now, func(f league.Fixture, r league.Result, source *league.ImportRecord) {
			forLegs, againstLegs, average := r.PlayerOneLegs, r.PlayerTwoLegs, r.PlayerOneAverage
			if f.PlayerTwoID == playerID {
				forLegs, againstLegs, average = r.PlayerTwoLegs, r.PlayerOneLegs, r.PlayerTwoAverage
			}
			summary.AddMatch(playerID, r.WinnerID == playerID, forLegs, againstLegs, average, source)
			career.AddMatch(playerID, r.WinnerID == playerID, forLegs, againstLegs, average, source)
		})
		if err != nil {
			return err
		}
		competition := CompetitionSummary{Competition: season.Name, SeasonID: season.ID, PlayerID: playerID, Totals: summary.Totals()}
		if season.Status == league.SeasonStatusCompleted {
			divisionFixtures := slices.DeleteFunc(fixtures, func(f league.Fixture) bool { return f.DivisionID != *player.DivisionID })
			placement, err := s.leagueFinishFromResults(ctx, season, player, players, divisionFixtures, results, now)
			if err != nil {
				return err
			}
			competition.Placement = placement
			if placement != nil && (result.Placements.League == nil || placement.Position < result.Placements.League.Position) {
				result.Placements.League = placement
			}
		}
		result.Competitions = append(result.Competitions, competition)
		result.Placements.LeagueSeasons = append(result.Placements.LeagueSeasons, LeagueSeasonLink{SeasonID: season.ID, PlayerID: playerID, Name: season.Name})
		if result.Profile.IdentityID == 0 {
			result.Profile = Profile{IdentityID: id, Name: player.PreferredName(), DisplayName: player.DisplayName, Competition: season.Name, SeasonID: season.ID, PlayerID: playerID}
		}
	}
	return nil
}

func (s Service) careerFixtures(ctx context.Context, seasonID, divisionID, playerID int64) ([]league.Fixture, error) {
	if store, ok := s.League.(interface {
		ListCareerFixtures(context.Context, int64, int64, int64) ([]league.Fixture, error)
	}); ok {
		return store.ListCareerFixtures(ctx, seasonID, divisionID, playerID)
	}
	return s.League.ListFixturesBySeason(ctx, seasonID)
}

func (s Service) addCareerTournaments(ctx context.Context, id int64, entries []IdentityEntry, career *league.PlayerSummary, result *Career) error {
	imports, _ := s.Tournament.(tournamentRecordStore)
	var competitions []CompetitionSummary
	var tournamentProfile Profile
	var latestDate string
	for _, entry := range entries {
		if entry.Kind != "tournament" {
			continue
		}
		event, err := s.Tournament.GetTournament(ctx, entry.Scope)
		if errors.Is(err, tournament.ErrNotFound) {
			continue
		}
		if err != nil {
			return err
		}
		if len(event.Bracket) == 0 {
			continue
		}
		roster, err := s.Tournament.ListTournamentEntries(ctx, event.Slug)
		if err != nil {
			return err
		}
		published := resolvePublishedEvent(event, roster)
		if !slices.ContainsFunc(published.entries, func(e tournament.Entry) bool { return e.ID == entry.EntryID }) {
			continue
		}
		summary := league.NewPlayerSummary()
		side := tournamentSide(event, entry.EntryID)
		for _, round := range published.Bracket {
			for _, match := range round {
				if match.Legs == nil || match.WinnerID == 0 || match.Slots[0].Bye || match.Slots[1].Bye {
					continue
				}
				slot := 0
				if match.Slots[1].EntryID == side {
					slot = 1
				} else if match.Slots[0].EntryID != side {
					continue
				}
				var source *league.ImportRecord
				if imports != nil && event.Pairing == "" {
					record, err := imports.TournamentRecordImport(ctx, event.Slug, match.Number)
					switch {
					case errors.Is(err, league.ErrPendingResultNotFound):
					case err != nil:
						return err
					case tournamentEvidenceMatches(record, event.Slug, match):
						source = &record
					}
				}
				summary.AddMatch(side, match.WinnerID == side, match.Legs[slot], match.Legs[1-slot], nil, source)
				career.AddMatch(side, match.WinnerID == side, match.Legs[slot], match.Legs[1-slot], nil, source)
			}
		}
		totals := summary.Totals()
		totals.Points = 0
		competitions = append(competitions, CompetitionSummary{Competition: event.Name, TournamentSlug: event.Slug, EntryID: entry.EntryID, Totals: totals, Placement: addTournamentPlacement(&result.Placements, published.Event, entry.EntryID)})
		if event.StartsOn > latestDate || (event.StartsOn == latestDate && event.Slug < tournamentProfile.TournamentSlug) {
			latestDate = event.StartsOn
			name := entryName(tournament.Entry{DisplayName: entry.DisplayName, Nickname: entry.Nickname})
			tournamentProfile = Profile{IdentityID: id, Name: name, DisplayName: entry.DisplayName, Competition: event.Name, TournamentSlug: event.Slug, EntryID: entry.EntryID}
		}
	}
	slices.SortFunc(competitions, func(a, b CompetitionSummary) int { return compareID(b.EntryID, a.EntryID) })
	result.Competitions = append(result.Competitions, competitions...)
	if result.Profile.IdentityID == 0 {
		result.Profile = tournamentProfile
	}
	return nil
}
