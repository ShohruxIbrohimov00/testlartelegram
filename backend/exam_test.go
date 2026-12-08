package main

import (
	"fmt"
	"math"
	"net/http"
	"testing"
)

func letterQ(id string, correct int) map[string]any {
	return map[string]any{"id": id, "type": "single", "text": id, "options": []string{"A", "B", "C", "D"}, "correct": correct}
}

func examBody(format string, sections []map[string]any, bank []map[string]any) map[string]any {
	return map[string]any{
		"test": map[string]any{"title": "Imtihon", "groupIds": []string{"g1"}, "durationMin": 180, "status": "active",
			"mode": "questions", "format": format, "sections": sections},
		"bank": bank,
	}
}

func TestIeltsBandAndOverall(t *testing.T) {
	cases := []struct {
		sk     string
		c, tot float64
		want   float64
	}{{SkListening, 40, 40, 9}, {SkListening, 30, 40, 7}, {SkListening, 23, 40, 6}, {SkReading, 30, 40, 7}, {SkReading, 26, 40, 6}, {SkReading, 10, 20, 5.5}, {SkListening, 0, 40, 0}}
	for _, c := range cases {
		if got := ieltsBand(c.sk, c.c, c.tot); got != c.want {
			t.Errorf("%s %v/%v = %v, kutilgan %v", c.sk, c.c, c.tot, got, c.want)
		}
	}
	if o := ieltsOverall([]float64{6.5, 6.5, 5, 7}); o != 6.5 { // 6.25 -> 6.5
		t.Fatal(o)
	}
	if o := ieltsOverall([]float64{6, 6.5, 6.5, 6.5}); o != 6.5 { // 6.375 -> 6.5
		t.Fatal(o)
	}
	if o := ieltsOverall([]float64{6, 6, 6, 6.5}); o != 6 { // 6.125 -> 6
		t.Fatal(o)
	}
	if o := ieltsOverall([]float64{7, 7.5, 7.5, 7}); o != 7.5 { // 7.25 -> 7.5
		t.Fatal(o)
	}
	if certGrade(70) != "A+" || certGrade(64.9) != "B" && certGrade(64.9) != "B+" || certGrade(40) != "—" || cefrLevel(51) != "B2" {
		t.Fatal("daraja")
	}
}

func TestRaschBallAndCalibration(t *testing.T) {
	n := 20
	w := make([]float64, n)
	for i := range w {
		w[i] = 1
	}
	all, none := make([]bool, n), make([]bool, n)
	for i := range all {
		all[i] = true
	}
	if _, b := raschBall(all, w, nil); b != 75 {
		t.Fatalf("hammasi: %v", b)
	}
	if _, b := raschBall(none, w, nil); b != 0 {
		t.Fatalf("hech narsa: %v", b)
	}
	half := make([]bool, n)
	for i := 0; i < n/2; i++ {
		half[i] = true
	}
	if _, b := raschBall(half, w, nil); math.Abs(b-37.5) > 0.2 {
		t.Fatalf("yarmi: %v", b)
	}
	// Kalibrlash: 1-savol hamma uchun oson, oxirgisi qiyin
	r := Mulberry32(3)
	rows := [][]bool{}
	for p := 0; p < 60; p++ {
		ab := r()*4 - 2
		x := make([]bool, n)
		for i := range x {
			bi := -2 + 4*float64(i)/float64(n-1)
			x[i] = r() < logistic(ab-bi)
		}
		rows = append(rows, x)
	}
	b := raschCalibrate(rows, w)
	if b == nil || b[0] >= b[n-1] || b[0] > -0.8 || b[n-1] < 0.8 {
		t.Fatalf("qiyinlik: %v", b)
	}
	// Bir xil xom ball, turli savollar — Rasch'da bir xil ball (xom ball yetarli statistika)
	x1, x2 := make([]bool, n), make([]bool, n)
	for i := 0; i < 10; i++ {
		x1[i], x2[n-1-i] = true, true
	}
	_, b1 := raschBall(x1, w, b)
	_, b2 := raschBall(x2, w, b)
	if b1 != b2 {
		t.Fatalf("%v != %v", b1, b2)
	}
	// Vazn: ochiq savol (2 ball) ko'proq qiymatga ega
	w2 := append([]float64{}, w...)
	w2[n-1] = 2
	y1, y2 := make([]bool, n), make([]bool, n)
	y1[0], y2[n-1] = true, true
	_, c1 := raschBall(y1, w2, b)
	_, c2 := raschBall(y2, w2, b)
	if c2 <= c1 {
		t.Fatalf("vazn: %v <= %v", c2, c1)
	}
}

func TestDTMExamFlow(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	bank := []map[string]any{}
	for i := 0; i < 6; i++ {
		bank = append(bank, letterQ(fmt.Sprintf("q%d", i), i%4))
	}
	secs := []map[string]any{
		{"title": "Majburiy", "skill": "block", "count": 2, "weight": 1.1},
		{"title": "1-fan", "skill": "block", "count": 2, "weight": 3.1},
		{"title": "2-fan", "skill": "block", "count": 2, "weight": 2.1},
	}
	// Bo'limlar soni mos emas
	bad := examBody("dtm", secs[:2], bank)
	if c, _ := do(t, h, teacher, "POST", "/api/tests", bad); c != http.StatusBadRequest {
		t.Fatalf("mos emas: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/tests", examBody("ielts", []map[string]any{{"title": "X", "skill": "block", "count": 6}}, bank)); c != http.StatusBadRequest {
		t.Fatalf("ielts block: %d", c)
	}
	c, b := do(t, h, teacher, "POST", "/api/tests", examBody("dtm", secs, bank))
	if c != http.StatusCreated {
		t.Fatalf("yaratish: %d %v", c, b)
	}
	id := b["id"].(string)
	sid := firstMemberOnlyOf(srv, "g1")
	do(t, h, student(sid), "GET", "/api/tests/"+id+"/exam", nil)
	// 1, 3-savol (1.1 + 3.1) va 5-savol (2.1) to'g'ri
	ans := map[string]any{"q0": map[string]any{"c": 0}, "q1": map[string]any{"c": 3}, "q2": map[string]any{"c": 2}, "q3": map[string]any{"c": 0}, "q4": map[string]any{"c": 0}}
	c, b = do(t, h, student(sid), "POST", "/api/tests/"+id+"/submit", map[string]any{"answers": ans})
	if c != http.StatusOK {
		t.Fatalf("topshirish: %d %v", c, b)
	}
	ex := b["exam"].(map[string]any)
	if ex["score"].(float64) != 6.3 || ex["max"].(float64) != 12.6 {
		t.Fatalf("dtm ball: %v", ex)
	}
	if int(b["pct"].(float64)) != 50 {
		t.Fatalf("foiz: %v", b["pct"])
	}
}

func TestIELTSManualGrading(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	bank := []map[string]any{letterQ("l1", 0), letterQ("l2", 1), letterQ("r1", 2), letterQ("r2", 3),
		{"id": "w1", "type": "essay", "text": "Describe the chart", "words": 150}}
	secs := []map[string]any{
		{"title": "Listening", "skill": "listening", "count": 2, "audio": "/api/media/abc.mp3"},
		{"title": "Reading", "skill": "reading", "count": 2, "passage": "Long text"},
		{"title": "Writing", "skill": "writing", "count": 1},
		{"title": "Speaking", "skill": "speaking"},
	}
	c, b := do(t, h, teacher, "POST", "/api/tests", examBody("ielts", secs, bank))
	if c != http.StatusCreated {
		t.Fatalf("yaratish: %d %v", c, b)
	}
	id := b["id"].(string)
	sid := firstMemberOnlyOf(srv, "g1")
	do(t, h, student(sid), "GET", "/api/tests/"+id+"/exam", nil)
	ans := map[string]any{"l1": map[string]any{"c": 0}, "l2": map[string]any{"c": 1}, "r1": map[string]any{"c": 2}, "r2": map[string]any{"c": 0},
		"w1": map[string]any{"t": "The chart shows a steady increase in sales."}}
	c, b = do(t, h, student(sid), "POST", "/api/tests/"+id+"/submit", map[string]any{"answers": ans})
	ex := b["exam"].(map[string]any)
	if c != http.StatusOK || ex["pending"] != true || len(ex["parts"].([]any)) != 4 {
		t.Fatalf("ielts: %d %v", c, ex)
	}
	parts := ex["parts"].([]any)
	if parts[0].(map[string]any)["score"].(float64) != 9 || parts[1].(map[string]any)["score"].(float64) != 5.5 {
		t.Fatalf("band: %v", parts)
	}
	// O'qituvchi inshoni ko'radi va baholaydi
	c, b = do(t, h, teacher, "GET", "/api/tests/"+id+"/essays/"+sid, nil)
	if c != http.StatusOK || len(b["essays"].([]any)) != 1 || b["essays"].([]any)[0].(map[string]any)["count"].(float64) != 8 {
		t.Fatalf("insho: %d %v", c, b)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/tests/"+id+"/exam-grade", map[string]any{"studentId": sid, "scores": map[string]any{"writing": 6.3}}); c != http.StatusBadRequest {
		t.Fatalf("0.5 qadam: %d", c)
	}
	c, b = do(t, h, teacher, "POST", "/api/tests/"+id+"/exam-grade", map[string]any{"studentId": sid, "scores": map[string]any{"writing": 6.5, "speaking": 7}})
	if c != http.StatusOK {
		t.Fatalf("baholash: %d %v", c, b)
	}
	ex = b["exam"].(map[string]any)
	// (9 + 5.5 + 6.5 + 7) / 4 = 7
	if ex["pending"] == true || ex["grade"] != "7.0" {
		t.Fatalf("umumiy: %v", ex)
	}
	// Hisobot
	c, b = do(t, h, teacher, "GET", "/api/tests/"+id+"/exam-report", nil)
	if c != http.StatusOK || b["n"].(float64) != 1 {
		t.Fatalf("hisobot: %d %v", c, b)
	}
}

func TestCertRaschRecalibrates(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	bank := []map[string]any{}
	for i := 0; i < 8; i++ {
		bank = append(bank, letterQ(fmt.Sprintf("q%d", i), 0))
	}
	secs := []map[string]any{{"title": "Yopiq", "skill": "block", "count": 6, "weight": 1}, {"title": "Ochiq", "skill": "block", "count": 2, "weight": 2}}
	c, b := do(t, h, teacher, "POST", "/api/tests", examBody("cert", secs, bank))
	if c != http.StatusCreated {
		t.Fatalf("yaratish: %d %v", c, b)
	}
	id := b["id"].(string)
	members := srv.store.groupMembersLocked("g1")
	for k := 0; k < 6; k++ {
		sid := members[k]
		do(t, h, student(sid), "GET", "/api/tests/"+id+"/exam", nil)
		ans := map[string]any{}
		for i := 0; i <= k && i < 8; i++ {
			ans[fmt.Sprintf("q%d", i)] = map[string]any{"c": 0}
		}
		if c, b := do(t, h, student(sid), "POST", "/api/tests/"+id+"/submit", map[string]any{"answers": ans}); c != http.StatusOK || b["exam"] == nil {
			t.Fatalf("topshirish %d: %d %v", k, c, b)
		}
	}
	srv.store.mu.RLock()
	cal := srv.store.Data.Calib[id]
	rows := srv.store.Data.Results[id]
	srv.store.mu.RUnlock()
	if cal == nil || cal.Persons != 5 || len(cal.B) != 8 {
		t.Fatalf("kalibrlash: %+v", cal)
	}
	if rows[0].Exam.Score == nil || *rows[0].Exam.Score < *rows[len(rows)-1].Exam.Score || rows[0].Exam.Rasch == 0 {
		t.Fatalf("tartib: %+v", rows[0].Exam)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/tests/"+id+"/rasch", nil); c != http.StatusOK {
		t.Fatalf("qayta: %d", c)
	}
}

func TestMediaUploadRequiresTeacher(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	if c, _ := do(t, h, student("s5"), "POST", "/api/media", nil); c != http.StatusForbidden {
		t.Fatalf("o'quvchi: %d", c)
	}
	req, _ := http.NewRequest("GET", "/api/media/../../etc/passwd", nil)
	_ = req
}
