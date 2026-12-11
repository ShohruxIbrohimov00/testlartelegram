package main

import (
	"fmt"
	"math"
	"net/http"
	"testing"
)

func TestSATAdaptiveScoring(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	var bank []map[string]any
	add := func(p string, n int) {
		for i := 0; i < n; i++ {
			bank = append(bank, letterQ(fmt.Sprintf("%s%d", p, i), 0))
		}
	}
	add("a", 5) // RW 1-modul
	add("e", 5) // RW 2-modul oson
	add("h", 5) // RW 2-modul qiyin
	add("m", 4) // Math 1-modul
	add("n", 4) // Math 2-modul (oddiy)
	secs := []map[string]any{
		{"title": "RW 1", "skill": "rw", "count": 5, "module": 1, "minutes": 32},
		{"title": "RW 2 oson", "skill": "rw", "count": 5, "route": "easy", "minutes": 32},
		{"title": "RW 2 qiyin", "skill": "rw", "count": 5, "route": "hard", "minutes": 32},
		{"title": "Math 1", "skill": "math", "count": 4, "module": 1, "minutes": 35},
		{"title": "Math 2", "skill": "math", "count": 4, "module": 2, "minutes": 35},
	}
	if c, _ := do(t, h, teacher, "POST", "/api/tests", examBody("sat", []map[string]any{{"title": "X", "skill": "reading", "count": 23}}, bank)); c != http.StatusBadRequest {
		t.Fatalf("sat reading: %d", c)
	}
	c, b := do(t, h, teacher, "POST", "/api/tests", examBody("sat", secs, bank))
	if c != http.StatusCreated {
		t.Fatalf("yaratish: %d %v", c, b)
	}
	id := b["id"].(string)
	g1 := firstMemberOnlyOf(srv, "g1")

	ok := func(ids ...string) map[string]any {
		m := map[string]any{}
		for _, x := range ids {
			m[x] = map[string]any{"c": 0}
		}
		return m
	}
	// 1-modul 4/5 (80%) -> qiyin
	m1 := ok("a0", "a1", "a2", "a3")
	if c, r := do(t, h, student(g1), "POST", "/api/tests/"+id+"/sat-route", map[string]any{"skill": "rw", "answers": m1}); c != 200 || r["route"] != "hard" {
		t.Fatalf("route: %d %v", c, r)
	}
	if _, r := do(t, h, student(g1), "POST", "/api/tests/"+id+"/sat-route", map[string]any{"skill": "rw", "answers": ok("a0")}); r["route"] != "easy" {
		t.Fatalf("easy route: %v", r)
	}
	if _, r := do(t, h, student(g1), "POST", "/api/tests/"+id+"/sat-route", map[string]any{"skill": "math", "answers": ok("m0")}); r["route"] != "" {
		t.Fatalf("math adaptiv emas: %v", r)
	}

	// Bir xil to'g'ri javoblar soni: qiyin yo'nalishda ball yuqori
	tst := *srv.store.testPtrLocked(id)
	score := func(correct map[int]bool) *ExamScore {
		qs := make([]qScore, 23)
		for i := range qs {
			qs[i] = qScore{max: 1}
			if correct[i] {
				qs[i] = qScore{got: 1, max: 1, full: true}
			}
		}
		return scoreSAT2(&tst, qs)
	}
	// qiyin: 1-modul 4/5 (0..3), qiyin moduldan 3 ta (10,11,12)
	hard := score(map[int]bool{0: true, 1: true, 2: true, 3: true, 10: true, 11: true, 12: true})
	// oson: 1-modul 2/5 (60% dan kam) — boshqa test: 1-modul 4 emas; taqqoslash uchun 1-modul 2/5 + oson 5/5 = 7
	easy := score(map[int]bool{0: true, 1: true, 5: true, 6: true, 7: true, 8: true, 9: true})
	rw := func(es *ExamScore) ExamPart { return es.Parts[0] }
	if rw(hard).Route != "hard" || rw(easy).Route != "easy" || *rw(hard).Score <= *rw(easy).Score {
		t.Fatalf("hard %v %v / easy %v %v", rw(hard).Route, *rw(hard).Score, rw(easy).Route, *rw(easy).Score)
	}
	// Hammasi to'g'ri: qiyin yo'nalish -> 800, oson yo'nalishda chegara
	all := map[int]bool{}
	for i := 0; i < 23; i++ {
		all[i] = true
	}
	if es := score(all); *es.Parts[0].Score != 800 || *es.Parts[1].Score != 800 || *es.Score != 1600 || es.Max != 1600 {
		t.Fatalf("hammasi: %+v", es)
	}
	if es := score(map[int]bool{}); *es.Score != 400 {
		t.Fatalf("hech narsa: %v", *es.Score)
	}
	if sc := satScale([]bool{true, true, true}, []float64{satBEasy, satBEasy, satBEasy}, "easy"); sc > satEasyCap {
		t.Fatal(sc)
	}

	// Topshirish: ball serverda
	ans := ok("a0", "a1", "a2", "a3", "h0", "h1", "h2", "e0", "e1", "m0", "m1", "n0")
	do(t, h, student(g1), "GET", "/api/tests/"+id+"/exam", nil)
	c, b = do(t, h, student(g1), "POST", "/api/tests/"+id+"/submit", map[string]any{"answers": ans})
	if c != 200 {
		t.Fatalf("submit %d %v", c, b)
	}
	ex := b["exam"].(map[string]any)
	parts := ex["parts"].([]any)
	p0 := parts[0].(map[string]any)
	if p0["route"] != "hard" || p0["correct"].(float64) != 7 || p0["total"].(float64) != 10 || ex["max"].(float64) != 1600 {
		t.Fatalf("submit natija: %v", ex)
	}
}

func TestIELTSGeneralTraining(t *testing.T) {
	if ieltsBandTrack(SkReading, 30, 40, "general") != 6 || ieltsBandTrack(SkReading, 30, 40, "") != 7 || ieltsBandTrack(SkListening, 30, 40, "general") != 7 {
		t.Fatal("GT jadvali")
	}
	tt := Test{Format: FmtCEFR, Track: "general"}
	if validateSATAndTrack(&tt); tt.Track != "" {
		t.Fatal("track faqat IELTS")
	}
}

func scoreSAT2(t *Test, qs []qScore) *ExamScore {
	es := &ExamScore{Format: FmtSAT}
	scoreSAT(t, qs, nil, es)
	return es
}

func TestCatalogPooledRasch(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	items, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	var it *CatalogItem
	for i := range items {
		if items[i].Format == FmtCert {
			it = &items[i]
			break
		}
	}
	if it == nil {
		t.Skip("sertifikat katalogi yo'q")
	}
	mk := func(edit bool) string {
		qs := append([]Question(nil), it.Questions...)
		if edit {
			qs[0].Text += " (o'zgartirildi)"
		}
		body := map[string]any{"test": map[string]any{"title": it.Title, "groupIds": []string{"g1"}, "durationMin": it.Minutes, "status": "active",
			"mode": "questions", "format": it.Format, "sections": it.Sections, "catalogId": it.ID}, "bank": qs}
		c, b := do(t, h, teacher, "POST", "/api/tests", body)
		if c != http.StatusCreated {
			t.Fatalf("yaratish: %d %v", c, b)
		}
		return b["id"].(string)
	}
	a, b2, x := mk(false), mk(false), mk(true)
	srv.store.mu.RLock()
	defer srv.store.mu.RUnlock()
	ta, tx := srv.store.testPtrLocked(a), srv.store.testPtrLocked(x)
	if ta.CatalogID != it.ID || tx.CatalogID != "" {
		t.Fatalf("catalogId: %q %q", ta.CatalogID, tx.CatalogID)
	}
	pool := srv.store.calibPoolLocked(ta)
	if len(pool) != 2 || (pool[1].ID != b2 && pool[0].ID != b2) {
		t.Fatalf("pool: %d", len(pool))
	}
	if len(srv.store.calibPoolLocked(tx)) != 1 {
		t.Fatal("o'zgartirilgan test alohida")
	}
}

func TestSATCalibrationFromResults(t *testing.T) {
	tt := &Test{Format: FmtSAT, Questions: 30, Sections: []ExamSection{
		{ID: "a", Skill: SkRW, Count: 10, Module: 1},
		{ID: "e", Skill: SkRW, Count: 10, Module: 2, Route: "easy"},
		{ID: "h", Skill: SkRW, Count: 10, Module: 2, Route: "hard"},
	}}
	// Haqiqiy qiyinlik: 1-modul -1.5..+1.5, oson -2..0, qiyin 0.5..2.5
	trueB := make([]float64, 30)
	for i := 0; i < 10; i++ {
		trueB[i] = -1.5 + 3*float64(i)/9
		trueB[10+i] = -2 + 2*float64(i)/9
		trueB[20+i] = 0.5 + 2*float64(i)/9
	}
	rng := uint64(7)
	rnd := func() float64 {
		rng = rng*6364136223846793005 + 1442695040888963407
		return float64(rng>>11) / float64(1<<53)
	}
	var rows [][]bool
	for p := 0; p < 400; p++ {
		th := -2.5 + 5*rnd()
		x := make([]bool, 30)
		got := 0
		for i := 0; i < 10; i++ {
			x[i] = rnd() < logistic(th-trueB[i])
			if x[i] {
				got++
			}
		}
		from := 10
		if satRoute(float64(got), 10) == "hard" {
			from = 20
		}
		for i := from; i < from+10; i++ {
			x[i] = rnd() < logistic(th-trueB[i])
		}
		rows = append(rows, x)
	}
	if b, _ := satCalibrate(tt, rows[:5]); b != nil {
		t.Fatal("kam natija bilan kalibrlanmasligi kerak")
	}
	b, used := satCalibrate(tt, rows)
	if b == nil || used < 300 {
		t.Fatalf("kalibrlanmadi: %d", used)
	}
	// Tartib va o'rtachalar haqiqiyga yaqin
	mean := func(f, to int, v []float64) float64 {
		s := 0.0
		for i := f; i < to; i++ {
			s += v[i]
		}
		return s / float64(to-f)
	}
	if mean(20, 30, b) <= mean(0, 10, b) || mean(10, 20, b) >= mean(0, 10, b) {
		t.Fatalf("modullar tartibi: m1 %.2f oson %.2f qiyin %.2f", mean(0, 10, b), mean(10, 20, b), mean(20, 30, b))
	}
	for _, r := range [][2]int{{0, 10}, {10, 20}, {20, 30}} {
		if d := math.Abs(mean(r[0], r[1], b) - mean(r[0], r[1], trueB)); d > 0.45 {
			t.Fatalf("modul %v o'rtacha xato %.2f (b=%v)", r, d, b[r[0]:r[1]])
		}
	}
	if b[9] <= b[0] || b[29] <= b[20] {
		t.Fatalf("savollar ichida tartib: %v", b)
	}
}
