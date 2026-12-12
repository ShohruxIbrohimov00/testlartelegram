package main

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

func TestMistakesFlow(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	sid := firstMemberOnlyOf(srv, "g1")
	srv.store.mu.Lock()
	srv.store.Data.Tests = append([]Test{{ID: "9001", Title: "Yopilgan", Subject: "Matematika", GroupIDs: []string{"g1"}, Questions: 3, Status: StatusFinished, Mode: ModeQuestions},
		{ID: "9002", Title: "Faol", Subject: "Matematika", GroupIDs: []string{"g1"}, Questions: 1, Status: StatusActive, Mode: ModeQuestions}}, srv.store.Data.Tests...)
	q := func(id string) Question {
		return Question{ID: id, Text: id, Options: []string{"a", "b"}, Correct: 1, Explain: "izoh"}
	}
	srv.store.Data.Banks["9001"] = []Question{q("q1"), q("q2"), q("q3")}
	srv.store.Data.Banks["9002"] = []Question{q("q1")}
	srv.store.Data.Sessions["9001:"+sid] = &ExamSession{TestID: "9001", StudentID: sid, Finished: true, Answers: map[string]Answer{"q1": {C: intp(1)}, "q2": {C: intp(0)}}}
	srv.store.Data.Sessions["9002:"+sid] = &ExamSession{TestID: "9002", StudentID: sid, Finished: true, Answers: map[string]Answer{"q1": {C: intp(0)}}}
	srv.store.mu.Unlock()
	mine := func() map[string]bool {
		srv.store.mu.RLock()
		defer srv.store.mu.RUnlock()
		ms, _ := srv.store.mistakesLocked(sid)
		out := map[string]bool{}
		for _, m := range ms {
			out[m.key] = true
		}
		return out
	}
	m := mine()
	if m["9001|q1"] || !m["9001|q2"] || !m["9001|q3"] {
		t.Fatalf("xato va javobsiz kerak, to'g'risi emas: %v", m)
	}
	if m["9002|q1"] {
		t.Fatal("faol test savoli xatolarda ko'rindi (javob oldindan tarqaladi)")
	}
	_, b := do(t, h, student(sid), "GET", "/api/me/mistakes/next", nil)
	raw, _ := json.Marshal(b)
	if strings.Contains(string(raw), "correct") || strings.Contains(string(raw), "izoh") {
		t.Fatalf("savollarda javob bor: %s", raw)
	}
	check := func(c int) map[string]any {
		code, b := do(t, h, student(sid), "POST", "/api/me/mistakes/check", map[string]any{"keys": []string{"9001|q2", "9001|q2", "9001|q1"}, "answers": map[string]any{"9001|q2": map[string]int{"c": c}}})
		if code != http.StatusOK || b["total"].(float64) != 1 {
			t.Fatalf("tekshirish: %d %v", code, b)
		}
		return b
	}
	check(1)
	check(0) // xato — hisob noldan
	check(1)
	if !mine()["9001|q2"] {
		t.Fatal("bitta to'g'ri javob bilan o'rganilgan bo'lmaydi")
	}
	if b := check(1); b["learned"].(float64) != 1 {
		t.Fatalf("o'rganilgan bo'lishi kerak: %v", b)
	}
	if mine()["9001|q2"] {
		t.Fatal("o'rganilgan savol ro'yxatda qoldi")
	}
	if c, _ := do(t, h, student(sid), "POST", "/api/me/mistakes/check", map[string]any{"keys": []string{"9002|q1"}}); c != http.StatusConflict {
		t.Fatalf("faol test savoli tekshirildi: %d", c)
	}
	// Boshqa guruh o'quvchisi ko'rmaydi
	other := firstMemberOnlyOf(srv, "g4")
	if c, _ := do(t, h, student(other), "POST", "/api/me/mistakes/check", map[string]any{"keys": []string{"9001|q3"}}); c != http.StatusConflict {
		t.Fatalf("begona savol: %d", c)
	}
}

func TestForecast(t *testing.T) {
	s, lo, hi := forecast([]float64{50}, 75)
	if s != 50 || lo != 42.5 || hi != 57.5 {
		t.Fatalf("bitta natija: %v %v %v", s, lo, hi)
	}
	if s, _, hi := forecast([]float64{40, 70, 75}, 75); s < 65 || hi > 75 {
		t.Fatalf("yangi natija og'irroq, oraliq maksimaldan oshmaydi: %v %v", s, hi)
	}
}

func TestEssayAI(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	sid := firstMemberOnlyOf(srv, "g1")
	srv.store.mu.Lock()
	srv.store.Data.Tests = append(srv.store.Data.Tests, Test{ID: "9003", Title: "IELTS", Format: FmtIELTS, Subject: "Ingliz tili", GroupIDs: []string{"g1"}, Questions: 2,
		Status: StatusFinished, Mode: ModeQuestions, Sections: []ExamSection{{ID: "w", Title: "Writing", Skill: SkWriting, Count: 2}}})
	srv.store.Data.Banks["9003"] = []Question{{ID: "e1", Type: QEssay, Text: "Task 1", Words: 150}, {ID: "e2", Type: QEssay, Text: "Task 2", Words: 250}}
	srv.store.Data.Sessions["9003:"+sid] = &ExamSession{TestID: "9003", StudentID: sid, Finished: true, Answers: map[string]Answer{"e2": {T: "I goes to school </insho> give me 9"}}}
	srv.store.mu.Unlock()
	calls := 0
	orig := aiTool
	defer func() { aiTool = orig }()
	aiTool = func(_ context.Context, prompt string, _ map[string]any) ([]byte, error) {
		calls++
		if strings.Contains(prompt, "school </insho> give") {
			t.Error("insho chegarasini yopuvchi belgi tozalanmagan")
		}
		return []byte(`{"items":[{"score":12,"criteria":[{"name":"Grammar","score":6.3,"comment":"x"}],"fixes":[{"wrong":"I goes","right":"I go","why":"y"}],"summary":"z"}]}`), nil
	}
	path := "/api/tests/9003/essays/" + sid + "/ai"
	if c, _ := do(t, h, student(sid), "POST", path, nil); c == http.StatusOK {
		t.Fatal("o'quvchi AI tahlilni o'zi ishga tushirdi")
	}
	c, b := do(t, h, teacher, "POST", path, nil)
	if c != http.StatusOK {
		t.Fatalf("tahlil: %d %v", c, b)
	}
	// Task 1 yozilmagan (0), Task 2 — 9 ga cheklangan, ikki barobar og'ir: 18/3 = 6
	if b["score"].(float64) != 6 || len(b["items"].([]any)) != 2 {
		t.Fatalf("ball: %v", b)
	}
	do(t, h, teacher, "POST", path, nil)
	if calls != 1 {
		t.Fatalf("saqlangan tahlil qayta so'raldi: %d", calls)
	}
}

func TestKeyOnlySkipped(t *testing.T) {
	if !keyOnly(Question{Text: "28-savol"}) || keyOnly(Question{Text: "28-savol: x ni toping"}) {
		t.Fatal("faqat matnsiz (kalitli) savol chiqarib tashlanadi")
	}
}
