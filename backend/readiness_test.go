package main

import (
	"testing"
	"time"
)

func readyCourse(t *testing.T) (*Server, *Course, []Student, time.Time) {
	srv, _ := newTestServer(t)
	now := time.Date(2026, 12, 16, 10, 0, 0, 0, uzTime) // chorshanba
	st := srv.store
	st.mu.Lock()
	defer st.mu.Unlock()
	c := &Course{ID: "kr", GroupID: "g1", Title: "Algebra", Published: true, CreatedAt: now.AddDate(0, 0, -30).UnixMilli(),
		Lessons: []Lesson{{ID: "l", GroupID: "g1", Days: []int{1, 4}, Start: "14:00", DurationMin: 60}}} // Du, Pa
	st.Data.Courses[c.ID] = c
	st.Data.Books = map[string]*Book{} // demo kitob vazifasi aralashmasin
	st.Data.Centers = map[string]*Center{}
	ms := st.courseMembersLocked(c)
	if len(ms) < 4 {
		t.Fatal("demo guruhda o'quvchi kam")
	}
	return srv, c, ms, now
}

func lessonStep(id string, added time.Time, opens ...time.Time) CourseStep {
	s := CourseStep{ID: id, Kind: CourseLesson, Title: id, Body: "x", AddedAt: added.UnixMilli()}
	if len(opens) > 0 {
		o := opens[0].UnixMilli()
		s.OpensAt = &o
	}
	return s
}

func (st *Store) readFor(c *Course, sid, step string, at time.Time) {
	p := st.courseProgLocked(c.ID, sid, true)
	p.Read[step], p.Done[step] = at.UnixMilli(), at.UnixMilli()
}

func itemKeys(v ReadyView) string {
	out := ""
	for _, x := range v.Items {
		out += x.Key + " "
	}
	return out
}

func TestReadinessWindow(t *testing.T) {
	srv, c, ms, now := readyCourse(t)
	st := srv.store
	day := func(d, h int) time.Time { return time.Date(2026, 12, d, h, 0, 0, 0, uzTime) }
	c.Steps = []CourseStep{
		lessonStep("eski", day(8, 15)),               // 10-dek darsigacha
		lessonStep("payshanbalik", day(12, 9)),       // 14-dek (Du) darsigacha
		lessonStep("yangi", day(1, 0), day(14, 12)),  // Du darsi oldidan ochilgan: yangi mavzu, Pa gacha
		lessonStep("uy", day(14, 20)),                // Du darsidan keyin qo'shilgan
		lessonStep("ertaga", day(1, 0), day(17, 12)), // Pa kuni ochiladi
	}
	st.readFor(c, ms[0].ID, "yangi", day(15, 9))
	st.readFor(c, ms[0].ID, "uy", day(15, 10))
	st.readFor(c, ms[1].ID, "yangi", day(15, 9))
	st.readFor(c, ms[2].ID, "eski", day(11, 9)) // 10-dekabrdan keyin: kechikkan

	v := st.readinessLocked(c, 0, now)
	if v.Lesson == nil || v.Lesson.Date != "2026-12-17" || v.Past || v.Mode != "auto" {
		t.Fatalf("keyingi dars: %+v %s", v.Lesson, v.Mode)
	}
	if k := itemKeys(v); k != "yangi uy " {
		t.Fatalf("payshanbagacha ishlar: %q", k)
	}
	if v.OpensTitle != "ertaga" {
		t.Fatalf("ochiladigan dars: %q", v.OpensTitle)
	}
	got := map[string]ReadyRow{}
	for _, r := range v.Rows {
		got[r.Student.ID] = r
	}
	if got[ms[0].ID].State != "ready" || got[ms[1].ID].State != "near" || got[ms[3].ID].State != "idle" {
		t.Fatalf("holatlar: %s %s %s", got[ms[0].ID].State, got[ms[1].ID].State, got[ms[3].ID].State)
	}
	if len(v.Rows) != len(ms) || v.Items[0].Done != 2 || v.Items[1].Done != 1 {
		t.Fatalf("soni: %d %+v", len(v.Rows), v.Items)
	}

	// Dars ketayotganda ham o'sha darsning ishlari ko'rinadi, tugagach — keyingisiniki
	if v := st.readinessLocked(c, 0, day(17, 14).Add(30*time.Minute)); v.Lesson.Date != "2026-12-17" || itemKeys(v) != "yangi uy " {
		t.Fatalf("dars paytida: %s %q", v.Lesson.Date, itemKeys(v))
	}
	if v := st.readinessLocked(c, 0, day(17, 16)); v.Lesson.Date != "2026-12-21" || itemKeys(v) != "ertaga " {
		t.Fatalf("darsdan keyin: %s %q", v.Lesson.Date, itemKeys(v))
	}

	// O'tgan dars: kechikib qilgan belgilanadi
	v = st.readinessLocked(c, day(10, 14).UnixMilli(), now)
	if !v.Past || itemKeys(v) != "eski " {
		t.Fatalf("o'tgan dars: %v %q", v.Past, itemKeys(v))
	}
	for _, r := range v.Rows {
		if r.Student.ID == ms[2].ID && (!r.Late || r.Cells[0].State != "late") {
			t.Fatalf("kechikkan belgilanmadi: %+v", r)
		}
	}
}

func TestReadinessBulkAndOpens(t *testing.T) {
	srv, c, ms, now := readyCourse(t)
	st := srv.store
	// Butun kurs birdan qo'shilgan: hamma 6 mavzu emas, ko'pchilik turgan mavzu
	for _, id := range []string{"a", "b", "c", "d", "e", "f"} {
		c.Steps = append(c.Steps, lessonStep(id, now.Add(-24*time.Hour)))
	}
	for _, m := range ms[:3] {
		st.readFor(c, m.ID, "a", now)
	}
	st.readFor(c, ms[0].ID, "b", now)
	if v := st.readinessLocked(c, 0, now); v.Mode != "current" || itemKeys(v) != "b " {
		t.Fatalf("joriy mavzu: %s %q", v.Mode, itemKeys(v))
	}
	// Jadval yo'q, darslar vaqti bilan ochiladi: ochilish vaqti dars o'rnida
	c.Lessons = nil
	c.Steps = []CourseStep{lessonStep("a", now, now.Add(-48*time.Hour)), lessonStep("b", now, now.Add(2*time.Hour))}
	v := st.readinessLocked(c, 0, now)
	if v.Source != "opens" || v.Lesson == nil || itemKeys(v) != "a " {
		t.Fatalf("ochilish bo'yicha: %s %q", v.Source, itemKeys(v))
	}
	// Hech narsa yo'q: xato bermaydi
	c.Steps = nil
	if v := st.readinessLocked(c, 0, now); v.Source != "none" || len(v.Items) != 0 {
		t.Fatalf("bo'sh kurs: %+v", v)
	}
}

func TestReadinessAPI(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	sid := firstMemberOnlyOf(srv, "g1")
	_, cr := do(t, h, teacher, "POST", "/api/groups/g1/courses", map[string]any{"title": "Algebra"})
	cid := cr["course"].(map[string]any)["id"].(string)
	_, b := do(t, h, teacher, "PUT", "/api/courses/"+cid, map[string]any{"steps": []any{
		map[string]any{"id": "a", "kind": "lesson", "title": "A", "body": "x", "addedAt": 5},
		map[string]any{"id": "b", "kind": "lesson", "title": "B", "body": "x"}}})
	if at := b["course"].(map[string]any)["steps"].([]any)[0].(map[string]any)["addedAt"].(float64); at < 1e12 {
		t.Fatalf("qo'shilgan vaqtni brauzer yozib yubordi: %v", at)
	}
	do(t, h, teacher, "PUT", "/api/courses/"+cid+"/schedule", map[string]any{"lessons": []any{map[string]any{"days": []int{1, 2, 3, 4, 5, 6, 7}, "start": "23:00", "durationMin": 50}}})
	if c, _ := do(t, h, student(sid), "GET", "/api/courses/"+cid+"/readiness", nil); c != 403 {
		t.Fatalf("o'quvchi boshqalarni ko'rdi: %d", c)
	}
	c, v := do(t, h, teacher, "GET", "/api/courses/"+cid+"/readiness", nil)
	if c != 200 || len(v["rows"].([]any)) == 0 {
		t.Fatalf("tayyorlik: %d %v", c, v)
	}
	at := v["lesson"].(map[string]any)["at"]
	if c, v = do(t, h, teacher, "PUT", "/api/courses/"+cid+"/readiness", map[string]any{"at": at, "items": []string{"b", "yoq"}}); c != 200 || v["mode"] != "custom" || len(v["items"].([]any)) != 1 {
		t.Fatalf("qo'lda tanlash: %d %v", c, v)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/courses/"+cid+"/readiness/remind", nil); c != 409 {
		t.Fatalf("e'lon qilinmagan kurs eslatildi: %d", c)
	}
}
