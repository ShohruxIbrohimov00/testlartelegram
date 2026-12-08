package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// newTestServer demo ma'lumotli server (DEV_AUTH: X-Role / X-Student-Id)
func newTestServer(t *testing.T) (*Server, http.Handler) {
	t.Helper()
	store := mustStore(t, true)
	bot := NewBotNotifier(store, nil, "")
	live := NewLiveHub(store, bot)
	t.Cleanup(live.Close)
	srv := &Server{
		live:    live,
		asks:    NewAskBook(),
		store:   store,
		bot:     bot,
		auth:    AuthConfig{DevAuth: true},
		members: DevMembership{store: store},
	}
	mux := http.NewServeMux()
	a := srv.requireAuth
	mux.HandleFunc("GET /api/me", a(srv.handleMe))
	mux.HandleFunc("GET /api/bootstrap", a(srv.handleBootstrap))
	mux.HandleFunc("POST /api/tests", a(srv.handleCreateTest))
	mux.HandleFunc("POST /api/tests/{id}/finish", a(srv.handleFinishTest))
	mux.HandleFunc("GET /api/tests/{id}/radar", a(srv.handleRadar))
	mux.HandleFunc("GET /api/tests/{id}/exam", a(srv.handleGetExam))
	mux.HandleFunc("GET /api/rating", a(srv.handleRating))
	mux.HandleFunc("POST /api/tests/{id}/progress", a(srv.handleExamProgress))
	mux.HandleFunc("POST /api/tests/{id}/submit", a(srv.handleExamSubmit))
	mux.HandleFunc("GET /api/groups/{id}", a(srv.handleGroupDetail))
	mux.HandleFunc("POST /api/groups/{id}/subject", a(srv.handleSetGroupSubject))
	mux.HandleFunc("POST /api/groups/{id}/region", a(srv.handleGroupRegion))
	mux.HandleFunc("POST /api/tests/{id}/library", a(srv.handleSetLibrary))
	mux.HandleFunc("GET /api/tests/{id}/practice", a(srv.handleGetPractice))
	mux.HandleFunc("POST /api/tests/{id}/practice", a(srv.handlePracticeSubmit))
	mux.HandleFunc("POST /api/tests/{id}/live/answer", a(srv.handleLiveAnswer))
	mux.HandleFunc("POST /api/tests/{id}/live/next", a(srv.handleLiveNext))
	mux.HandleFunc("DELETE /api/tests/{id}", a(srv.handleDeleteTest))
	return srv, mux
}

type who struct{ role, student string }

var teacher = who{role: "teacher"}

func student(id string) who { return who{role: "student", student: id} }

func do(t *testing.T, h http.Handler, u who, method, path string, body any) (int, map[string]any) {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("X-Role", u.role)
	req.Header.Set("X-Student-Id", u.student)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out
}

// firstMemberOnlyOf: faqat shu guruh a'zosi bo'lgan o'quvchi
func firstMemberOnlyOf(srv *Server, groupID string) string {
	for sid, m := range srv.store.Data.Memberships {
		if len(m) == 1 && m[groupID] == MemberMember {
			return sid
		}
	}
	return ""
}

func TestRolesComeFromGroups(t *testing.T) {
	srv, h := newTestServer(t)
	g1 := firstMemberOnlyOf(srv, "g1") // test 12 — g1 guruhi uchun
	g4 := firstMemberOnlyOf(srv, "g4")

	if _, b := do(t, h, student(g1), "GET", "/api/tests/12/exam", nil); b["state"] != "ok" {
		t.Fatalf("g1 a'zosi testni ocha olmadi: %v", b["state"])
	}
	if _, b := do(t, h, student(g4), "GET", "/api/tests/12/exam", nil); b["state"] != "notmember" {
		t.Fatalf("boshqa guruh a'zosi testga kirdi: %v", b["state"])
	}
	if _, b := do(t, h, teacher, "GET", "/api/tests/12/exam", nil); b["state"] != "admin" {
		t.Fatalf("admin o'quvchi sifatida kirdi: %v", b["state"])
	}
	if c, _ := do(t, h, student(g1), "POST", "/api/tests/12/finish", nil); c != http.StatusForbidden {
		t.Fatalf("o'quvchi testni yakunladi: %d", c)
	}
	if c, _ := do(t, h, student(g1), "GET", "/api/tests/12/radar", nil); c != http.StatusForbidden {
		t.Fatalf("o'quvchi radarni ko'rdi: %d", c)
	}
	_, me := do(t, h, student(g1), "GET", "/api/me", nil)
	if me["role"] != "student" || len(me["memberGroups"].([]any)) != 1 {
		t.Fatalf("/me noto'g'ri: %v", me)
	}
}

func TestExamHidesAnswersUntilClosed(t *testing.T) {
	srv, h := newTestServer(t)
	g1 := firstMemberOnlyOf(srv, "g1")
	_, b := do(t, h, student(g1), "GET", "/api/tests/12/exam", nil)
	if _, has := b["bank"]; has {
		t.Fatal("faol testda to'g'ri javoblar berildi")
	}
	raw, _ := json.Marshal(b["safeBank"])
	if strings.Contains(string(raw), "correct") {
		t.Fatal("safeBank ichida correct bor")
	}
	_, boot := do(t, h, student(g1), "GET", "/api/bootstrap", nil)
	if len(boot["banks"].(map[string]any)) != 0 || len(boot["sheets"].(map[string]any)) != 0 {
		t.Fatal("bootstrap o'quvchiga javoblarni berdi")
	}
}

func TestSubmitOnceAndServerTime(t *testing.T) {
	srv, h := newTestServer(t)
	g1 := firstMemberOnlyOf(srv, "g1")
	do(t, h, student(g1), "GET", "/api/tests/12/exam", nil) // sessiya ochiladi

	// Sessiya 90 soniya oldin ochilgan deb hisoblaymiz
	srv.store.Data.Sessions["12:"+g1].StartedAt -= 90_000

	c, b := do(t, h, student(g1), "POST", "/api/tests/12/submit", map[string]any{
		"answers": map[string]int{"q12_1": 2, "nonexistent": 1}, "seconds": 1, "studentName": "Hacker",
	})
	if c != http.StatusOK {
		t.Fatalf("topshirish: %d %v", c, b)
	}
	if sec := int(b["seconds"].(float64)); sec < 89 || sec > 95 {
		t.Fatalf("vaqt klientdan olindi yoki noto'g'ri: %d", sec)
	}
	if got := srv.store.Data.Sessions["12:"+g1].Answers; len(got) != 1 {
		t.Fatalf("noma'lum savol javobi saqlandi: %v", got)
	}
	for _, st := range srv.store.Data.Students {
		if st.ID == g1 && st.Name == "Hacker" {
			t.Fatal("o'quvchi ismi so'rov orqali o'zgardi")
		}
	}
	if c, _ := do(t, h, student(g1), "POST", "/api/tests/12/submit", map[string]any{"answers": map[string]int{}}); c != http.StatusConflict {
		t.Fatalf("qayta topshirishga ruxsat berildi: %d", c)
	}
	if c, _ := do(t, h, student(g1), "POST", "/api/tests/12/progress", map[string]any{"answers": map[string]int{}}); c != http.StatusConflict {
		t.Fatalf("topshirgandan keyin progress qabul qilindi: %d", c)
	}
}

func TestSubmitOnlyWhileOpen(t *testing.T) {
	srv, h := newTestServer(t)
	g5 := firstMemberOnlyOf(srv, "g5") // test 10 (g5) — yakunlangan
	if c, _ := do(t, h, student(g5), "POST", "/api/tests/10/submit", map[string]any{"answers": map[string]int{}}); c != http.StatusConflict {
		t.Fatalf("yakunlangan testga topshirildi: %d", c)
	}

	// Yaqinda yopilgan test: 30 soniyalik imkon bor, keyin yo'q
	g1 := firstMemberOnlyOf(srv, "g1")
	do(t, h, student(g1), "GET", "/api/tests/12/exam", nil)
	do(t, h, teacher, "POST", "/api/tests/12/finish", nil)
	if c, b := do(t, h, student(g1), "POST", "/api/tests/12/submit", map[string]any{"answers": map[string]int{}}); c != http.StatusOK {
		t.Fatalf("kechikkan avtomat topshirish rad etildi: %d %v", c, b)
	}
	var other string
	for sid, m := range srv.store.Data.Memberships {
		if m["g1"] == MemberMember && sid != g1 {
			other = sid
			break
		}
	}
	for i := range srv.store.Data.Tests {
		if srv.store.Data.Tests[i].ID == "12" {
			old := time.Now().UnixMilli() - 60_000
			srv.store.Data.Tests[i].FinishedAt = &old
		}
	}
	if c, _ := do(t, h, student(other), "POST", "/api/tests/12/submit", map[string]any{"answers": map[string]int{}}); c != http.StatusConflict {
		t.Fatalf("yopilgandan 1 daqiqa keyin topshirildi: %d", c)
	}
}

func TestCreateTestValidationAndAdminOnly(t *testing.T) {
	srv, h := newTestServer(t)
	good := map[string]any{
		"test": map[string]any{"title": "Yangi test", "groupIds": []string{"g1"}, "durationMin": 10, "status": "active", "mode": "questions"},
		"bank": []map[string]any{{"id": "x1", "text": "2+2?", "options": []string{"3", "4"}, "correct": 1}},
	}
	g1 := firstMemberOnlyOf(srv, "g1")
	if c, _ := do(t, h, student(g1), "POST", "/api/tests", good); c != http.StatusForbidden {
		t.Fatalf("oddiy a'zo test yaratdi: %d", c)
	}
	c, b := do(t, h, teacher, "POST", "/api/tests", good)
	if c != http.StatusCreated || b["questions"].(float64) != 1 || b["startedAt"] == nil {
		t.Fatalf("admin test yarata olmadi: %d %v", c, b)
	}

	bad := []map[string]any{
		{"title": "", "groupIds": []string{"g1"}, "durationMin": 10, "status": "draft", "mode": "questions"},
		{"title": "A", "groupIds": []string{"g1"}, "durationMin": -5, "status": "draft", "mode": "questions"},
		{"title": "A", "groupIds": []string{}, "durationMin": 10, "status": "draft", "mode": "questions"},
		{"title": "A", "groupIds": []string{"g1"}, "durationMin": 10, "status": "finished", "mode": "questions"},
		{"title": "A", "groupIds": []string{"g1"}, "durationMin": 10, "status": "active", "mode": "questions"}, // savolsiz
	}
	for i, tt := range bad {
		if c, _ := do(t, h, teacher, "POST", "/api/tests", map[string]any{"test": tt}); c != http.StatusBadRequest {
			t.Errorf("%d-noto'g'ri test qabul qilindi: %d", i, c)
		}
	}
	if c, _ := do(t, h, teacher, "POST", "/api/tests", map[string]any{
		"test": map[string]any{"title": "A", "groupIds": []string{"nope"}, "durationMin": 10, "status": "draft", "mode": "questions"},
	}); c != http.StatusForbidden {
		t.Errorf("mavjud bo'lmagan guruhga test yaratildi: %d", c)
	}
}

func mustStore(t *testing.T, seed bool) *Store {
	t.Helper()
	s, err := NewStore(filepath.Join(t.TempDir(), "test.db"), seed, "")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}
