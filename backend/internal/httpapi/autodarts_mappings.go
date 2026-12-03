package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/greg/darts-league/backend/internal/autodarts"
	"github.com/greg/darts-league/backend/internal/league"
)

func (h PendingResultHandler) handleMappings(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	view, err := h.pending.AutodartsMappings(r.Context())
	if err != nil {
		writeDomainError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, view)
}

func (h PendingResultHandler) handleMappingWrite(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	id, err := strconv.ParseInt(r.PathValue("playerID"), 10, 64)
	if err != nil || id <= 0 {
		writeError(w, 400, "invalid_player_id", "Player id must be a positive integer.")
		return
	}
	var body struct {
		SeasonID int64   `json:"season_id"`
		Username *string `json:"username"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16384))
	decoder.DisallowUnknownFields()
	if r.Method == http.MethodDelete {
		var deletion struct {
			SeasonID int64 `json:"season_id"`
		}
		err = decoder.Decode(&deletion)
		body.SeasonID = deletion.SeasonID
	} else {
		err = decoder.Decode(&body)
	}
	if err != nil || decoder.Decode(new(json.RawMessage)) != io.EOF || body.SeasonID <= 0 || (r.Method == http.MethodPut && body.Username == nil) {
		writeError(w, 400, "invalid_json", "Supply one valid mapping request with the current season_id.")
		return
	}
	if r.Method == http.MethodDelete {
		if err := h.pending.ClearAutodartsMapping(r.Context(), body.SeasonID, id); err != nil {
			writeDomainError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
		return
	}
	mapping, err := h.pending.SaveAutodartsMapping(r.Context(), body.SeasonID, id, *body.Username)
	if err != nil {
		writeDomainError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, mapping)
}

type IdentityAutodartsMappingStore interface {
	SetIdentityAutodartsUsername(context.Context, int64, int64, *string) error
}

func RegisterIdentityAutodartsMappings(mux *http.ServeMux, requireAdmin func(http.HandlerFunc) http.HandlerFunc, store IdentityAutodartsMappingStore) {
	mux.HandleFunc("PUT /api/admin/autodarts-mappings/identity/{identityID}", requireAdmin(func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.PathValue("identityID"), 10, 64)
		var payload struct {
			SeasonID int64           `json:"season_id"`
			Username json.RawMessage `json:"username"`
		}
		if err != nil || id <= 0 {
			writeError(w, http.StatusBadRequest, "invalid_identity", "Choose a valid player identity.")
			return
		}
		if !readTournamentJSON(w, r, &payload) {
			return
		}
		var username *string
		if payload.SeasonID <= 0 || json.Unmarshal(payload.Username, &username) != nil {
			writeError(w, http.StatusBadRequest, "invalid_json", "Supply the current season and an Autodarts username or null.")
			return
		}
		if username != nil {
			name := strings.TrimSpace(*username)
			if !autodarts.ValidLabel(name) {
				writeDomainError(w, league.ErrAutodartsUsernameInvalid)
				return
			}
			username = &name
		}
		if err := store.SetIdentityAutodartsUsername(r.Context(), payload.SeasonID, id, username); err != nil {
			if errors.Is(err, league.ErrAutodartsUsernameConflict) {
				writeError(w, http.StatusConflict, "autodarts_username_conflict", "Username is already mapped to another player in a shared competition.")
				return
			}
			writeDomainError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
}
