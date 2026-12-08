package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestTeacherProfile(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	call := func(method, path string, body any, u who) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		if body != nil {
			_ = json.NewEncoder(&buf).Encode(body)
		}
		req := httptest.NewRequest(method, path, &buf)
		if u.role != "" {
			req.Header.Set("X-Role", u.role)
			req.Header.Set("X-Student-Id", u.student)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	// Standart qoralama
	w := call("GET", "/api/profile", nil, teacher)
	if w.Code != 200 {
		t.Fatalf("get: %d %s", w.Code, w.Body.String())
	}
	// Noto'g'ri username
	bad := map[string]any{"name": "Aziz Rahimov", "slug": "aziz-ustoz", "contact": "a b"}
	if w := call("POST", "/api/profile", bad, teacher); w.Code != 400 {
		t.Fatalf("bad contact: %d", w.Code)
	}
	// Saqlash, yopiq — sahifa 404
	p := map[string]any{"name": "Aziz Rahimov", "slug": "aziz-ustoz", "subject": "Fizika", "city": "Samarqand", "years": 5, "contact": "@aziz_ustoz", "bio": "Salom <script>alert(1)</script>", "showStats": true}
	if w := call("POST", "/api/profile", p, teacher); w.Code != 200 {
		t.Fatalf("save: %d %s", w.Code, w.Body.String())
	}
	if w := call("GET", "/api/p/aziz-ustoz", nil, who{}); w.Code != 404 {
		t.Fatalf("yopiq profil ochiq: %d", w.Code)
	}
	// Ochamiz — sahifa kirishsiz ochiladi, HTML xavfsiz
	p["public"] = true
	call("POST", "/api/profile", p, teacher)
	w = call("GET", "/api/p/aziz-ustoz", nil, who{})
	body := w.Body.String()
	if w.Code != 200 || !strings.Contains(body, "Aziz Rahimov") || !strings.Contains(body, "https://t.me/aziz_ustoz") {
		t.Fatalf("public: %d", w.Code)
	}
	if strings.Contains(body, "<script>alert") {
		t.Fatalf("HTML ekranlanmagan")
	}
	// Boshqa o'qituvchi shu nomni ola olmaydi
	other := student("s1") // DEV_AUTH: o'qituvchi roli doim dev-teacher
	q := map[string]any{"name": "Boshqa Ustoz", "slug": "aziz-ustoz"}
	if w := call("POST", "/api/profile", q, other); w.Code != 409 {
		t.Fatalf("band nom: %d", w.Code)
	}
}
