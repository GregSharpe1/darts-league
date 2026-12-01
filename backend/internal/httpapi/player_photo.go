package httpapi

import (
	"bytes"
	"errors"
	"image"
	"image/draw"
	"image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/greg/darts-league/backend/internal/league"
	"github.com/greg/darts-league/backend/internal/playerstats"
)

const (
	maxPhotoBytes = 5 << 20
	photoSize     = 256
)

type playerPhotos struct {
	store    playerstats.PhotoStore
	mu       sync.Mutex
	window   time.Time
	attempts int
	workers  chan struct{}
}

func RegisterPlayerPhotoRoutes(mux *http.ServeMux, store playerstats.PhotoStore) {
	h := &playerPhotos{store: store, workers: make(chan struct{}, 2)}
	for _, path := range []string{
		"/api/seasons/{seasonID}/players/{playerID}/photo",
		"/api/tournaments/{slug}/players/{playerID}/photo",
	} {
		for _, method := range []string{http.MethodGet, http.MethodPut, http.MethodDelete} {
			mux.HandleFunc(method+" "+path, matchNoStore(h.handle))
		}
	}
}

func (h *playerPhotos) allowUpdate(now time.Time) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	if now.Sub(h.window) >= time.Minute {
		h.window = now
		h.attempts = 0
	}
	if h.attempts >= 30 {
		return false
	}
	h.attempts++
	return true
}

func (h *playerPhotos) handle(w http.ResponseWriter, r *http.Request) {
	entry := playerstats.PhotoEntry{TournamentSlug: r.PathValue("slug")}
	var err error
	entry.EntryID, err = strconv.ParseInt(r.PathValue("playerID"), 10, 64)
	if err != nil || entry.EntryID <= 0 {
		http.NotFound(w, r)
		return
	}
	if entry.TournamentSlug == "" {
		entry.SeasonID, err = strconv.ParseInt(r.PathValue("seasonID"), 10, 64)
		if err != nil || entry.SeasonID <= 0 {
			http.NotFound(w, r)
			return
		}
	}
	if (r.Method == http.MethodPut || r.Method == http.MethodDelete) && !h.allowUpdate(time.Now()) {
		w.Header().Set("Retry-After", "60")
		writeError(w, http.StatusTooManyRequests, "photo_update_limit", "Photo update limit reached. Try again in a minute.")
		return
	}
	var photo []byte
	switch r.Method {
	case http.MethodGet, http.MethodHead:
		photo, err = h.store.ProfilePhoto(r.Context(), entry)
		if err == nil && photo == nil {
			http.NotFound(w, r)
			return
		}
	case http.MethodPut:
		select {
		case h.workers <- struct{}{}:
			defer func() { <-h.workers }()
		default:
			w.Header().Set("Retry-After", "5")
			writeError(w, http.StatusTooManyRequests, "upload_busy", "Photo uploads are busy. Try again shortly.")
			return
		}
		_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(15 * time.Second))
		data, readErr := io.ReadAll(http.MaxBytesReader(w, r.Body, maxPhotoBytes))
		_ = http.NewResponseController(w).SetReadDeadline(time.Time{})
		var tooLarge *http.MaxBytesError
		if errors.As(readErr, &tooLarge) {
			writeError(w, http.StatusRequestEntityTooLarge, "photo_too_large", "Choose a photo under 5 MB.")
			return
		}
		if readErr == nil {
			photo = profileThumbnail(data)
		}
		if photo == nil {
			writeError(w, http.StatusBadRequest, "invalid_photo", "Choose a valid JPEG or PNG photo up to 16 megapixels.")
			return
		}
		err = h.store.SetProfilePhoto(r.Context(), entry, photo)
	case http.MethodDelete:
		err = h.store.SetProfilePhoto(r.Context(), entry, nil)
	}
	if errors.Is(err, league.ErrPlayerNotFound) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "temporarily_unavailable", "Profile photos are temporarily unavailable.")
		return
	}
	if r.Method == http.MethodGet || r.Method == http.MethodHead {
		w.Header().Set("Content-Type", "image/jpeg")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		http.ServeContent(w, r, "photo.jpg", time.Time{}, bytes.NewReader(photo))
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func profileThumbnail(data []byte) []byte {
	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || (format != "jpeg" && format != "png") || config.Width < 1 ||
		config.Height < 1 || config.Width > 16_000_000/config.Height {
		return nil
	}
	source, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil
	}
	bounds := source.Bounds()
	side := min(bounds.Dx(), bounds.Dy())
	left, top := bounds.Min.X+(bounds.Dx()-side)/2, bounds.Min.Y+(bounds.Dy()-side)/2
	target := image.NewRGBA(image.Rect(0, 0, photoSize, photoSize))
	draw.Draw(target, target.Bounds(), image.Black, image.Point{}, draw.Src)
	for y := range photoSize {
		for x := range photoSize {
			pixel := image.Pt(x, y)
			draw.Draw(target, image.Rectangle{Min: pixel, Max: pixel.Add(image.Pt(1, 1))}, source,
				image.Pt(left+(2*x+1)*side/(2*photoSize), top+(2*y+1)*side/(2*photoSize)), draw.Over)
		}
	}
	var encoded bytes.Buffer
	if jpeg.Encode(&encoded, target, &jpeg.Options{Quality: 88}) != nil {
		return nil
	}
	return encoded.Bytes()
}
