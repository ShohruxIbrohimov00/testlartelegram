package main

import (
	"testing"
)

func TestChallengeFlow(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	srv.store.mu.Lock()
	srv.store.Data.Challenges = map[string]*Challenge{}
	delete(srv.store.Data.Practice, "16:s5")
	srv.store.testByIDLocked("16").Shareable = false
	srv.store.mu.Unlock()

	// Test chaqiruvga ochilmagan
	if c, _ := do(t, h, student("s5"), "POST", "/api/tests/16/challenge", nil); c != 409 {
		t.Fatalf("yopiq test: %d", c)
	}
	if c, b := do(t, h, teacher, "POST", "/api/tests/16/shareable", map[string]bool{"on": true}); c != 200 || b["shareable"] != true {
		t.Fatalf("shareable: %d %v", c, b)
	}
	if c, _ := do(t, h, student("s5"), "POST", "/api/tests/16/shareable", map[string]bool{"on": false}); c == 200 {
		t.Fatal("o'quvchi o'zgartira olmasligi kerak")
	}
	// Avval o'zi ishlashi kerak
	if c, _ := do(t, h, student("s5"), "POST", "/api/tests/16/challenge", nil); c != 409 {
		t.Fatalf("mashqsiz: %d", c)
	}
	if c, _ := do(t, h, student("s5"), "POST", "/api/tests/16/practice", map[string]any{"answers": map[string]any{}, "seconds": 100}); c != 200 {
		t.Fatalf("practice: %d", c)
	}
	c, ch := do(t, h, student("s5"), "POST", "/api/tests/16/challenge", nil)
	if c != 200 || ch["code"] == "" {
		t.Fatalf("challenge: %d %v", c, ch)
	}
	code := ch["code"].(string)
	_, again := do(t, h, student("s5"), "POST", "/api/tests/16/challenge", nil)
	if again["code"] != code {
		t.Fatal("bitta test — bitta chaqiruv")
	}
	// Guruhsiz begona do'st ko'radi va ishlaydi
	c, v := do(t, h, student("begona"), "GET", "/api/challenges/"+code, nil)
	if c != 200 || v["open"] != true || len(v["safeBank"].([]any)) != 10 {
		t.Fatalf("view: %d %v", c, v)
	}
	if tst := v["test"].(map[string]any); tst["groupIds"] != nil {
		t.Fatalf("guruh oshkor: %v", tst)
	}
	srv.store.mu.RLock()
	bank := srv.store.GetBank("16", 10)
	srv.store.mu.RUnlock()
	answers := map[string]any{}
	for _, q := range bank {
		if q.Type == QSingle {
			answers[q.ID] = map[string]any{"c": q.Correct}
		}
	}
	c, res := do(t, h, student("begona"), "POST", "/api/challenges/"+code, map[string]any{"answers": answers, "seconds": 50})
	if c != 200 || res["bank"] == nil {
		t.Fatalf("submit: %d %v", c, res)
	}
	do(t, h, student("begona"), "POST", "/api/challenges/"+code, map[string]any{"answers": map[string]any{}, "seconds": 5})
	srv.store.mu.RLock()
	tries := srv.store.Data.Challenges[code].Tries
	notes := len(srv.store.growthOut)
	srv.store.mu.RUnlock()
	if len(tries) != 1 || tries[0].Attempts != 2 || tries[0].Pct != int(res["pct"].(float64)) {
		t.Fatalf("eng yaxshi natija saqlanishi kerak: %+v", tries)
	}
	if notes == 0 {
		t.Fatal("chaqiruv egasiga xabar yo'q")
	}
	// Yopilsa — ishlab bo'lmaydi
	do(t, h, teacher, "POST", "/api/tests/16/shareable", map[string]bool{"on": false})
	if c, _ := do(t, h, student("begona"), "POST", "/api/challenges/"+code, map[string]any{"answers": answers}); c != 409 {
		t.Fatalf("yopiq chaqiruv: %d", c)
	}
	if c, _ := do(t, h, student("begona"), "GET", "/api/challenges/nope", nil); c != 404 {
		t.Fatalf("topilmadi: %d", c)
	}
}
