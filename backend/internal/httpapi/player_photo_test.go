package httpapi

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/greg/darts-league/backend/internal/playerstats"
)

func TestPlayerPhotoUploadAndAdminReset(t *testing.T) {
	store := &playerstats.MemoryIdentities{Source: func(context.Context) ([]playerstats.IdentityEntry, error) {
		return []playerstats.IdentityEntry{
			{Kind: "league", Scope: "1", EntryID: 7, IdentityID: 10},
			{Kind: "league", Scope: "2", EntryID: 8, IdentityID: 10},
			{Kind: "league", Scope: "2", EntryID: 9, IdentityID: 11},
		}, nil
	}}
	mux := http.NewServeMux()
	auth := NewAuthHandler("admin", "test", "test-secret")
	auth.RegisterRoutes(mux)
	RegisterPlayerPhotoRoutes(mux, store, auth.RequireAdmin)
	const photo = "/api/seasons/1/players/7/photo"
	const returning = "/api/seasons/2/players/8/photo"
	const reset = "/api/admin/seasons/2/players/8/photo"

	call := func(method, url string, body []byte, cookie *http.Cookie, status int) *httptest.ResponseRecorder {
		t.Helper()
		request := httptest.NewRequest(method, url, bytes.NewReader(body))
		if cookie != nil {
			request.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, request)
		if w.Code != status {
			t.Fatalf("%s %s returned %d, want %d", method, url, w.Code, status)
		}
		return w
	}
	call("GET", photo, nil, nil, 404)
	call("PUT", photo, []byte("invalid image"), nil, 400)
	call("PUT", photo, make([]byte, maxPhotoBytes+1), nil, 413)
	source := image.NewRGBA(image.Rect(0, 0, 12, 4))
	for y := range 4 {
		for x := range 12 {
			if x >= 4 && x < 8 {
				source.Set(x, y, color.RGBA{R: 255, A: 255})
			} else {
				source.Set(x, y, color.White)
			}
		}
	}
	var input bytes.Buffer
	if err := png.Encode(&input, source); err != nil {
		t.Fatal(err)
	}
	input.WriteString("private image metadata")
	call("PUT", "/api/seasons/2/players/7/photo", input.Bytes(), nil, 404)
	call("PUT", photo, input.Bytes(), nil, 204)
	call("GET", "/api/seasons/2/players/9/photo", nil, nil, 404)
	got := call("GET", returning, nil, nil, 200)
	if got.Header().Get("Content-Type") != "image/jpeg" || got.Header().Get("Cache-Control") != "no-store" ||
		strings.Contains(got.Body.String(), "private image metadata") {
		t.Fatal("expected a re-encoded JPEG with no metadata or caching")
	}
	thumbnail, err := jpeg.Decode(got.Body)
	if err != nil || thumbnail.Bounds().Size() != image.Pt(256, 256) {
		t.Fatalf("expected a 256px square JPEG: %v", err)
	}
	atLeft := color.RGBAModel.Convert(thumbnail.At(0, 128)).(color.RGBA)
	if atLeft.R < 240 || atLeft.G > 15 || atLeft.B > 15 {
		t.Fatalf("expected the center crop to remove the white side bars, got %+v", atLeft)
	}

	for range 26 {
		call("PUT", photo, nil, nil, 400)
	}
	call("PUT", photo, input.Bytes(), nil, 429)
	call("DELETE", reset, nil, nil, 401)
	call("GET", photo, nil, nil, 200)
	login := call("POST", "/api/admin/login", []byte(`{"username":"admin","password":"test"}`), nil, 200)
	call("DELETE", reset, nil, login.Result().Cookies()[0], 204)
	call("GET", photo, nil, nil, 404)
}
