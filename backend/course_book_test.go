package main

import (
	"net/http"
	"testing"
	"time"
)

// Obunada nechta kurs bo'lsa, istalgan guruhlarda shunchagacha kurs ochiladi; limit haqida oldindan aytiladi
func TestCourseSlots(t *testing.T) {
	srv, h := newBillingServer(t)
	newcomer(srv)
	now := time.Now().UnixMilli()
	srv.store.mu.Lock()
	srv.store.Data.Subscriptions["dev-teacher"] = &Subscription{OwnerID: "dev-teacher", Plan: PlanCourse2, Until: now + 86400000,
		GroupIDs: []string{"g4"}, TrialUsed: true, Usage: map[string]int{}, AiUsage: map[string]int{}}
	srv.store.mu.Unlock()
	for _, g := range []string{"g1", "g2"} { // obunada faqat kurssiz g4 yozilgan edi
		if c, b := do(t, h, teacher, "POST", "/api/groups/"+g+"/courses", map[string]any{"title": "Kurs " + g}); c != http.StatusCreated {
			t.Fatalf("%s: %d %v", g, c, b)
		}
	}
	_, v := do(t, h, teacher, "GET", "/api/billing", nil)
	if v["courseUsed"].(float64) != 2 || v["courseMax"].(float64) != 2 {
		t.Fatalf("o'rinlar: %v/%v", v["courseUsed"], v["courseMax"])
	}
	for _, x := range v["groups"].([]any) {
		g := x.(map[string]any)
		if want := g["id"] == "g1" || g["id"] == "g2"; g["canCourse"] != want {
			t.Errorf("%v canCourse=%v", g["id"], g["canCourse"])
		}
	}
	if c, _ := do(t, h, teacher, "POST", "/api/groups/g3/courses", map[string]any{"title": "Ortiqcha"}); c != http.StatusPaymentRequired {
		t.Fatalf("uchinchi kurs: %d", c)
	}
}

// Kitobdan vazifa kurs dasturida: qo'shiladi, bajariladi, qaytariladi, o'chadi; eskirgan ro'yxat saqlansa ham yo'qolmaydi
func TestBookTaskInCourse(t *testing.T) {
	srv, h := newBillingServer(t)
	newcomer(srv)
	_, cr := do(t, h, teacher, "POST", "/api/groups/g1/courses", map[string]any{"title": "Algebra"})
	cid := cr["course"].(map[string]any)["id"].(string)
	var bid, sid string
	srv.store.mu.Lock()
	for id, b := range srv.store.Data.Books {
		if containsStr(b.Groups, "g1") && b.Ready {
			bid = id
		}
	}
	for _, s := range srv.store.Data.Students {
		if srv.store.Data.Memberships[s.ID]["g1"] == MemberMember {
			sid = s.ID
			break
		}
	}
	srv.store.mu.Unlock()
	steps := func() []CourseStep {
		srv.store.mu.Lock()
		defer srv.store.mu.Unlock()
		return append([]CourseStep{}, srv.store.Data.Courses[cid].Steps...)
	}
	if len(steps()) != 0 {
		t.Fatalf("eski vazifalar kirib qoldi: %v", steps())
	}
	if c, b := do(t, h, teacher, "POST", "/api/books/"+bid+"/tasks", map[string]any{"title": "Uy ishi", "from": 1, "to": 2}); c != 200 {
		t.Fatalf("vazifa: %d %v", c, b)
	}
	st := steps()
	if len(st) != 1 || st[0].Kind != CourseBook || st[0].Title != "Uy ishi" {
		t.Fatalf("dasturda yo'q: %+v", st)
	}
	if c, b := do(t, h, teacher, "PUT", "/api/courses/"+cid, map[string]any{"steps": []any{map[string]any{"kind": "lesson", "title": "Dars", "body": "matn"}}}); c != 200 {
		t.Fatalf("saqlash: %d %v", c, b)
	}
	if len(steps()) != 2 {
		t.Fatalf("vazifa yo'qoldi: %+v", steps())
	}
	if c, b := do(t, h, teacher, "POST", "/api/courses/"+cid+"/publish", map[string]any{"on": true}); c != 200 {
		t.Fatalf("e'lon: %d %v", c, b)
	}
	task := steps()[1].TaskID
	state := func() string {
		_, r := do(t, h, student(sid), "GET", "/api/courses/"+cid, nil)
		x := r["steps"].([]any)[1].(map[string]any)
		if x["kind"] != "book" || x["from"].(float64) != 1 {
			t.Fatalf("bosqich: %v", x)
		}
		return x["state"].(string)
	}
	if s := state(); s != "open" { // oldingi dars o'qilmagan bo'lsa ham ochiq
		t.Fatalf("holat: %s", s)
	}
	do(t, h, student(sid), "POST", "/api/books/"+bid+"/tasks/"+task+"/done", map[string]any{"done": true})
	if s := state(); s != "done" {
		t.Fatalf("bajarilgach: %s", s)
	}
	do(t, h, student(sid), "POST", "/api/books/"+bid+"/tasks/"+task+"/done", map[string]any{"done": false})
	if s := state(); s != "open" {
		t.Fatalf("qaytarilgach: %s", s)
	}
	do(t, h, teacher, "DELETE", "/api/books/"+bid+"/tasks/"+task, nil)
	if len(steps()) != 1 {
		t.Fatalf("o'chmadi: %+v", steps())
	}
}
