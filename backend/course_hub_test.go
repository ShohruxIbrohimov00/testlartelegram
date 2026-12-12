package main

import (
	"testing"
	"time"
)

func TestCourseHub(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	sid := firstMemberOnlyOf(srv, "g1")
	c, cr := do(t, h, teacher, "POST", "/api/groups/g1/courses", map[string]any{"title": "Algebra", "linked": []string{"g4"}, "sequential": false})
	if c != 201 {
		t.Fatalf("kurs %d %v", c, cr)
	}
	cid := cr["course"].(map[string]any)["id"].(string)
	// Bitta guruh/kanal — bitta kurs (ulangan chat uchun ham)
	for _, g := range []string{"g1", "g4"} {
		if c, _ := do(t, h, teacher, "POST", "/api/groups/"+g+"/courses", map[string]any{"title": "Ikkinchi"}); c != 409 {
			t.Fatalf("%s: ikkinchi kurs ochildi (%d)", g, c)
		}
	}

	// Bo'limlar va yorliqlar
	lesson := func(id, sec, tag string) map[string]any {
		return map[string]any{"id": id, "kind": "lesson", "title": id, "body": "matn", "sectionId": sec, "tag": tag}
	}
	secs := []map[string]any{{"id": "m1", "title": "Kirish"}, {"id": "m2", "title": "Davomi"}}
	if c, _ := do(t, h, teacher, "PUT", "/api/courses/"+cid, map[string]any{"sections": secs, "steps": []any{lesson("a", "m1", "mock")}}); c != 400 {
		t.Fatalf("noto'g'ri yorliq o'tdi: %d", c)
	}
	c, b := do(t, h, teacher, "PUT", "/api/courses/"+cid, map[string]any{"sections": secs, "steps": []any{lesson("a", "m1", ""), lesson("b", "yoq", "solution")}})
	if c != 200 {
		t.Fatalf("bo'limlar %d %v", c, b)
	}
	steps := b["course"].(map[string]any)["steps"].([]any)
	if steps[0].(map[string]any)["sectionId"] != "m1" || steps[1].(map[string]any)["sectionId"] != "m1" {
		t.Fatalf("bo'lim biriktirilmadi: %v", steps)
	}

	// Bo'limlar o'rni almashsa, bosqichlar ham o'sha tartibga o'tadi
	_, b = do(t, h, teacher, "PUT", "/api/courses/"+cid, map[string]any{"sections": []any{secs[1], secs[0]}, "steps": []any{lesson("a", "m1", ""), lesson("b", "m2", "solution")}})
	if steps = b["course"].(map[string]any)["steps"].([]any); steps[0].(map[string]any)["title"] != "b" {
		t.Fatalf("bo'lim tartibi qo'llanmadi: %v", steps)
	}

	// Jadval: ustma-ust dars rad, to'g'risi saqlanadi
	all := []int{1, 2, 3, 4, 5, 6, 7}
	slot := func(start string) map[string]any {
		return map[string]any{"days": all, "start": start, "durationMin": 60}
	}
	if c, _ := do(t, h, teacher, "PUT", "/api/courses/"+cid+"/schedule", map[string]any{"lessons": []any{slot("10:00"), slot("10:30")}}); c != 400 {
		t.Fatalf("ustma-ust dars o'tdi: %d", c)
	}
	if c, _ := do(t, h, student(sid), "PUT", "/api/courses/"+cid+"/schedule", map[string]any{"lessons": []any{}}); c != 403 {
		t.Fatalf("o'quvchi jadvalni o'zgartirdi: %d", c)
	}
	c, hub := do(t, h, teacher, "PUT", "/api/courses/"+cid+"/schedule", map[string]any{"lessons": []any{slot("10:00")}, "notify": true})
	if c != 200 || len(hub["lessons"].([]any)) < courseLessonDays-1 {
		t.Fatalf("jadval %d %v", c, hub)
	}
	var last map[string]any
	for _, x := range hub["lessons"].([]any)[2:] {
		if m := x.(map[string]any); m["center"] == nil && m["at"].(float64) > float64(time.Now().UnixMilli()) {
			last = m
			break
		}
	}
	cancel := map[string]any{"lessonId": last["lessonId"], "date": last["date"], "reason": "Bayram"}
	c, hub = do(t, h, teacher, "POST", "/api/courses/"+cid+"/schedule/cancel", cancel)
	off := false
	for _, x := range hub["lessons"].([]any) {
		m := x.(map[string]any)
		off = off || (m["lessonId"] == last["lessonId"] && m["date"] == last["date"] && m["cancelled"] == true)
	}
	if c != 200 || !off {
		t.Fatalf("bekor qilish %d %v", c, hub)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/courses/"+cid+"/schedule/cancel", cancel); c != 409 {
		t.Fatalf("ikki marta bekor qilindi: %d", c)
	}

	// Kitob sahifasi shu kurs darslarini ko'radi (vazifa muddati uchun)
	_, bk := do(t, h, teacher, "GET", "/api/books/"+demoBookID, nil)
	if l, _ := bk["lessons"].([]any); len(l) == 0 {
		t.Fatal("kitobda dars kunlari yo'q")
	}

	// Yechim muddatgacha yopiq, bajargach ochiladi
	base := "/api/books/" + demoBookID + "/tasks"
	if c, _ := do(t, h, teacher, "POST", base, map[string]any{"from": 2, "to": 3, "due": time.Now().Add(-time.Hour).UnixMilli()}); c != 400 {
		t.Fatalf("o'tgan muddat o'tdi: %d", c)
	}
	_, v := do(t, h, teacher, "POST", base, map[string]any{"from": 2, "to": 3, "solution": "x=5", "due": time.Now().Add(time.Hour).UnixMilli()})
	ts := v["tasks"].([]any)
	task := ts[len(ts)-1].(map[string]any)
	if task["title"] == "" || task["solution"] != "x=5" {
		t.Fatalf("vazifa: %v", task)
	}
	tid := task["id"].(string)
	find := func() map[string]any {
		_, v := do(t, h, student(sid), "GET", "/api/books/"+demoBookID, nil)
		for _, x := range v["tasks"].([]any) {
			if m := x.(map[string]any); m["id"] == tid {
				return m
			}
		}
		t.Fatal("vazifa topilmadi")
		return nil
	}
	if m := find(); m["solution"] != nil || m["solutionLocked"] != true {
		t.Fatalf("yechim oldindan ochiq: %v", m)
	}
	if c, _ := do(t, h, student(sid), "PUT", base+"/"+tid, map[string]any{"from": 1, "to": 1}); c != 403 {
		t.Fatalf("o'quvchi vazifani o'zgartirdi: %d", c)
	}
	do(t, h, student(sid), "POST", base+"/"+tid+"/done", map[string]bool{"done": true})
	if m := find(); m["solution"] != "x=5" {
		t.Fatalf("bajargach yechim ochilmadi: %v", m)
	}

	// Nishonlar: birinchi dars -> "Birinchi qadam" va bo'lim nishoni; keyin kurs o'zgarsa ham saqlanadi
	do(t, h, teacher, "POST", "/api/courses/"+cid+"/publish", map[string]bool{"on": true})
	if c, b := do(t, h, student(sid), "POST", "/api/courses/"+cid+"/steps/a/read", nil); c != 200 {
		t.Fatalf("o'qidim %d %v", c, b)
	}
	earned := func() map[string]bool {
		_, v := do(t, h, student(sid), "GET", "/api/courses/"+cid, nil)
		out := map[string]bool{}
		for _, x := range v["hub"].(map[string]any)["badges"].([]any) {
			if m := x.(map[string]any); m["at"] != nil {
				out[m["key"].(string)] = true
			}
		}
		return out
	}
	if e := earned(); !e["first"] || !e["sec:m1"] || e["finish"] {
		t.Fatalf("nishonlar: %v", e)
	}
	do(t, h, teacher, "PUT", "/api/courses/"+cid, map[string]any{"steps": []any{lesson("a", "m1", ""), lesson("b", "", ""), lesson("z", "m1", "")}})
	if !earned()["sec:m1"] {
		t.Fatal("olingan nishon yo'qoldi")
	}
}

func TestCourseLessonReminder(t *testing.T) {
	srv, _ := newTestServer(t)
	st := srv.store
	now := time.Now().In(uzTime)
	day := time.Date(now.Year(), now.Month(), now.Day(), 12, 0, 0, 0, uzTime)
	st.mu.Lock()
	defer st.mu.Unlock()
	st.Data.Courses["kx"] = &Course{ID: "kx", GroupID: "g1", Title: "K", Published: true,
		Lessons: []Lesson{{ID: "l", Days: []int{isoDay(day)}, Start: "12:30", DurationMin: 60}}}
	if !st.checkCourseLessonsLocked(srv.bot, day) {
		t.Fatal("eslatma yuborilmadi")
	}
	if st.checkCourseLessonsLocked(srv.bot, day.Add(time.Minute)) {
		t.Fatal("eslatma ikki marta yuborildi")
	}
	if st.Data.Courses["kx"].Reminded["t:l"] == "" {
		t.Fatal("o'qituvchining o'ziga eslatma belgilanmadi")
	}
	// Ertalabki ro'yxat: kuniga bir marta
	am := time.Date(now.Year(), now.Month(), now.Day(), 7, 5, 0, 0, uzTime)
	st.Data.Courses["kx"].CreatedBy = "x"
	if !st.teacherDigestLocked(srv.bot, am) || st.teacherDigestLocked(srv.bot, am.Add(time.Minute)) {
		t.Fatal("ertalabki ro'yxat bir marta yuborilishi kerak")
	}
}

// Har kurs faqat o'z darslarini ko'rsatadi: eski bitta guruhdagi ikkinchi kurs va markaz jadvali aralashmaydi
func TestCourseLessonsOwn(t *testing.T) {
	srv, _ := newTestServer(t)
	st := srv.store
	st.mu.Lock()
	defer st.mu.Unlock()
	now := time.Date(2026, 12, 12, 23, 0, 0, 0, uzTime) // shanba
	a := &Course{ID: "ka", GroupID: "gz", Lessons: []Lesson{{ID: "a", Days: []int{1, 3}, Start: "14:00", DurationMin: 90}}}
	b := &Course{ID: "kb", GroupID: "gz", Lessons: []Lesson{{ID: "b", Days: []int{2}, Start: "09:00", DurationMin: 60}}}
	e := &Course{ID: "ke", GroupID: "gz"}
	st.Data.Courses["ka"], st.Data.Courses["kb"], st.Data.Courses["ke"] = a, b, e
	st.Data.Centers["cz"] = &Center{ID: "cz", Lessons: []Lesson{{ID: "z", GroupID: "gz", Days: []int{1}, Start: "16:00", DurationMin: 60}}}
	week := st.courseLessonsLocked(a, weekStart(now), 7)
	if len(week) != 2 || week[0].Date != "2026-12-07" || week[0].Day != 1 || week[1].Day != 3 {
		t.Fatalf("hafta dushanbadan emas yoki begona dars aralashdi: %+v", week)
	}
	if l := st.courseLessonsLocked(e, weekStart(now), 7); len(l) != 1 || !l[0].Center {
		t.Fatalf("jadvalsiz kurs markaz jadvalini olishi kerak: %+v", l)
	}
	if l := st.chatLessonsLocked([]string{"gz"}, weekStart(now), 7); len(l) != 3 {
		t.Fatalf("kitob uchun darslar: %+v", l)
	}
}
