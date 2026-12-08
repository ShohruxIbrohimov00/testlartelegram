package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"time"
)

// Chaqiruv (o'sish): o'quvchi kutubxonadagi testni mashq qilgach, do'stiga havola yuboradi —
// do'st guruhga a'zo bo'lmasa ham shu testni ishlaydi va chaqiruv jadvalida bellashadi.
//
//   Faqat o'qituvchi "chaqiruvga ochiq" qilgan (Test.Shareable) va mashqqa ochiq testlar — kontent o'qituvchiniki.
//   Havola: startapp=ch_KOD. Har o'quvchining har testga bitta chaqiruvi (qayta bosilsa — o'sha kod).
//   Natijada to'g'ri javoblar ko'rsatiladi (mashqdagidek); chaqiruv egasiga bot xabar beradi.

const (
	challengePrefix   = "ch_"
	challengeMaxTries = 300
)

type Challenge struct {
	Code      string         `json:"code"`
	TestID    string         `json:"testId"`
	By        string         `json:"by"`
	ByPct     int            `json:"byPct"`
	CreatedAt int64          `json:"createdAt"`
	Tries     []ChallengeTry `json:"tries,omitempty"`
}

type ChallengeTry struct {
	StudentID string `json:"studentId"`
	Name      string `json:"name"`
	Pct       int    `json:"pct"`
	Seconds   int    `json:"seconds"`
	Attempts  int    `json:"attempts"`
	At        int64  `json:"at"`
}

func (c *Challenge) clone() *Challenge {
	x := *c
	x.Tries = append([]ChallengeTry(nil), c.Tries...)
	return &x
}

// sortTries: foiz kamayishi, keyin vaqt o'sishi bo'yicha
func sortTries(ts []ChallengeTry) {
	sort.SliceStable(ts, func(i, j int) bool {
		if ts[i].Pct != ts[j].Pct {
			return ts[i].Pct > ts[j].Pct
		}
		return ts[i].Seconds < ts[j].Seconds
	})
}

func (st *Store) testByIDLocked(id string) *Test {
	for i := range st.Data.Tests {
		if st.Data.Tests[i].ID == id {
			return &st.Data.Tests[i]
		}
	}
	return nil
}

func challengeOpen(t *Test) bool { return t != nil && t.Shareable && practiceOpen(*t) }

// POST /api/tests/{id}/shareable {on} — o'qituvchi: testni chaqiruvga ochish/yopish
func (s *Server) handleSetShareable(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.manageTest(w, r); !ok {
		return
	}
	var req struct {
		On bool `json:"on"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	code, body := s.withTest(r.PathValue("id"), func(t *Test) (int, any) {
		if req.On && (t.Mode != ModeQuestions || t.Questions == 0) {
			return http.StatusBadRequest, map[string]string{"error": "Faqat savolli testni chaqiruvga ochish mumkin"}
		}
		t.Shareable = req.On
		s.store.touch("test", t.ID)
		return http.StatusOK, *t
	})
	writeJSON(w, code, body)
}

// POST /api/tests/{id}/challenge — o'quvchi: shu testga chaqiruv havolasi
func (s *Server) handleCreateChallenge(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	t, ok := s.snapshotTest(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "Test topilmadi")
		return
	}
	if s.roleIn(me, t.GroupIDs) == MemberNone {
		writeErr(w, http.StatusForbidden, "Bu test sizning guruhingiz uchun emas")
		return
	}
	st := s.store
	st.mu.Lock()
	defer st.mu.Unlock()
	if !challengeOpen(st.testByIDLocked(t.ID)) {
		writeErr(w, http.StatusConflict, "O'qituvchi bu testni chaqiruvga ochmagan")
		return
	}
	best := -1
	if p := st.Data.Practice[t.ID+":"+me.StudentID]; p != nil && p.Attempts > 0 {
		best = p.Best
	}
	if best < 0 {
		writeErr(w, http.StatusConflict, "Avval testni o'zingiz ishlang")
		return
	}
	var c *Challenge
	for _, x := range st.Data.Challenges {
		if x.TestID == t.ID && x.By == me.StudentID {
			c = x
		}
	}
	if c == nil {
		code := newRefCode() + newRefCode()[:2]
		for st.Data.Challenges[code] != nil {
			code = newRefCode() + newRefCode()[:2]
		}
		c = &Challenge{Code: code, TestID: t.ID, By: me.StudentID, CreatedAt: time.Now().UnixMilli()}
		st.Data.Challenges[code] = c
	}
	c.ByPct = best
	st.touch("challenge", c.Code)
	writeJSON(w, http.StatusOK, map[string]any{"code": c.Code, "link": s.challengeLink(c.Code), "pct": best, "title": t.Title})
}

type ChallengeView struct {
	Code      string         `json:"code"`
	Test      Test           `json:"test"`
	ByName    string         `json:"byName"`
	ByPct     int            `json:"byPct"`
	Mine      bool           `json:"mine"`
	Open      bool           `json:"open"`
	Tries     []ChallengeTry `json:"tries"`
	Me        *ChallengeTry  `json:"me,omitempty"`
	MyRank    int            `json:"myRank,omitempty"`
	SafeBank  []SafeQuestion `json:"safeBank,omitempty"`
	ServerNow int64          `json:"serverNow"`
	Link      string         `json:"link,omitempty"`
}

func (s *Server) challengeLink(code string) string {
	if s.auth.MiniAppLink == "" {
		return ""
	}
	return s.auth.MiniAppLink + "?startapp=" + challengePrefix + code
}

func (st *Store) challengeViewLocked(c *Challenge, sid string, withBank bool) ChallengeView {
	t := st.testByIDLocked(c.TestID)
	v := ChallengeView{Code: c.Code, ByName: st.personNameLocked(c.By), ByPct: c.ByPct, Mine: c.By == sid,
		Open: challengeOpen(t), Tries: []ChallengeTry{}, ServerNow: time.Now().UnixMilli()}
	if t != nil {
		// Guruh va boshqa ichki ma'lumotlar begonaga ko'rsatilmaydi
		v.Test = Test{ID: t.ID, Title: t.Title, Subject: t.Subject, Questions: t.Questions, Mode: t.Mode, DurationMin: t.DurationMin, Status: t.Status, Library: true}
	}
	for i, x := range c.Tries {
		if x.StudentID == sid {
			x := x
			v.Me, v.MyRank = &x, i+1
		}
		if i < 20 {
			v.Tries = append(v.Tries, x)
		}
	}
	if withBank && v.Open {
		for _, q := range st.GetBank(t.ID, t.Questions) {
			v.SafeBank = append(v.SafeBank, q.Safe())
		}
	}
	return v
}

// GET /api/challenges/{code} — har qanday foydalanuvchi (guruhsiz ham)
func (s *Server) handleGetChallenge(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	c := s.store.Data.Challenges[r.PathValue("code")]
	if c == nil {
		writeErr(w, http.StatusNotFound, "Chaqiruv topilmadi")
		return
	}
	v := s.store.challengeViewLocked(c, me.StudentID, true)
	v.Link = s.challengeLink(c.Code)
	writeJSON(w, http.StatusOK, v)
}

// POST /api/challenges/{code} {answers, seconds} — chaqiruvni ishlash (cheksiz urinish, eng yaxshisi saqlanadi)
func (s *Server) handleSubmitChallenge(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	var req struct {
		Answers map[string]Answer `json:"answers"`
		Seconds int               `json:"seconds"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	sec := req.Seconds
	if sec < 0 {
		sec = 0
	}
	if sec > 24*3600 {
		sec = 24 * 3600
	}
	st := s.store
	st.mu.Lock()
	defer st.mu.Unlock()
	c := st.Data.Challenges[r.PathValue("code")]
	if c == nil {
		writeErr(w, http.StatusNotFound, "Chaqiruv topilmadi")
		return
	}
	t := st.testByIDLocked(c.TestID)
	if !challengeOpen(t) {
		writeErr(w, http.StatusConflict, "Bu chaqiruv yopilgan")
		return
	}
	bank := st.GetBank(t.ID, t.Questions)
	answers := s.sanitizeAnswers(*t, req.Answers)
	correct, total, _ := gradeBank(bank, answers)
	pct := pctOf(correct, total)
	now := time.Now().UnixMilli()

	first := true
	if c.By == me.StudentID && pct > c.ByPct {
		c.ByPct = pct
		st.touch("challenge", c.Code)
	}
	if c.By != me.StudentID {
		idx := -1
		for i, x := range c.Tries {
			if x.StudentID == me.StudentID {
				idx = i
			}
		}
		switch {
		case idx >= 0:
			first = false
			tr := &c.Tries[idx]
			tr.Attempts++
			if pct > tr.Pct || (pct == tr.Pct && sec < tr.Seconds) {
				tr.Pct, tr.Seconds, tr.At = pct, sec, now
			}
		case len(c.Tries) < challengeMaxTries:
			c.Tries = append(c.Tries, ChallengeTry{StudentID: me.StudentID, Name: st.personNameLocked(me.StudentID), Pct: pct, Seconds: sec, Attempts: 1, At: now})
		}
		sortTries(c.Tries)
		st.touch("challenge", c.Code)
		if first {
			verdict := "siz oldindasiz 💪"
			if pct > c.ByPct {
				verdict = "sizdan o'zib ketdi! Javob qaytaring 🔥"
			} else if pct == c.ByPct {
				verdict = "durang 🤝"
			}
			st.noteLocked(c.By, fmt.Sprintf("⚔️ %s chaqiruvingizni qabul qildi: «%s» — %d%% (sizda %d%%), %s", st.personNameLocked(me.StudentID), t.Title, pct, c.ByPct, verdict), "⚔️ Chaqiruv", challengePrefix+c.Code)
		}
	}
	game := st.awardLocked(me.StudentID, GameEvent{Kind: "practice", Subject: t.Subject, Pct: pct})
	v := st.challengeViewLocked(c, me.StudentID, false)
	v.Link = s.challengeLink(c.Code)
	writeJSON(w, http.StatusOK, map[string]any{
		"correct": correct, "total": total, "pct": pct, "seconds": sec,
		"answers": answers, "bank": bank, "game": game, "challenge": v,
	})
}
