package main

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strings"
	"time"
)

// 2-etap: guruh fani va guruh kutubxonasi.
//
// Guruh fani: har bir guruh bitta fanga bog'lanadi. Bot guruhga qo'shilganda fan bo'sh bo'ladi,
// guruh admini Mini App'da tanlaydi. Test fani guruhlar fanidan olinadi (bir testning
// barcha guruhlari bitta fanda bo'lishi shart).
//
// Kutubxona: o'qituvchi testni "Guruh testlari"ga qo'shadi. Test rasmiy o'tkazilib bo'lgach
// (yoki faqat kutubxona uchun yaratilgan bo'lsa) o'quvchi uni istalgan vaqtda mashq qiladi.
// Mashq natijasi reytingga ta'sir qilmaydi, faqat o'quvchining eng yaxshi natijasi eslab qolinadi.

func isSubject(v string) bool {
	for _, s := range subjects {
		if s == v {
			return true
		}
	}
	return false
}

// groupsSubject testning guruhlari bitta, tanlangan fanga bog'langanini tekshiradi
func groupsSubject(gs []Group) (string, string) {
	subj := ""
	for _, g := range gs {
		if g.Subject == "" {
			return "", fmt.Sprintf("«%s» guruhining fani tanlanmagan. Avval Guruhlar bo'limida fanni tanlang", g.Name)
		}
		if subj != "" && g.Subject != subj {
			return "", fmt.Sprintf("Tanlangan guruhlar turli fanlarga bog'langan (%s, %s). Bitta test — bitta fan", subj, g.Subject)
		}
		subj = g.Subject
	}
	return subj, ""
}

// POST /api/groups/{id}/subject — guruh fanini tanlash (faqat guruh admini)
func (s *Server) handleSetGroupSubject(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	gs := s.groupsByID([]string{id})
	if len(gs) == 0 {
		writeErr(w, http.StatusNotFound, "Guruh topilmadi")
		return
	}
	if s.members.Status(gs[0], identityFrom(r)) != MemberAdmin {
		writeErr(w, http.StatusForbidden, "Guruh fanini faqat guruh adminlari tanlaydi")
		return
	}
	var req struct {
		Subject string `json:"subject"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || !isSubject(req.Subject) {
		writeErr(w, http.StatusBadRequest, "Fan ro'yxatdan tanlanishi kerak")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	for i := range s.store.Data.Groups {
		g := &s.store.Data.Groups[i]
		if g.ID == id {
			g.Subject = req.Subject
			_ = s.store.save()
			out := *g
			writeJSON(w, http.StatusOK, out)
			return
		}
	}
	writeErr(w, http.StatusNotFound, "Guruh topilmadi")
}

// POST /api/groups/{id}/settings {askPct} — guruh sozlamalari (faqat admin).
// askPct: 0 — avtomatik, 1..100 — foiz, -1 — o'quvchilar so'rovi o'chirilgan.
func (s *Server) handleGroupSettings(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	gs := s.groupsByID([]string{id})
	if len(gs) == 0 {
		writeErr(w, http.StatusNotFound, "Guruh topilmadi")
		return
	}
	if s.members.Status(gs[0], identityFrom(r)) != MemberAdmin {
		writeErr(w, http.StatusForbidden, "Guruh sozlamalarini faqat guruh adminlari o'zgartiradi")
		return
	}
	var req struct {
		AskPct   *int    `json:"askPct"`
		WeekGoal *int    `json:"weekGoal"`
		Lang     *string `json:"lang"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || (req.AskPct == nil && req.WeekGoal == nil && req.Lang == nil) ||
		(req.Lang != nil && *req.Lang != LangUz && *req.Lang != LangRu) {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri so'rov")
		return
	}
	if req.AskPct != nil && (*req.AskPct < -1 || *req.AskPct > 100) {
		writeErr(w, http.StatusBadRequest, "Foiz 1–100 oralig'ida bo'lishi kerak")
		return
	}
	if req.WeekGoal != nil && (*req.WeekGoal < 0 || *req.WeekGoal > 1_000_000) {
		writeErr(w, http.StatusBadRequest, "Maqsad 0 – 1 000 000 XP")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	for i := range s.store.Data.Groups {
		g := &s.store.Data.Groups[i]
		if g.ID == id {
			if req.AskPct != nil {
				g.AskPct = *req.AskPct
			}
			if req.WeekGoal != nil {
				g.WeekGoal = *req.WeekGoal
			}
			if req.Lang != nil {
				g.Lang = *req.Lang
				s.store.langs.Set(g.TgChatID, g.Lang)
			}
			_ = s.store.save()
			writeJSON(w, http.StatusOK, *g)
			return
		}
	}
	writeErr(w, http.StatusNotFound, "Guruh topilmadi")
}

// practiceOpen: test kutubxonada va hozir mashq qilish mumkin.
// Rasmiy o'tkazilayotgan (faol/rejadagi) test mashqqa ochilmaydi — javoblar oldindan tarqalmasin.
func practiceOpen(t Test) bool {
	return t.Library && t.Mode == ModeQuestions && t.Questions > 0 &&
		(t.Status == StatusFinished || t.Status == StatusDraft)
}

func libraryAllowed(t Test) string {
	if t.Mode == ModeSheet {
		return "Javoblar varag'i testini kutubxonaga qo'shib bo'lmaydi"
	}
	if t.Questions == 0 {
		return "Savolsiz testni kutubxonaga qo'shib bo'lmaydi"
	}
	return ""
}

// POST /api/tests/{id}/library {on} — testni guruh kutubxonasiga qo'shish yoki olish
func (s *Server) handleSetLibrary(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.manageTest(w, r); !ok {
		return
	}
	me := identityFrom(r)
	var req struct {
		On bool `json:"on"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	code, body := s.withTest(r.PathValue("id"), func(t *Test) (int, any) {
		if req.On {
			if msg := libraryAllowed(*t); msg != "" {
				return http.StatusBadRequest, map[string]string{"error": msg}
			}
		}
		if t.Library == req.On {
			return http.StatusOK, *t
		}
		if req.On && !t.Charged { // qoralama kutubxonaga chiqsa — guruhga chiqarilgan hisoblanadi
			if msg := s.store.chargeTestLocked(me, t.GroupIDs, time.Now().UnixMilli(), true); msg != "" {
				return http.StatusPaymentRequired, map[string]string{"error": msg}
			}
			t.Charged = true
		}
		t.Library = req.On
		if req.On && practiceOpen(*t) {
			s.bot.NotifyLibraryAdded(*t)
		}
		_ = s.store.save()
		return http.StatusOK, *t
	})
	writeJSON(w, code, body)
}

// gradeBank javoblarni baholaydi: to'plangan ball, jami ball, har savol to'liq to'g'rimi
func gradeBank(bank []Question, answers map[string]Answer) (int, int, []bool) {
	correct, total := 0, 0
	full := make([]bool, len(bank))
	for i, q := range bank {
		v, has := answers[q.ID]
		got, max := Grade(q, v, has), q.Points()
		correct += got
		total += max
		full[i] = max > 0 && got == max
	}
	return correct, total, full
}

func pctOf(correct, total int) int {
	if total == 0 {
		return 0
	}
	return int(math.Round(float64(correct) / float64(total) * 100))
}

// GET /api/tests/{id}/practice — mashq uchun savollar (javoblarsiz)
func (s *Server) handleGetPractice(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	t, ok := s.snapshotTest(r.PathValue("id"))
	if !ok {
		writeJSON(w, http.StatusOK, map[string]any{"state": "notfound"})
		return
	}
	role := s.testRole(me, t)
	if role == MemberNone {
		writeJSON(w, http.StatusOK, map[string]any{"state": "notmember", "test": t})
		return
	}
	if !practiceOpen(t) {
		writeJSON(w, http.StatusOK, map[string]any{"state": "nopractice", "test": t})
		return
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	if role == MemberMember {
		if why, cid := s.store.courseGateLocked(t.ID, me.StudentID, time.Now().UnixMilli()); why != "" {
			writeJSON(w, http.StatusOK, map[string]any{"state": "locked", "test": t, "why": why, "courseId": cid})
			return
		}
	}
	bank := s.store.GetBank(t.ID, t.Questions)
	safe := make([]SafeQuestion, len(bank))
	for i, q := range bank {
		safe[i] = q.Safe()
	}
	resp := map[string]any{
		"state":     "ok",
		"test":      t,
		"safeBank":  safe,
		"serverNow": time.Now().UnixMilli(),
	}
	if st := s.store.Data.Practice[t.ID+":"+me.StudentID]; st != nil {
		resp["stat"] = st
	}
	writeJSON(w, http.StatusOK, resp)
}

// POST /api/tests/{id}/practice — mashqni tekshirish. Cheksiz urinish, reytingga ta'sir qilmaydi.
func (s *Server) handlePracticeSubmit(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	t, ok := s.snapshotTest(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "Test topilmadi")
		return
	}
	role := s.testRole(me, t)
	if role == MemberNone {
		writeErr(w, http.StatusForbidden, "Bu test sizning guruhingiz uchun emas")
		return
	}
	if !practiceOpen(t) {
		writeErr(w, http.StatusConflict, "Bu test hozir mashq uchun ochiq emas")
		return
	}
	var req struct {
		Answers map[string]Answer `json:"answers"`
		Seconds int               `json:"seconds"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	// Mashq vaqti faqat o'quvchining o'zi uchun ko'rsatiladi, shuning uchun klientdan olinadi
	seconds := req.Seconds
	if seconds < 0 {
		seconds = 0
	}
	if seconds > 24*3600 {
		seconds = 24 * 3600
	}

	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	if role == MemberMember {
		if why, _ := s.store.courseGateLocked(t.ID, me.StudentID, time.Now().UnixMilli()); why != "" {
			writeErr(w, http.StatusForbidden, why)
			return
		}
	}
	bank := s.store.GetBank(t.ID, t.Questions)
	answers := s.sanitizeAnswers(t, req.Answers)
	correct, total, full := gradeBank(bank, answers)
	pct := pctOf(correct, total)

	resp := map[string]any{
		"correct": correct,
		"total":   total,
		"pct":     pct,
		"seconds": seconds,
		"answers": answers,
		"bank":    bank, // mashqda to'g'ri javoblar darhol ko'rsatiladi
	}
	// Admin (o'qituvchi) mashq qilib ko'rsa — statistika yozilmaydi
	if role == MemberMember {
		key := t.ID + ":" + me.StudentID
		st := s.store.Data.Practice[key]
		if st == nil {
			st = &PracticeStat{TestID: t.ID, StudentID: me.StudentID}
			s.store.Data.Practice[key] = st
		}
		prevBest, prevAttempts := st.Best, st.Attempts
		st.Attempts++
		st.Last = pct
		st.LastAt = time.Now().UnixMilli()
		if pct > st.Best {
			st.Best = pct
		}
		s.store.touch("practice", key)
		s.store.notePracticeLocked(me.StudentID, t, bank, full)
		resp["stat"] = st
		resp["game"] = s.store.awardLocked(me.StudentID, GameEvent{
			Kind: "practice", Subject: t.Subject, Pct: pct,
			Improved: prevAttempts > 0 && prevBest < 60 && pct >= 90,
			Groups:   s.store.studentGroupsForLocked(me.StudentID, t.GroupIDs),
		})
		if cg := s.store.courseAttemptLocked(t, me.StudentID, s.bot, time.Now(), true); cg != nil {
			resp["course"] = cg
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

// LibraryItem — guruh sahifasidagi kutubxona testi va mashq statistikasi
type LibraryItem struct {
	Test     Test `json:"test"`
	Students int  `json:"students"` // nechta o'quvchi mashq qilgan
	Attempts int  `json:"attempts"` // jami urinishlar
	AvgBest  int  `json:"avgBest"`  // o'quvchilar eng yaxshi natijasining o'rtachasi
}

// groupLibrary guruh kutubxonasi. store.mu ushlab turilganda chaqiriladi.
func (s *Store) groupLibrary(groupID string) []LibraryItem {
	members := map[string]bool{}
	for _, st := range s.GetGroupMembers(groupID) {
		members[st.ID] = true
	}
	out := []LibraryItem{}
	for _, t := range s.Data.Tests {
		if !t.Library || !containsStr(t.GroupIDs, groupID) {
			continue
		}
		it := LibraryItem{Test: t}
		sum := 0
		for key, p := range s.Data.Practice {
			if !strings.HasPrefix(key, t.ID+":") || !members[p.StudentID] {
				continue
			}
			it.Students++
			it.Attempts += p.Attempts
			sum += p.Best
		}
		if it.Students > 0 {
			it.AvgBest = int(math.Round(float64(sum) / float64(it.Students)))
		}
		out = append(out, it)
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Attempts > out[j].Attempts })
	return out
}

func containsStr(xs []string, v string) bool {
	for _, x := range xs {
		if x == v {
			return true
		}
	}
	return false
}
