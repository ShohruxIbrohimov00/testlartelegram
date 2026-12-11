package main

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestCourseFlow(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	g1 := firstMemberOnlyOf(srv, "g1")

	// Ikkita kutubxona testi (har biri 2 savol: a — 1, b — 0)
	_, t1 := do(t, h, teacher, "POST", "/api/tests", newQTest("1-dars testi", []string{"g1"}, "draft", true))
	_, t2 := do(t, h, teacher, "POST", "/api/tests", newQTest("2-dars testi", []string{"g1"}, "draft", false))
	id1, id2 := t1["id"].(string), t2["id"].(string)

	// O'quvchi kurs tuza olmaydi
	if c, _ := do(t, h, student(g1), "POST", "/api/groups/g1/courses", map[string]any{"title": "X"}); c != http.StatusForbidden {
		t.Fatalf("o'quvchi kurs tuzdi: %d", c)
	}
	c, cr := do(t, h, teacher, "POST", "/api/groups/g1/courses", map[string]any{"title": "Algebra asoslari"})
	if c != http.StatusCreated {
		t.Fatalf("kurs: %d %v", c, cr)
	}
	cid := cr["course"].(map[string]any)["id"].(string)

	steps := []map[string]any{
		{"kind": "lesson", "title": "Kirish", "body": "Bugun qo'shishni o'rganamiz", "link": "https://youtu.be/x"},
		{"kind": "test", "testId": id1, "passPct": 100, "maxTries": 2},
		{"kind": "test", "testId": id2, "passPct": 50},
	}
	if c, b := do(t, h, teacher, "PUT", "/api/courses/"+cid, map[string]any{"steps": []map[string]any{{"kind": "lesson", "title": "X", "link": "javascript:alert(1)"}}}); c != 400 {
		t.Fatalf("xavfli havola qabul qilindi: %d %v", c, b)
	}
	if c, b := do(t, h, teacher, "PUT", "/api/courses/"+cid, map[string]any{"steps": steps}); c != 200 {
		t.Fatalf("saqlash: %d %v", c, b)
	}
	// Kursga qo'shilgan test kutubxonaga tushadi
	srv.store.mu.RLock()
	lib2 := srv.store.testByIDLocked(id2).Library
	srv.store.mu.RUnlock()
	if !lib2 {
		t.Fatal("kurs testi kutubxonaga tushmadi")
	}
	// E'lon qilinmagan kurs o'quvchiga ko'rinmaydi
	if _, b := do(t, h, student(g1), "GET", "/api/courses/"+cid, nil); b["state"] != "draft" {
		t.Fatalf("qoralama ko'rindi: %v", b)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/courses/"+cid+"/publish", map[string]bool{"on": true}); c != 200 {
		t.Fatalf("publish: %d", c)
	}
	srv.store.mu.RLock()
	announced := srv.store.Data.TgLogs[0].Type
	srv.store.mu.RUnlock()
	if announced != "course_published" {
		t.Fatalf("guruhga e'lon yo'q: %s", announced)
	}

	_, v := do(t, h, student(g1), "GET", "/api/courses/"+cid, nil)
	st := v["steps"].([]any)
	state := func(i int) string { return st[i].(map[string]any)["state"].(string) }
	if state(0) != "open" || state(1) != "locked" || state(2) != "locked" {
		t.Fatalf("boshlang'ich holat: %s %s %s", state(0), state(1), state(2))
	}
	// Qulflangan test mashqi yopiq
	if _, b := do(t, h, student(g1), "GET", "/api/tests/"+id1+"/practice", nil); b["state"] != "locked" {
		t.Fatalf("qulflangan test ochildi: %v", b)
	}
	if c, _ := do(t, h, student(g1), "POST", "/api/tests/"+id1+"/practice", map[string]any{"answers": map[string]any{}}); c != http.StatusForbidden {
		t.Fatalf("qulflangan test topshirildi: %d", c)
	}
	// Darsni o'qidi -> 1-test ochiladi
	stepIDs := []string{}
	for _, x := range st {
		stepIDs = append(stepIDs, x.(map[string]any)["id"].(string))
	}
	c, rd := do(t, h, student(g1), "POST", "/api/courses/"+cid+"/steps/"+stepIDs[0]+"/read", nil)
	if c != 200 || rd["course"].(map[string]any)["next"] != "1-dars testi" {
		t.Fatalf("read: %d %v", c, rd)
	}
	// 50% — 100% chegaradan past: o'tmaydi, urinish yoziladi
	half := map[string]any{"answers": map[string]any{"a": map[string]any{"c": 1}}}
	c, p1 := do(t, h, student(g1), "POST", "/api/tests/"+id1+"/practice", half)
	if c != 200 {
		t.Fatalf("practice: %d %v", c, p1)
	}
	cg := p1["course"].(map[string]any)
	if cg["passed"] != false || cg["triesLeft"].(float64) != 1 {
		t.Fatalf("o'tmagan bo'lishi kerak: %v", cg)
	}
	do(t, h, student(g1), "POST", "/api/tests/"+id1+"/practice", half)
	// Urinishlar tugadi
	if _, b := do(t, h, student(g1), "GET", "/api/tests/"+id1+"/practice", nil); b["state"] != "locked" {
		t.Fatalf("urinishlar tugagach ochiq: %v", b)
	}
	// O'qituvchi +1 urinish beradi
	if c, _ := do(t, h, teacher, "POST", "/api/courses/"+cid+"/grant", map[string]any{"studentId": g1, "stepId": stepIDs[1], "tries": 1}); c != 200 {
		t.Fatalf("grant: %d", c)
	}
	full := map[string]any{"answers": map[string]any{"a": map[string]any{"c": 1}, "b": map[string]any{"c": 0}}}
	_, p3 := do(t, h, student(g1), "POST", "/api/tests/"+id1+"/practice", full)
	cg = p3["course"].(map[string]any)
	if cg["passed"] != true || cg["stars"].(float64) != 3 || cg["next"] != "2-dars testi" {
		t.Fatalf("o'tishi kerak edi: %v", cg)
	}
	// Oxirgi bosqich -> kurs tugadi, guruhga e'lon, nishon
	_, p4 := do(t, h, student(g1), "POST", "/api/tests/"+id2+"/practice", full)
	cg = p4["course"].(map[string]any)
	if cg["finished"] != true || cg["place"].(float64) != 1 {
		t.Fatalf("kurs tugashi kerak edi: %v", cg)
	}
	srv.store.mu.RLock()
	gm := srv.store.Data.Gamers[g1]
	_, badge := gm.Badges["course_1"]
	last := srv.store.Data.TgLogs[0]
	srv.store.mu.RUnlock()
	if !badge || gm.C["courseSteps"] != 3 {
		t.Fatalf("nishon/hisoblagich: %v %v", gm.Badges, gm.C)
	}
	if last.Type != "course_finished" || !strings.Contains(last.Text, "1-bo'lib") {
		t.Fatalf("tugatish e'loni: %+v", last)
	}
	// O'qituvchi jadvali
	_, adm := do(t, h, teacher, "GET", "/api/courses/"+cid, nil)
	if adm["state"] != "admin" || adm["course"].(map[string]any)["finishers"].(float64) != 1 {
		t.Fatalf("admin ko'rinishi: %v", adm["course"])
	}
	// Kurs testi /test_ishlaylik musobaqasiga chiqmaydi
	for _, x := range srv.voteCandidates("g1") {
		if x.ID == id1 || x.ID == id2 {
			t.Fatal("kurs testi ovozga chiqdi")
		}
	}
	// /test_ishlaylik javobida kurs bor
	g, _ := srv.groupsByIDAll("g1")
	if text, _, _ := srv.courseInvite(g); !strings.Contains(text, "Algebra asoslari") {
		t.Fatalf("kurs taklifi: %q", text)
	}
}

func TestCourseCreateTaskAndSchedule(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	g1 := firstMemberOnlyOf(srv, "g1")
	_, cr := do(t, h, teacher, "POST", "/api/groups/g1/courses", map[string]any{"title": "Kurs", "sequential": false})
	cid := cr["course"].(map[string]any)["id"].(string)

	// Kurs uchun yangi topshiriq: kutubxonaga tushadi, guruhga "kutubxona" xabari ketmaydi
	req := newQTest("Yangi topshiriq", []string{"g1"}, "active", false)
	req["courseId"] = cid
	req["passPct"] = 60
	c, tb := do(t, h, teacher, "POST", "/api/tests", req)
	if c != http.StatusCreated || tb["status"] != "draft" || tb["library"] != true {
		t.Fatalf("kurs topshirig'i: %d %v", c, tb)
	}
	srv.store.mu.RLock()
	steps := srv.store.Data.Courses[cid].Steps
	srv.store.mu.RUnlock()
	if len(steps) != 1 || steps[0].PassPct != 60 || steps[0].TestID != tb["id"] {
		t.Fatalf("bosqich qo'shilmadi: %+v", steps)
	}
	// Ochilish vaqti kelajakda — "soon"
	future := time.Now().Add(48 * time.Hour).UnixMilli()
	body := map[string]any{"steps": []map[string]any{{"id": steps[0].ID, "kind": "test", "testId": tb["id"], "passPct": 60, "opensAt": future}}}
	if c, b := do(t, h, teacher, "PUT", "/api/courses/"+cid, body); c != 200 {
		t.Fatalf("save: %d %v", c, b)
	}
	do(t, h, teacher, "POST", "/api/courses/"+cid+"/publish", map[string]bool{"on": true})
	_, v := do(t, h, student(g1), "GET", "/api/courses/"+cid, nil)
	if s := v["steps"].([]any)[0].(map[string]any)["state"]; s != "soon" {
		t.Fatalf("soon kutilgandi: %v", s)
	}
	// Begona guruh kursini ko'ra olmaydi
	g4 := firstMemberOnlyOf(srv, "g4")
	if _, b := do(t, h, student(g4), "GET", "/api/courses/"+cid, nil); b["state"] != "notmember" {
		t.Fatalf("begona ko'rdi: %v", b)
	}
	// O'chirish
	if c, _ := do(t, h, teacher, "DELETE", "/api/courses/"+cid, nil); c != 200 {
		t.Fatalf("delete: %d", c)
	}
}

func TestSampleCourseAndAddSteps(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	g1 := firstMemberOnlyOf(srv, "g1")

	if c, _ := do(t, h, student(g1), "POST", "/api/groups/g1/courses/sample", nil); c != http.StatusForbidden {
		t.Fatalf("o'quvchi namuna yaratdi: %d", c)
	}
	c, b := do(t, h, teacher, "POST", "/api/groups/g1/courses/sample", nil)
	if c != http.StatusCreated {
		t.Fatalf("namuna: %d %v", c, b)
	}
	cid := b["course"].(map[string]any)["id"].(string)
	srv.store.mu.RLock()
	sc := srv.store.Data.Courses[cid]
	kinds := map[string]bool{}
	for _, st := range sc.Steps {
		if st.Kind == CourseTest {
			for _, q := range srv.store.GetBank(st.TestID, 0) {
				kinds[string(q.Kind())] = true
			}
		}
	}
	srv.store.mu.RUnlock()
	for _, k := range []string{"single", "multi", "text", "match", "cloze", "passage", "card"} {
		if !kinds[k] {
			t.Fatalf("namunada %s turi yo'q: %v", k, kinds)
		}
	}

	// Bir yo'la: shu guruh testi + tayyor testlar bazasi + boshqa guruh testi (nusxa)
	_, own := do(t, h, teacher, "POST", "/api/tests", newQTest("O'z testim", []string{"g1"}, "draft", true))
	_, other := do(t, h, teacher, "POST", "/api/tests", newQTest("Boshqa guruh", []string{"g2"}, "draft", true))
	before := len(sc.Steps)
	c, b = do(t, h, teacher, "POST", "/api/courses/"+cid+"/steps/add", map[string]any{
		"items":    []map[string]string{{"testId": own["id"].(string)}, {"catalogId": "school-math-algebra"}, {"testId": other["id"].(string)}},
		"passPct":  60,
		"maxTries": 2,
	})
	if c != 200 || b["added"].(float64) != 3 {
		t.Fatalf("add: %d %v", c, b)
	}
	srv.store.mu.RLock()
	steps := srv.store.Data.Courses[cid].Steps
	copied := srv.store.testByIDLocked(steps[len(steps)-1].TestID)
	srv.store.mu.RUnlock()
	if len(steps) != before+3 || steps[len(steps)-1].PassPct != 60 || copied.GroupIDs[0] != "g1" || copied.ID == other["id"] {
		t.Fatalf("qo'shilgan bosqichlar: %+v %+v", steps[len(steps)-1], copied)
	}
	// Imtihon formatidagi katalog testi qo'shilmaydi
	if c, _ := do(t, h, teacher, "POST", "/api/courses/"+cid+"/steps/add", map[string]any{"items": []map[string]string{{"catalogId": "dtm-mat-fiz-1"}}}); c != 400 {
		t.Fatalf("imtihon qo'shildi: %d", c)
	}
}

func TestCourseLinkedChannel(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	g4 := firstMemberOnlyOf(srv, "g4") // g1 da emas
	_, own := do(t, h, teacher, "POST", "/api/tests", newQTest("Kanal testi", []string{"g1"}, "draft", true))
	_, cr := do(t, h, teacher, "POST", "/api/groups/g1/courses", map[string]any{"title": "Kanal kursi"})
	cid := cr["course"].(map[string]any)["id"].(string)
	do(t, h, teacher, "PUT", "/api/courses/"+cid, map[string]any{"steps": []map[string]any{{"kind": "test", "testId": own["id"], "passPct": 50}}})
	do(t, h, teacher, "POST", "/api/courses/"+cid+"/publish", map[string]bool{"on": true})
	if _, b := do(t, h, student(g4), "GET", "/api/courses/"+cid, nil); b["state"] != "notmember" {
		t.Fatalf("ulanmagan: %v", b["state"])
	}
	if c, b := do(t, h, teacher, "PUT", "/api/courses/"+cid, map[string]any{"linked": []string{"g4"}}); c != 200 {
		t.Fatalf("link: %d %v", c, b)
	}
	if _, b := do(t, h, student(g4), "GET", "/api/courses/"+cid, nil); b["state"] != "ok" {
		t.Fatalf("ulangan kanal a'zosi ko'rmadi: %v", b)
	}
	if _, b := do(t, h, student(g4), "GET", "/api/tests/"+own["id"].(string)+"/practice", nil); b["state"] != "ok" {
		t.Fatalf("ulangan a'zo mashq qila olmadi: %v", b["state"])
	}
	_, res := do(t, h, student(g4), "POST", "/api/tests/"+own["id"].(string)+"/practice", map[string]any{"answers": map[string]any{"a": map[string]any{"c": 1}, "b": map[string]any{"c": 0}}})
	if cg, _ := res["course"].(map[string]any); cg == nil || cg["finished"] != true {
		t.Fatalf("kurs tugashi kerak edi: %v", res["course"])
	}
	_, list := do(t, h, student(g4), "GET", "/api/courses", nil)
	if len(list["courses"].([]any)) != 1 {
		t.Fatalf("mening kurslarim: %v", list)
	}
}

// Yangi (bo'sh) kurs: steps — [] (null bo'lsa ilova qora ekran bo'lardi)
func TestEmptyCourseStepsArray(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	_, b := do(t, h, teacher, "POST", "/api/groups/g1/courses", map[string]any{"title": "Fizika"})
	co := b["course"].(map[string]any)
	if _, ok := co["steps"].([]any); !ok {
		t.Fatalf("create: steps = %v", co["steps"])
	}
	_, g := do(t, h, teacher, "GET", "/api/courses/"+co["id"].(string), nil)
	if _, ok := g["course"].(map[string]any)["course"].(map[string]any)["steps"].([]any); !ok {
		t.Fatalf("get: %v", g["course"])
	}
}

func TestTeacherCoursesList(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	do(t, h, teacher, "POST", "/api/groups/g1/courses", map[string]any{"title": "Fizika"})
	c, b := do(t, h, teacher, "GET", "/api/teacher/courses", nil)
	if c != 200 {
		t.Fatal(c)
	}
	found := false
	for _, g := range b["groups"].([]any) {
		for _, x := range g.(map[string]any)["courses"].([]any) {
			if x.(map[string]any)["course"].(map[string]any)["title"] == "Fizika" {
				found = true
			}
		}
	}
	if !found {
		t.Fatalf("kurs ro'yxatda yo'q: %v", b)
	}
}
