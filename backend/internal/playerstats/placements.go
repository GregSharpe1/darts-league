package playerstats

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/greg/darts-league/backend/internal/league"
	"github.com/greg/darts-league/backend/internal/tournament"
)

type Service struct {
	League     league.Store
	Tournament tournament.Store
	Identities IdentityStore
	Now        func() time.Time
}

type Profile struct {
	IdentityID           int64 `json:"identity_id"`
	registrationName     string
	registrationNickname string
	Name                 string `json:"name"`
	DisplayName          string `json:"display_name,omitempty"`
	Competition          string `json:"competition"`
	SeasonID             int64  `json:"season_id,omitempty"`
	PlayerID             int64  `json:"player_id,omitempty"`
	TournamentSlug       string `json:"tournament_slug,omitempty"`
	EntryID              int64  `json:"entry_id,omitempty"`
}

type Placement struct {
	Position       int    `json:"position"`
	Competition    string `json:"competition"`
	Division       string `json:"division,omitempty"`
	TournamentSlug string `json:"tournament_slug,omitempty"`
	Tied           bool   `json:"tied,omitempty"`
}

type LeagueSeasonLink struct {
	SeasonID int64  `json:"season_id"`
	PlayerID int64  `json:"player_id"`
	Name     string `json:"name"`
}

type Placements struct {
	DisplayName       string                `json:"display_name,omitempty"`
	Name              string                `json:"name"`
	League            *Placement            `json:"league"`
	Tournament        *Placement            `json:"tournament"`
	TournamentFormats map[string]*Placement `json:"tournament_formats,omitempty"`
	LeagueSeasons     []LeagueSeasonLink    `json:"league_seasons"`
}

type publishedEvent struct {
	tournament.Event
	entries []tournament.Entry
}

func (s Service) publishedEvents(ctx context.Context) ([]publishedEvent, error) {
	events, err := s.Tournament.ListTournaments(ctx)
	if err != nil {
		return nil, err
	}
	var published []publishedEvent
	for _, event := range events {
		if len(event.Bracket) == 0 {
			continue
		}
		entries, err := s.Tournament.ListTournamentEntries(ctx, event.Slug)
		if err != nil {
			return nil, err
		}
		published = append(published, resolvePublishedEvent(event, entries))
	}
	return published, nil
}

func resolvePublishedEvent(event tournament.Event, entries []tournament.Entry) publishedEvent {
	// Legacy draws contain only labels. Resolve unambiguous entries in a copy
	// because the memory store shares the published bracket's backing array.
	event.Bracket = slices.Clone(event.Bracket)
	for i, round := range event.Bracket {
		event.Bracket[i] = slices.Clone(round)
	}
	event.Bracket.ResolvePublishedEntries(entries)
	publishedIDs := make(map[int64]bool)
	for _, match := range event.Bracket[0] {
		for _, slot := range match.Slots {
			publishedIDs[slot.EntryID] = !slot.Bye
		}
	}
	for _, pair := range event.Pairs {
		if publishedIDs[pair[0]] {
			publishedIDs[pair[1]] = true
		}
	}
	entries = slices.DeleteFunc(entries, func(entry tournament.Entry) bool { return !publishedIDs[entry.ID] })
	return publishedEvent{Event: event, entries: entries}
}

func entryName(entry tournament.Entry) string {
	if entry.Nickname != "" {
		return entry.Nickname
	}
	return entry.DisplayName
}

func (s Service) Directory(ctx context.Context) ([]Profile, error) {
	index, err := s.identityIndex(ctx)
	if err != nil {
		return nil, err
	}
	return s.directory(ctx, index)
}

func (s Service) directory(ctx context.Context, index map[entryKey]int64) ([]Profile, error) {
	events, err := s.publishedEvents(ctx)
	if err != nil {
		return nil, err
	}
	return s.directoryFromEvents(ctx, index, events)
}

func (s Service) directoryFromEvents(ctx context.Context, index map[entryKey]int64, events []publishedEvent) ([]Profile, error) {
	seasons, err := s.League.ListSeasons(ctx)
	if err != nil {
		return nil, err
	}
	profiles := []Profile{}
	seen := make(map[int64]bool)
	for _, season := range seasons {
		if season.RegistrationOpen() {
			continue
		}
		players, err := s.League.ListPlayersBySeason(ctx, season.ID)
		if err != nil {
			return nil, err
		}
		for _, player := range players {
			if player.Status != league.PlayerStatusAssigned || player.DivisionID == nil {
				continue
			}
			key := index[entryKey{"league", player.ID}]
			if key == 0 {
				continue
			}
			if seen[key] {
				continue
			}
			seen[key] = true
			profiles = append(profiles, Profile{IdentityID: key, registrationName: player.DisplayName, registrationNickname: player.Nickname, Name: player.PreferredName(), DisplayName: player.DisplayName, Competition: season.Name, SeasonID: season.ID, PlayerID: player.ID})
		}
	}
	for _, event := range events {
		for _, entry := range event.entries {
			key := index[entryKey{"tournament", entry.ID}]
			if key == 0 {
				continue
			}
			if seen[key] {
				continue
			}
			seen[key] = true
			profiles = append(profiles, Profile{IdentityID: key, registrationName: entry.DisplayName, registrationNickname: entry.Nickname, Name: entryName(entry), Competition: event.Name, TournamentSlug: event.Slug, EntryID: entry.ID})
		}
	}
	return profiles, nil
}

type ReturningCompetition struct {
	Kind  string
	Scope string
}

func (s Service) returningProfiles(ctx context.Context, competition ReturningCompetition) ([]Profile, map[int64]bool, map[string]bool, error) {
	snapshot, err := s.Identities.IdentitySnapshot(ctx)
	if err != nil {
		return nil, nil, nil, err
	}
	profiles, err := s.directory(ctx, snapshot.index())
	if err != nil {
		return nil, nil, nil, err
	}
	seen := make(map[int64]bool, len(profiles))
	for _, profile := range profiles {
		seen[profile.IdentityID] = true
	}
	for _, entry := range snapshot.Entries {
		if entry.Kind != "profile" || seen[entry.IdentityID] {
			continue
		}
		seen[entry.IdentityID] = true
		name := entry.DisplayName
		if entry.Nickname != "" {
			name = entry.Nickname
		}
		profiles = append(profiles, Profile{
			IdentityID: entry.IdentityID, Name: name, DisplayName: entry.DisplayName, Competition: entry.Competition,
			registrationName: entry.DisplayName, registrationNickname: entry.Nickname,
		})
	}
	entered := make(map[int64]bool)
	names := make(map[string]bool)
	for _, entry := range snapshot.Entries {
		if entry.Kind != competition.Kind || entry.Scope != competition.Scope {
			continue
		}
		entered[entry.IdentityID] = true
		if entry.RequestedIdentityID > 0 {
			entered[entry.RequestedIdentityID] = true
		}
		names[league.NormalizeDisplayName(entry.DisplayName)] = true
	}
	return profiles, entered, names, nil
}

type ReturningProfile struct {
	Profile
	FirstName string `json:"first_name,omitempty"`
}

func (s Service) EligibleReturningProfiles(ctx context.Context, competition ReturningCompetition) ([]ReturningProfile, error) {
	profiles, entered, names, err := s.returningProfiles(ctx, competition)
	if err != nil {
		return nil, err
	}
	eligible := make([]ReturningProfile, 0, len(profiles))
	for _, profile := range profiles {
		if entered[profile.IdentityID] || names[league.NormalizeDisplayName(profile.registrationName)] {
			continue
		}
		eligible = append(eligible, ReturningProfile{Profile: profile, FirstName: league.FirstName(profile.registrationName)})
	}
	return eligible, nil
}

// ReturningName accepts saved profiles and identities with a previously published entry.
func (s Service) ReturningName(ctx context.Context, competition ReturningCompetition, identityID int64) (displayName, nickname string, err error) {
	profiles, entered, names, err := s.returningProfiles(ctx, competition)
	if err != nil {
		return "", "", err
	}
	for _, profile := range profiles {
		if profile.IdentityID == identityID {
			if entered[identityID] || names[league.NormalizeDisplayName(profile.registrationName)] {
				return "", "", league.ErrDuplicatePlayerName
			}
			return profile.registrationName, profile.registrationNickname, nil
		}
	}
	return "", "", ErrIdentityNotFound
}

func (s Service) ForLeaguePlayer(ctx context.Context, seasonID, playerID int64) (Placements, error) {
	players, err := s.League.ListPlayersBySeason(ctx, seasonID)
	if err != nil {
		return Placements{}, err
	}
	for _, player := range players {
		if player.ID == playerID {
			events, err := s.publishedEvents(ctx)
			if err != nil {
				return Placements{}, err
			}
			return s.best(ctx, entryKey{"league", player.ID}, player.PreferredName(), player.DisplayName, events)
		}
	}
	return Placements{}, league.ErrPlayerNotFound
}

func (s Service) ForTournamentPlayer(ctx context.Context, slug string, entryID int64) (Placements, error) {
	events, err := s.publishedEvents(ctx)
	if err != nil {
		return Placements{}, err
	}
	for _, event := range events {
		if event.Slug != slug {
			continue
		}
		for _, entry := range event.entries {
			if entry.ID == entryID {
				return s.best(ctx, entryKey{"tournament", entry.ID}, entryName(entry), entry.DisplayName, events)
			}
		}
	}
	return Placements{}, league.ErrPlayerNotFound
}

func (s Service) identityIndex(ctx context.Context) (map[entryKey]int64, error) {
	snapshot, err := s.Identities.IdentitySnapshot(ctx)
	if err != nil {
		return nil, err
	}
	return snapshot.index(), nil
}

func (s Service) best(ctx context.Context, entry entryKey, name, displayName string, events []publishedEvent) (Placements, error) {
	index, err := s.identityIndex(ctx)
	if err != nil {
		return Placements{}, err
	}
	identityID := index[entry]
	if identityID == 0 {
		return Placements{}, league.ErrPlayerNotFound
	}
	best := Placements{Name: name, DisplayName: displayName, LeagueSeasons: []LeagueSeasonLink{}, TournamentFormats: make(map[string]*Placement)}
	if err := s.addLeaguePlacements(ctx, index, identityID, &best); err != nil {
		return Placements{}, err
	}
	for _, event := range events {
		for _, entry := range event.entries {
			if index[entryKey{"tournament", entry.ID}] != identityID {
				continue
			}
			addTournamentPlacement(&best, event.Event, entry.ID)
		}
	}
	return best, nil
}

func tournamentSide(event tournament.Event, entryID int64) int64 {
	for _, pair := range event.Pairs {
		if pair[1] == entryID {
			return pair[0]
		}
	}
	return entryID
}

func addTournamentPlacement(best *Placements, event tournament.Event, entryID int64) *Placement {
	format := "singles"
	if event.Pairing != "" {
		format = "doubles"
	}
	current := best.TournamentFormats[format]
	best.TournamentFormats[format] = current
	position, tied := tournamentFinish(event.Bracket, tournamentSide(event, entryID))
	if position == 0 {
		return nil
	}
	placement := &Placement{Position: position, Competition: event.Name, TournamentSlug: event.Slug, Tied: tied}
	if current == nil || position < current.Position {
		best.TournamentFormats[format] = placement
	}
	if best.Tournament == nil || position < best.Tournament.Position {
		best.Tournament = placement
	}
	return placement
}

func tournamentFinish(bracket tournament.Bracket, entryID int64) (int, bool) {
	for i, round := range bracket {
		for _, match := range round {
			if match.WinnerID == 0 || match.Legs == nil {
				continue
			}
			if match.WinnerID == entryID && i == len(bracket)-1 {
				return 1, false
			}
			if match.WinnerID != entryID && (match.Slots[0].EntryID == entryID || match.Slots[1].EntryID == entryID) {
				eliminations := 0
				for _, candidate := range round {
					if !candidate.Slots[0].Bye && !candidate.Slots[1].Bye {
						eliminations++
					}
				}
				return len(round) + 1, eliminations > 1
			}
		}
	}
	return 0, false
}

func (s Service) addLeaguePlacements(ctx context.Context, index map[entryKey]int64, identityID int64, stats *Placements) error {
	seasons, err := s.League.ListSeasons(ctx)
	if err != nil {
		return err
	}
	now := s.Now()
	for _, season := range seasons {
		if season.RegistrationOpen() {
			continue
		}
		players, err := s.League.ListPlayersBySeason(ctx, season.ID)
		if err != nil {
			return err
		}
		for _, player := range players {
			if player.Status != league.PlayerStatusAssigned || player.DivisionID == nil || index[entryKey{"league", player.ID}] != identityID {
				continue
			}
			stats.LeagueSeasons = append(stats.LeagueSeasons, LeagueSeasonLink{SeasonID: season.ID, PlayerID: player.ID, Name: season.Name})
			if season.Status != league.SeasonStatusCompleted {
				continue
			}
			finish, err := s.leagueFinish(ctx, season, player, players, now)
			if err != nil {
				return err
			}
			if finish != nil && (stats.League == nil || finish.Position < stats.League.Position) {
				stats.League = finish
			}
		}
	}
	slices.Reverse(stats.LeagueSeasons)
	return nil
}

func (s Service) leagueFinish(ctx context.Context, season league.Season, player league.Player, players []league.Player, now time.Time) (*Placement, error) {
	divisionID := *player.DivisionID
	fixtures, err := s.League.ListFixturesByDivision(ctx, divisionID)
	if err != nil {
		return nil, err
	}
	results, err := s.League.ListResultsByDivision(ctx, divisionID)
	if err != nil {
		return nil, err
	}
	return s.leagueFinishFromResults(ctx, season, player, players, fixtures, results, now)
}

func (s Service) leagueFinishFromResults(ctx context.Context, season league.Season, player league.Player, players []league.Player, fixtures []league.Fixture, results []league.Result, now time.Time) (*Placement, error) {
	divisionID := *player.DivisionID
	loc, err := time.LoadLocation(season.Timezone)
	if err != nil {
		return nil, err
	}
	// Closing a season can precede a future week's scheduled public reveal.
	for _, fixture := range fixtures {
		if league.CurrentPublicWeek([]league.Fixture{fixture}, now, loc) < fixture.WeekNumber {
			return nil, nil
		}
	}
	rows := league.DivisionStandings(divisionID, players, fixtures, results, now, loc)
	for i, row := range rows {
		if row.PlayerID != player.ID || row.Played == 0 {
			continue
		}
		divisions, err := s.League.ListDivisionsBySeason(ctx, season.ID)
		if err != nil {
			return nil, err
		}
		for _, division := range divisions {
			if division.ID == divisionID {
				return &Placement{Position: i + 1, Competition: season.Name, Division: division.Name}, nil
			}
		}
		return nil, fmt.Errorf("division %d missing from season %d", divisionID, season.ID)
	}
	return nil, nil
}
