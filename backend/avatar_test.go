package main

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestAvatar(t *testing.T) {
	srv, _ := newTestServer(t)
	t.Setenv("DB_PATH", filepath.Join(t.TempDir(), "x.db"))
	hits := 0
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		switch {
		case strings.HasSuffix(r.URL.Path, "/getUserProfilePhotos"):
			_, _ = w.Write([]byte(`{"ok":true,"result":{"photos":[[{"file_id":"a","width":100},{"file_id":"b","width":320}]]}}`))
		case strings.HasSuffix(r.URL.Path, "/getFile"):
			if r.FormValue("file_id") != "b" {
				t.Error("kichik rasm tanlandi")
			}
			_, _ = w.Write([]byte(`{"ok":true,"result":{"file_path":"p/1.jpg"}}`))
		default:
			_, _ = w.Write([]byte("RASM"))
		}
	}))
	defer ts.Close()
	c := NewTgClient("T")
	c.base = ts.URL
	srv.tg = c
	st := srv.store
	st.mu.Lock()
	for _, id := range []string{"av1", "av2", "av3"} {
		st.Data.Students = append(st.Data.Students, Student{ID: id, Name: id, TgID: 7})
	}
	st.invalidateStudents()
	st.Data.Memberships["av1"] = map[string]MemberStatus{"g1": MemberMember}
	st.Data.Memberships["av2"] = map[string]MemberStatus{"g1": MemberMember}
	st.mu.Unlock()
	h := srv.routes()
	get := func(as, sid string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", "/api/avatar/"+sid, nil)
		req.Header.Set("X-Role", "student")
		req.Header.Set("X-Student-Id", as)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	if r := get("av1", "av2"); r.Code != 200 || r.Body.String() != "RASM" {
		t.Fatalf("guruhdosh rasmi: %d %q", r.Code, r.Body.String())
	}
	n := hits
	if get("av1", "av2"); hits != n {
		t.Fatal("rasm keshlanmadi")
	}
	if r := get("av3", "av2"); r.Code != 204 {
		t.Fatalf("begona odam rasmni ko'rdi: %d", r.Code)
	}
}

func TestStudentBotInvite(t *testing.T) {
	st := growthStore(t)
	now := time.Now().UnixMilli()
	st.mu.Lock()
	defer st.mu.Unlock()
	st.Data.Memberships["a"] = map[string]MemberStatus{"g": MemberMember}
	if o, msg := st.claimRefLocked("b", st.refLocked("a").Code, "bot", now); o == nil || msg != "" {
		t.Fatal(msg)
	}
	if xp := st.gamerLocked("a").XP; xp != friendStartXP {
		t.Fatalf("qo'shilgani uchun XP: %d", xp)
	}
	st.onSubmitGrowthLocked(&Test{ID: "t", GroupIDs: []string{"istalgan"}, Status: StatusActive}, "b", 1, now)
	if st.Data.Refs["a"].Friends != 1 {
		t.Fatal("birinchi test hisoblanmadi")
	}
}
