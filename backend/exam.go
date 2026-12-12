package main

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
)

// 4-qadam (katta yangilanish): imtihon formatlari — DTM, Milliy sertifikat (Rasch), IELTS, CEFR (Multilevel).
//
// Test.Format bo'sh bo'lmasa, bank savollari ketma-ket bo'limlarga (Test.Sections) bo'linadi:
// bo'lim Count ta savolni oladi (yozma va gapirish bo'limlari — o'qituvchi baholaydi).
// Ball:
//   dtm   — bo'lim bo'yicha to'g'ri javoblar × bo'lim vazni (standart: 3×10×1.1 + 30×3.1 + 30×2.1 = 189).
//   cert  — Rasch modeli: savollar qiyinligi (b, o'rtachasi 0) natijalardan baholanadi, o'quvchi qobiliyati θ,
//           ball = 75 × P(o'rtacha qiyinlikdagi savolga to'g'ri javob | θ) (hech narsa — 0, hammasi — 75). Daraja: A+ ≥70, A ≥65, B+ ≥60, B ≥55,
//           C+ ≥50, C ≥46. Kalibrlash — 5, 10, 20, 50, ... topshirishda va test yopilganda.
//   ielts — Listening/Reading: 40 ballik jadval bo'yicha band (savollar soni 40 bo'lmasa — mutanosib),
//           Writing/Speaking — o'qituvchi (0–9, 0.5 qadam). Umumiy — o'rtacha, IELTS qoidasi bilan yaxlitlanadi.
//   cefr  — har ko'nikma 0–75 (avto: to'g'ri/jami×75), umumiy — o'rtacha; B1 ≥38, B2 ≥51, C1 ≥65.

type ExamFormat string

const (
	FmtDTM   ExamFormat = "dtm"
	FmtCert  ExamFormat = "cert"
	FmtIELTS ExamFormat = "ielts"
	FmtCEFR  ExamFormat = "cefr"
	FmtSAT   ExamFormat = "sat" // exam_sat.go
)

// Bo'lim turi (ko'nikma)
const (
	SkBlock     = "block"     // DTM fan bloki, sertifikat yopiq/ochiq savollar
	SkListening = "listening" // audio bilan
	SkReading   = "reading"
	SkWriting   = "writing"  // insho — o'qituvchi baholaydi
	SkSpeaking  = "speaking" // savolsiz — o'qituvchi baholaydi
	SkRW        = "rw"       // SAT Reading and Writing
	SkMath      = "math"     // SAT Math
)

var formatSkills = map[ExamFormat]map[string]bool{
	FmtDTM:   {SkBlock: true},
	FmtCert:  {SkBlock: true, SkListening: true, SkReading: true, SkWriting: true},
	FmtIELTS: {SkListening: true, SkReading: true, SkWriting: true, SkSpeaking: true},
	FmtCEFR:  {SkListening: true, SkReading: true, SkWriting: true, SkSpeaking: true},
	FmtSAT:   {SkRW: true, SkMath: true},
}

func manualSkill(sk string) bool { return sk == SkWriting || sk == SkSpeaking }

type ExamSection struct {
	ID      string  `json:"id"`
	Title   string  `json:"title"`
	Skill   string  `json:"skill"`
	Count   int     `json:"count"`
	Weight  float64 `json:"weight,omitempty"`  // DTM/sertifikat: bir savol bali
	Minutes int     `json:"minutes,omitempty"` // bo'lim vaqti (IELTS/CEFR — bo'limma-bo'lim)
	Audio   string  `json:"audio,omitempty"`   // listening: /api/media/... havola
	Passage string  `json:"passage,omitempty"` // reading: matn (chapda)
	Intro   string  `json:"intro,omitempty"`   // ko'rsatma / savollar matni
	// SAT (exam_sat.go): modul (1 yoki 2) va 2-modul varianti — easy | hard (1-modul natijasiga qarab beriladi)
	Module int    `json:"module,omitempty"`
	Route  string `json:"route,omitempty"`
}

// ExamPart — natijadagi bir qism: DTM/sertifikat — bo'lim, IELTS/CEFR — ko'nikma
type ExamPart struct {
	ID      string   `json:"id"`
	Title   string   `json:"title"`
	Skill   string   `json:"skill"`
	Correct float64  `json:"correct"` // ball (savol ichida bir nechta ball bo'lishi mumkin)
	Total   float64  `json:"total"`
	Score   *float64 `json:"score,omitempty"` // dtm: ball; ielts: band; cefr: 0–75
	Max     float64  `json:"max,omitempty"`
	Manual  bool     `json:"manual,omitempty"`
	Route   string   `json:"route,omitempty"` // SAT: berilgan 2-modul (easy | hard)
}

type ExamScore struct {
	Format  ExamFormat         `json:"format"`
	Score   *float64           `json:"score,omitempty"` // yakuniy ball / band
	Max     float64            `json:"max"`
	Grade   string             `json:"grade,omitempty"` // A+ / 6.5 / B2
	Parts   []ExamPart         `json:"parts"`
	Pending bool               `json:"pending,omitempty"` // yozma/gapirish hali baholanmagan
	Rasch   int                `json:"rasch,omitempty"`   // kalibrlashdagi ishtirokchilar (0 — dastlabki)
	Theta   *float64           `json:"theta,omitempty"`
	Manual  map[string]float64 `json:"manual,omitempty"` // ko'nikma/bo'lim -> o'qituvchi bahosi
}

// ExamCalib — Rasch kalibrlash (test bo'yicha)
type ExamCalib struct {
	B       []float64 `json:"b"`       // har savol qiyinligi (logit)
	Persons int       `json:"persons"` // kalibrlashda qatnashganlar
	At      int64     `json:"at"`
	Pooled  bool      `json:"pooled,omitempty"` // bir nechta guruh natijalari birga (tayyor test)
}

// ===================== Shablonlar =====================

type ExamTemplate struct {
	Format   ExamFormat    `json:"format"`
	Track    string        `json:"track,omitempty"` // IELTS: general (General Training)
	Title    string        `json:"title"`
	Minutes  int           `json:"minutes"`
	Sections []ExamSection `json:"sections"`
}

// ===================== Tekshirish =====================

func validateExam(t *Test, bank []Question) string {
	if t.Format == "" {
		t.Sections = nil
		return ""
	}
	skills, ok := formatSkills[t.Format]
	if !ok {
		return "Noma'lum imtihon formati"
	}
	if t.Mode != ModeQuestions {
		return "Imtihon formati faqat savolli testda"
	}
	if t.Live {
		return "Imtihonni jonli musobaqa qilib bo'lmaydi"
	}
	if len(t.Sections) == 0 || len(t.Sections) > 24 {
		return "Imtihonda 1–24 bo'lim bo'lishi kerak"
	}
	sum := 0
	ids := map[string]bool{}
	for i := range t.Sections {
		s := &t.Sections[i]
		s.Title = strings.TrimSpace(s.Title)
		if s.Title == "" || utf8.RuneCountInString(s.Title) > 80 {
			return fmt.Sprintf("%d-bo'lim nomi 1–80 belgi", i+1)
		}
		if !skills[s.Skill] {
			return fmt.Sprintf("«%s»: bu formatda «%s» bo'limi yo'q", s.Title, s.Skill)
		}
		if s.ID == "" || ids[s.ID] || len(s.ID) > 32 {
			s.ID = fmt.Sprintf("s%d", i+1)
		}
		ids[s.ID] = true
		if s.Skill == SkSpeaking {
			s.Count = 0
		}
		if s.Count < 0 || s.Count > 300 || (s.Count == 0 && s.Skill != SkSpeaking) {
			return fmt.Sprintf("«%s»: savollar soni noto'g'ri", s.Title)
		}
		if t.Format == FmtDTM || t.Format == FmtCert {
			if s.Weight <= 0 {
				s.Weight = 1
			}
			if s.Weight > 20 {
				return fmt.Sprintf("«%s»: savol bali 20 dan oshmasin", s.Title)
			}
			s.Weight = math.Round(s.Weight*100) / 100
		} else {
			s.Weight = 0
		}
		if s.Minutes < 0 || s.Minutes > 240 {
			return fmt.Sprintf("«%s»: vaqt 0–240 daqiqa", s.Title)
		}
		if s.Audio != "" && !strings.HasPrefix(s.Audio, "/api/media/") && !strings.HasPrefix(s.Audio, "https://") {
			return fmt.Sprintf("«%s»: audio havolasi noto'g'ri", s.Title)
		}
		if utf8.RuneCountInString(s.Passage) > maxPassageRunes || utf8.RuneCountInString(s.Intro) > maxPassageRunes {
			return fmt.Sprintf("«%s»: matn juda uzun", s.Title)
		}
		if s.Skill != SkListening {
			s.Audio = ""
		}
		for k := sum; k < sum+s.Count && k < len(bank); k++ {
			essay := bank[k].Kind() == QEssay
			if s.Skill == SkWriting && !essay {
				return fmt.Sprintf("«%s»: yozma bo'limda faqat insho topshiriqlari", s.Title)
			}
			if s.Skill != SkWriting && essay {
				return fmt.Sprintf("%d-savol (insho) faqat yozma bo'limda bo'ladi", k+1)
			}
		}
		sum += s.Count
	}
	if sum != len(bank) {
		return fmt.Sprintf("Bo'limlardagi savollar (%d) bankdagi savollar soniga (%d) teng emas", sum, len(bank))
	}
	if msg := validateSATAndTrack(t); msg != "" {
		return msg
	}
	if len(t.Booklet) > 60 {
		return "Kitobcha sahifalari 60 tadan oshmasin"
	}
	for _, u := range t.Booklet {
		if !strings.HasPrefix(u, "/api/media/") {
			return "Kitobcha sahifasi noto'g'ri"
		}
	}
	t.AntiCheat = false // imtihonda savollar tartibi asliday
	return ""
}

// ===================== Ball hisoblash =====================

// qScore — bitta savol natijasi
type qScore struct {
	got, max int
	full     bool
}

func gradeDetail(bank []Question, answers map[string]Answer) []qScore {
	out := make([]qScore, len(bank))
	for i, q := range bank {
		v, has := answers[q.ID]
		got, max := Grade(q, v, has), q.Points()
		out[i] = qScore{got, max, max > 0 && got == max}
	}
	return out
}

func round1(x float64) float64 { return math.Round(x*10) / 10 }
func fp(x float64) *float64    { return &x }

var ieltsListening = []struct{ min, band float64 }{{39, 9}, {37, 8.5}, {35, 8}, {32, 7.5}, {30, 7}, {26, 6.5}, {23, 6}, {18, 5.5}, {16, 5}, {13, 4.5}, {10, 4}, {8, 3.5}, {6, 3}, {4, 2.5}, {2, 2}, {1, 1}}
var ieltsReading = []struct{ min, band float64 }{{39, 9}, {37, 8.5}, {35, 8}, {33, 7.5}, {30, 7}, {27, 6.5}, {23, 6}, {19, 5.5}, {15, 5}, {13, 4.5}, {10, 4}, {8, 3.5}, {6, 3}, {4, 2.5}, {2, 2}, {1, 1}}

// ieltsBand: to'g'ri/jami -> band (40 ballik shkalaga keltiriladi)
func ieltsBand(skill string, correct, total float64) float64 {
	if total <= 0 {
		return 0
	}
	raw := math.Round(correct * 40 / total)
	tbl := ieltsReading
	if skill == SkListening {
		tbl = ieltsListening
	}
	for _, r := range tbl {
		if raw >= r.min {
			return r.band
		}
	}
	return 0
}

// ieltsOverall: o'rtacha; .25 -> .5, .75 -> keyingi butun
func ieltsOverall(bands []float64) float64 {
	if len(bands) == 0 {
		return 0
	}
	s := 0.0
	for _, b := range bands {
		s += b
	}
	return math.Floor(s/float64(len(bands))*2+0.5) / 2
}

func certGrade(ball float64) string {
	switch {
	case ball >= 70:
		return "A+"
	case ball >= 65:
		return "A"
	case ball >= 60:
		return "B+"
	case ball >= 55:
		return "B"
	case ball >= 50:
		return "C+"
	case ball >= 46:
		return "C"
	}
	return "—"
}

func cefrLevel(s float64) string {
	switch {
	case s >= 65:
		return "C1"
	case s >= 51:
		return "B2"
	case s >= 38:
		return "B1"
	}
	return "B1 dan past"
}

var skillTitle = map[string]string{SkListening: "Listening", SkReading: "Reading", SkWriting: "Writing", SkSpeaking: "Speaking"}

// examWeights: har savol vazni (bo'lim bo'yicha)
func examWeights(t *Test) []float64 {
	w := make([]float64, 0, t.Questions)
	for _, s := range t.Sections {
		for k := 0; k < s.Count; k++ {
			if s.Weight > 0 {
				w = append(w, s.Weight)
			} else {
				w = append(w, 1)
			}
		}
	}
	return w
}

// scoreExam: savollar natijasidan imtihon bali. manual — oldingi o'qituvchi baholari; calib — Rasch.
func scoreExam(t *Test, qs []qScore, manual map[string]float64, calib *ExamCalib) *ExamScore {
	es := &ExamScore{Format: t.Format, Parts: []ExamPart{}, Manual: map[string]float64{}}
	for k, v := range manual {
		es.Manual[k] = v
	}
	// Bo'limlar bo'yicha xom ball
	type agg struct{ c, tot, w float64 }
	sec := make([]agg, len(t.Sections))
	i := 0
	for si, s := range t.Sections {
		for k := 0; k < s.Count && i < len(qs); k, i = k+1, i+1 {
			sec[si].c += float64(qs[i].got)
			sec[si].tot += float64(qs[i].max)
			if qs[i].max > 0 && s.Weight > 0 {
				sec[si].w += s.Weight * float64(qs[i].got) / float64(qs[i].max)
			}
		}
	}
	switch t.Format {
	case FmtDTM:
		total, max := 0.0, 0.0
		for si, s := range t.Sections {
			sc := round1(sec[si].w)
			mx := round1(s.Weight * float64(s.Count))
			es.Parts = append(es.Parts, ExamPart{ID: s.ID, Title: s.Title, Skill: s.Skill, Correct: sec[si].c, Total: sec[si].tot, Score: fp(sc), Max: mx})
			total += sec[si].w
			max += s.Weight * float64(s.Count)
		}
		es.Score, es.Max = fp(round1(total)), round1(max)
	case FmtCert:
		for si, s := range t.Sections {
			es.Parts = append(es.Parts, ExamPart{ID: s.ID, Title: s.Title, Skill: s.Skill, Correct: sec[si].c, Total: sec[si].tot})
		}
		x := make([]bool, len(qs))
		for k := range qs {
			x[k] = qs[k].full
		}
		var b []float64
		if calib != nil && len(calib.B) == len(qs) {
			b = calib.B
			es.Rasch = calib.Persons
		}
		th, ball := raschBall(x, examWeights(t), b)
		es.Theta, es.Score, es.Max = fp(math.Round(th*100)/100), fp(ball), 75
		es.Grade = certGrade(ball)
	case FmtSAT:
		scoreSAT(t, qs, calib, es)
	case FmtIELTS, FmtCEFR:
		// Ko'nikmalar bo'yicha (bir nechta Part — bitta ko'nikma)
		order := []string{SkListening, SkReading, SkWriting, SkSpeaking}
		has := map[string]*agg{}
		for si, s := range t.Sections {
			if has[s.Skill] == nil {
				has[s.Skill] = &agg{}
			}
			has[s.Skill].c += sec[si].c
			has[s.Skill].tot += sec[si].tot
		}
		var scores []float64
		max := 9.0
		if t.Format == FmtCEFR {
			max = 75
		}
		for _, sk := range order {
			a := has[sk]
			if a == nil {
				continue
			}
			p := ExamPart{ID: sk, Title: skillTitle[sk], Skill: sk, Correct: a.c, Total: a.tot, Max: max, Manual: manualSkill(sk)}
			if manualSkill(sk) {
				if v, ok := manual[sk]; ok {
					p.Score = fp(v)
				} else {
					es.Pending = true
				}
			} else if t.Format == FmtIELTS {
				p.Score = fp(ieltsBandTrack(sk, a.c, a.tot, t.Track))
			} else if a.tot > 0 {
				p.Score = fp(round1(a.c / a.tot * 75))
			} else {
				p.Score = fp(0)
			}
			if p.Score != nil {
				scores = append(scores, *p.Score)
			}
			es.Parts = append(es.Parts, p)
		}
		es.Max = max
		if len(scores) > 0 {
			if t.Format == FmtIELTS {
				o := ieltsOverall(scores)
				es.Score, es.Grade = fp(o), fmt.Sprintf("%.1f", o)
			} else {
				s := 0.0
				for _, x := range scores {
					s += x
				}
				o := round1(s / float64(len(scores)))
				es.Score, es.Grade = fp(o), cefrLevel(o)
			}
		}
	}
	return es
}

// examPct: reyting uchun foiz
func (es *ExamScore) pct() int {
	if es == nil || es.Score == nil || es.Max <= 0 {
		return 0
	}
	return int(math.Round(*es.Score / es.Max * 100))
}

// ===================== Rasch modeli =====================

func logistic(x float64) float64 { return 1 / (1 + math.Exp(-x)) }

// thetaFor: berilgan qiyinliklar va vaznlarda vaznli xom ball r ga mos θ (Nyuton)
func thetaFor(r float64, w, b []float64) float64 {
	th := 0.0
	for it := 0; it < 60; it++ {
		e, v := 0.0, 0.0
		for i := range b {
			p := logistic(th - b[i])
			e += w[i] * p
			v += w[i] * w[i] * p * (1 - p)
		}
		if v < 1e-9 {
			break
		}
		step := (r - e) / v
		step = math.Max(-1, math.Min(1, step))
		th += step
		if math.Abs(step) < 1e-5 {
			break
		}
	}
	return th
}

// raschBall: o'quvchi javoblari -> (θ, 0–75 ball). b bo'sh bo'lsa — barcha savollar teng qiyin.
func raschBall(x []bool, w, b []float64) (float64, float64) {
	n := len(x)
	if n == 0 {
		return 0, 0
	}
	if len(w) != n {
		w = make([]float64, n)
		for i := range w {
			w[i] = 1
		}
	}
	if len(b) != n {
		b = make([]float64, n)
	}
	R, r, wmin := 0.0, 0.0, math.Inf(1)
	for i := range x {
		R += w[i]
		wmin = math.Min(wmin, w[i])
		if x[i] {
			r += w[i]
		}
	}
	adj := 0.5 * wmin
	rr := math.Max(adj, math.Min(R-adj, r))
	th := thetaFor(rr, w, b)
	// Ball: o'rtacha qiyinlikdagi (b=0) savolga to'g'ri javob ehtimoli × 75.
	// Yarmi to'g'ri — 37.5; hech narsa — 0; hammasi — 75.
	switch {
	case r <= 0:
		return th, 0
	case r >= R:
		return th, 75
	}
	return th, round1(math.Max(0, math.Min(75, 75*logistic(th))))
}

// raschCalibrate: JML — savollar qiyinligi (o'rtachasi 0). Kamida 5 ishtirokchi kerak.
func raschCalibrate(rows [][]bool, w []float64) []float64 {
	n := len(w)
	N := len(rows)
	if N < 5 || n == 0 {
		return nil
	}
	// To'liq va nol ballilar kalibrlashga kirmaydi
	use := make([][]bool, 0, N)
	for _, x := range rows {
		c := 0
		for i := 0; i < n && i < len(x); i++ {
			if x[i] {
				c++
			}
		}
		if c > 0 && c < n && len(x) >= n {
			use = append(use, x)
		}
	}
	if len(use) < 3 {
		return nil
	}
	M := float64(len(use))
	s := make([]float64, n)
	for _, x := range use {
		for i := 0; i < n; i++ {
			if x[i] {
				s[i]++
			}
		}
	}
	b := make([]float64, n)
	for i := range b {
		si := math.Max(0.5, math.Min(M-0.5, s[i]))
		b[i] = math.Log((M - si) / si)
		s[i] = si
	}
	center := func() {
		m := 0.0
		for _, v := range b {
			m += v
		}
		m /= float64(n)
		for i := range b {
			b[i] -= m
		}
	}
	center()
	r := make([]float64, len(use))
	for p, x := range use {
		for i := 0; i < n; i++ {
			if x[i] {
				r[p] += w[i]
			}
		}
	}
	th := make([]float64, len(use))
	for it := 0; it < 40; it++ {
		for p := range use {
			th[p] = thetaFor(r[p], w, b)
		}
		maxd := 0.0
		for i := 0; i < n; i++ {
			e, v := 0.0, 0.0
			for p := range use {
				q := logistic(th[p] - b[i])
				e += q
				v += q * (1 - q)
			}
			if v < 1e-9 {
				continue
			}
			d := math.Max(-1, math.Min(1, (e-s[i])/v))
			b[i] += d
			maxd = math.Max(maxd, math.Abs(d))
		}
		center()
		if maxd < 1e-3 {
			break
		}
	}
	for i := range b {
		b[i] = math.Round(b[i]*1000) / 1000
	}
	return b
}

// raschCheckpoints: shu sondagi topshirishda qayta kalibrlanadi
var raschCheckpoints = map[int]bool{5: true, 10: true, 20: true, 35: true, 50: true, 100: true, 200: true, 350: true, 500: true, 1000: true, 2000: true, 5000: true}

// recalibrateLocked: sertifikat testi uchun Rasch kalibrlash va barcha natijalarni qayta baholash.
func (st *Store) recalibrateLocked(t *Test) bool {
	if t.Format == FmtSAT {
		return st.recalibrateSATLocked(t)
	}
	if t.Format != FmtCert {
		return false
	}
	// Tayyor testlar bazasidan olingan (o'zgartirilmagan) test: shu testni olgan barcha guruhlar
	// natijalari birga kalibrlanadi — qiyinlik ancha aniq (calibPoolLocked)
	pool := st.calibPoolLocked(t)
	var xs [][]bool
	for _, pt := range pool {
		for _, r := range st.Data.Results[pt.ID] {
			if len(r.Answers) == pt.Questions {
				xs = append(xs, r.Answers)
			}
		}
	}
	w := examWeights(t)
	b := raschCalibrate(xs, w)
	if b == nil {
		return false
	}
	c := &ExamCalib{B: b, Persons: len(xs), At: time.Now().UnixMilli(), Pooled: len(pool) > 1}
	for _, pt := range pool {
		cc := *c
		st.Data.Calib[pt.ID] = &cc
		rows := st.Data.Results[pt.ID]
		for i := range rows {
			if rows[i].Exam == nil || len(rows[i].Answers) != len(b) {
				continue
			}
			th, ball := raschBall(rows[i].Answers, w, b)
			rows[i].Exam.Theta, rows[i].Exam.Score = fp(math.Round(th*100)/100), fp(ball)
			rows[i].Exam.Grade, rows[i].Exam.Rasch = certGrade(ball), c.Persons
			rows[i].Pct = rows[i].Exam.pct()
		}
		sortResults(rows)
		st.touch("calib", pt.ID)
		st.touch("result", pt.ID)
	}
	return true
}

func sortResults(rows []ResultRow) {
	sort.SliceStable(rows, func(i, j int) bool {
		if rows[i].Pct != rows[j].Pct {
			return rows[i].Pct > rows[j].Pct
		}
		return rows[i].Seconds < rows[j].Seconds
	})
}

// ===================== API =====================

// GET /api/exam/templates
func (s *Server) handleExamTemplates(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, examTemplates())
}

type ItemStat struct {
	N       int      `json:"n"`
	Correct int      `json:"correct"` // % to'liq to'g'ri
	B       *float64 `json:"b,omitempty"`
	Section string   `json:"section"`
}

// GET /api/tests/{id}/exam-report — o'qituvchi: bo'limlar o'rtachasi, daraja taqsimoti, savollar qiyinligi
func (s *Server) handleExamReport(w http.ResponseWriter, r *http.Request) {
	test, ok := s.manageTest(w, r)
	if !ok {
		return
	}
	if test.Format == "" {
		writeErr(w, http.StatusBadRequest, "Bu test imtihon formatida emas")
		return
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	rows := s.store.Data.Results[test.ID]
	calib := s.store.Data.Calib[test.ID]
	items := make([]ItemStat, test.Questions)
	k := 0
	for _, sec := range test.Sections {
		for j := 0; j < sec.Count && k < len(items); j, k = j+1, k+1 {
			items[k].Section = sec.Title
		}
	}
	grades := map[string]int{}
	partSum := map[string]float64{}
	partN := map[string]int{}
	pending := 0
	var scoreSum float64
	scored := 0
	for _, row := range rows {
		for i := range items {
			items[i].N++
			if i < len(row.Answers) && row.Answers[i] {
				items[i].Correct++
			}
		}
		if row.Exam == nil {
			continue
		}
		if row.Exam.Grade != "" {
			grades[row.Exam.Grade]++
		}
		if row.Exam.Pending {
			pending++
		}
		if row.Exam.Score != nil {
			scoreSum += *row.Exam.Score
			scored++
		}
		for _, p := range row.Exam.Parts {
			if p.Score != nil {
				partSum[p.ID] += *p.Score
			} else if p.Total > 0 && !p.Manual {
				partSum[p.ID] += p.Correct / p.Total * 100
			}
			partN[p.ID]++
		}
	}
	for i := range items {
		if items[i].N > 0 {
			items[i].Correct = int(math.Round(float64(items[i].Correct) / float64(items[i].N) * 100))
		}
		if calib != nil && i < len(calib.B) {
			items[i].B = fp(calib.B[i])
		}
	}
	parts := map[string]float64{}
	for id, v := range partSum {
		parts[id] = round1(v / float64(partN[id]))
	}
	var avg *float64
	if scored > 0 {
		avg = fp(round1(scoreSum / float64(scored)))
	}
	persons := 0
	if calib != nil {
		persons = calib.Persons
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items": items, "grades": grades, "parts": parts, "avg": avg, "pending": pending, "rasch": persons, "n": len(rows),
	})
}

// POST /api/tests/{id}/rasch — sertifikat: hozir qayta kalibrlash
func (s *Server) handleRecalibrate(w http.ResponseWriter, r *http.Request) {
	test, ok := s.manageTest(w, r)
	if !ok {
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	t := s.store.testPtrLocked(test.ID)
	if t == nil || (t.Format != FmtCert && t.Format != FmtSAT) {
		writeErr(w, http.StatusBadRequest, "Rasch faqat Milliy sertifikat va SAT formatida")
		return
	}
	if !s.store.recalibrateLocked(t) {
		need := 5
		if t.Format == FmtSAT {
			need = satMinPersons
		}
		writeErr(w, http.StatusConflict, fmt.Sprintf("Kalibrlash uchun kamida %d ta topshirish kerak (hammasi to'liq yoki nol bo'lmasin)", need))
		return
	}
	s.store.touch("test", t.ID)
	writeJSON(w, http.StatusOK, map[string]any{"persons": s.store.Data.Calib[t.ID].Persons})
}

// GET /api/tests/{id}/essays/{sid} — o'quvchining yozma ishlari (o'qituvchi baholashi uchun)
func (s *Server) handleExamEssays(w http.ResponseWriter, r *http.Request) {
	test, ok := s.manageTest(w, r)
	if !ok {
		return
	}
	sid := r.PathValue("sid")
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	sess := s.store.Data.Sessions[test.ID+":"+sid]
	bank := s.store.GetBank(test.ID, test.Questions)
	type essay struct {
		Section string `json:"section"`
		Prompt  string `json:"prompt"`
		Words   int    `json:"words"`
		Text    string `json:"text"`
		Count   int    `json:"count"`
	}
	out := []essay{}
	k := 0
	for _, sec := range test.Sections {
		for j := 0; j < sec.Count && k < len(bank); j, k = j+1, k+1 {
			q := bank[k]
			if q.Kind() != QEssay {
				continue
			}
			e := essay{Section: sec.Title, Prompt: q.Text, Words: q.Words}
			if sess != nil {
				e.Text = sess.Answers[q.ID].T
			}
			e.Count = len(strings.Fields(e.Text))
			out = append(out, e)
		}
	}
	var exam *ExamScore
	for _, row := range s.store.Data.Results[test.ID] {
		if row.Student.ID == sid {
			exam = row.Exam
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"essays": out, "exam": exam, "speaking": s.store.speakingInfoLocked(test.ID, sid),
		"ai": s.store.Data.EssayAI[test.ID+":"+sid]})
}

// POST /api/tests/{id}/exam-grade {studentId, scores: {writing: 6.5, speaking: 7}}
func (s *Server) handleExamGrade(w http.ResponseWriter, r *http.Request) {
	test, ok := s.manageTest(w, r)
	if !ok {
		return
	}
	var req struct {
		StudentID string              `json:"studentId"`
		Scores    map[string]*float64 `json:"scores"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri so'rov")
		return
	}
	if test.Format != FmtIELTS && test.Format != FmtCEFR {
		writeErr(w, http.StatusBadRequest, "Qo'lda baholash IELTS va CEFR formatlarida")
		return
	}
	max := 9.0
	if test.Format == FmtCEFR {
		max = 75
	}
	for sk, v := range req.Scores {
		if !manualSkill(sk) {
			writeErr(w, http.StatusBadRequest, "Faqat Writing va Speaking qo'lda baholanadi")
			return
		}
		if v != nil {
			if *v < 0 || *v > max || (test.Format == FmtIELTS && math.Mod(*v*2, 1) != 0) {
				if test.Format == FmtIELTS {
					writeErr(w, http.StatusBadRequest, "Band 0–9, 0.5 qadam bilan")
				} else {
					writeErr(w, http.StatusBadRequest, "Ball 0–75")
				}
				return
			}
		}
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	t := s.store.testPtrLocked(test.ID)
	rows := s.store.Data.Results[test.ID]
	for i := range rows {
		if rows[i].Student.ID != req.StudentID || rows[i].Exam == nil {
			continue
		}
		manual := rows[i].Exam.Manual
		if manual == nil {
			manual = map[string]float64{}
		}
		for sk, v := range req.Scores {
			if v == nil {
				delete(manual, sk)
			} else {
				manual[sk] = *v
			}
		}
		rows[i].Exam = rescoreManual(t, rows[i].Exam, manual)
		rows[i].Pct = rows[i].Exam.pct()
		row := rows[i]
		sortResults(rows)
		s.store.touch("result", test.ID)
		writeJSON(w, http.StatusOK, row)
		return
	}
	writeErr(w, http.StatusNotFound, "Bu o'quvchi testni topshirmagan")
}

// rescoreManual: xom ballar o'zgarmaydi, faqat qo'lda baholar qayta qo'llanadi
func rescoreManual(t *Test, es *ExamScore, manual map[string]float64) *ExamScore {
	out := *es
	out.Manual = manual
	out.Pending = false
	out.Parts = append([]ExamPart{}, es.Parts...)
	var scores []float64
	for i := range out.Parts {
		p := &out.Parts[i]
		if p.Manual {
			if v, ok := manual[p.Skill]; ok {
				p.Score = fp(v)
			} else {
				p.Score = nil
				out.Pending = true
			}
		}
		if p.Score != nil {
			scores = append(scores, *p.Score)
		}
	}
	out.Score, out.Grade = nil, ""
	if len(scores) > 0 {
		if t.Format == FmtIELTS {
			o := ieltsOverall(scores)
			out.Score, out.Grade = fp(o), fmt.Sprintf("%.1f", o)
		} else {
			sum := 0.0
			for _, x := range scores {
				sum += x
			}
			o := round1(sum / float64(len(scores)))
			out.Score, out.Grade = fp(o), cefrLevel(o)
		}
	}
	return &out
}

// testPtrLocked: testga ko'rsatkich (store.mu ushlab turilganda)
func (st *Store) testPtrLocked(id string) *Test {
	for i := range st.Data.Tests {
		if st.Data.Tests[i].ID == id {
			return &st.Data.Tests[i]
		}
	}
	return nil
}
