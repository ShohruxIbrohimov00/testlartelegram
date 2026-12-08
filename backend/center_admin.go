package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
)

// Markaz egasi/admini uchun: umumiy panel (o'qituvchilar samaradorligi, xavf guruhidagi
// o'quvchilar, haftalik dinamika), guruh o'qituvchisini almashtirish va e'lon yuborish.

type TeacherStat struct {
	Student  Student `json:"student"`
	Role     string  `json:"role"`
	Subject  string  `json:"subject,omitempty"`
	Groups   int     `json:"groups"`
	Students int     `json:"students"`
	Tests30  int     `json:"tests30"` // oxirgi 30 kunda yakunlangan testlar
	Avg      *int    `json:"avg,omitempty"`
	// Qatnashish: oxirgi 30 kundagi testlarda topshirganlar / guruh o'quvchilari (%)
	Participation *int `json:"participation,omitempty"`
}

type RiskStudent struct {
	Student Student  `json:"student"`
	Groups  []string `json:"groups"`
	Avg     *int     `json:"avg,omitempty"` // oxirgi 3 natija o'rtachasi
	Missed  int      `json:"missed"`        // oxirgi 3 testdan nechtasini topshirmagan
	Reason  string   `json:"reason"`
}

type CenterOverview struct {
	Teachers []TeacherStat `json:"teachers"`
	Risk     []RiskStudent `json:"risk"`
	Active   int           `json:"active"` // hozir ochiq testlar
	// CRM: oxirgi 30 kun davomati (%) va moliya qisqacha
	Att   *int `json:"att,omitempty"`
	Money *struct {
		Expected  int `json:"expected"`
		Collected int `json:"collected"`
		Debt      int `json:"debt"`
		Debtors   int `json:"debtors"`
	} `json:"money,omitempty"`
	Week struct {
		Tests   int  `json:"tests"`
		Avg     *int `json:"avg,omitempty"`
		PrevAvg *int `json:"prevAvg,omitempty"`
		Results int  `json:"results"`
	} `json:"week"`
}

const day = int64(24 * 60 * 60 * 1000)

// overviewLocked: store.mu (o'qish) ushlab turilganda
func (s *Server) overviewLocked(c *Center, now int64) CenterOverview {
	d := &s.store.Data
	ov := CenterOverview{Teachers: []TeacherStat{}, Risk: []RiskStudent{}}
	inCenter := map[string]bool{}
	teacherOf := map[string]string{}
	for _, cg := range c.Groups {
		inCenter[cg.GroupID] = true
		teacherOf[cg.GroupID] = cg.TeacherID
	}
	members := map[string][]string{} // guruh -> o'quvchilar
	for sid, m := range d.Memberships {
		for gid, st := range m {
			if inCenter[gid] && st == MemberMember {
				members[gid] = append(members[gid], sid)
			}
		}
	}

	// Guruh bo'yicha yakunlangan testlar (yangisi birinchi)
	gFinished := map[string][]Test{}
	for _, t := range d.Tests {
		mine := false
		for _, gid := range t.GroupIDs {
			mine = mine || inCenter[gid]
		}
		if !mine {
			continue
		}
		if t.Status == StatusActive {
			ov.Active++
		}
		if t.Status != StatusFinished || t.Mode == ModeCards {
			continue
		}
		for _, gid := range t.GroupIDs {
			if inCenter[gid] {
				gFinished[gid] = append(gFinished[gid], t)
			}
		}
	}
	for gid := range gFinished {
		ts := gFinished[gid]
		sort.Slice(ts, func(i, j int) bool { return testDate(ts[i]) > testDate(ts[j]) })
	}
	resultOf := func(testID, sid string) (ResultRow, bool) {
		for _, r := range d.Results[testID] {
			if r.Student.ID == sid {
				return r, true
			}
		}
		return ResultRow{}, false
	}

	// Haftalik dinamika
	var week, prev pctAcc
	weekTests := map[string]bool{}
	s.centerResultsLocked(c, func(t Test, row ResultRow, _ []string) {
		at := testDate(t)
		switch {
		case at >= now-7*day:
			week.add(row.Pct)
			weekTests[t.ID] = true
		case at >= now-14*day:
			prev.add(row.Pct)
		}
	})
	ov.Week.Tests, ov.Week.Avg, ov.Week.PrevAvg, ov.Week.Results = len(weekTests), week.avg(), prev.avg(), week.n

	// O'qituvchilar
	staff := s.staffLocked(c)
	for _, st := range staff {
		ts := TeacherStat{Student: st.Student, Role: string(st.Role), Subject: st.Subject}
		var acc pctAcc
		expected, done := 0, 0
		for _, cg := range c.Groups {
			if cg.TeacherID != st.Student.ID {
				continue
			}
			ts.Groups++
			ts.Students += len(members[cg.GroupID])
			for _, t := range gFinished[cg.GroupID] {
				recent := testDate(t) >= now-30*day
				if recent {
					ts.Tests30++
				}
				for _, sid := range members[cg.GroupID] {
					r, ok := resultOf(t.ID, sid)
					if ok {
						acc.add(r.Pct)
					}
					if recent {
						expected++
						if ok {
							done++
						}
					}
				}
			}
		}
		if ts.Groups == 0 && st.Role == CenterOwner {
			continue // dars bermaydigan ega ro'yxatni to'ldirmasin
		}
		ts.Avg = acc.avg()
		if expected > 0 {
			p := done * 100 / expected
			ts.Participation = &p
		}
		ov.Teachers = append(ov.Teachers, ts)
	}
	sort.Slice(ov.Teachers, func(i, j int) bool {
		a, b := ov.Teachers[i], ov.Teachers[j]
		if a.Groups != b.Groups {
			return a.Groups > b.Groups
		}
		return a.Student.Name < b.Student.Name
	})

	// Xavf guruhi: oxirgi 3 natija o'rtachasi < 50% yoki oxirgi 3 testdan 2 tasini topshirmagan
	type stAgg struct {
		groups []string
		last   []struct {
			at  int64
			pct int
			ok  bool
		}
	}
	agg := map[string]*stAgg{}
	for gid, sids := range members {
		g, _ := s.store.groupLocked(gid)
		for _, sid := range sids {
			a := agg[sid]
			if a == nil {
				a = &stAgg{}
				agg[sid] = a
			}
			a.groups = append(a.groups, g.Name)
			ts := gFinished[gid]
			if len(ts) > 3 {
				ts = ts[:3]
			}
			for _, t := range ts {
				r, ok := resultOf(t.ID, sid)
				a.last = append(a.last, struct {
					at  int64
					pct int
					ok  bool
				}{testDate(t), r.Pct, ok})
			}
		}
	}
	for sid, a := range agg {
		sort.Slice(a.last, func(i, j int) bool { return a.last[i].at > a.last[j].at })
		if len(a.last) > 3 {
			a.last = a.last[:3]
		}
		var acc pctAcc
		missed := 0
		for _, x := range a.last {
			if x.ok {
				acc.add(x.pct)
			} else {
				missed++
			}
		}
		avg := acc.avg()
		reason := ""
		switch {
		case missed >= 2:
			reason = fmt.Sprintf("Oxirgi %d testdan %d tasini topshirmadi", len(a.last), missed)
		case avg != nil && *avg < 50 && acc.n >= 2:
			reason = fmt.Sprintf("Oxirgi natijalar o'rtachasi %d%%", *avg)
		default:
			continue
		}
		st, ok := s.store.studentLocked(sid)
		if !ok {
			continue
		}
		sort.Strings(a.groups)
		ov.Risk = append(ov.Risk, RiskStudent{Student: st, Groups: a.groups, Avg: avg, Missed: missed, Reason: reason})
	}
	// Davomat: 3 va undan ko'p dars ketma-ket kelmagan
	att := s.store.attStatsLocked(c.ID, dateKey(time.UnixMilli(now).AddDate(0, 0, -30)))
	var tot, came int
	inRisk := map[string]int{}
	for i, r := range ov.Risk {
		inRisk[r.Student.ID] = i
	}
	for sid, a := range att {
		tot += a.Present + a.Late + a.Absent
		came += a.Present + a.Late
		if a.Streak < 3 {
			continue
		}
		reason := fmt.Sprintf("%d dars ketma-ket kelmadi", a.Streak)
		if i, ok := inRisk[sid]; ok {
			ov.Risk[i].Reason = reason + " · " + ov.Risk[i].Reason
			continue
		}
		st, ok := s.store.studentLocked(sid)
		if !ok {
			continue
		}
		groups := []string{}
		for _, cg := range c.Groups {
			if d.Memberships[sid][cg.GroupID] == MemberMember {
				g, _ := s.store.groupLocked(cg.GroupID)
				groups = append(groups, g.Name)
			}
		}
		ov.Risk = append(ov.Risk, RiskStudent{Student: st, Groups: groups, Missed: a.Streak, Reason: reason})
	}
	if tot > 0 {
		p := came * 100 / tot
		ov.Att = &p
	}
	if crm := d.Crm[c.ID]; crm != nil && (len(crm.Fees) > 0 || len(crm.Payments) > 0) {
		v := s.crmViewLocked(c, crm, time.UnixMilli(now))
		ov.Money = &struct {
			Expected  int `json:"expected"`
			Collected int `json:"collected"`
			Debt      int `json:"debt"`
			Debtors   int `json:"debtors"`
		}{v.Summary.Expected, v.Summary.Collected, v.Summary.Debt, v.Summary.Debtors}
	}

	sort.Slice(ov.Risk, func(i, j int) bool {
		a, b := ov.Risk[i], ov.Risk[j]
		if a.Missed != b.Missed {
			return a.Missed > b.Missed
		}
		av, bv := 101, 101
		if a.Avg != nil {
			av = *a.Avg
		}
		if b.Avg != nil {
			bv = *b.Avg
		}
		if av != bv {
			return av < bv
		}
		return a.Student.Name < b.Student.Name
	})
	return ov
}

// GET /api/centers/{id}/overview — faqat ega va admin
func (s *Server) handleCenterOverview(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	if !role.manager() {
		writeErr(w, http.StatusForbidden, "Umumiy panelni markaz egasi va adminlari ko'radi")
		return
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	writeJSON(w, http.StatusOK, s.overviewLocked(cur, time.Now().UnixMilli()))
}

// POST /api/centers/{id}/groups/{gid}/teacher {teacherId} — guruh o'qituvchisini almashtirish (ega/admin)
func (s *Server) handleSetGroupTeacher(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	if !role.manager() {
		writeErr(w, http.StatusForbidden, "O'qituvchini faqat markaz egasi va adminlari almashtiradi")
		return
	}
	gid := r.PathValue("gid")
	var req struct {
		TeacherID string `json:"teacherId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.TeacherID == "" {
		writeErr(w, http.StatusBadRequest, "O'qituvchini tanlang")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	if !s.staffIDLocked(cur, req.TeacherID) {
		writeErr(w, http.StatusBadRequest, "Tanlangan kishi markaz xodimi emas")
		return
	}
	for i := range cur.Groups {
		if cur.Groups[i].GroupID != gid {
			continue
		}
		if cur.Groups[i].TeacherID == req.TeacherID {
			writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
			return
		}
		cur.Groups[i].TeacherID = req.TeacherID
		g, _ := s.store.groupLocked(gid)
		t, _ := s.store.studentLocked(req.TeacherID)
		s.bot.recordAndSend([]string{cur.StaffGroupID}, "center_teacher_changed",
			fmt.Sprintf("👩‍🏫 «%s» guruhining o'qituvchisi: %s", g.Name, t.Name), "", "")
		_ = s.store.save()
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
		return
	}
	writeErr(w, http.StatusNotFound, "Guruh bu markazda emas")
}

// POST /api/centers/{id}/announce {text, groupIds, parents, staff} — e'lon (ega/admin).
// groupIds bo'sh — markazning barcha sinf guruhlari. parents — shu guruhlar o'quvchilarining
// ota-onalariga shaxsan. staff — xodimlar guruhiga ham.
func (s *Server) handleCenterAnnounce(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	if !role.manager() {
		writeErr(w, http.StatusForbidden, "E'lonni markaz egasi va adminlari yuboradi")
		return
	}
	var req struct {
		Text     string   `json:"text"`
		GroupIDs []string `json:"groupIds"`
		Parents  bool     `json:"parents"`
		Staff    bool     `json:"staff"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	req.Text = strings.TrimSpace(req.Text)
	if n := utf8.RuneCountInString(req.Text); n < 3 || n > 3000 {
		writeErr(w, http.StatusBadRequest, "E'lon matni 3–3000 belgi bo'lsin")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	targets := []string{}
	if len(req.GroupIDs) == 0 {
		for _, cg := range cur.Groups {
			targets = append(targets, cg.GroupID)
		}
	} else {
		for _, gid := range req.GroupIDs {
			if !cur.hasGroup(gid) {
				writeErr(w, http.StatusBadRequest, "Guruh bu markazda emas")
				return
			}
			targets = append(targets, gid)
		}
	}
	if len(targets) == 0 && !req.Staff {
		writeErr(w, http.StatusBadRequest, "Markazda hali guruh yo'q")
		return
	}
	text := fmt.Sprintf("📢 %s\n\n%s", cur.Name, req.Text)
	s.bot.recordAndSend(targets, "center_announce", text, "", "")
	if req.Staff {
		s.bot.recordAndSend([]string{cur.StaffGroupID}, "center_announce", text, "", "")
	}
	parents := 0
	if req.Parents {
		in := map[string]bool{}
		for _, gid := range targets {
			in[gid] = true
		}
		sent := map[int64]bool{}
		for _, p := range s.store.Data.Parents {
			if sent[p.ParentTg] {
				continue
			}
			for gid, st := range s.store.Data.Memberships[p.StudentID] {
				if in[gid] && st == MemberMember {
					sent[p.ParentTg] = true
					if s.bot.tg != nil {
						s.bot.tg.Post(p.ParentTg, PrioBulk, text, "", "")
					}
					parents++
					break
				}
			}
		}
	}
	_ = s.store.save()
	writeJSON(w, http.StatusOK, map[string]int{"groups": len(targets), "parents": parents})
}
