package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestCatalogValid(t *testing.T) {
	items, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	cats := map[string]int{}
	for _, it := range items {
		cats[it.Category]++
		if it.Count != len(it.Questions) || it.Count == 0 {
			t.Fatalf("%s: count %d", it.ID, it.Count)
		}
	}
	for _, c := range []string{"dtm", "cert", "ielts", "cefr", "school"} {
		if cats[c] == 0 {
			t.Fatalf("%s bo'limida test yo'q", c)
		}
	}
}

func TestCatalogAPI(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	get := func(path string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", path, nil)
		req.Header.Set("X-Role", teacher.role)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	w := get("/api/catalog")
	if w.Code != http.StatusOK {
		t.Fatalf("list: %d %s", w.Code, w.Body.String())
	}
	var list []CatalogItem
	_ = json.Unmarshal(w.Body.Bytes(), &list)
	if len(list) == 0 || list[0].Questions != nil || list[0].Count == 0 {
		t.Fatalf("ro'yxat noto'g'ri")
	}
	w = get("/api/catalog/" + list[0].ID)
	var it CatalogItem
	_ = json.Unmarshal(w.Body.Bytes(), &it)
	if w.Code != http.StatusOK || len(it.Questions) != it.Count {
		t.Fatalf("item: %d", w.Code)
	}
	if w := get("/api/catalog/yoq"); w.Code != http.StatusNotFound {
		t.Fatalf("404 kutilgan: %d", w.Code)
	}
}
