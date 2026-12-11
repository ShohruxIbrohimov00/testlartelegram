package main

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strings"
)

// SAT (Digital SAT) va IELTS General Training.
//
// SAT: ikki bo'lim — Reading and Writing (RW) va Math, har biri 2 moduldan. 2-modul moslashuvchan:
// 1-modulda ≥ satHardPct to'g'ri bo'lsa — qiyin (hard), aks holda — oson (easy) variant beriladi.
// Ball har bo'limda 200–800 (10 qadam), jami 400–1600. Hisob — Rasch (1PL IRT): o'quvchi faqat o'ziga
// berilgan savollar bo'yicha baholanadi; savollar qiyinligi: 1-modul 0, oson modul −0.8, qiyin +0.8 logit.
// Shu sababli qiyin modulda bir xil to'g'ri javoblar soni ko'proq ball beradi; oson yo'nalishda maksimum
// satEasyCap. College Board aniq jadvalni e'lon qilmaydi — ball taxminiy (mashq imtihonlari usulida).
//
// O'qituvchi oson/qiyin variantlardan birini o'chirsa, bo'lim oddiy (moslashuvchan bo'lmagan) bo'ladi.

const (
	satHardPct = 0.6
	satEasyCap = 650.0
	satBEasy   = -0.8
	satBHard   = 0.8
)

var satSkillTitle = map[string]string{SkRW: "Reading and Writing", SkMath: "Math"}

func validateSATAndTrack(t *Test) string {
	if t.Format != FmtIELTS {
		t.Track = ""
	} else if t.Track != "" && t.Track != "general" {
		return "IELTS turi: Academic yoki General Training"
	}
	if t.Format != FmtSAT {
		for i := range t.Sections {
			t.Sections[i].Module, t.Sections[i].Route = 0, ""
		}
		return ""
	}
	type info struct{ m1, easy, hard, plain2 int }
	per := map[string]*info{}
	for i := range t.Sections {
		s := &t.Sections[i]
		if s.Route != "" && s.Route != "easy" && s.Route != "hard" {
			return fmt.Sprintf("«%s»: variant easy yoki hard bo'lsin", s.Title)
		}
		if s.Route != "" {
			s.Module = 2
		}
		if s.Module != 2 {
			s.Module = 1
		}
		if per[s.Skill] == nil {
			per[s.Skill] = &info{}
		}
		in := per[s.Skill]
		switch {
		case s.Module == 1:
			in.m1++
		case s.Route == "easy":
			in.easy++
		case s.Route == "hard":
			in.hard++
		default:
			in.plain2++
		}
	}
	for sk, in := range per {
		if in.m1 == 0 {
			return fmt.Sprintf("%s: 1-modul kerak", satSkillTitle[sk])
		}
		if (in.easy > 0) != (in.hard > 0) {
			// Bitta variant qolgan bo'lsa — oddiy 2-modul
			for i := range t.Sections {
				if t.Sections[i].Skill == sk {
					t.Sections[i].Route = ""
				}
			}
		}
	}
	return ""
}

// satAdaptive: bo'limda oson va qiyin 2-modul bormi
func satAdaptive(t *Test, skill string) bool {
	e, h := false, false
	for _, s := range t.Sections {
		if s.Skill == skill {
			e = e || s.Route == "easy"
			h = h || s.Route == "hard"
		}
	}
	return e && h
}

// satRoute: 1-modul natijasi -> 2-modul varianti
func satRoute(got, max float64) string {
	if max > 0 && got/max >= satHardPct {
		return "hard"
	}
	return "easy"
}

func round10(x float64) float64 { return math.Round(x/10) * 10 }

// scoreSAT: har bo'lim 200–800, jami
func scoreSAT(t *Test, qs []qScore, calib *ExamCalib, es *ExamScore) {
	// Bo'lim savollari diapazoni
	start := make([]int, len(t.Sections))
	k := 0
	for i, s := range t.Sections {
		start[i] = k
		k += s.Count
	}
	total, max := 0.0, 0.0
	for _, sk := range []string{SkRW, SkMath} {
		has := false
		var m1got, m1max float64
		for i, s := range t.Sections {
			if s.Skill != sk {
				continue
			}
			has = true
			if s.Module == 1 {
				for j := start[i]; j < start[i]+s.Count && j < len(qs); j++ {
					m1got += float64(qs[j].got)
					m1max += float64(qs[j].max)
				}
			}
		}
		if !has {
			continue
		}
		route := ""
		if satAdaptive(t, sk) {
			route = satRoute(m1got, m1max)
		}
		var x []bool
		var b []float64
		var got, tot float64
		for i, s := range t.Sections {
			if s.Skill != sk || (s.Route != "" && s.Route != route) {
				continue
			}
			prior := 0.0
			switch s.Route {
			case "easy":
				prior = satBEasy
			case "hard":
				prior = satBHard
			}
			for j := start[i]; j < start[i]+s.Count && j < len(qs); j++ {
				x = append(x, qs[j].full)
				if calib != nil && len(calib.B) == len(qs) {
					b = append(b, calib.B[j])
				} else {
					b = append(b, prior)
				}
				got += float64(qs[j].got)
				tot += float64(qs[j].max)
			}
		}
		sc := satScale(x, b, route)
		es.Parts = append(es.Parts, ExamPart{ID: sk, Title: satSkillTitle[sk], Skill: sk, Correct: got, Total: tot, Score: fp(sc), Max: 800, Route: route})
		total += sc
		max += 800
	}
	es.Score, es.Max = fp(total), max
	es.Grade = satGrade(total, max)
}

// satScale: berilgan savollar bo'yicha θ (Rasch) -> 200–800
func satScale(x []bool, b []float64, route string) float64 {
	n := len(x)
	if n == 0 {
		return 200
	}
	w := make([]float64, n)
	r := 0.0
	for i := range x {
		w[i] = 1
		if x[i] {
			r++
		}
	}
	R := float64(n)
	if r <= 0 {
		return 200
	}
	if r >= R && route != "easy" {
		return 800
	}
	rr := math.Min(r, R-0.5)
	th := thetaFor(rr, w, b)
	sc := 200 + 600*logistic(th)
	if route == "easy" {
		sc = math.Min(sc, satEasyCap)
	}
	return math.Max(200, math.Min(800, round10(sc)))
}

func satGrade(score, max float64) string {
	if max >= 1600 {
		switch {
		case score >= 1400:
			return "1400+"
		case score >= 1200:
			return "1200–1390"
		case score >= 1000:
			return "1000–1190"
		}
		return "1000 dan past"
	}
	switch {
	case score >= 700:
		return "700+"
	case score >= 600:
		return "600–690"
	case score >= 500:
		return "500–590"
	}
	return "500 dan past"
}

// POST /api/tests/{id}/sat-route {skill, answers} — 1-modul tugagach 2-modul varianti.
// Faqat bitta belgi qaytadi (easy/hard); ball topshirishda serverda xuddi shu qoida bilan qayta hisoblanadi.
func (s *Server) handleSATRoute(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Skill   string            `json:"skill"`
		Answers map[string]Answer `json:"answers"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri so'rov")
		return
	}
	me := identityFrom(r)
	t, ok := s.snapshotTest(r.PathValue("id"))
	if !ok || t.Format != FmtSAT {
		writeErr(w, http.StatusNotFound, "SAT imtihoni topilmadi")
		return
	}
	if s.testRole(me, t) == MemberNone {
		writeErr(w, http.StatusForbidden, "Ruxsat yo'q")
		return
	}
	if !satAdaptive(&t, req.Skill) {
		writeJSON(w, http.StatusOK, map[string]string{"route": ""})
		return
	}
	s.store.mu.RLock()
	bank := s.store.GetBank(t.ID, t.Questions)
	s.store.mu.RUnlock()
	got, max := 0.0, 0.0
	k := 0
	for _, sec := range t.Sections {
		if sec.Skill == req.Skill && sec.Module == 1 {
			for j := k; j < k+sec.Count && j < len(bank); j++ {
				v, has := req.Answers[bank[j].ID]
				got += float64(Grade(bank[j], v, has))
				max += float64(bank[j].Points())
			}
		}
		k += sec.Count
	}
	writeJSON(w, http.StatusOK, map[string]string{"route": satRoute(got, max)})
}

// ===================== IELTS General Training =====================

// General Training Reading: savollar matni osonroq — bir xil band uchun ko'proq to'g'ri javob kerak
var ieltsReadingGT = []struct{ min, band float64 }{{40, 9}, {39, 8.5}, {37, 8}, {36, 7.5}, {34, 7}, {32, 6.5}, {30, 6}, {27, 5.5}, {23, 5}, {19, 4.5}, {15, 4}, {12, 3.5}, {9, 3}, {6, 2.5}, {4, 2}, {1, 1}}

func ieltsBandTrack(skill string, correct, total float64, track string) float64 {
	if track != "general" || skill != SkReading {
		return ieltsBand(skill, correct, total)
	}
	if total <= 0 {
		return 0
	}
	raw := math.Round(correct * 40 / total)
	for _, r := range ieltsReadingGT {
		if raw >= r.min {
			return r.band
		}
	}
	return 0
}

// ===================== Umumiy Rasch (tayyor testlar) =====================

// calibPoolLocked: kalibrlashda birga hisoblanadigan testlar — tayyor testlar bazasidan o'zgartirilmasdan
// olingan bir xil test (har guruhda alohida nusxa). Oddiy test — faqat o'zi.
func (st *Store) calibPoolLocked(t *Test) []*Test {
	if t.CatalogID == "" {
		return []*Test{t}
	}
	out := []*Test{t}
	for i := range st.Data.Tests {
		x := &st.Data.Tests[i]
		if x.ID != t.ID && x.CatalogID == t.CatalogID && x.Format == t.Format && x.Questions == t.Questions {
			out = append(out, x)
		}
	}
	return out
}

func (st *Store) calibPoolCountLocked(t *Test) int {
	n := 0
	for _, pt := range st.calibPoolLocked(t) {
		n += len(st.Data.Results[pt.ID])
	}
	return n
}

// verifyCatalogID: test tayyor testdan o'zgartirilmasdan olinganmi (savollar va javoblar bir xil)
func verifyCatalogID(t *Test, bank []Question) {
	if t.CatalogID == "" {
		return
	}
	id := t.CatalogID
	t.CatalogID = ""
	items, err := loadCatalog()
	if err != nil {
		return
	}
	for _, it := range items {
		if it.ID != id {
			continue
		}
		if it.Format != t.Format || len(it.Questions) != len(bank) {
			return
		}
		for i := range bank {
			if qSig(bank[i]) != qSig(it.Questions[i]) {
				return
			}
		}
		t.CatalogID = id
		return
	}
}

// qSig: savolning mazmuni (turi, matni, variantlari, to'g'ri javoblari) — ID va formatlashsiz
func qSig(q Question) string {
	b, _ := json.Marshal([]any{q.Kind(), strings.TrimSpace(q.Text), q.Options, q.Correct, q.Corrects, q.Accept, q.Gaps, q.Items, q.Points()})
	return string(b)
}
