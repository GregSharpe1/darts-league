package playerstats

import (
	"context"
	"strconv"

	"github.com/greg/darts-league/backend/internal/league"
	"github.com/greg/darts-league/backend/internal/tournament"
)

type MemoryIdentityAutodartsMappings struct {
	Identities *MemoryIdentities
	League     *league.MemoryStore
	Tournament *tournament.MemoryStore
}

func (m MemoryIdentityAutodartsMappings) SetIdentityAutodartsUsername(ctx context.Context, seasonID, identityID int64, username *string) error {
	m.Identities.mu.Lock()
	defer m.Identities.mu.Unlock()
	snapshot, err := m.Identities.snapshot(ctx)
	if err != nil {
		return err
	}
	var playerID int64
	entrants := map[string]int64{}
	for _, entry := range snapshot.Entries {
		if entry.IdentityID != identityID {
			continue
		}
		switch {
		case entry.Kind == "league" && entry.Scope == strconv.FormatInt(seasonID, 10):
			playerID = entry.EntryID
		case entry.Kind == "tournament":
			entrants[entry.Scope] = entry.EntryID
		}
	}
	if playerID == 0 && len(entrants) == 0 {
		return league.ErrPlayerNotFound
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	// Once the tournament batch is committed, the in-memory league transaction must also commit.
	ctx = context.WithoutCancel(ctx)
	return m.League.Transaction(ctx, func(tx league.Store) error {
		season, err := tx.GetActiveSeason(ctx)
		if err != nil {
			return err
		}
		if season.ID != seasonID {
			return league.ErrSeasonTransition
		}
		if playerID != 0 {
			if err := tx.(league.AutodartsMappingStore).SetAutodartsUsername(ctx, seasonID, playerID, username); err != nil {
				return err
			}
		}
		return m.Tournament.SetTournamentEntryAutodartsUsernames(entrants, username)
	})
}
