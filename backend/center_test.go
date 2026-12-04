package main

import (
	"net/http"
	"path/filepath"
	"testing"
)

func TestCenterDemoRolesAndAnalytics(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()

	// Ega (dev-teacher): to'liq ko'rinish, o'quvchilar tahlili bilan
	c, b := do(t, h, teacher, "GET", "/api/centers/c1", nil)
	if c != http.StatusOK || b["role"] != "owner" {
		t.Fatalf("ega: %d %v", c, b)
	}
	if n := len(b["groups"].([]any)); n != 4 {
		t.Fatalf("guruhlar: %d", n)
	}
	studs := b["students"].([]any)
	if len(studs) == 0 || b["tests"].(float64) == 0 {
		t.Fatalf("tahlil bo'sh: %d o'quvchi, %v test", len(studs), b["tests"])
	}
	staff := b["staff"].([]any)
	if len(staff) != 4 || staff[0].(map[string]any)["role"] != "owner" {
		t.Fatalf("xodimlar: %v", staff)
	}

	// O'qituvchi (xodimlar guruhi a'zosi): o'quvchilar tahlili yo'q
	c, b = do(t, h, student("t1"), "GET", "/api/centers/c1", nil)
	if c != http.StatusOK || b["role"] != "teacher" || b["students"] != nil {
		t.Fatalf("o'qituvchi: %d role=%v students=%v", c, b["role"], b["students"] != nil)
	}
	if c, _ := do(t, h, student("t1"), "GET", "/api/centers/c1/students/s0", nil); c != http.StatusForbidden {
		t.Fatalf("o'qituvchi o'quvchi tahlilini ko'rdi: %d", c)
	}
	if c, _ := do(t, h, student("t1"), "POST", "/api/centers/c1/subjects", map[string]any{"teacherId": "t2", "subject": "Kimyo"}); c != http.StatusForbidden {
		t.Fatalf("o'qituvchi fan belgiladi: %d", c)
	}
	// Begona (oddiy o'quvchi)
	if c, _ := do(t, h, student(firstMemberOnlyOf(srv, "g1")), "GET", "/api/centers/c1", nil); c != http.StatusForbidden {
		t.Fatalf("begona markazni ko'rdi: %d", c)
	}

	// O'quvchi tahlili: bir nechta fan
	c, b = do(t, h, teacher, "GET", "/api/centers/c1/students/"+studs[0].(map[string]any)["student"].(map[string]any)["id"].(string), nil)
	if c != http.StatusOK || len(b["history"].([]any)) == 0 {
		t.Fatalf("o'quvchi tahlili: %d %v", c, b)
	}

	// Fan belgilash
	if c, b := do(t, h, teacher, "POST", "/api/centers/c1/subjects", map[string]any{"teacherId": "t3", "subject": "Tarix"}); c != http.StatusOK {
		t.Fatalf("fan: %d %v", c, b)
	}
	if srv.store.Data.Centers["c1"].Subjects["t3"] != "Tarix" {
		t.Fatal("fan saqlanmadi")
	}
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/subjects", map[string]any{"teacherId": "nope", "subject": "Tarix"}); c != http.StatusNotFound {
		t.Fatalf("xodim bo'lmaganga fan: %d", c)
	}
}

func TestCenterLinkAndUnlink(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	// t1 g3 da admin emas — ulay olmaydi
	if c, _ := do(t, h, student("t1"), "POST", "/api/centers/c1/groups", map[string]any{"groupId": "g3"}); c != http.StatusForbidden {
		t.Fatalf("admin bo'lmagan guruh ulandi: %d", c)
	}
	if c, b := do(t, h, teacher, "POST", "/api/centers/c1/groups", map[string]any{"groupId": "g3"}); c != http.StatusOK {
		t.Fatalf("ulash: %d %v", c, b)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/groups", map[string]any{"groupId": "g3"}); c != http.StatusConflict {
		t.Fatalf("ikki marta ulandi: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/groups", map[string]any{"groupId": "g8"}); c != http.StatusBadRequest {
		t.Fatalf("xodimlar guruhi sinf sifatida ulandi: %d", c)
	}
	// t1 o'zi ulamagan guruhni ajrata olmaydi, o'zinikini — oladi
	if c, _ := do(t, h, student("t1"), "DELETE", "/api/centers/c1/groups/g1", nil); c != http.StatusForbidden {
		t.Fatalf("begona guruh ajratildi: %d", c)
	}
	if c, _ := do(t, h, student("t1"), "DELETE", "/api/centers/c1/groups/g4", nil); c != http.StatusOK {
		t.Fatalf("o'z guruhini ajrata olmadi: %d", c)
	}
	if srv.store.Data.Centers["c1"].hasGroup("g4") {
		t.Fatal("g4 ajratilmadi")
	}
}

func TestCreateCenterAndStaffGroupHidden(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	_, b := do(t, h, teacher, "GET", "/api/centers", nil)
	cands := map[string]bool{}
	for _, x := range b["staffCandidates"].([]any) {
		cands[x.(map[string]any)["id"].(string)] = true
	}
	if !cands["g7"] || cands["g1"] || cands["g8"] {
		t.Fatalf("nomzodlar: %v", cands)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/centers", map[string]any{"groupId": "g1", "name": "Yangi"}); c != http.StatusConflict {
		t.Fatalf("testli/ulangan guruhdan markaz: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/centers", map[string]any{"groupId": "g7", "name": "X"}); c != http.StatusBadRequest {
		t.Fatalf("qisqa nom: %d", c)
	}
	c, b := do(t, h, teacher, "POST", "/api/centers", map[string]any{"groupId": "g7", "name": "Ziyo markazi"})
	if c != http.StatusCreated || b["id"] != "c2" {
		t.Fatalf("yaratish: %d %v", c, b)
	}
	// Xodimlar guruhi endi "Guruhlarim"da ko'rinmaydi
	_, boot := do(t, h, teacher, "GET", "/api/bootstrap", nil)
	for _, g := range boot["groups"].([]any) {
		if id := g.(map[string]any)["id"]; id == "g7" || id == "g8" {
			t.Fatalf("xodimlar guruhi guruhlar ro'yxatida: %v", id)
		}
	}
	// Xodimlar guruhiga test chiqarib bo'lmaydi
	srv.store.mu.Lock()
	for i := range srv.store.Data.Groups {
		if srv.store.Data.Groups[i].ID == "g7" {
			srv.store.Data.Groups[i].Subject = "Matematika"
		}
	}
	srv.store.mu.Unlock()
	if c, _ := do(t, h, teacher, "POST", "/api/tests", activeTestBody("g7")); c != http.StatusForbidden {
		t.Fatalf("xodimlar guruhiga test: %d", c)
	}
}

func TestCenterPersists(t *testing.T) {
	path := filepath.Join(t.TempDir(), "c.db")
	s, err := NewStore(path, true, "")
	if err != nil {
		t.Fatal(err)
	}
	s.Close()
	s2, err := NewStore(path, false, "")
	if err != nil {
		t.Fatal(err)
	}
	defer s2.Close()
	c := s2.Data.Centers["c1"]
	if c == nil || len(c.Groups) != 4 || c.Subjects["t1"] != "Ingliz tili" {
		t.Fatalf("markaz saqlanmadi: %+v", c)
	}
	g, _ := s2.groupLocked("g8")
	if !g.Staff {
		t.Fatal("Group.Staff saqlanmadi")
	}
}
