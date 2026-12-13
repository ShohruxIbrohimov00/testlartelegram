package main

import (
	"encoding/json"
	"math"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"time"
)

// Xatolar ustida ishlash va ball prognozi (o'quvchi).
//
// Xato manbalari: yopilgan testlardagi noto'g'ri/javobsiz savollar (Sessions'dan hisoblanadi,
// alohida saqlanmaydi) va kutubxona mashqidagi xatolar (MistakeBook'ga yoziladi).
// Savol ketma-ket mistakeGoal marta to'g'ri yechilsa — "o'rganildi", xato qilinsa hisob noldan boshlanadi.
// Matni, audiosi yoki kitobchasi bo'limda turgan savollar olinmaydi: alohida holda tushunarsiz.

const (
	mistakeGoal  = 2
	mistakeBatch = 10
)

type MistakeState struct {
	Right int   `json:"right"`
	At    int64 `json:"at"`
}

// MistakeBook — o'quvchining daftari: "test|savol" -> holat
type MistakeBook struct {
	StudentID string                   `json:"studentId"`
	Q         map[string]*MistakeState `json:"q"`
}

func (b *MistakeBook) clone() *MistakeBook {
	c := &MistakeBook{StudentID: b.StudentID, Q: make(map[string]*MistakeState, len(b.Q))}
	for k, v := range b.Q {
		x := *v
		c.Q[k] = &x
	}
	return c
}

func (st *Store) mistakeBookLocked(sid string) *MistakeBook {
	b := st.Data.Mistakes[sid]
	if b == nil {
		b = &MistakeBook{StudentID: sid, Q: map[string]*MistakeState{}}
		st.Data.Mistakes[sid] = b
	}
	if b.Q == nil {
		b.Q = map[string]*MistakeState{}
	}
	return b
}

// standalone: savol bo'limsiz ham tushunarlimi (indeks bo'yicha)
func standalone(t *Test, n int) []bool {
	out := make([]bool, n)
	if len(t.Booklet) > 0 {
		return out
	}
	if len(t.Sections) == 0 {
		for i := range out {
			out[i] = true
		}
		return out
	}
	k := 0
	for _, s := range t.Sections {
		ok := s.Audio == "" && s.Passage == "" && s.Intro == ""
		for j := 0; j < s.Count && k < n; j, k = j+1, k+1 {
			out[k] = ok
		}
	}
	return out
}

var keyOnlyText = regexp.MustCompile(`^(\d+-savol|Вопрос \d+)$`)

// keyOnly: faqat kalit bilan yaratilgan savol ("12-savol", matni qog'ozda) — mashqda ma'nosiz
func keyOnly(q Question) bool { return keyOnlyText.MatchString(strings.TrimSpace(q.Text)) }

type mistake struct {
	key   string
	test  *Test
	q     Question
	right int
	at    int64
}

// mistakesLocked: o'quvchining hozir ochiq (o'rganilmagan) xatolari va o'rganilganlari soni
func (st *Store) mistakesLocked(sid string) ([]mistake, int) {
	mine := st.Data.Memberships[sid]
	var states map[string]*MistakeState
	if b := st.Data.Mistakes[sid]; b != nil {
		states = b.Q
	}
	out := []mistake{}
	learned := 0
	// Daftardagi yozuvlar test bo'yicha — har test uchun butun daftarni aylanmaslik uchun
	noted := map[string]bool{}
	for k := range states {
		tid, _, _ := strings.Cut(k, "|")
		noted[tid] = true
	}
	for i := range st.Data.Tests {
		t := &st.Data.Tests[i]
		if t.Mode != ModeQuestions || t.Questions == 0 || (t.Status != StatusFinished && !practiceOpen(*t)) {
			continue
		}
		member := false
		for _, g := range t.GroupIDs {
			if mine[g] == MemberMember {
				member = true
				break
			}
		}
		if !member {
			continue
		}
		var sess *ExamSession
		if t.Status == StatusFinished && !t.Live {
			if s := st.Data.Sessions[t.ID+":"+sid]; s != nil && s.Finished {
				sess = s
			}
		}
		if sess == nil && !noted[t.ID] {
			continue
		}
		bank := st.GetBank(t.ID, t.Questions)
		alone := standalone(t, len(bank))
		for k, q := range bank {
			if q.Points() == 0 || !alone[k] || keyOnly(q) {
				continue
			}
			key := t.ID + "|" + q.ID
			m := states[key]
			if m == nil {
				if sess == nil {
					continue
				}
				a, has := sess.Answers[q.ID]
				if Grade(q, a, has) == q.Points() {
					continue
				}
				out = append(out, mistake{key: key, test: t, q: q, at: sess.StartedAt})
				continue
			}
			if m.Right >= mistakeGoal {
				learned++
				continue
			}
			out = append(out, mistake{key: key, test: t, q: q, right: m.Right, at: m.At})
		}
	}
	// Ochiq mashqdagi xatolar (open_practice.go): guruhga bog'liq emas
	if noted[strings.TrimSuffix(openPrefix, "|")] {
		loadOpen()
		busy := st.openBusyLocked()
		for key, m := range states {
			x, ok := openByKey[key]
			switch {
			case !ok || busy[x.Text]:
			case m.Right >= mistakeGoal:
				learned++
			default:
				out = append(out, mistake{key: key, test: x.Sub, q: x.Q, right: m.Right, at: m.At})
			}
		}
	}
	// Avval eng uzoq vaqt oldin ko'rilganlari
	sort.SliceStable(out, func(i, j int) bool { return out[i].at < out[j].at })
	return out, learned
}

// notePracticeLocked: kutubxona mashqi natijasi daftarga: xato — qo'shiladi, daftardagi savol to'g'ri yechilsa — hisob oshadi
func (st *Store) notePracticeLocked(sid string, t Test, bank []Question, full []bool) {
	alone := standalone(&t, len(bank))
	var sess *ExamSession
	if t.Status == StatusFinished && !t.Live {
		sess = st.Data.Sessions[t.ID+":"+sid]
	}
	now := time.Now().UnixMilli()
	changed := false
	for i, q := range bank {
		if q.Points() == 0 || !alone[i] || keyOnly(q) {
			continue
		}
		key := t.ID + "|" + q.ID
		var m *MistakeState
		if b := st.Data.Mistakes[sid]; b != nil {
			m = b.Q[key]
		}
		if full[i] {
			if m == nil { // rasmiy testdagi xato bo'lsa — birinchi to'g'ri javob
				if sess == nil || !sess.Finished {
					continue
				}
				a, has := sess.Answers[q.ID]
				if Grade(q, a, has) == q.Points() {
					continue
				}
			}
			st.markMistakeLocked(sid, key, true, now)
		} else {
			st.markMistakeLocked(sid, key, false, now)
		}
		changed = true
	}
	if changed {
		st.touch("mistake", sid)
	}
}

func (st *Store) markMistakeLocked(sid, key string, right bool, now int64) int {
	b := st.mistakeBookLocked(sid)
	m := b.Q[key]
	if m == nil {
		m = &MistakeState{}
		b.Q[key] = m
	}
	if !right {
		m.Right = 0
	} else if m.Right < mistakeGoal {
		m.Right++
	}
	m.At = now
	return m.Right
}

// ===================== Ball prognozi =====================

type Forecast struct {
	Format  ExamFormat `json:"format"`
	Subject string     `json:"subject"`
	Score   float64    `json:"score"`
	Low     float64    `json:"low"`
	High    float64    `json:"high"`
	Max     float64    `json:"max"`
	Grade   string     `json:"grade,omitempty"`
	Count   int        `json:"count"` // nechta imtihon asosida
	Last    float64    `json:"last"`
}

// forecast: oxirgi 5 ta natijaning o'rtacha vazni (yangisi og'irroq); oraliq — natijalar tarqoqligi,
// bitta natijada keng (maksimal ballning 10%). Bu taxmin, rasmiy ball emas.
func forecast(scores []float64, max float64) (score, low, high float64) {
	if len(scores) > 5 {
		scores = scores[len(scores)-5:]
	}
	sum, w := 0.0, 0.0
	for i, s := range scores {
		k := float64(i + 1)
		sum += s * k
		w += k
	}
	score = sum / w
	v := 0.0
	for i, s := range scores {
		v += float64(i+1) * (s - score) * (s - score)
	}
	spread := math.Max(math.Sqrt(v/w), max*0.1/math.Sqrt(float64(len(scores))))
	return score, math.Max(0, score-spread), math.Min(max, score+spread)
}

func (st *Store) forecastsLocked(sid string) []Forecast {
	type rec struct {
		at    int64
		score float64
		max   float64
	}
	by := map[string][]rec{}
	for i := range st.Data.Tests {
		t := &st.Data.Tests[i]
		if t.Format == "" || t.Status != StatusFinished {
			continue
		}
		for _, row := range st.Data.Results[t.ID] {
			if row.Student.ID != sid || row.Exam == nil || row.Exam.Score == nil || row.Exam.Pending || row.Exam.Max <= 0 {
				continue
			}
			at := int64(0)
			if t.FinishedAt != nil {
				at = *t.FinishedAt
			}
			k := string(t.Format) + "|" + t.Subject
			by[k] = append(by[k], rec{at, *row.Exam.Score, row.Exam.Max})
		}
	}
	out := []Forecast{}
	for k, rs := range by {
		sort.Slice(rs, func(i, j int) bool { return rs[i].at < rs[j].at })
		last := rs[len(rs)-1]
		xs := []float64{}
		for _, r := range rs {
			xs = append(xs, r.score/r.max*last.max) // variantlar maksimali farq qilsa — bir shkalaga
		}
		f, sub, _ := strings.Cut(k, "|")
		fc := Forecast{Format: ExamFormat(f), Subject: sub, Max: last.max, Count: len(rs), Last: last.score}
		s, lo, hi := forecast(xs, last.max)
		step := 0.1
		switch fc.Format {
		case FmtIELTS:
			step = 0.5
		case FmtSAT:
			step = 10
		}
		rnd := func(x float64) float64 { return math.Round(math.Round(x/step)*step*10) / 10 }
		fc.Score, fc.Low, fc.High = rnd(s), rnd(lo), rnd(hi)
		switch fc.Format {
		case FmtCert:
			fc.Grade = certGrade(fc.Score)
		case FmtCEFR:
			fc.Grade = cefrLevel(fc.Score)
		}
		out = append(out, fc)
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].Count > out[j].Count || (out[i].Count == out[j].Count && string(out[i].Format)+out[i].Subject < string(out[j].Format)+out[j].Subject)
	})
	return out
}

// ===================== HTTP =====================

// GET /api/me/mistakes — ochiq xatolar (fan bo'yicha), o'rganilganlar soni va ball prognozi
func (s *Server) handleMistakes(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	ms, learned := s.store.mistakesLocked(me.StudentID)
	type sub struct {
		Subject string `json:"subject"`
		Count   int    `json:"count"`
	}
	idx := map[string]int{}
	subs := []sub{}
	for _, m := range ms {
		i, ok := idx[m.test.Subject]
		if !ok {
			i = len(subs)
			idx[m.test.Subject] = i
			subs = append(subs, sub{Subject: m.test.Subject})
		}
		subs[i].Count++
	}
	sort.SliceStable(subs, func(i, j int) bool { return subs[i].Count > subs[j].Count })
	writeJSON(w, http.StatusOK, map[string]any{
		"total": len(ms), "learned": learned, "goal": mistakeGoal, "subjects": subs,
		"forecasts": s.store.forecastsLocked(me.StudentID),
	})
}

// GET /api/me/mistakes/next?subject= — navbatdagi savollar (javoblarsiz). Savol ID'si — "test|savol" kaliti
func (s *Server) handleMistakesNext(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	subject := uzSubject(r.URL.Query().Get("subject"))
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	ms, _ := s.store.mistakesLocked(me.StudentID)
	out := []SafeQuestion{}
	for _, m := range ms {
		if subject != "" && m.test.Subject != subject {
			continue
		}
		q := m.q.Safe()
		q.ID = m.key
		out = append(out, q)
		if len(out) >= mistakeBatch {
			break
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"questions": out})
}

// POST /api/me/mistakes/check {answers: {"test|savol": javob}, keys: [...]} — tekshirish va to'g'ri javoblar
func (s *Server) handleMistakesCheck(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	var req struct {
		Keys    []string          `json:"keys"`
		Answers map[string]Answer `json:"answers"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&req); err != nil || len(req.Keys) == 0 || len(req.Keys) > mistakeBatch {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri so'rov")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	ms, _ := s.store.mistakesLocked(me.StudentID)
	open := map[string]mistake{}
	for _, m := range ms {
		open[m.key] = m
	}
	now := time.Now().UnixMilli()
	bank := []Question{}
	answers := map[string]Answer{}
	done := map[string]bool{}
	right, learned, subject := 0, 0, ""
	for _, key := range req.Keys {
		m, ok := open[key]
		if !ok || done[key] { // boshqaning savoli yoki allaqachon o'rganilgan
			continue
		}
		done[key] = true
		a, has := req.Answers[key]
		if has {
			a, has = SanitizeAnswer(m.q, a)
		}
		ok = Grade(m.q, a, has) == m.q.Points()
		if ok {
			right++
		}
		if s.store.markMistakeLocked(me.StudentID, key, ok, now) >= mistakeGoal {
			learned++
		}
		subject = m.test.Subject
		q := m.q
		if q.Kind() == QMatch {
			q.Perm = q.matchPerm() // o'quvchi ko'rgan tartib
		}
		q.ID = key
		bank = append(bank, q)
		if has {
			answers[key] = a
		}
	}
	if len(bank) == 0 {
		writeErr(w, http.StatusConflict, "Bu savollar allaqachon o'rganilgan")
		return
	}
	s.store.touch("mistake", me.StudentID)
	resp := map[string]any{"bank": bank, "answers": answers, "right": right, "total": len(bank), "learned": learned, "left": len(ms) - learned}
	if len(bank) >= 5 { // bir-ikki savol bilan XP yig'ilmasin
		resp["game"] = s.store.awardLocked(me.StudentID, GameEvent{Kind: "practice", Subject: subject, Pct: pctOf(right, len(bank)),
			Groups: s.store.memberGroupsLocked(me.StudentID)})
	}
	writeJSON(w, http.StatusOK, resp)
}
