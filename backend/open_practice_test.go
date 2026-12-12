package main

import (
	"net/http"
	"strings"
	"testing"
)

func TestOpenPractice(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	loadOpen()
	for _, s := range openSubjects {
		t.Logf("%s: %d", s.Name, len(openPools[s.Code]))
		if len(openPools[s.Code]) < 30 {
			t.Fatalf("%s: savol kam (%d)", s.Name, len(openPools[s.Code]))
		}
	}
	gid := srv.store.EnsureStudentByTg(777001, "Mehmon").ID // hech bir guruhda yo'q
	guest := student(gid)
	srv.store.mu.Lock()
	srv.store.refLocked("s1")
	srv.store.refLocked(gid).JoinedBy = "s1"
	srv.store.mu.Unlock()

	code, b := do(t, h, guest, "GET", "/api/open", nil)
	if b["subjects"] == nil {
		t.Fatalf("fanlar: %d %v", code, b)
	}
	if len(b["subjects"].([]any)) != len(openSubjects) {
		t.Fatalf("fanlar: %v", b)
	}
	if c, _ := do(t, h, guest, "GET", "/api/open/astrologiya", nil); c != http.StatusNotFound {
		t.Fatalf("yo'q fan ochildi: %d", c)
	}
	seen := map[string]bool{}
	var keys []string
	for round := 0; round < 4; round++ {
		_, b = do(t, h, guest, "GET", "/api/open/fizika", nil)
		keys = nil
		for _, x := range b["questions"].([]any) {
			q := x.(map[string]any)
			for _, f := range []string{"correct", "accept", "explain"} {
				if _, ok := q[f]; ok {
					t.Fatalf("javob oshkor bo'ldi: %s", f)
				}
			}
			id := q["id"].(string)
			if seen[id] {
				t.Fatalf("savol takrorlandi: %s", id)
			}
			seen[id] = true
			keys = append(keys, id)
		}
		if len(keys) != openRound {
			t.Fatalf("savollar soni: %d", len(keys))
		}
	}
	// Bittasi xato, qolgani to'g'ri
	ans := map[string]any{}
	for i, k := range keys {
		q := openByKey[k].Q
		switch {
		case i == 0:
		case q.Kind() == QText:
			ans[k] = map[string]any{"t": q.Accept[0]}
		default:
			ans[k] = map[string]any{"c": q.Correct}
		}
	}
	c, r := do(t, h, guest, "POST", "/api/open/fizika", map[string]any{"keys": keys, "answers": ans, "seconds": 60})
	if c != 200 || r["pct"].(float64) != 90 || r["game"] == nil || r["stat"].(map[string]any)["best"].(float64) != 90 {
		t.Fatalf("natija: %d %v", c, r["pct"])
	}
	_, m := do(t, h, guest, "GET", "/api/me/mistakes", nil)
	if m["total"].(float64) != 1 {
		t.Fatalf("xatolar daftari: %v", m)
	}
	srv.store.mu.RLock()
	friends := srv.store.Data.Refs["s1"].Friends
	srv.store.mu.RUnlock()
	if friends != 1 {
		t.Fatalf("do'st taklifi hisoblanmadi: %d", friends)
	}
	// Boshqa fan kaliti qabul qilinmaydi
	if c, _ := do(t, h, guest, "POST", "/api/open/kimyo", map[string]any{"keys": keys}); c != http.StatusConflict {
		t.Fatalf("boshqa fan kaliti: %d", c)
	}
	// Rasmiy o'tkazilayotgan test savoli mashqda ham, xatolarda ham chiqmaydi
	srv.store.mu.Lock()
	bank := []Question{}
	for _, x := range openPools["fizika"] {
		if x.Key == keys[0] || len(bank) < len(openPools["fizika"])-12 {
			bank = append(bank, x.Q)
		}
	}
	srv.store.Data.Tests = append(srv.store.Data.Tests, Test{ID: "busy", Mode: ModeQuestions, Status: StatusActive, GroupIDs: []string{"g1"}, Questions: len(bank)})
	srv.store.Data.Banks["busy"] = bank
	busy := srv.store.openBusyLocked()
	srv.store.mu.Unlock()
	_, b = do(t, h, guest, "GET", "/api/open/fizika", nil)
	for _, x := range b["questions"].([]any) {
		if busy[openByKey[x.(map[string]any)["id"].(string)].Text] {
			t.Fatal("faol test savoli mashqda chiqdi")
		}
	}
	if c, _ := do(t, h, guest, "POST", "/api/open/fizika", map[string]any{"keys": keys[:1]}); c != http.StatusConflict {
		t.Fatalf("faol test javobi ochildi: %d", c)
	}
	_, m = do(t, h, guest, "GET", "/api/me/mistakes", nil)
	if m["total"].(float64) != 0 {
		t.Fatalf("faol test savoli xatolarda: %v", m)
	}
	if !strings.HasPrefix(keys[0], openPrefix) {
		t.Fatal(keys[0])
	}
}
