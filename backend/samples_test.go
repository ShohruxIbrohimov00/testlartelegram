package main

import (
	"net/http"
	"strconv"
	"testing"
	"time"
)

// correctAnswer: savolning to'liq to'g'ri javobi (o'quvchi yuboradigan formatda)
func correctAnswer(q Question) Answer {
	switch q.Kind() {
	case QSingle:
		c := q.Correct
		return Answer{C: &c}
	case QMulti:
		return Answer{M: append([]int(nil), q.Corrects...)}
	case QText:
		return Answer{T: q.Accept[0]}
	case QCloze:
		g := make([]string, len(q.Gaps))
		for i, gap := range q.Gaps {
			if len(gap.Options) > 0 {
				g[i] = strconv.Itoa(gap.Correct)
			} else {
				g[i] = gap.Accept[0]
			}
		}
		return Answer{G: g}
	case QPassage:
		m := make([]int, len(q.Items))
		for i, it := range q.Items {
			m[i] = it.Correct
		}
		return Answer{M: m}
	case QMatch:
		perm := q.matchPerm()
		m := make([]int, len(q.Pairs))
		for shown, pair := range perm {
			m[pair] = shown
		}
		return Answer{M: m}
	}
	return Answer{}
}

func TestSamplesValidAndAnswerKeysScore100(t *testing.T) {
	srv, h := newTestServer(t)
	sid := firstMemberOnlyOf(srv, "g1")
	if sid == "" {
		t.Fatal("g1 a'zosi topilmadi")
	}

	srv.store.mu.Lock()
	added, err := srv.store.seedSamplesLocked("g1", time.Now().UnixMilli())
	srv.store.mu.Unlock()
	if err != nil {
		t.Fatal(err)
	}
	if len(added) != len(sampleSets()) {
		t.Fatalf("%d ta qo'shildi, %d kutilgan", len(added), len(sampleSets()))
	}
	// Qayta chaqirish — takror qo'shmaydi
	srv.store.mu.Lock()
	again, _ := srv.store.seedSamplesLocked("g1", time.Now().UnixMilli())
	srv.store.mu.Unlock()
	if len(again) != 0 {
		t.Fatalf("takror qo'shildi: %v", again)
	}

	srv.store.mu.RLock()
	var tests []Test
	for _, x := range srv.store.Data.Tests {
		for _, s := range sampleSets() {
			if x.Title == s.Title {
				tests = append(tests, x)
				if x.Subject != s.Subject {
					t.Errorf("%s: fan %q, kutilgan %q", x.Title, x.Subject, s.Subject)
				}
			}
		}
	}
	srv.store.mu.RUnlock()

	for _, x := range tests {
		if x.Mode == ModeCards {
			if _, b := do(t, h, student(sid), "GET", "/api/tests/"+x.ID+"/exam", nil); b["state"] != "cards" {
				t.Errorf("%s: kartalar o'quvchiga ochilmadi: %v", x.Title, b["state"])
			}
			continue
		}
		if c, b := do(t, h, student(sid), "GET", "/api/tests/"+x.ID+"/practice", nil); c != http.StatusOK {
			t.Fatalf("%s: mashq ochilmadi: %d %v", x.Title, c, b)
		}
		srv.store.mu.RLock()
		bank := srv.store.GetBank(x.ID, x.Questions)
		srv.store.mu.RUnlock()
		answers := map[string]Answer{}
		for _, q := range bank {
			answers[q.ID] = correctAnswer(q)
		}
		c, b := do(t, h, student(sid), "POST", "/api/tests/"+x.ID+"/practice", map[string]any{"answers": answers, "seconds": 60})
		if c != http.StatusOK || b["pct"] != float64(100) {
			t.Errorf("%s: to'g'ri javoblar bilan %v%% (%v/%v), 100%% kutilgan", x.Title, b["pct"], b["correct"], b["total"])
		}
	}
}

// Flesh-kartalar: o'quvchi o'rgangan kartalar o'qituvchi tahlilida ko'rinadi
func TestCardsProgressReachesTeacherStats(t *testing.T) {
	srv, _ := newTestServer(t)
	mux := http.NewServeMux()
	a := srv.requireAuth
	mux.HandleFunc("GET /api/tests/{id}/exam", a(srv.handleGetExam))
	mux.HandleFunc("POST /api/tests/{id}/cards/progress", a(srv.handleCardsProgress))
	mux.HandleFunc("GET /api/tests/{id}/cards/stats", a(srv.handleCardsStats))
	sid := firstMemberOnlyOf(srv, "g1")

	srv.store.mu.Lock()
	if _, err := srv.store.seedSamplesLocked("g1", time.Now().UnixMilli()); err != nil {
		t.Fatal(err)
	}
	var cards Test
	for _, x := range srv.store.Data.Tests {
		if x.Mode == ModeCards && x.Title == irregularVerbsCards().Title {
			cards = x
		}
	}
	bank := srv.store.GetBank(cards.ID, cards.Questions)
	srv.store.mu.Unlock()

	_, b := do(t, mux, student(sid), "GET", "/api/tests/"+cards.ID+"/exam", nil)
	if b["state"] != "cards" {
		t.Fatalf("kartalar ochilmadi: %v", b)
	}
	// Ochilish + 3 ta karta o'rganildi, 1 tasi qiyin
	do(t, mux, student(sid), "POST", "/api/tests/"+cards.ID+"/cards/progress", map[string]any{"known": []string{}, "hard": map[string]int{}, "open": true})
	c, _ := do(t, mux, student(sid), "POST", "/api/tests/"+cards.ID+"/cards/progress", map[string]any{
		"known": []string{bank[0].ID, bank[1].ID, bank[2].ID}, "hard": map[string]int{bank[3].ID: 2},
	})
	if c != http.StatusOK {
		t.Fatalf("progress: %d", c)
	}
	c, st := do(t, mux, teacher, "GET", "/api/tests/"+cards.ID+"/cards/stats", nil)
	if c != http.StatusOK {
		t.Fatalf("stats: %d %v", c, st)
	}
	var row map[string]any
	for _, s := range st["students"].([]any) {
		m := s.(map[string]any)
		if m["student"].(map[string]any)["id"] == sid {
			row = m
		}
	}
	if row == nil {
		t.Fatalf("o'quvchi tahlilda yo'q (boshlamaganlar ro'yxatida qolgan)")
	}
	if row["known"] != float64(3) || row["hard"] != float64(2) || row["opens"] != float64(1) {
		t.Fatalf("tahlil noto'g'ri: %v", row)
	}
}
