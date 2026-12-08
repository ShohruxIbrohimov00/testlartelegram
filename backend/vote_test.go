package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestAskThreshold(t *testing.T) {
	cases := map[int]int{0: 1, 1: 1, 3: 2, 9: 5, 10: 4, 20: 8, 21: 7, 30: 9, 31: 8, 40: 10, 41: 11, 500: 11}
	for n, want := range cases {
		if got := askThreshold(n); got != want {
			t.Errorf("N=%d: kutilgan %d, chiqdi %d", n, want, got)
		}
	}
}

func TestGroupAskNeed(t *testing.T) {
	cases := []struct{ pct, n, want int }{
		{0, 20, 8}, {-1, 20, 0}, {10, 20, 2}, {15, 20, 3}, {100, 20, 20}, {50, 0, 1}, {1, 5, 1}, {150, 4, 4},
	}
	for _, c := range cases {
		if got := groupAskNeed(c.pct, c.n); got != c.want {
			t.Errorf("pct=%d N=%d: kutilgan %d, chiqdi %d", c.pct, c.n, c.want, got)
		}
	}
}

func TestIsCommandAndWinner(t *testing.T) {
	for text, want := range map[string]bool{
		"/test_ishlaylik": true, "/test_ishlaylik@TestBot": true, "/Test_Ishlaylik iltimos": true,
		"test_ishlaylik": false, "/test": false, "": false, "salom /test_ishlaylik": false,
	} {
		if isCommand(text, "test_ishlaylik") != want {
			t.Errorf("%q: kutilgan %v", text, want)
		}
	}
	if pickWinner([]int{2, 5, 5, 1}) != 1 || pickWinner([]int{0, 0}) != 0 {
		t.Error("g'olib noto'g'ri: teng bo'lsa yangirog'i (oldinroq turgani) yutishi kerak")
	}
}

func fastVotes(srv *Server) {
	srv.asks.period = 40 * time.Millisecond
	srv.live.autoLobby = 120 * time.Millisecond
	srv.live.autoReveal = 30 * time.Millisecond
}

func waitFor(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for i := 0; i < 200; i++ {
		if ok() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("kutilmadi: %s", what)
}

// prepG1: demo'dagi jonli test 17 tugatiladi va g1 kutubxonasiga yana bitta test qo'shiladi
func prepG1(t *testing.T, srv *Server, h http.Handler) {
	t.Helper()
	srv.store.mu.Lock()
	for i := range srv.store.Data.Tests {
		if srv.store.Data.Tests[i].Live {
			srv.store.Data.Tests[i].Status = StatusFinished
		}
	}
	srv.store.mu.Unlock()
	req := liveReq(10, liveBank)
	tt := req["test"].(map[string]any)
	tt["live"], tt["status"], tt["library"], tt["title"] = false, "draft", true, "Kutubxona: yangi"
	if c, b := do(t, h, teacher, "POST", "/api/tests", req); c != http.StatusCreated {
		t.Fatalf("kutubxona testi: %d %v", c, b)
	}
}

func autoLiveIn(srv *Server, groupID string) (Test, bool) {
	t, ok := srv.activeLiveIn(groupID)
	return t, ok && t.LiveAuto
}

func TestAskVoteStartsAutoLive(t *testing.T) {
	srv, h := newTestServer(t)
	fastVotes(srv)
	prepG1(t, srv, h)
	g := srv.groupsByID([]string{"g1"})[0]
	cands := srv.voteCandidates("g1")
	if len(cands) < 2 {
		t.Fatalf("g1 kutubxonasida kamida 2 mos test kerak: %d", len(cands))
	}
	ms := membersOf(srv, "g1")
	need := askThreshold(srv.members.StudentCount(g))
	if need < 2 || len(ms) <= need {
		t.Fatalf("chegara %d, a'zolar %d", need, len(ms))
	}
	ask := func(sid string) string { return srv.askTest(g, Identity{StudentID: sid}, sid) }

	if r := ask(ms[0]); !strings.Contains(r, "1/") {
		t.Fatalf("birinchi so'rov: %q", r)
	}
	if r := ask(ms[0]); !strings.Contains(r, "hisobga olingan") {
		t.Fatalf("takroriy so'rov ikki marta sanaldi: %q", r)
	}
	if r := srv.askTest(g, Identity{StudentID: "begona"}, "Begona"); r != "" {
		t.Fatalf("guruhda yo'q odam so'rov berdi: %q", r)
	}
	for _, sid := range ms[1 : need-1] {
		ask(sid)
	}
	if _, ok := autoLiveIn(srv, "g1"); ok {
		t.Fatal("chegaraga yetmasdan musobaqa boshlandi")
	}
	if r := ask(ms[need-1]); r != "" {
		t.Fatalf("chegaraga yetganda ovoz berish boshlanmadi: %q", r)
	}
	if r := ask(ms[need]); !strings.Contains(r, "Ovoz berish ketyapti") {
		t.Fatalf("ovoz berish paytida: %q", r)
	}

	var lt Test
	waitFor(t, "ovozdan keyin musobaqa", func() bool { var ok bool; lt, ok = autoLiveIn(srv, "g1"); return ok })
	if lt.Title != cands[0].Title || !lt.Live || lt.LiveSec != autoLiveSec || lt.Questions == 0 {
		t.Fatalf("g'olib (ovozlar teng — eng yangi) musobaqa bo'lmadi: %+v", lt)
	}
	if r := ask(ms[0]); !strings.Contains(r, "ketyapti") {
		t.Fatalf("musobaqa paytida yangi so'rov qabul qilindi: %q", r)
	}

	// Avto rejim: kutish zali o'zi tugaydi, savollar o'zi almashadi, oxirida natija yoziladi
	gm := srv.live.existing(lt.ID)
	gm.mu.Lock()
	gm.limitMs = 40
	gm.addPlayerLocked(ms[0], "Bir")
	st := gm.stateLocked(false)
	gm.mu.Unlock()
	if !st.Auto || st.StartsAt == 0 {
		t.Fatalf("kutish zalida avto boshlanish vaqti yo'q: %+v", st)
	}
	waitFor(t, "musobaqa o'zi boshlanishi", func() bool { return liveState(gm, false).Phase != LiveLobby })
	if c, _ := do(t, h, student(ms[0]), "POST", "/api/tests/"+lt.ID+"/live/answer",
		map[string]any{"index": liveState(gm, false).Index, "answer": map[string]any{"c": 0}}); c != http.StatusOK && c != http.StatusConflict {
		t.Fatalf("javob: %d", c)
	}
	waitFor(t, "musobaqa o'zi tugashi", func() bool { return liveState(gm, false).Phase == LiveDone })
	fin, _ := srv.snapshotTest(lt.ID)
	if fin.Status != StatusFinished || len(srv.store.Data.Results[lt.ID]) == 0 {
		t.Fatalf("natija yozilmadi: %s %d", fin.Status, len(srv.store.Data.Results[lt.ID]))
	}
	// Musobaqa tugagach yana so'rash mumkin
	if r := ask(ms[0]); !strings.Contains(r, "1/") {
		t.Fatalf("musobaqadan keyin so'rov: %q", r)
	}
}

func TestAskAdminAndEmptyLibrary(t *testing.T) {
	srv, h := newTestServer(t)
	fastVotes(srv)
	prepG1(t, srv, h)
	admin := Identity{DevTeacher: true}

	g7 := srv.groupsByID([]string{"g7"})[0]
	if r := srv.askTest(g7, admin, "O'qituvchi"); !strings.Contains(r, "mos test yo'q") {
		t.Fatalf("bo'sh kutubxona: %q", r)
	}
	g1 := srv.groupsByID([]string{"g1"})[0]
	if r := srv.askTest(g1, admin, "O'qituvchi"); r != "" {
		t.Fatalf("admin so'rasa ovoz berish darhol boshlanishi kerak: %q", r)
	}
	waitFor(t, "admin boshlagan musobaqa", func() bool { _, ok := autoLiveIn(srv, "g1"); return ok })

	// API orqali avto musobaqa yaratib bo'lmaydi
	req := liveReq(10, liveBank)
	req["test"].(map[string]any)["liveAuto"] = true
	req["test"].(map[string]any)["groupIds"] = []string{"g2"}
	if _, b := do(t, h, teacher, "POST", "/api/tests", req); b["liveAuto"] == true {
		t.Fatal("liveAuto API orqali o'rnatildi")
	}
}

func TestChatMemberUpdates(t *testing.T) {
	srv, _ := newTestServer(t)
	g := srv.upsertGroup(-555, "Kurs")
	send := func(status string) {
		body, _ := json.Marshal(map[string]any{"chat_member": map[string]any{
			"chat":            map[string]any{"id": -555, "type": "supergroup"},
			"new_chat_member": map[string]any{"status": status, "user": map[string]any{"id": 777, "first_name": "Ali"}},
		}})
		rec := httptest.NewRecorder()
		srv.handleTelegramWebhook(rec, httptest.NewRequest("POST", "/api/telegram/webhook", bytes.NewReader(body)))
		if rec.Code != http.StatusOK {
			t.Fatalf("webhook: %d", rec.Code)
		}
	}
	role := func() MemberStatus {
		srv.store.mu.RLock()
		defer srv.store.mu.RUnlock()
		return srv.store.Data.Memberships["tg777"][g.ID]
	}
	send("member")
	if role() != MemberMember {
		t.Fatalf("kirgan a'zo yozilmadi: %q", role())
	}
	send("administrator")
	if role() != MemberAdmin {
		t.Fatalf("admin bo'lgani yozilmadi: %q", role())
	}
	send("left")
	if role() != "" {
		t.Fatalf("chiqib ketgan a'zo qoldi: %q", role())
	}
}
