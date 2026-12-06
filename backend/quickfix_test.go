package main

import (
	"net/http"
	"path/filepath"
	"strings"
	"testing"
)

// O'chirilgan testning ID'si qayta berilmaydi, kartalar statistikasi ham o'chadi,
// hisoblagich qayta ishga tushgandan keyin ham saqlanadi.
func TestDeletedTestIDNotReused(t *testing.T) {
	srv, h := newTestServer(t)
	body := map[string]any{
		"test": map[string]any{"title": "ID testi", "groupIds": []string{"g1"}, "durationMin": 10, "status": "active", "mode": "questions"},
		"bank": []map[string]any{{"id": "x1", "text": "2+2?", "options": []string{"3", "4"}, "correct": 1}},
	}
	c, b := do(t, h, teacher, "POST", "/api/tests", body)
	if c != http.StatusCreated {
		t.Fatalf("yaratilmadi: %d %v", c, b)
	}
	first := b["id"].(string)
	srv.store.mu.Lock()
	srv.store.Data.Cards[first+":s1"] = &CardStat{TestID: first, StudentID: "s1"}
	srv.store.mu.Unlock()

	if c, _ := do(t, h, teacher, "DELETE", "/api/tests/"+first, nil); c != http.StatusOK {
		t.Fatalf("o'chirilmadi: %d", c)
	}
	srv.store.mu.RLock()
	_, stale := srv.store.Data.Cards[first+":s1"]
	srv.store.mu.RUnlock()
	if stale {
		t.Fatal("o'chirilgan testning kartalar statistikasi qoldi")
	}
	_, b = do(t, h, teacher, "POST", "/api/tests", body)
	if b["id"] == first {
		t.Fatalf("o'chirilgan test ID'si (%s) qayta berildi", first)
	}
}

func TestLastTestIDPersists(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.db")
	s, err := NewStore(path, false, "")
	if err != nil {
		t.Fatal(err)
	}
	s.mu.Lock()
	id := s.nextTestIDLocked()
	_ = s.save()
	s.mu.Unlock()
	s.Close()

	s2, err := NewStore(path, false, "")
	if err != nil {
		t.Fatal(err)
	}
	defer s2.Close()
	s2.mu.Lock()
	next := s2.nextTestIDLocked()
	s2.mu.Unlock()
	if next == id {
		t.Fatalf("qayta ishga tushgandan keyin ID takrorlandi: %s", id)
	}
}

// Telegram xato bersa — oxirgi ma'lum rol ishlatiladi ("guruhda emassiz" demaymiz)
func TestMembershipFallbackOnTelegramError(t *testing.T) {
	store := mustStore(t, false)
	store.mu.Lock()
	store.Data.Groups = append(store.Data.Groups, Group{ID: "gx", Name: "X", TgChatID: -100})
	store.mu.Unlock()
	store.RecordMembership("tg42", "gx", MemberMember)

	tg := NewTgClient("bad")
	tg.base = "http://127.0.0.1:1" // ulanib bo'lmaydi
	m := NewTgMembership(tg, store)
	g := Group{ID: "gx", TgChatID: -100}
	if st := m.Status(g, Identity{StudentID: "tg42", TgID: 42}); st != MemberMember {
		t.Fatalf("xatoda oxirgi rol qaytmadi: %s", st)
	}
	if st := m.Status(g, Identity{StudentID: "tg43", TgID: 43}); st != MemberNone {
		t.Fatalf("noma'lum foydalanuvchi a'zo bo'lib qoldi: %s", st)
	}
}

// CSV'dagi guruh — testning o'quvchi a'zo bo'lgan guruhi
func TestResultsCSVGroupColumn(t *testing.T) {
	srv, _ := newTestServer(t)
	srv.store.mu.RLock()
	var test Test
	for _, x := range srv.store.Data.Tests {
		if len(srv.store.Data.Results[x.ID]) > 0 && len(x.GroupIDs) == 1 {
			test = x
			break
		}
	}
	gname := ""
	for _, g := range srv.store.Data.Groups {
		if test.ID != "" && g.ID == test.GroupIDs[0] {
			gname = g.Name
		}
	}
	srv.store.mu.RUnlock()
	if test.ID == "" {
		t.Skip("demo natijali test yo'q")
	}
	var sb strings.Builder
	srv.writeResultsCSV(&sb, test)
	lines := strings.Split(strings.TrimSpace(sb.String()), "\n")
	if len(lines) < 2 || !strings.Contains(lines[1], gname) {
		t.Fatalf("guruh nomi (%s) CSV'da yo'q: %q", gname, lines[1])
	}
}
