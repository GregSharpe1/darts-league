package tournament

import (
	"context"
	"slices"
	"sort"
	"sync"

	"github.com/greg/darts-league/backend/internal/league"
)

type MemoryStore struct {
	mu          sync.RWMutex
	events      map[string]Event
	entries     map[string][]Entry
	nextEntryID int64
}

func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		events:      make(map[string]Event),
		entries:     make(map[string][]Entry),
		nextEntryID: 1,
	}
}

func (s *MemoryStore) CreateTournament(_ context.Context, event Event) (Event, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, exists := s.events[event.Slug]; exists {
		return Event{}, ErrDuplicateSlug
	}
	s.events[event.Slug] = event
	return event, nil
}

func (s *MemoryStore) GetTournament(_ context.Context, slug string) (Event, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	event, exists := s.events[slug]
	if !exists {
		return Event{}, ErrNotFound
	}
	return event, nil
}

func (s *MemoryStore) ListTournaments(_ context.Context) ([]Event, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	events := make([]Event, 0, len(s.events))
	for _, event := range s.events {
		events = append(events, event)
	}
	sort.Slice(events, func(i, j int) bool {
		if events[i].StartsOn == events[j].StartsOn {
			return events[i].Slug < events[j].Slug
		}
		return events[i].StartsOn > events[j].StartsOn
	})
	return events, nil
}

func (s *MemoryStore) DeleteTournament(_ context.Context, slug string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	event, exists := s.events[slug]
	if !exists {
		return ErrNotFound
	}
	if !event.CanDelete() {
		return ErrDeleteLocked
	}
	delete(s.entries, slug)
	delete(s.events, slug)
	return nil
}

func (s *MemoryStore) SetTournamentRegistration(_ context.Context, slug string, open bool) (Event, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	event, exists := s.events[slug]
	if !exists {
		return Event{}, ErrNotFound
	}
	if len(event.Bracket) != 0 {
		return Event{}, ErrTournamentStarted
	}
	event.RegistrationOpen = open
	s.events[slug] = event
	return event, nil
}

func (s *MemoryStore) StartTournament(_ context.Context, slug string) (Event, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	event, exists := s.events[slug]
	if !exists {
		return Event{}, ErrNotFound
	}
	event, err := event.Publish(s.entries[slug])
	if err != nil {
		return Event{}, err
	}
	s.events[slug] = event
	return event, nil
}

func (s *MemoryStore) UpdateTournamentFormat(_ context.Context, slug string, format MatchFormat) (Event, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	event, exists := s.events[slug]
	if !exists {
		return Event{}, ErrNotFound
	}
	if len(event.Bracket) != 0 {
		return Event{}, ErrFormatLocked
	}
	event.MatchFormat = format
	s.events[slug] = event
	return event, nil
}

func (s *MemoryStore) UpdateTournamentEndDate(_ context.Context, slug, endsOn string) (Event, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	event, exists := s.events[slug]
	if !exists {
		return Event{}, ErrNotFound
	}
	event.EndsOn = endsOn
	s.events[slug] = event
	return event, nil
}

func (s *MemoryStore) CreateTournamentEntry(_ context.Context, slug string, entry Entry) (Entry, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	event, exists := s.events[slug]
	if !exists {
		return Entry{}, ErrNotFound
	}
	if err := event.CheckIndividualRegistration(); err != nil {
		return Entry{}, err
	}
	if duplicateEntry(s.entries[slug], entry) {
		return Entry{}, league.ErrDuplicatePlayerName
	}
	entry.ID = s.nextEntryID
	s.nextEntryID++
	s.entries[slug] = append(s.entries[slug], entry)
	return entry, nil
}

func (s *MemoryStore) CreateTournamentTeam(_ context.Context, slug string, roster [2]Entry) ([2]Entry, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	event, exists := s.events[slug]
	if !exists {
		return [2]Entry{}, ErrNotFound
	}
	if err := event.CheckTeamRegistration(); err != nil {
		return [2]Entry{}, err
	}
	entries := s.entries[slug]
	if duplicateEntry(entries, roster[0]) || duplicateEntry(entries, roster[1]) || duplicateEntry(roster[:1], roster[1]) {
		return [2]Entry{}, league.ErrDuplicatePlayerName
	}
	roster[0].ID, roster[1].ID = s.nextEntryID, s.nextEntryID+1
	s.nextEntryID += 2
	pair := Pair{roster[0].ID, roster[1].ID}
	event.Pairs = append(slices.Clone(event.Pairs), pair)
	s.events[slug] = event
	s.entries[slug] = append(entries, roster[:]...)
	return roster, nil
}

func duplicateEntry(entries []Entry, entry Entry) bool {
	name := league.NormalizeDisplayName(entry.DisplayName)
	for _, existing := range entries {
		if league.NormalizeDisplayName(existing.DisplayName) == name ||
			(entry.ReturningIdentityID > 0 && existing.ReturningIdentityID == entry.ReturningIdentityID) {
			return true
		}
	}
	return false
}

func (s *MemoryStore) ListTournamentEntries(_ context.Context, slug string) ([]Entry, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if _, exists := s.events[slug]; !exists {
		return nil, ErrNotFound
	}
	return append([]Entry{}, s.entries[slug]...), nil
}

func (s *MemoryStore) SetTournamentEntryAutodartsUsername(_ context.Context, slug string, id int64, username *string) error {
	return s.SetTournamentEntryAutodartsUsernames(map[string]int64{slug: id}, username)
}

func (s *MemoryStore) SetTournamentEntryAutodartsUsernames(targets map[string]int64, username *string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	indexes := make(map[string]int, len(targets))
	for slug, id := range targets {
		if _, exists := s.events[slug]; !exists {
			return ErrNotFound
		}
		entries := s.entries[slug]
		index := slices.IndexFunc(entries, func(entry Entry) bool { return entry.ID == id })
		if index < 0 {
			return ErrEntryNotFound
		}
		if username != nil && slices.ContainsFunc(entries, func(entry Entry) bool {
			return entry.ID != id && entry.AutodartsUsername == *username
		}) {
			return league.ErrAutodartsUsernameConflict
		}
		indexes[slug] = index
	}
	name := ""
	if username != nil {
		name = *username
	}
	for slug, index := range indexes {
		s.entries[slug][index].AutodartsUsername = name
	}
	return nil
}

func (s *MemoryStore) DeleteTournamentEntry(_ context.Context, slug string, id int64) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	event, exists := s.events[slug]
	if !exists {
		return ErrNotFound
	}
	if len(event.Bracket) != 0 {
		return ErrTournamentStarted
	}
	entries := s.entries[slug]
	index := slices.IndexFunc(entries, func(entry Entry) bool { return entry.ID == id })
	if index < 0 {
		return ErrEntryNotFound
	}
	event.RemoveEntryPair(id)
	s.events[slug] = event
	s.entries[slug] = slices.Delete(entries, index, index+1)
	return nil
}
