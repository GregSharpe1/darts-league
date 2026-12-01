package playerstats

import (
	"context"
	"strconv"

	"github.com/greg/darts-league/backend/internal/league"
)

type PhotoEntry struct {
	SeasonID       int64
	TournamentSlug string
	EntryID        int64
}

// PhotoStore shares a single photo across the public competition entries of each identity.
type PhotoStore interface {
	ProfilePhoto(ctx context.Context, ref PhotoEntry) ([]byte, error)
	SetProfilePhoto(ctx context.Context, ref PhotoEntry, photo []byte) error
}

func (m *MemoryIdentities) photoIdentity(ctx context.Context, ref PhotoEntry) (int64, error) {
	snapshot, err := m.snapshot(ctx)
	if err != nil {
		return 0, err
	}
	kind, scope := "league", strconv.FormatInt(ref.SeasonID, 10)
	if ref.TournamentSlug != "" {
		kind, scope = "tournament", ref.TournamentSlug
	}
	for _, entry := range snapshot.Entries {
		if entry.Kind == kind && entry.EntryID == ref.EntryID && entry.Scope == scope &&
			(kind != "tournament" || entry.Published) {
			return entry.IdentityID, nil
		}
	}
	return 0, league.ErrPlayerNotFound
}

func (m *MemoryIdentities) ProfilePhoto(ctx context.Context, ref PhotoEntry) ([]byte, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	id, err := m.photoIdentity(ctx, ref)
	return m.photos[id], err
}

func (m *MemoryIdentities) SetProfilePhoto(ctx context.Context, ref PhotoEntry, photo []byte) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	id, err := m.photoIdentity(ctx, ref)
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
