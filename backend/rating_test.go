package main

import (
	"net/http"
	"testing"
	"time"
)

func ms(t time.Time) *int64 { v := t.UnixMilli(); return &v }

func TestComputeRating(t *testing.T) {
	now := time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC)
	thisMonth, lastMonth := now.AddDate(0, 0, -3), now.AddDate(0, -1, 0)

	st := func(id, name string) Student { return Student{ID: id, Name: name} }
	row := func(s Student, pct int) ResultRow { return ResultRow{Student: s, Pct: pct} }
	ali, vali, gani, boshqa := st("a", "Ali"), st("v", "Vali"), st("g", "Gani"), st("x", "Boshqa guruh")

	store := mustStore(t, false)
	store.Data.Students = []Student{st("a", "Ali Yangi Ism"), vali, gani, boshqa}
	store.Data.Memberships = map[string]map[string]MemberStatus{
		"a": {"g1": MemberMember}, "v": {"g1": MemberMember}, "g": {"g1": MemberMember},
		"x": {"g2": MemberMember},
	}
	store.Data.Tests = []Test{
		{ID: "t1", GroupIDs: []string{"g1"}, Status: StatusFinished, FinishedAt: ms(thisMonth)},
		{ID: "t2", GroupIDs: []string{"g1", "g2"}, Status: StatusFinished, FinishedAt: ms(lastMonth)},
		{ID: "t3", GroupIDs: []string{"g1"}, Status: StatusActive, StartedAt: ms(thisMonth)}, // hali yopilmagan
	}
	store.Data.Results = map[string][]ResultRow{
		"t1": {row(ali, 80), row(vali, 80), row(gani, 50)},
		"t2": {row(ali, 90), row(gani, 100), row(boshqa, 100)},
		"t3": {row(gani, 100)},
	}

	all := store.ComputeRating(map[string]bool{"g1": true}, PeriodAll, now)
	if len(all) != 3 {
		t.Fatalf("boshqa guruh a'zosi yoki ortiqcha qator: %+v", all)
	}
	// Ali 170 (2 test), Gani 150 (2 test), Vali 80 (1 test); faol t3 hisoblanmaydi
	want := []struct {
		id           string
		points, rank int
	}{{"a", 170, 1}, {"g", 150, 2}, {"v", 80, 3}}
	for i, w := range want {
		if all[i].Student.ID != w.id || all[i].Points != w.points || all[i].Rank != w.rank {
			t.Errorf("%d-qator: kutilgan %+v, chiqdi %+v", i, w, all[i])
		}
	}
	if all[0].Student.Name != "Ali Yangi Ism" || all[0].Avg != 85 || all[0].Tests != 2 {
		t.Errorf("Ali qatori noto'g'ri: %+v", all[0])
	}

	month := store.ComputeRating(map[string]bool{"g1": true}, PeriodMonth, now)
	if len(month) != 3 || month[0].Rank != 1 || month[1].Rank != 1 || month[2].Student.ID != "g" || month[2].Rank != 3 {
		t.Errorf("shu oy: teng natijalar bir o'rinda bo'lishi kerak (1,1,3): %+v", month)
	}

	stats := store.ComputeGroupStats([]Group{{ID: "g1"}, {ID: "g2"}}, PeriodAll, now)
	if stats[0].Group.ID != "g2" || stats[0].Avg != 100 || stats[1].Students != 3 {
		t.Errorf("guruhlar jangi noto'g'ri: %+v", stats)
	}
}

func TestRatingAccess(t *testing.T) {
	srv, h := newTestServer(t)
	g1 := firstMemberOnlyOf(srv, "g1")

	c, b := do(t, h, student(g1), "GET", "/api/rating?period=all", nil)
	if c != http.StatusOK || b["groupId"] != "g1" {
		t.Fatalf("o'quvchi o'z guruhi reytingini olmadi: %d %v", c, b["groupId"])
	}
	if len(b["groupStats"].([]any)) != 0 {
		t.Error("o'quvchiga guruhlar jangi berildi")
	}
	if c, _ := do(t, h, student(g1), "GET", "/api/rating?groupId=g4", nil); c != http.StatusForbidden {
		t.Errorf("o'quvchi boshqa guruh reytingini ko'rdi: %d", c)
	}
	if c, _ := do(t, h, student(g1), "GET", "/api/rating?groupId=all", nil); c != http.StatusForbidden {
		t.Errorf("o'quvchi hamma guruhlar reytingini ko'rdi: %d", c)
	}
	c, b = do(t, h, teacher, "GET", "/api/rating?period=all&groupId=all", nil)
	if c != http.StatusOK || len(b["rows"].([]any)) == 0 || len(b["groupStats"].([]any)) == 0 {
		t.Fatalf("admin reytingi bo'sh: %d %v", c, b)
	}
}

func TestSubmitReplacesExistingRow(t *testing.T) {
	srv, h := newTestServer(t)
	// demo natijalarda bor o'quvchi (test 12, g1)
	var sid string
	for _, r := range srv.store.Data.Results["12"] {
		if m := srv.store.Data.Memberships[r.Student.ID]; m["g1"] == MemberMember {
			sid = r.Student.ID
			break
		}
	}
	if sid == "" {
		t.Skip("demo natija topilmadi")
	}
	before := len(srv.store.Data.Results["12"])
	do(t, h, student(sid), "GET", "/api/tests/12/exam", nil)
	if c, _ := do(t, h, student(sid), "POST", "/api/tests/12/submit", map[string]any{"answers": map[string]int{}}); c != http.StatusOK {
		t.Fatalf("topshirish: %d", c)
	}
	n := 0
	for _, r := range srv.store.Data.Results["12"] {
		if r.Student.ID == sid {
			n++
			if r.Correct != 0 {
				t.Error("eski natija almashtirilmadi")
			}
		}
	}
	if n != 1 || len(srv.store.Data.Results["12"]) != before {
		t.Fatalf("o'quvchi natijasi %d marta, qatorlar %d -> %d", n, before, len(srv.store.Data.Results["12"]))
	}
}
