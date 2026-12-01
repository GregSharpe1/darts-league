package playerstats

import (
	"context"
	"strconv"

	"github.com/greg/darts-league/backend/internal/league"
)

// PhotoStore shares a single photo across the league entries of each identity.
type PhotoStore interface {
	ProfilePhoto(ctx context.Context, seasonID, playerID int64) ([]byte, error)
	SetProfilePhoto(ctx context.Context, seasonID, playerID int64, photo []byte) error
}

func (m *MemoryIdentities) photoIdentity(ctx context.Context, seasonID, playerID int64) (int64, error) {
	snapshot, err := m.snapshot(ctx)
	if err != nil {
		return 0, err
	}
	scope := strconv.FormatInt(seasonID, 10)
	for _, entry := range snapshot.Entries {
		if entry.Kind == "league" && entry.EntryID == playerID && entry.Scope == scope {
			return entry.IdentityID, nil
		}
	}
	return 0, league.ErrPlayerNotFound
}

func (m *MemoryIdentities) ProfilePhoto(ctx context.Context, seasonID, playerID int64) ([]byte, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	id, err := m.photoIdentity(ctx, seasonID, playerID)
	return m.photos[id], err
}

func (m *MemoryIdentities) SetProfilePhoto(ctx context.Context, seasonID, playerID int64, photo []byte) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	id, err := m.photoIdentity(ctx, seasonID, playerID)
	if err != nil {
		return err
	}
	if photo == nil {
		delete(m.photos, id)
		return nil
	}
	if m.photos == nil {
		m.photos = make(map[int64][]byte)
	}
	m.photos[id] = photo
	return nil
}
