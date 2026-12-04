package main

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

func countLogs(srv *Server, typ string) int {
	srv.store.mu.RLock()
	defer srv.store.mu.RUnlock()
	n := 0
	for _, l := range srv.store.Data.TgLogs {
		if l.Type == typ {
			n++
		}
	}
	return n
}

func TestScheduleCRUDAndConflicts(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()

	c, b := do(t, h, teacher, "GET", "/api/centers/c1/schedule", nil)
	if c != http.StatusOK || len(b["lessons"].([]any)) != 4 || len(b["days"].([]any)) != scheduleDays {
		t.Fatalf("jadval: %d %v", c, b)
	}
	if b["remindMin"].(float64) != defaultRemindMin {
		t.Fatalf("eslatma: %v", b["remindMin"])
	}

	// O'qituvchi t1 jadvalni ko'radi, lekin faqat o'z guruhini (g4) o'zgartira oladi
	c, b = do(t, h, student("t1"), "GET", "/api/centers/c1/schedule", nil)
	if c != http.StatusOK || len(b["groups"].([]any)) != 1 || b["canSettings"] != false {
		t.Fatalf("t1: %d %v", c, b["groups"])
	}
	if c, _ := do(t, h, student("t1"), "DELETE", "/api/centers/c1/lessons/l1", nil); c != http.StatusForbidden {
		t.Fatalf("t1 boshqa guruh darsini o'chirdi: %d", c)
	}
	if c, _ := do(t, h, student("t1"), "POST", "/api/centers/c1/remind", map[string]any{"minutes": 30}); c != http.StatusForbidden {
		t.Fatalf("t1 eslatmani o'zgartirdi: %d", c)
	}

	// Tekshiruv
	bad := []map[string]any{
		{"groupId": "g1", "days": []int{}, "start": "09:00", "durationMin": 60},
		{"groupId": "g1", "days": []int{8}, "start": "09:00", "durationMin": 60},
		{"groupId": "g1", "days": []int{1}, "start": "9:00", "durationMin": 60},
		{"groupId": "g1", "days": []int{1}, "start": "23:30", "durationMin": 60},
		{"groupId": "g1", "days": []int{1}, "start": "09:00", "durationMin": 5},
	}
	for _, in := range bad {
		if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/lessons", in); c != http.StatusBadRequest {
			t.Fatalf("%v: %d", in, c)
		}
	}
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/lessons", map[string]any{"groupId": "g3", "days": []int{1}, "start": "09:00", "durationMin": 60}); c != http.StatusForbidden {
		t.Fatalf("markazda yo'q guruh: %d", c)
	}

	// To'qnashuvlar: guruh (g1 Du 14:00), o'qituvchi (dev-teacher: g1 va g2), xona (2-xona Se 11:00)
	for _, in := range []map[string]any{
		{"groupId": "g1", "days": []int{1}, "start": "16:00", "durationMin": 60},
		{"groupId": "g2", "days": []int{5}, "start": "14:30", "durationMin": 60},
		{"groupId": "g5", "days": []int{2}, "start": "11:30", "durationMin": 60, "room": "2-XONA"},
	} {
		if c, b := do(t, h, teacher, "POST", "/api/centers/c1/lessons", in); c != http.StatusConflict {
			t.Fatalf("to'qnashuv kutilgan %v: %d %v", in, c, b)
		}
	}

	// Qo'shish: chegarada (g1 15:30 da tugaydi — 15:30 da boshlash mumkin), kunlar tartiblanadi
	before := countLogs(srv, "schedule")
	c, b = do(t, h, teacher, "POST", "/api/centers/c1/lessons", map[string]any{"groupId": "g1", "days": []int{6, 1, 6}, "start": "15:30", "durationMin": 30, "room": " 3-xona "})
	if c != http.StatusOK || b["id"] != "l5" || b["room"] != "3-xona" || b["end"] != "16:00" {
		t.Fatalf("qo'shish: %d %v", c, b)
	}
	if d := b["days"].([]any); len(d) != 2 || d[0].(float64) != 1 {
		t.Fatalf("kunlar: %v", d)
	}
	if countLogs(srv, "schedule") != before+1 {
		t.Fatal("guruhga jadval yuborilmadi")
	}
	// O'qituvchi t1 o'z guruhiga
	if c, b := do(t, h, student("t1"), "POST", "/api/centers/c1/lessons", map[string]any{"groupId": "g4", "days": []int{7}, "start": "11:00", "durationMin": 60}); c != http.StatusOK {
		t.Fatalf("t1 qo'shish: %d %v", c, b)
	}
	// O'zgartirish: o'zi bilan to'qnashmaydi
	if c, b := do(t, h, teacher, "PUT", "/api/centers/c1/lessons/l1", map[string]any{"groupId": "g1", "days": []int{1, 3}, "start": "14:00", "durationMin": 60, "room": "1-xona"}); c != http.StatusOK {
		t.Fatalf("o'zgartirish: %d %v", c, b)
	}
	if c, _ := do(t, h, teacher, "DELETE", "/api/centers/c1/lessons/l5", nil); c != http.StatusOK {
		t.Fatalf("o'chirish: %d", c)
	}

	// Guruh markazdan ajratilsa — darslari ham o'chadi
	if c, _ := do(t, h, teacher, "DELETE", "/api/centers/c1/groups/g5", nil); c != http.StatusOK {
		t.Fatalf("ajratish: %d", c)
	}
	for _, l := range srv.store.Data.Centers["c1"].Lessons {
		if l.GroupID == "g5" {
			t.Fatal("ajratilgan guruh darsi qoldi")
		}
	}
}

// nextDate: bugundan keyingi (bugun emas) shu hafta kunidagi sana
func nextDate(day int) string {
	d := time.Now().In(uzTime).AddDate(0, 0, 1)
	for isoDay(d) != day {
		d = d.AddDate(0, 0, 1)
	}
	return dateKey(d)
}

func TestScheduleCancel(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	date := nextDate(1) // l1: Du, Cho, Ju

	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/lessons/l1/cancel", map[string]any{"date": nextDate(2)}); c != http.StatusBadRequest {
		t.Fatalf("dars yo'q kunni bekor qildi: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/lessons/l1/cancel", map[string]any{"date": "2020-01-06"}); c != http.StatusBadRequest {
		t.Fatalf("o'tgan darsni bekor qildi: %d", c)
	}
	if c, _ := do(t, h, student("t1"), "POST", "/api/centers/c1/lessons/l1/cancel", map[string]any{"date": date}); c != http.StatusForbidden {
		t.Fatalf("begona o'qituvchi bekor qildi: %d", c)
	}
	if c, b := do(t, h, teacher, "POST", "/api/centers/c1/lessons/l1/cancel", map[string]any{"date": date, "reason": "O'qituvchi kasal"}); c != http.StatusOK {
		t.Fatalf("bekor qilish: %d %v", c, b)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/lessons/l1/cancel", map[string]any{"date": date}); c != http.StatusConflict {
		t.Fatalf("ikki marta bekor: %d", c)
	}
	var msg string
	for _, l := range srv.store.Data.TgLogs {
		if l.Type == "lesson_cancelled" && len(l.GroupIDs) == 1 && l.GroupIDs[0] == "g1" {
			msg = l.Text
			break
		}
	}
	if !strings.Contains(msg, "O'qituvchi kasal") {
		t.Fatalf("guruhga xabar: %q", msg)
	}
	_, b := do(t, h, teacher, "GET", "/api/centers/c1/schedule", nil)
	found := false
	for _, d := range b["days"].([]any) {
		dm := d.(map[string]any)
		if dm["date"] != date {
			continue
		}
		for _, it := range dm["items"].([]any) {
			im := it.(map[string]any)
			if im["lessonId"] == "l1" && im["cancelled"] == true && im["reason"] == "O'qituvchi kasal" {
				found = true
			}
		}
	}
	if !found {
		t.Fatal("jadvalda bekor qilingani ko'rinmadi")
	}
	// Qaytarish
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/lessons/l1/cancel", map[string]any{"date": date, "undo": true}); c != http.StatusOK {
		t.Fatalf("qaytarish: %d", c)
	}
	if countLogs(srv, "lesson_restored") != 1 || len(srv.store.Data.Centers["c1"].Cancels) != 0 {
		t.Fatal("qaytarilmadi")
	}
}

func TestLessonReminders(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	st := srv.store
	// Dars bugun, hozirdan 40 daqiqa keyin
	now := time.Now().In(uzTime).Truncate(time.Minute)
	at := now.Add(40 * time.Minute)
	if dateKey(at) != dateKey(now) {
		at = now // yarim tunga yaqin bo'lsa ham test ishlasin
		now = at.Add(-40 * time.Minute)
	}
	st.mu.Lock()
	c := st.Data.Centers["c1"]
	c.Lessons = []Lesson{{ID: "l9", GroupID: "g4", Days: []int{isoDay(at)}, Start: HHMM(at), DurationMin: 45}}
	st.mu.Unlock()

	remind := func(when time.Time) bool {
		st.mu.Lock()
		defer st.mu.Unlock()
		return st.checkLessonsLocked(srv.bot, when)
	}
	if remind(now.Add(-30 * time.Minute)) { // 70 daqiqa qoldi — hali erta (standart 60)
		t.Fatal("erta eslatdi")
	}
	if !remind(now) || countLogs(srv, "lesson_reminder") != 2 { // guruhga + o'qituvchiga
		t.Fatalf("eslatma: %d", countLogs(srv, "lesson_reminder"))
	}
	if remind(now.Add(time.Minute)) {
		t.Fatal("ikki marta eslatdi")
	}
	if c.Reminded["l9"] != dateKey(at) {
		t.Fatal("eslatma yozilmadi")
	}

	// O'chirilgan eslatma va bekor qilingan dars
	st.mu.Lock()
	c.Reminded = nil
	zero := 0
	c.RemindMin = &zero
	st.mu.Unlock()
	if remind(now) {
		t.Fatal("o'chiq eslatma yuborildi")
	}
	if code, _ := do(t, h, teacher, "POST", "/api/centers/c1/remind", map[string]any{"minutes": 15}); code != http.StatusOK || c.remindMin() != 15 {
		t.Fatalf("eslatma vaqti: %d", code)
	}
	if code, _ := do(t, h, teacher, "POST", "/api/centers/c1/remind", map[string]any{"minutes": 45}); code != http.StatusBadRequest {
		t.Fatalf("noto'g'ri vaqt: %d", code)
	}
	st.mu.Lock()
	c.RemindMin = nil
	c.Cancels = []LessonCancel{{LessonID: "l9", Date: dateKey(at)}}
	st.mu.Unlock()
	if remind(now) {
		t.Fatal("bekor qilingan darsga eslatdi")
	}
}
