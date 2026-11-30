package postgres

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/greg/darts-league/backend/internal/league"
	"github.com/greg/darts-league/backend/internal/playerstats"
	"github.com/greg/darts-league/backend/internal/tournament"
)

func TestManualDoublesPairsAndScores(t *testing.T) {
	ctx := context.Background()
	store := approvalPG(t)
	service := tournament.Service{Store: store, Now: time.Now}
	event, err := service.CreateWithPairing(ctx, "Doubles Cup", "2027-03-20", "", tournament.DefaultMatchFormat(), tournament.PairingManual)
	if err != nil {
		t.Fatal(err)
	}
	slug := event.Slug
	if _, err := store.SetTournamentRegistration(ctx, slug, true); err != nil {
		t.Fatal(err)
	}
	var ids []int64
	for _, names := range [][2]string{{"Alex", "Beth"}, {"Cara", "Dana"}, {"Evan", "Fran"}, {"Grace", "Harriet"}} {
		team, err := service.RegisterTeam(ctx, slug, [2]tournament.Entry{{DisplayName: names[0]}, {DisplayName: names[1]}})
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, team[0].ID, team[1].ID)
	}
	if err := store.DeleteTournamentEntry(ctx, slug, ids[7]); err != nil {
		t.Fatal(err)
	}
	for _, pair := range []tournament.Pair{{ids[2], ids[3]}, {ids[4], ids[5]}} {
		if _, err := store.UpdateTournamentPair(ctx, slug, pair, true); err != nil {
			t.Fatal(err)
		}
	}
	for _, invalid := range []tournament.Pair{{ids[0], ids[2]}, {ids[2], ids[2]}, {ids[2], -1}} {
		if _, err := store.UpdateTournamentPair(ctx, slug, invalid, false); !errors.Is(err, tournament.ErrInvalidPair) {
			t.Fatalf("pair %v returned %v", invalid, err)
		}
	}
	if err := store.DeleteTournamentEntry(ctx, slug, ids[0]); err != nil {
		t.Fatal(err)
	}
	if event, err := store.GetTournament(ctx, slug); err != nil || len(event.Pairs) != 0 {
		t.Fatalf("removed entrant's pairing was retained: %v, %v", event.Pairs, err)
	}

	if _, err := store.SetTournamentRegistration(ctx, slug, false); err != nil {
		t.Fatal(err)
	}
	if _, err := store.StartTournament(ctx, slug); !errors.Is(err, tournament.ErrIncompletePairs) {
		t.Fatalf("incomplete draw returned %v", err)
	}
	pairs := []tournament.Pair{{ids[1], ids[2]}, {ids[3], ids[4]}, {ids[5], ids[6]}}
	for _, pair := range pairs {
		if _, err := store.UpdateTournamentPair(ctx, slug, pair, false); err != nil {
			t.Fatal(err)
		}
	}
	event, err = store.StartTournament(ctx, slug)
	if err != nil || !slices.Equal(event.Pairs, pairs) {
		t.Fatalf("publish returned pairs %v, %v", event.Pairs, err)
	}
	if _, err := store.UpdateTournamentPair(ctx, slug, pairs[0], true); !errors.Is(err, tournament.ErrTournamentStarted) {
		t.Fatalf("published pairs were editable: %v", err)
	}

	var semi tournament.BracketMatch
	for _, match := range event.Bracket[0] {
		if !match.Slots[0].Bye && !match.Slots[1].Bye {
			semi = match
			break
		}
	}
	score := tournament.ScoreCorrection{
		Record: true, Legs: [2]int{3, 1}, Entrants: [2]int64{semi.Slots[0].EntryID, semi.Slots[1].EntryID},
		Actor: "admin", Reason: "Result from the board",
	}
	if _, err := service.CorrectScore(ctx, slug, semi.Number, score); err != nil {
		t.Fatal(err)
	}
	if _, err := service.CorrectScore(ctx, slug, semi.Number, score); !errors.Is(err, tournament.ErrScoreNotReady) {
		t.Fatalf("duplicate score returned %v", err)
	}
	event, err = store.GetTournament(ctx, slug)
	if err != nil || !slices.Equal(event.Pairs, pairs) {
		t.Fatalf("reload returned pairs %v, %v", event.Pairs, err)
	}
	final := event.Bracket[1][0]
	winner := semi.Slots[0]
	if !slices.ContainsFunc(final.Slots[:], func(slot tournament.BracketSlot) bool {
		return slot.WinnerOf == semi.Number && slot.Player == winner.Player && slot.EntryID == winner.EntryID
	}) {
		t.Fatalf("the full winning team did not advance: %+v", final)
	}
}

func TestTeamSignupIsAtomic(t *testing.T) {
	ctx := context.Background()
	store := approvalPG(t)
	service := tournament.Service{Store: store, Now: time.Now}
	event, err := service.CreateWithPairing(ctx, "Joint Entry Cup", "2027-03-20", "", tournament.DefaultMatchFormat(), tournament.PairingManual)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.SetTournamentRegistration(ctx, event.Slug, true); err != nil {
		t.Fatal(err)
	}

	if _, err := service.Register(ctx, event.Slug, "Alex Morgan", ""); !errors.Is(err, tournament.ErrTeamRegistrationRequired) {
		t.Fatalf("individual registration in manual doubles returned %v", err)
	}
	duplicate := [2]tournament.Entry{{DisplayName: "Alex Morgan"}, {DisplayName: " alex  morgan "}}
	if _, err := service.RegisterTeam(ctx, event.Slug, duplicate); !errors.Is(err, league.ErrDuplicatePlayerName) {
		t.Fatalf("duplicate team registration returned %v", err)
	}
	if entries, err := store.ListTournamentEntries(ctx, event.Slug); err != nil || len(entries) != 0 {
		t.Fatalf("failed team registration left entries: %v, %v", entries, err)
	}

	roster := [2]tournament.Entry{{DisplayName: "Alex Morgan"}, {DisplayName: "Beth Davies"}}
	team, err := service.RegisterTeam(ctx, event.Slug, roster)
	if err != nil {
		t.Fatal(err)
	}
	current, err := store.GetTournament(ctx, event.Slug)
	if err != nil || !slices.Equal(current.Pairs, []tournament.Pair{{team[0].ID, team[1].ID}}) {
		t.Fatalf("joint entry did not persist the pair: %v, %v", current.Pairs, err)
	}
}

func TestDoublesTeamPreservesReturningPlayerIdentity(t *testing.T) {
	ctx := context.Background()
	store := approvalPG(t)
	service := tournament.Service{Store: store, Now: time.Now}
	previous, err := service.Create(ctx, "Previous Cup", "2027-03-06", "", tournament.DefaultMatchFormat())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.SetTournamentRegistration(ctx, previous.Slug, true); err != nil {
		t.Fatal(err)
	}
	entry, err := service.Register(ctx, previous.Slug, "Alex Morgan", "Bullseye")
	if err != nil {
		t.Fatal(err)
	}
	var identityID int64
	if err := store.pool.QueryRow(ctx, `SELECT identity_id FROM tournament_entries WHERE id = $1`, entry.ID).Scan(&identityID); err != nil {
		t.Fatal(err)
	}
	target, err := service.CreateWithPairing(ctx, "Doubles Cup", "2027-03-20", "", tournament.DefaultMatchFormat(), tournament.PairingManual)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.SetTournamentRegistration(ctx, target.Slug, true); err != nil {
		t.Fatal(err)
	}

	returning := tournament.Entry{DisplayName: entry.DisplayName, Nickname: entry.Nickname, ReturningIdentityID: identityID}
	team, err := service.RegisterTeam(ctx, target.Slug, [2]tournament.Entry{{
		DisplayName: "New Player",
	}, returning})
	if err != nil {
		t.Fatal(err)
	}
	var linkedID int64
	if err := store.pool.QueryRow(ctx, `SELECT identity_id FROM tournament_entries WHERE id = $1`, team[1].ID).Scan(&linkedID); err != nil || linkedID != identityID {
		t.Fatalf("returning team member has identity %d, want %d: %v", linkedID, identityID, err)
	}
}

func TestSavedSignupProfileIsAvailableBeforeCompetitionEntry(t *testing.T) {
	ctx := context.Background()
	store := approvalPG(t)
	profiles := playerstats.Service{League: store, Tournament: store, Identities: store, Now: time.Now}
	id, err := profiles.CreateSignupProfile(ctx, "  Morgan   Taylor ", " Bullseye ")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := profiles.CreateSignupProfile(ctx, "morgan taylor", ""); !errors.Is(err, league.ErrDuplicatePlayerName) {
		t.Fatalf("duplicate profile creation returned %v", err)
	}

	for _, competition := range []playerstats.ReturningCompetition{
		{Kind: "league", Scope: "1"}, {Kind: "tournament", Scope: "doubles-cup"},
	} {
		name, nickname, err := profiles.ReturningName(ctx, competition, id)
		if err != nil || name != "Morgan Taylor" || nickname != "Bullseye" {
			t.Fatalf("resolve profile for %v: %q, %q, %v", competition, name, nickname, err)
		}
	}
	directory, err := profiles.Directory(ctx)
	if err != nil || len(directory) != 0 {
		t.Fatalf("standalone profile appeared in the public results directory: %v, %v", directory, err)
	}

	service := tournament.Service{Store: store, Now: time.Now}
	event, err := service.CreateWithPairing(ctx, "Doubles Cup", "2027-03-20", "", tournament.DefaultMatchFormat(), tournament.PairingManual)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.SetTournamentRegistration(ctx, event.Slug, true); err != nil {
		t.Fatal(err)
	}
	team, err := service.RegisterTeam(ctx, event.Slug, [2]tournament.Entry{
		{DisplayName: "Morgan Taylor", Nickname: "Bullseye", ReturningIdentityID: id},
		{DisplayName: "Other Player"},
	})
	if err != nil {
		t.Fatal(err)
	}
	var linkedID int64
	if err := store.pool.QueryRow(ctx, `SELECT identity_id FROM tournament_entries WHERE id = $1`, team[0].ID).Scan(&linkedID); err != nil || linkedID != id {
		t.Fatalf("returning entry has identity %d, want %d: %v", linkedID, id, err)
	}
}
