package postgres

import (
	"bytes"
	"context"
	"errors"
	"os"
	"testing"

	"github.com/greg/darts-league/backend/internal/league"
	"github.com/greg/darts-league/backend/internal/playerstats"
)

func TestProfilePhotoFollowsLinkedLeagueEntries(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	store, err := Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	tx, err := store.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	scoped := &Store{pool: tx}
	for _, schema := range []string{
		`CREATE SCHEMA profile_photo_test; SET LOCAL search_path TO profile_photo_test`,
		initialSchema, identitySchema,
		`INSERT INTO seasons (id, name, status) VALUES (1, 'Spring', 'completed'), (2, 'Autumn', 'registration_open');
		 INSERT INTO players (id, season_id, display_name, display_name_normalized, identity_id)
		 VALUES (7, 1, 'Alex Morgan', 'alex morgan', 10), (8, 2, 'Alex Morgan', 'alex morgan', 11)`,
	} {
		if _, err := tx.Exec(ctx, schema); err != nil {
			t.Fatal(err)
		}
	}

	read := func(seasonID, playerID int64, want []byte) {
		t.Helper()
		got, err := scoped.ProfilePhoto(ctx, seasonID, playerID)
		if err != nil || !bytes.Equal(got, want) {
			t.Fatalf("photo for season %d player %d: got %q, %v, want %q", seasonID, playerID, got, err, want)
		}
	}
	read(1, 7, nil)
	if err := scoped.SetProfilePhoto(ctx, 1, 8, []byte("wrong season")); !errors.Is(err, league.ErrPlayerNotFound) {
		t.Fatalf("expected a season mismatch, got %v", err)
	}
	first, replacement := []byte("first thumbnail"), []byte("replacement thumbnail")
	if err := scoped.SetProfilePhoto(ctx, 2, 8, first); err != nil {
		t.Fatal(err)
	}
	if err := scoped.DecideIdentity(ctx, playerstats.IdentityDecision{
		IdentityPair: playerstats.IdentityPair{Left: 10, Right: 11}, Action: "link", Actor: "test-admin",
	}); err != nil {
		t.Fatal(err)
	}
	read(1, 7, first)
	if err := scoped.SetProfilePhoto(ctx, 1, 7, replacement); err != nil {
		t.Fatal(err)
	}
	read(2, 8, replacement)
	if err := scoped.SetProfilePhoto(ctx, 2, 8, nil); err != nil {
		t.Fatal(err)
	}
	read(1, 7, nil)
}
