package main

import (
	"bufio"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"testing"
	"time"
)

func membersOf(srv *Server, groupID string) []string {
	out := []string{}
	for sid, m := range srv.store.Data.Memberships {
		if len(m) == 1 && m[groupID] == MemberMember {
			out = append(out, sid)
		}
	}
	sort.Strings(out)
	return out
}

func liveReq(sec int, bank []map[string]any) map[string]any {
	return map[string]any{
		"test": map[string]any{
			"title": "Jonli", "groupIds": []string{"g1"}, "durationMin": 10,
			"status": "active", "mode": "questions", "live": true, "liveSec": sec,
		},
		"bank": bank,
	}
}

var liveBank = []map[string]any{
	{"id": "a", "text": "2+2?", "options": []string{"3", "4", "5"}, "correct": 1},
	{"id": "b", "type": "multi", "text": "Juft sonlar", "options": []string{"1", "2", "4"}, "corrects": []int{1, 2}},
}

func liveState(g *liveGame, admin bool) LiveState {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.stateLocked(admin)
}

func TestLiveValidation(t *testing.T) {
	_, h := newTestServer(t)
	if c, _ := do(t, h, teacher, "POST", "/api/tests", liveReq(3, liveBank)); c != http.StatusBadRequest {
		t.Fatalf("3 soniyali jonli test qabul qilindi: %d", c)
	}
	bad := append([]map[string]any{}, liveBank...)
	bad = append(bad, map[string]any{"id": "t", "type": "text", "text": "?", "accept": []string{"x"}, "hint": "so'z"})
	if c, _ := do(t, h, teacher, "POST", "/api/tests", liveReq(10, bad)); c != http.StatusBadRequest {
		t.Fatalf("yozma savolli jonli test qabul qilindi: %d", c)
	}
	c, b := do(t, h, teacher, "POST", "/api/tests", liveReq(10, liveBank))
	if c != http.StatusCreated || b["live"] != true || b["antiCheat"] == true {
		t.Fatalf("jonli test yaratilmadi: %d %v", c, b)
	}
}

func TestLiveGameFlow(t *testing.T) {
	srv, h := newTestServer(t)
	_, b := do(t, h, teacher, "POST", "/api/tests", liveReq(10, liveBank))
	id := b["id"].(string)
	ms := membersOf(srv, "g1")
	if len(ms) < 2 {
		t.Fatal("g1 da kamida 2 o'quvchi kerak")
	}
	s1, s2 := ms[0], ms[1]

	if _, e := do(t, h, student(s1), "GET", "/api/tests/"+id+"/exam", nil); e["state"] != "live" {
		t.Fatalf("o'quvchi jonli sahifaga yo'naltirilmadi: %v", e["state"])
	}
	if c, _ := do(t, h, student(s1), "POST", "/api/tests/"+id+"/live/next", nil); c != http.StatusForbidden {
		t.Fatalf("o'quvchi musobaqani boshqardi: %d", c)
	}
	// Kutish zalida javob qabul qilinmaydi
	if c, _ := do(t, h, student(s1), "POST", "/api/tests/"+id+"/live/answer", map[string]any{"index": 0, "answer": map[string]any{"c": 1}}); c != http.StatusConflict {
		t.Fatalf("kutish zalida javob qabul qilindi: %d", c)
	}

	test, _ := srv.snapshotTest(id)
	g := srv.live.game(test)
	g.mu.Lock()
	g.addPlayerLocked(s1, "Bir")
	g.addPlayerLocked(s2, "Ikki")
	g.mu.Unlock()

	if c, _ := do(t, h, teacher, "POST", "/api/tests/"+id+"/live/next", nil); c != http.StatusOK {
		t.Fatalf("musobaqa boshlanmadi: %d", c)
	}
	if st := liveState(g, false); st.Phase != LiveQuestion || st.Index != 0 || st.Dist != nil || st.Correct != nil {
		t.Fatalf("savol davomida o'quvchiga taqsimot yoki javob oshkor: %+v", st)
	}

	ans := func(who string, idx int, a map[string]any) int {
		c, _ := do(t, h, student(who), "POST", "/api/tests/"+id+"/live/answer", map[string]any{"index": idx, "answer": a})
		return c
	}
	if c := ans(s1, 0, map[string]any{"c": 1}); c != http.StatusOK {
		t.Fatalf("javob qabul qilinmadi: %d", c)
	}
	if c := ans(s1, 0, map[string]any{"c": 0}); c != http.StatusConflict {
		t.Fatalf("javobni o'zgartirib bo'ldi: %d", c)
	}
	if c := ans(s2, 1, map[string]any{"c": 0}); c != http.StatusConflict {
		t.Fatalf("boshqa savolga javob qabul qilindi: %d", c)
	}
	// O'qituvchi savol davomida taqsimotni ko'radi
	if st := liveState(g, true); st.Dist == nil || st.Dist[1].Count != 1 {
		t.Fatalf("o'qituvchi taqsimotni ko'rmadi: %+v", st.Dist)
	}
	// Ikkinchi o'quvchi ham javob berdi — savol baribir to'liq vaqtigacha ochiq (hammaga bir xil vaqt)
	ans(s2, 0, map[string]any{"c": 2})
	if st := liveState(g, false); st.Phase != LiveQuestion {
		t.Fatalf("hamma javob berganda savol vaqtidan oldin yopildi: %s", st.Phase)
	}
	do(t, h, teacher, "POST", "/api/tests/"+id+"/live/next", nil) // o'qituvchi erta ochadi
	st := liveState(g, false)
	if st.Phase != LiveReveal || st.Dist[1].Count != 1 || st.Dist[2].Count != 1 || st.Correct[0] != 1 {
		t.Fatalf("natija noto'g'ri: %+v", st)
	}
	if len(st.Top) != 2 || st.Top[0].StudentID != s1 || st.Top[0].Score < 500 || st.Top[1].Score != 0 {
		t.Fatalf("reyting noto'g'ri: %+v", st.Top)
	}
	g.mu.Lock()
	me := g.meLocked(s2, map[string]int{})
	g.mu.Unlock()
	if me.Correct == nil || *me.Correct {
		t.Fatalf("noto'g'ri javob to'g'ri deb ko'rsatildi: %+v", me)
	}

	// 2-savol: vaqtidan oldin ochish, keyin yakunlash
	do(t, h, teacher, "POST", "/api/tests/"+id+"/live/next", nil)
	ans(s1, 1, map[string]any{"m": []int{2, 1}})                  // tartib muhim emas
	do(t, h, teacher, "POST", "/api/tests/"+id+"/live/next", nil) // reveal
	if st := liveState(g, false); st.Phase != LiveReveal {
		t.Fatalf("natija ochilmadi: %s", st.Phase)
	}
	do(t, h, teacher, "POST", "/api/tests/"+id+"/live/next", nil) // done
	if st := liveState(g, false); st.Phase != LiveDone {
		t.Fatalf("musobaqa tugamadi: %s", st.Phase)
	}
	fin, _ := srv.snapshotTest(id)
	rows := srv.store.Data.Results[id]
	if fin.Status != StatusFinished || len(rows) != 2 || rows[0].Student.ID != s1 || rows[0].Correct != 2 || rows[1].Correct != 0 {
		t.Fatalf("natijalar yozilmadi: %s %+v", fin.Status, rows)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/tests/"+id+"/live/next", nil); c != http.StatusConflict {
		t.Fatalf("tugagan musobaqa davom ettirildi: %d", c)
	}
}

func TestLiveTimerReveals(t *testing.T) {
	srv, h := newTestServer(t)
	_, b := do(t, h, teacher, "POST", "/api/tests", liveReq(5, liveBank))
	id := b["id"].(string)
	test, _ := srv.snapshotTest(id)
	g := srv.live.game(test)
	g.mu.Lock()
	g.limitMs = 80 // testda kutmaslik uchun
	g.addPlayerLocked(membersOf(srv, "g1")[0], "Bir")
	g.mu.Unlock()
	do(t, h, teacher, "POST", "/api/tests/"+id+"/live/next", nil)
	time.Sleep(250 * time.Millisecond)
	if st := liveState(g, false); st.Phase != LiveReveal {
		t.Fatalf("taymer tugaganda natija ochilmadi: %s", st.Phase)
	}
}

func TestLiveStream(t *testing.T) {
	srv, h := newTestServer(t)
	mux := http.NewServeMux()
	mux.Handle("/", h)
	mux.HandleFunc("GET /api/tests/{id}/live/stream", srv.requireAuth(srv.handleLiveStream))
	ts := httptest.NewServer(mux)
	defer ts.Close()

	_, b := do(t, h, teacher, "POST", "/api/tests", liveReq(10, liveBank))
	id := b["id"].(string)
	sid := membersOf(srv, "g1")[0]

	req, _ := http.NewRequest("GET", ts.URL+"/api/tests/"+id+"/live/stream", nil)
	req.Header.Set("X-Role", "student")
	req.Header.Set("X-Student-Id", sid)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if ct := res.Header.Get("Content-Type"); ct != "text/event-stream" {
		t.Fatalf("Content-Type: %s", ct)
	}
	sc := bufio.NewScanner(res.Body)
	for sc.Scan() {
		line := sc.Text()
		if !strings.HasPrefix(line, "data: ") {
			continue
		}
		var env struct {
			State LiveState `json:"state"`
			Me    *LiveMe   `json:"me"`
		}
		if err := json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &env); err != nil {
			t.Fatal(err)
		}
		if env.State.Phase != LiveLobby || env.State.Players != 1 || env.Me == nil || !env.Me.Joined {
			t.Fatalf("birinchi holat noto'g'ri: %+v %+v", env.State, env.Me)
		}
		return
	}
	t.Fatal("stream'dan holat kelmadi")
}
