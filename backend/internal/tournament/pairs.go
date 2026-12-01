package tournament

import (
	"context"
	"errors"
	"math/rand/v2"
	"slices"

	"github.com/greg/darts-league/backend/internal/league"
)

type PairingMode string

const (
	PairingRandom PairingMode = "random"
	PairingManual PairingMode = "manual"
)

type Pair [2]int64

var (
	ErrTeamRegistrationRequired    = errors.New("enter both players together to register for this doubles tournament")
	ErrTeamRegistrationUnavailable = errors.New("joint entry is available for manual doubles tournaments")
	ErrInvalidPairingMode          = errors.New("choose random or manual pairing for doubles")
	ErrPairingUnavailable          = errors.New("only manual doubles tournaments allow editing pairs")
	ErrInvalidPair                 = errors.New("choose two different, unpaired entrants from this tournament")
	ErrDoublesRoster               = errors.New("doubles needs an even number of entrants and at least four")
	ErrIncompletePairs             = errors.New("assign a partner to every entrant before starting the tournament")
)

func (e Event) CheckIndividualRegistration() error {
	if !e.RegistrationOpen {
		return league.ErrRegistrationClosed
	}
	if e.Pairing == PairingManual {
		return ErrTeamRegistrationRequired
	}
	return nil
}

func (e Event) CheckTeamRegistration() error {
	if !e.RegistrationOpen || len(e.Bracket) != 0 {
		return league.ErrRegistrationClosed
	}
	if e.Pairing != PairingManual {
		return ErrTeamRegistrationUnavailable
	}
	return nil
}

func (e *Event) UpdatePair(entries []Entry, pair Pair, remove bool) error {
	if len(e.Bracket) != 0 {
		return ErrTournamentStarted
	}
	if e.Pairing != PairingManual {
		return ErrPairingUnavailable
	}
	if remove {
		index := slices.Index(e.Pairs, pair)
		if index < 0 {
			return ErrInvalidPair
		}
		pairs := slices.Clone(e.Pairs)
		e.Pairs = slices.Delete(pairs, index, index+1)
		return nil
	}
	if pair[0] == pair[1] {
		return ErrInvalidPair
	}
	for _, id := range pair {
		if !slices.ContainsFunc(entries, func(entry Entry) bool { return entry.ID == id }) ||
			slices.ContainsFunc(e.Pairs, func(existing Pair) bool { return hasMember(existing, id) }) {
			return ErrInvalidPair
		}
	}
	e.Pairs = append(slices.Clone(e.Pairs), pair)
	return nil
}

func hasMember(pair Pair, id int64) bool {
	return pair[0] == id || pair[1] == id
}

func (e *Event) RemoveEntryPair(id int64) {
	e.Pairs = slices.DeleteFunc(slices.Clone(e.Pairs), func(pair Pair) bool { return hasMember(pair, id) })
}

func (e Event) drawTeams(entries []Entry) ([]Pair, []Entry, error) {
	if len(entries) < 4 || len(entries)%2 != 0 {
		return nil, nil, ErrDoublesRoster
	}
	pairs := e.Pairs
	if e.Pairing == PairingRandom {
		shuffled := slices.Clone(entries)
		rand.Shuffle(len(shuffled), func(i, j int) { shuffled[i], shuffled[j] = shuffled[j], shuffled[i] })
		pairs = make([]Pair, 0, len(shuffled)/2)
		for i := 0; i < len(shuffled); i += 2 {
			pairs = append(pairs, Pair{shuffled[i].ID, shuffled[i+1].ID})
		}
	}
	if len(pairs)*2 != len(entries) {
		return nil, nil, ErrIncompletePairs
	}
	byID := make(map[int64]Entry, len(entries))
	for _, entry := range entries {
		byID[entry.ID] = entry
	}
	teams := make([]Entry, 0, len(pairs))
	for _, pair := range pairs {
		first, second := byID[pair[0]], byID[pair[1]]
		if first.ID == 0 || second.ID == 0 || first.ID == second.ID {
			return nil, nil, ErrIncompletePairs
		}
		delete(byID, first.ID)
		delete(byID, second.ID)
		// The first member's ID uniquely identifies this team within the draw.
		teams = append(teams, Entry{ID: first.ID, DisplayName: first.PreferredName() + " & " + second.PreferredName()})
	}
	return pairs, teams, nil
}

func (s *MemoryStore) UpdateTournamentPair(_ context.Context, slug string, pair Pair, remove bool) (Event, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	event, exists := s.events[slug]
	if !exists {
		return Event{}, ErrNotFound
	}
	if err := event.UpdatePair(s.entries[slug], pair, remove); err != nil {
		return Event{}, err
	}
	s.events[slug] = event
	return event, nil
}
