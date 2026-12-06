package main

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

func parentRoutes(srv *Server) http.Handler {
	mux := http.NewServeMux()
	a := srv.requireAuth
	mux.HandleFunc("POST /api/students/{id}/parent-invite", a(srv.handleParentInvite))
	mux.HandleFunc("GET /api/students/{id}/parents", a(srv.handleParents))
	mux.HandleFunc("DELETE /api/students/{id}/parents/{tg}", a(srv.handleParentRemove))
	return mux
}

func TestParentInviteAccessAndLink(t *testing.T) {
	srv, _ := newTestServer(t)
	srv.auth.BotUsername = "@TestBot"
	h := parentRoutes(srv)
	sid := firstMemberOnlyOf(srv, "g1")
	other := firstMemberOnlyOf(srv, "g2")
	if other == sid || other == "" {
		t.Skip("demo'da ikkinchi o'quvchi yo'q")
	}

	// Boshqa o'quvchi havola ololmaydi; o'zi va guruh admini oladi
	if c, _ := do(t, h, student(other), "POST", "/api/students/"+sid+"/parent-invite", nil); c != http.StatusForbidden {
		t.Fatalf("begona o'quvchi havola oldi: %d", c)
	}
	c, b := do(t, h, student(sid), "POST", "/api/students/"+sid+"/parent-invite", nil)
	link, _ := b["link"].(string)
	if c != http.StatusOK || !strings.HasPrefix(link, "https://t.me/TestBot?start=p_") {
		t.Fatalf("havola: %d %v", c, b)
	}
	if _, b2 := do(t, h, teacher, "POST", "/api/students/"+sid+"/parent-invite", nil); b2["link"] != link {
		t.Fatalf("rotate'siz havola o'zgardi: %v", b2["link"])
	}
	code := strings.TrimPrefix(link, "https://t.me/TestBot?start=p_")

	// Ota-ona ulanadi (Telegram'siz — demo); ro'yxatda ko'rinadi
	srv.onParentStart(777, &TgUser{ID: 777, FirstName: "Ona"}, code)
	_, b = do(t, h, student(sid), "GET", "/api/students/"+sid+"/parents", nil)
	ps := b["parents"].([]any)
	if len(ps) != 1 || ps[0].(map[string]any)["name"] != "Ona" {
		t.Fatalf("ota-ona ro'yxati: %v", b)
	}

	// Yangi havola — eskisi ishlamaydi
	_, b = do(t, h, student(sid), "POST", "/api/students/"+sid+"/parent-invite", map[string]any{"rotate": true})
	if b["link"] == link {
		t.Fatal("rotate havolani almashtirmadi")
	}
	srv.store.mu.Lock()
	if _, msg := srv.store.linkParentLocked(888, "", code, 0); msg == "" {
		t.Error("eski kod bilan ulanib bo'ldi")
	}
	srv.store.mu.Unlock()

	// O'chirish
	_, b = do(t, h, teacher, "DELETE", "/api/students/"+sid+"/parents/777", nil)
	if len(b["parents"].([]any)) != 0 {
		t.Fatalf("o'chirilmadi: %v", b)
	}
}

func TestParentLinkGuards(t *testing.T) {
	store := mustStore(t, false)
	store.mu.Lock()
	defer store.mu.Unlock()
	store.Data.Students = append(store.Data.Students, Student{ID: "tg5", Name: "Ali", TgID: 5})
	store.invalidateStudents()
	store.Data.ParentInvites["tg5"] = &ParentInvite{StudentID: "tg5", Code: "abc"}

	if _, msg := store.linkParentLocked(5, "", "abc", 0); msg == "" {
		t.Error("o'quvchi o'zini ota-ona qilib uladi")
	}
	if _, msg := store.linkParentLocked(10, "", "", 0); msg == "" {
		t.Error("bo'sh kod qabul qilindi")
	}
	for i := 0; i < parentMax; i++ {
		if _, msg := store.linkParentLocked(int64(100+i), "", "abc", 0); msg != "" {
			t.Fatalf("%d-ulanish: %s", i+1, msg)
		}
	}
	if _, msg := store.linkParentLocked(100, "", "abc", 0); msg != "" {
		t.Errorf("qayta ulanish xato berdi: %s", msg)
	}
	if _, msg := store.linkParentLocked(999, "", "abc", 0); msg == "" {
		t.Error("chegaradan ortiq ota-ona ulandi")
	}
}

func TestParentNotifiedOnFinish(t *testing.T) {
	srv, _ := newTestServer(t)
	st := srv.store
	st.mu.Lock()
	defer st.mu.Unlock()
	sid := ""
	var test *Test
	for i := range st.Data.Tests {
		x := &st.Data.Tests[i]
		if x.Status == StatusFinished && len(st.Data.Results[x.ID]) > 0 {
			test, sid = x, st.Data.Results[x.ID][0].Student.ID
			break
		}
	}
	if test == nil {
		t.Skip("demo'da yakunlangan test yo'q")
	}
	st.Data.Parents[parentKey(1, sid)] = &ParentLink{ParentTg: 1, StudentID: sid}
	// Haftalik hisobot: yakshanba 19:00 dan keyin bir marta
	sun := time.Date(2026, 12, 6, 20, 0, 0, 0, uzTime) // yakshanba
	if !st.checkParentReportsLocked(srv.bot, sun) {
		t.Fatal("haftalik hisobot belgilanmadi")
	}
	if st.checkParentReportsLocked(srv.bot, sun.Add(time.Minute)) {
		t.Fatal("haftalik hisobot ikki marta yuborildi")
	}
	if st.checkParentReportsLocked(srv.bot, sun.Add(-2*time.Hour)) {
		t.Fatal("19:00 dan oldin yuborildi")
	}
}
