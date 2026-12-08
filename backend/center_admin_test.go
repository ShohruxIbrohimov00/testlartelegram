package main

import (
	"net/http"
	"testing"
)

func TestCenterOverviewTeacherAndAnnounce(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()

	// Umumiy panel: ega ko'radi, o'qituvchi — yo'q
	c, b := do(t, h, teacher, "GET", "/api/centers/c1/overview", nil)
	if c != http.StatusOK {
		t.Fatalf("panel: %d %v", c, b)
	}
	if len(b["teachers"].([]any)) == 0 {
		t.Fatalf("o'qituvchilar bo'sh: %v", b)
	}
	if _, ok := b["risk"].([]any); !ok {
		t.Fatalf("risk yo'q: %v", b)
	}
	if c, _ := do(t, h, student("t1"), "GET", "/api/centers/c1/overview", nil); c != http.StatusForbidden {
		t.Fatalf("o'qituvchi panelni ko'rdi: %d", c)
	}

	// O'qituvchini almashtirish
	gid := srv.store.Data.Centers["c1"].Groups[0].GroupID
	if c, _ := do(t, h, student("t1"), "POST", "/api/centers/c1/groups/"+gid+"/teacher", map[string]any{"teacherId": "t2"}); c != http.StatusForbidden {
		t.Fatalf("o'qituvchi almashtirdi: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/groups/"+gid+"/teacher", map[string]any{"teacherId": "begona"}); c != http.StatusBadRequest {
		t.Fatalf("xodim bo'lmagan tayinlandi: %d", c)
	}
	if c, b := do(t, h, teacher, "POST", "/api/centers/c1/groups/"+gid+"/teacher", map[string]any{"teacherId": "t2"}); c != http.StatusOK {
		t.Fatalf("almashtirish: %d %v", c, b)
	}
	if got := srv.store.Data.Centers["c1"].Groups[0].TeacherID; got != "t2" {
		t.Fatalf("saqlanmadi: %s", got)
	}

	// E'lon
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/announce", map[string]any{"text": "a"}); c != http.StatusBadRequest {
		t.Fatalf("qisqa e'lon: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/announce", map[string]any{"text": "Ertaga dars yo'q", "groupIds": []string{"g3"}}); c != http.StatusBadRequest {
		t.Fatalf("markazdan tashqari guruh: %d", c)
	}
	before := len(srv.store.Data.TgLogs)
	c, b = do(t, h, teacher, "POST", "/api/centers/c1/announce", map[string]any{"text": "Ertaga dars yo'q", "staff": true})
	if c != http.StatusOK || b["groups"].(float64) != 4 {
		t.Fatalf("e'lon: %d %v", c, b)
	}
	if len(srv.store.Data.TgLogs) != before+2 {
		t.Fatalf("xabarlar: %d -> %d", before, len(srv.store.Data.TgLogs))
	}
	if c, _ := do(t, h, student("t1"), "POST", "/api/centers/c1/announce", map[string]any{"text": "Salom hammaga"}); c != http.StatusForbidden {
		t.Fatalf("o'qituvchi e'lon yubordi: %d", c)
	}
}

func TestGroupAskSettings(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	if c, _ := do(t, h, student(firstMemberOnlyOf(srv, "g1")), "POST", "/api/groups/g1/settings", map[string]any{"askPct": 20}); c != http.StatusForbidden {
		t.Fatalf("o'quvchi sozladi: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/groups/g1/settings", map[string]any{"askPct": 150}); c != http.StatusBadRequest {
		t.Fatalf("150%%: %d", c)
	}
	if c, b := do(t, h, teacher, "POST", "/api/groups/g4/settings", map[string]any{"askPct": -1}); c != http.StatusOK || b["askPct"].(float64) != -1 {
		t.Fatalf("o'chirish: %d %v", c, b)
	}
	// O'chirilgan guruhda o'quvchi so'rovi rad etiladi
	g := srv.groupsByID([]string{"g4"})[0]
	sid := firstMemberOnlyOf(srv, "g4")
	if r := srv.askTest(g, Identity{StudentID: sid}, "O'quvchi"); r == "" || r[:4] != "🔒" {
		t.Fatalf("o'chirilgan: %q", r)
	}
}
