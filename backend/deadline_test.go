package main

import (
	"net/http"
	"testing"
	"time"
)

func deadlineReq(durMin int, deadline int64) map[string]any {
	return map[string]any{
		"test": map[string]any{
			"title": "Uyga vazifa", "groupIds": []string{"g1"}, "durationMin": durMin,
			"status": "active", "mode": "questions", "deadlineAt": deadline,
		},
		"bank": liveBank,
	}
}

func TestDeadlineLabel(t *testing.T) {
	ms := time.Date(2026, 12, 4, 15, 0, 0, 0, time.UTC).UnixMilli()
	if got := DeadlineLabel(ms); got != "04.12 (juma) 20:00" {
		t.Fatalf("muddat yozuvi: %q", got)
	}
}

func TestDeadlineValidation(t *testing.T) {
	_, h := newTestServer(t)
	now := time.Now().UnixMilli()
	if c, _ := do(t, h, teacher, "POST", "/api/tests", deadlineReq(30, now+10*60000)); c != http.StatusBadRequest {
		t.Fatalf("davomiylikdan qisqa muddat qabul qilindi: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/tests", deadlineReq(30, now+61*24*3600*1000)); c != http.StatusBadRequest {
		t.Fatalf("61 kunlik muddat qabul qilindi: %d", c)
	}
	dl := now + 3*3600*1000
	c, b := do(t, h, teacher, "POST", "/api/tests", deadlineReq(30, dl))
	if c != http.StatusCreated || int64(b["deadlineAt"].(float64)) != dl {
		t.Fatalf("muddatli test yaratilmadi: %d %v", c, b)
	}
	// Jonli musobaqaga muddat qo'yilmaydi
	req := liveReq(10, liveBank)
	req["test"].(map[string]any)["deadlineAt"] = dl
	req["test"].(map[string]any)["groupIds"] = []string{"g2"}
	if c, b := do(t, h, teacher, "POST", "/api/tests", req); c != http.StatusCreated || b["deadlineAt"] != nil {
		t.Fatalf("jonli musobaqada muddat qoldi: %d %v", c, b["deadlineAt"])
	}
}

func TestDeadlinePersonalTimer(t *testing.T) {
	srv, h := newTestServer(t)
	now := time.Now().UnixMilli()
	dl := now + 3*3600*1000
	_, b := do(t, h, teacher, "POST", "/api/tests", deadlineReq(10, dl))
	id := b["id"].(string)
	ms := membersOf(srv, "g1")
	s1, s2, s3 := ms[0], ms[1], ms[2]

	// Ochganda taymer boshlanmaydi — avval "Boshlash"
	if _, e := do(t, h, student(s1), "GET", "/api/tests/"+id+"/exam", nil); e["state"] != "ready" || e["session"] != nil {
		t.Fatalf("muddatli test darhol boshlandi: %v", e["state"])
	}
	// Har kimning vaqti o'zi boshlagan paytdan
	_, e := do(t, h, student(s1), "GET", "/api/tests/"+id+"/exam?start=1", nil)
	sess := e["session"].(map[string]any)
	if int64(e["endsAt"].(float64)) != int64(sess["startedAt"].(float64))+10*60000 {
		t.Fatalf("shaxsiy tugash vaqti noto'g'ri: %v", e["endsAt"])
	}
	do(t, h, student(s1), "POST", "/api/tests/"+id+"/progress", map[string]any{"answers": map[string]any{"a": map[string]any{"c": 1}}})

	// Vaqt o'tdi: s1 11 daqiqa oldin boshlagan
	srv.store.mu.Lock()
	srv.store.Data.Sessions[id+":"+s1].StartedAt = now - 11*60000
	srv.store.mu.Unlock()
	if c, _ := do(t, h, student(s1), "POST", "/api/tests/"+id+"/progress", map[string]any{"answers": map[string]any{}}); c != http.StatusConflict {
		t.Fatalf("vaqti tugagan o'quvchi javob saqladi: %d", c)
	}
	// Kech topshirsa — so'rovdagi emas, saqlangan javoblar hisoblanadi
	c, r := do(t, h, student(s1), "POST", "/api/tests/"+id+"/submit", map[string]any{
		"answers": map[string]any{"a": map[string]any{"c": 1}, "b": map[string]any{"m": []int{1, 2}}},
	})
	if c != http.StatusOK || r["correct"].(float64) != 1 || r["seconds"].(float64) != 600 {
		t.Fatalf("kech topshirish: %d %v", c, r)
	}

	// s2: boshlagan, javob bergan, ilovani yopgan — scheduler o'zi topshiradi
	do(t, h, student(s2), "GET", "/api/tests/"+id+"/exam?start=1", nil)
	do(t, h, student(s2), "POST", "/api/tests/"+id+"/progress", map[string]any{"answers": map[string]any{"a": map[string]any{"c": 0}}})
	srv.store.mu.Lock()
	srv.store.Data.Sessions[id+":"+s2].StartedAt = now - 20*60000
	var test *Test
	for i := range srv.store.Data.Tests {
		if srv.store.Data.Tests[i].ID == id {
			test = &srv.store.Data.Tests[i]
		}
	}
	if !srv.store.autoSubmitExpiredLocked(test, time.Now().UnixMilli(), false) || len(srv.store.Data.Results[id]) != 2 {
		srv.store.mu.Unlock()
		t.Fatal("vaqti tugagan sessiya avtomat topshirilmadi")
	}
	srv.store.mu.Unlock()

	// s3: hali vaqti bor — test yopilganda topshiriladi
	do(t, h, student(s3), "GET", "/api/tests/"+id+"/exam?start=1", nil)
	do(t, h, student(s3), "POST", "/api/tests/"+id+"/progress", map[string]any{"answers": map[string]any{"a": map[string]any{"c": 1}}})
	if c, _ := do(t, h, teacher, "POST", "/api/tests/"+id+"/finish", nil); c != http.StatusOK {
		t.Fatalf("yakunlash: %d", c)
	}
	if n := len(srv.store.Data.Results[id]); n != 3 {
		t.Fatalf("yopilganda boshlab qo'yganlar topshirilmadi: %d", n)
	}
}

func TestDeadlineEndsAtForCapsAtDeadline(t *testing.T) {
	start, dl := int64(1_000_000), int64(1_000_000+5*60000)
	tt := Test{DurationMin: 30, StartedAt: &start, DeadlineAt: &dl}
	if got := tt.EndsAtFor(&ExamSession{StartedAt: start + 60000}); got != dl {
		t.Fatalf("muddatdan oshib ketdi: %d", got)
	}
	if tt.EndsAt() != dl {
		t.Fatal("test muddatda yopilishi kerak")
	}
}
