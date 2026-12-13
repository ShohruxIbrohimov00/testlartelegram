package main

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
)

type Server struct {
	live    *LiveHub
	store   *Store
	bot     *BotNotifier
	auth    AuthConfig
	members Membership
	tg      *TgClient // DEV_AUTH rejimida nil bo'lishi mumkin
	asks    *AskBook  // /test_ishlaylik so'rovlari va ovoz berish
	pay     PayConfig // Payme / Click kalitlari (bo'sh — o'chiq)
}

// Vaqt tugaganda avtomat topshirish tarmoq kechikishi bilan kelishi mumkin
const submitGraceMs = 30_000

// Muddatli test ko'pi bilan 60 kun ochiq turadi
const deadlineMaxMs = 60 * 24 * 3600 * 1000

func writeJSON(w http.ResponseWriter, status int, data any) {
	if _, ok := w.(*langWriter); ok {
		data = ruResponse(data)
	} else if trTrace != nil {
		ruResponse(data)
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeErr(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func idSet(gs []Group) map[string]bool {
	m := make(map[string]bool, len(gs))
	for _, g := range gs {
		m[g.ID] = true
	}
	return m
}

func anyIn(ids []string, set map[string]bool) bool {
	for _, id := range ids {
		if set[id] {
			return true
		}
	}
	return false
}

var subjects = []string{"Matematika", "Ingliz tili", "Fizika", "Biologiya", "Kimyo", "Tarix", "Kids", "Boshqa"}

// ===================== Bootstrap =====================

// GET /api/bootstrap — foydalanuvchining guruhlari va testlari.
// Admin bo'lgan guruhlar testlari to'liq (javoblari bilan), a'zo bo'lgan guruhlar testlari — javoblarsiz.
func (s *Server) handleBootstrap(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	adminGroups, memberGroups := s.myGroups(me)
	adminIDs, memberIDs := idSet(adminGroups), idSet(memberGroups)

	s.store.mu.RLock()
	defer s.store.mu.RUnlock()

	tests := []Test{}
	banks := map[string][]Question{}
	sheets := map[string]SheetInfo{}
	for _, t := range s.store.Data.Tests {
		switch {
		case anyIn(t.GroupIDs, adminIDs):
			t.Mine = true
			tests = append(tests, t)
			if b, ok := s.store.Data.Banks[t.ID]; ok {
				banks[t.ID] = b
			}
			if sh, ok := s.store.Data.Sheets[t.ID]; ok {
				sheets[t.ID] = sh
			}
		// Kutubxonaga qo'shilgan qoralama — faqat mashq uchun yaratilgan test
		case anyIn(t.GroupIDs, memberIDs) && (t.Status != StatusDraft || t.Library):
			t.Mine = false
			tests = append(tests, t)
		}
	}

	groups := append(append([]Group{}, adminGroups...), memberGroups...)

	// O'qituvchi o'z guruhlari o'quvchilarini ko'radi, o'quvchi — faqat o'zini
	students := []Student{}
	for _, st := range s.store.Data.Students {
		if st.ID == me.StudentID {
			students = append(students, st)
			continue
		}
		for gid := range adminIDs {
			if s.store.Data.Memberships[st.ID][gid] == MemberMember {
				students = append(students, st)
				break
			}
		}
	}

	// Kutubxona mashqlarim: testID -> eng yaxshi natija
	practice := map[string]*PracticeStat{}
	for _, t := range tests {
		if p := s.store.Data.Practice[t.ID+":"+me.StudentID]; p != nil {
			practice[t.ID] = p
		}
	}

	role := RoleStudent
	resp := map[string]any{
		"practice": practice,
		"meId":     me.StudentID,
		"subjects": subjects,
		"groups":   groups,
		"students": students,
		"tests":    tests,
		"banks":    banks,
		"sheets":   sheets,
	}
	adminGroupIDs := []string{}
	for _, g := range adminGroups {
		adminGroupIDs = append(adminGroupIDs, g.ID)
	}
	if len(adminGroups) > 0 {
		role = RoleTeacher
		resp["sub"] = s.store.subSummaryLocked(me.StudentID, time.Now().UnixMilli())
	}
	resp["role"] = role
	resp["adminGroupIds"] = adminGroupIDs
	resp["miniAppLink"] = s.auth.MiniAppLink
	resp["botUsername"] = s.auth.BotUsername
	writeJSON(w, http.StatusOK, resp)
}

// ===================== Guruhlar =====================

// GET /api/groups — men admin bo'lgan guruhlar
func (s *Server) handleGroups(w http.ResponseWriter, r *http.Request) {
	admin, _ := s.myGroups(identityFrom(r))
	for i := range admin {
		admin[i].Students = s.members.StudentCount(admin[i])
	}
	writeJSON(w, http.StatusOK, admin)
}

// GET /api/groups/{id}
func (s *Server) handleGroupDetail(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	gs := s.groupsByID([]string{id})
	if len(gs) == 0 {
		writeErr(w, http.StatusNotFound, "Guruh topilmadi")
		return
	}
	if s.members.Status(gs[0], identityFrom(r)) != MemberAdmin {
		writeErr(w, http.StatusForbidden, "Faqat guruh adminlari ko'ra oladi")
		return
	}
	group := gs[0]
	group.Students = s.members.StudentCount(group)

	s.store.mu.RLock()
	defer s.store.mu.RUnlock()

	members := s.store.GetGroupMembers(id)
	rating := s.store.ComputeRating(map[string]bool{id: true}, PeriodAll, time.Now())
	ratingMap := make(map[string]RatingRow)
	for _, row := range rating {
		ratingMap[row.Student.ID] = row
	}

	type MemberInfo struct {
		Student     Student  `json:"student"`
		Avg         int      `json:"avg"`
		Tests       int      `json:"tests"`
		OtherGroups []string `json:"otherGroups"`
	}
	memberList := make([]MemberInfo, 0, len(members))
	sumAvg := 0
	for _, m := range members {
		rt := ratingMap[m.ID]
		sumAvg += rt.Avg
		others := []string{}
		for _, gid := range s.store.GetStudentGroups(m.ID) {
			if gid != id {
				others = append(others, gid)
			}
		}
		memberList = append(memberList, MemberInfo{Student: m, Avg: rt.Avg, Tests: rt.Tests, OtherGroups: others})
	}
	avg := 0
	if len(members) > 0 {
		avg = int(math.Round(float64(sumAvg) / float64(len(members))))
	}

	gTests := []Test{}
	for _, t := range s.store.Data.Tests {
		for _, gid := range t.GroupIDs {
			if gid == id {
				gTests = append(gTests, t)
				break
			}
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"group":   group,
		"avg":     avg,
		"members": memberList,
		"tests":   gTests,
		"library": s.store.groupLibrary(id),
	})
}

// ===================== Testlar (o'qituvchi) =====================

// GET /api/tests — men admin bo'lgan guruhlar testlari
func (s *Server) handleListTests(w http.ResponseWriter, r *http.Request) {
	admin, _ := s.myGroups(identityFrom(r))
	adminIDs := idSet(admin)
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	out := []Test{}
	for _, t := range s.store.Data.Tests {
		if anyIn(t.GroupIDs, adminIDs) {
			t.Mine = true
			out = append(out, t)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

// validateNewTest test ma'lumotlarini tekshiradi va tozalaydi
func validateNewTest(t *Test, bank []Question, sheet *SheetInfo, now int64) string {
	t.Title = strings.TrimSpace(t.Title)
	if t.Title == "" || len([]rune(t.Title)) > 200 {
		return "Test nomi 1–200 belgi bo'lishi kerak"
	}
	if len(t.GroupIDs) == 0 {
		return "Kamida bitta guruh tanlang"
	}
	if t.Library {
		if t.Mode == ModeSheet {
			return "Javoblar varag'i testini kutubxonaga qo'shib bo'lmaydi"
		}
		if len(bank) == 0 {
			return "Savolsiz testni kutubxonaga qo'shib bo'lmaydi"
		}
	}
	if msg := validateLive(t, bank); msg != "" {
		return msg
	}
	if t.Mode == ModeCards {
		t.DurationMin = 0 // kartalar vaqt bilan cheklanmaydi
		t.AntiCheat = false
	} else if t.DurationMin < 1 || t.DurationMin > 600 {
		return "Davomiylik 1–600 daqiqa bo'lishi kerak"
	}
	if t.DeadlineAt != nil {
		if t.Mode == ModeCards || t.Live {
			t.DeadlineAt = nil // kartalar vaqtsiz, jonli musobaqani o'qituvchi boshqaradi
		} else {
			start := now
			if t.Status == StatusScheduled && t.ScheduledAt != nil {
				start = *t.ScheduledAt
			}
			if *t.DeadlineAt < start+int64(t.DurationMin)*60000 {
				return "Muddat boshlanish vaqtidan kamida test davomiyligicha keyin bo'lishi kerak"
			}
			if *t.DeadlineAt > start+deadlineMaxMs {
				return "Muddat ko'pi bilan 60 kun"
			}
		}
	}
	switch t.Status {
	case StatusDraft, StatusActive:
	case StatusScheduled:
		if t.ScheduledAt == nil || *t.ScheduledAt <= now {
			return "Rejalashtirilgan vaqt kelajakda bo'lishi kerak"
		}
	default:
		return "Noto'g'ri holat"
	}
	switch t.Mode {
	case ModeQuestions, ModeCards:
		what := "savol"
		if t.Mode == ModeCards {
			what = "karta"
		}
		if len(bank) > 300 {
			return what + "lar 300 tadan oshmasin"
		}
		ids := map[string]bool{}
		for i := range bank {
			if msg := NormalizeQuestion(&bank[i], t.Mode == ModeCards); msg != "" {
				return fmt.Sprintf("%d-%s: %s", i+1, what, msg)
			}
			if bank[i].ID == "" || ids[bank[i].ID] || len(bank[i].ID) > 64 {
				bank[i].ID = fmt.Sprintf("q%d", i+1)
				for ids[bank[i].ID] {
					bank[i].ID += "x"
				}
			}
			ids[bank[i].ID] = true
		}
		if t.Status != StatusDraft && len(bank) == 0 {
			return what + "lar yo'q"
		}
		t.Questions = len(bank)
	case ModeSheet:
		if sheet == nil {
			if t.Status != StatusDraft {
				return "Javoblar varag'i yo'q"
			}
			break
		}
		if t.Status != StatusDraft && len(sheet.Keys) == 0 {
			return "Javoblar kaliti bo'sh"
		}
		for i, k := range sheet.Keys {
			if k < 0 || k > 3 {
				return fmt.Sprintf("%d-javob kaliti noto'g'ri", i+1)
			}
		}
		t.Questions = len(sheet.Keys)
	default:
		return "Noto'g'ri test turi"
	}
	return validateExam(t, bank)
}

func (s *Server) handleCreateTest(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Test    Test       `json:"test"`
		Bank    []Question `json:"bank,omitempty"`
		Sheet   *SheetInfo `json:"sheet,omitempty"`
		DraftID string     `json:"draftId,omitempty"`
		// Kurs uchun yaratilgan topshiriq (course.go): test kutubxonaga tushadi va kursning oxiriga qo'shiladi
		CourseID string `json:"courseId,omitempty"`
		PassPct  *int   `json:"passPct,omitempty"`
		MaxTries int    `json:"maxTries,omitempty"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri JSON format")
		return
	}
	me := identityFrom(r)
	nowT := time.Now()
	now := nowT.UnixMilli()

	t := req.Test
	verifyCatalogID(&t, req.Bank)
	if msg := validateNewTest(&t, req.Bank, req.Sheet, now); msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	if !s.adminOfAll(me, t.GroupIDs) {
		writeErr(w, http.StatusForbidden, "Faqat o'zingiz admin bo'lgan guruhlar uchun test yarata olasiz")
		return
	}
	if req.DraftID != "" {
		if d, ok := s.snapshotTest(req.DraftID); !ok || d.Status != StatusDraft || s.roleIn(me, d.GroupIDs) != MemberAdmin {
			req.DraftID = ""
		}
	}
	// Test fani guruhlar fanidan olinadi
	tGroups := s.groupsByID(t.GroupIDs)
	subj, msg := groupsSubject(tGroups)
	if msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	t.Subject = subj
	total := 0
	for _, g := range tGroups {
		total += s.members.StudentCount(g)
	}

	s.store.mu.Lock()
	defer s.store.mu.Unlock()

	var course *Course
	if req.CourseID != "" {
		course = s.store.Data.Courses[req.CourseID]
		if course == nil || len(t.GroupIDs) != 1 || t.GroupIDs[0] != course.GroupID {
			writeErr(w, http.StatusBadRequest, "Kurs topilmadi yoki test boshqa guruh uchun")
			return
		}
		if len(course.Steps) >= courseMaxSteps {
			writeErr(w, http.StatusBadRequest, fmt.Sprintf("Kursda ko'pi bilan %d ta topshiriq", courseMaxSteps))
			return
		}
		if t.Format != "" || t.Mode == ModeSheet || t.Live {
			writeErr(w, http.StatusBadRequest, "Kursga savolli test yoki flesh-kartalar qo'shiladi")
			return
		}
		if req.PassPct != nil && (*req.PassPct < 0 || *req.PassPct > 100) || req.MaxTries < 0 || req.MaxTries > 50 {
			writeErr(w, http.StatusBadRequest, "O'tish foizi 0–100, urinishlar 0–50")
			return
		}
		t.Status, t.Library, t.ScheduledAt, t.DeadlineAt = StatusDraft, true, nil, nil
	}

	// Obuna: guruhlarga chiqarilayotgan test oylik limitdan bitta yeydi (qoralama — bepul).
	// Oldin hisoblangan qoralamani qayta saqlash qayta hisoblanmaydi.
	t.Charged = false
	if req.DraftID != "" {
		for _, x := range s.store.Data.Tests {
			if x.ID == req.DraftID && x.Charged {
				t.Charged = true
			}
		}
	}
	if needsCharge(t) && !t.Charged {
		if msg := s.store.chargeTestLocked(me, t.GroupIDs, now, true); msg != "" {
			writeErr(w, http.StatusPaymentRequired, msg)
			return
		}
		t.Charged = true
	}

	if req.DraftID != "" {
		filtered := []Test{}
		for _, x := range s.store.Data.Tests {
			if x.ID != req.DraftID {
				filtered = append(filtered, x)
			}
		}
		s.store.Data.Tests = filtered
		delete(s.store.Data.Banks, req.DraftID)
		delete(s.store.Data.Sheets, req.DraftID)
	}

	// Server tomonidan belgilanadigan maydonlar
	t.ID = s.store.nextTestIDLocked()
	t.Mine = true
	t.LiveAuto = false // faqat guruh tanlovi (/test_ishlaylik) yaratadi
	t.Reminded = false
	t.Submitted = 0
	t.Avg = nil
	t.Total = total
	t.StartedAt, t.FinishedAt, t.ClosesAt = nil, nil, ""
	if t.Status != StatusScheduled {
		t.ScheduledAt = nil
	}
	if t.Status == StatusActive {
		t.StartedAt = &now
		t.ClosesAt = HHMM(time.UnixMilli(t.EndsAt()))
	}

	s.store.Data.Tests = append([]Test{t}, s.store.Data.Tests...)
	if (t.Mode == ModeQuestions || t.Mode == ModeCards) && len(req.Bank) > 0 {
		s.store.Data.Banks[t.ID] = req.Bank
	}
	if t.Mode == ModeSheet && req.Sheet != nil {
		s.store.Data.Sheets[t.ID] = *req.Sheet
	}
	if course != nil {
		pass := 70
		if t.Mode == ModeCards {
			pass = 80
		}
		if req.PassPct != nil {
			pass = *req.PassPct
		}
		course.Steps = append(course.Steps, CourseStep{ID: newCourseID("s"), AddedAt: time.Now().UnixMilli(), Kind: CourseTest, Title: t.Title,
			TestID: t.ID, PassPct: pass, MaxTries: req.MaxTries, SectionID: course.lastSection()})
		course.sortSections()
		course.UpdatedAt = now
		s.store.touch("course", course.ID)
	} else if t.Status == StatusActive {
		s.bot.NotifyTestStarted(t)
	} else if practiceOpen(t) {
		s.bot.NotifyLibraryAdded(t)
	}
	_ = s.store.save()
	writeJSON(w, http.StatusCreated, t)
}

func (s *Server) handleDeleteTest(w http.ResponseWriter, r *http.Request) {
	t, ok := s.manageTest(w, r)
	if !ok {
		return
	}
	s.live.drop(t.ID)
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	next := []Test{}
	for _, x := range s.store.Data.Tests {
		if x.ID != t.ID {
			next = append(next, x)
		}
	}
	s.store.Data.Tests = next
	delete(s.store.Data.Banks, t.ID)
	delete(s.store.Data.Sheets, t.ID)
	delete(s.store.Data.Results, t.ID)
	for k := range s.store.Data.Sessions {
		if strings.HasPrefix(k, t.ID+":") {
			delete(s.store.Data.Sessions, k)
		}
	}
	for k := range s.store.Data.Practice {
		if strings.HasPrefix(k, t.ID+":") {
			delete(s.store.Data.Practice, k)
		}
	}
	for k := range s.store.Data.EssayAI {
		if strings.HasPrefix(k, t.ID+":") {
			delete(s.store.Data.EssayAI, k)
		}
	}
	for k := range s.store.Data.Cards {
		if strings.HasPrefix(k, t.ID+":") {
			delete(s.store.Data.Cards, k)
		}
	}
	_ = s.store.save()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// withTest test ustida lock ostida amal bajaradi
func (s *Server) withTest(id string, fn func(t *Test) (int, any)) (int, any) {
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	for i := range s.store.Data.Tests {
		if s.store.Data.Tests[i].ID == id {
			return fn(&s.store.Data.Tests[i])
		}
	}
	return http.StatusNotFound, map[string]string{"error": "Test topilmadi"}
}

func (s *Server) handleStartTestNow(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.manageTest(w, r); !ok {
		return
	}
	me := identityFrom(r)
	code, body := s.withTest(r.PathValue("id"), func(t *Test) (int, any) {
		if t.Status != StatusDraft && t.Status != StatusScheduled {
			return http.StatusConflict, map[string]string{"error": "Test allaqachon boshlangan yoki yakunlangan"}
		}
		if t.Questions == 0 {
			return http.StatusBadRequest, map[string]string{"error": "Testda savollar yo'q"}
		}
		now := time.Now()
		nowMs := now.UnixMilli()
		if t.DeadlineAt != nil && *t.DeadlineAt < nowMs+int64(t.DurationMin)*60000 {
			return http.StatusBadRequest, map[string]string{"error": "Muddat o'tib ketgan yoki juda yaqin — testni tahrirlab, yangi muddat qo'ying"}
		}
		if !t.Charged {
			if msg := s.store.chargeTestLocked(me, t.GroupIDs, nowMs, true); msg != "" {
				return http.StatusPaymentRequired, map[string]string{"error": msg}
			}
			t.Charged = true
		}
		t.Status = StatusActive
		t.StartedAt = &nowMs
		t.ScheduledAt = nil
		if t.LiveStartAt != nil && *t.LiveStartAt < nowMs+30*1000 {
			t.LiveStartAt = nil // soat o'tib ketgan: qo'lda boshlanadi
		}
		t.ClosesAt = HHMM(time.UnixMilli(t.EndsAt()))
		s.bot.NotifyTestStarted(*t)
		_ = s.store.save()
		return http.StatusOK, *t
	})
	writeJSON(w, code, body)
}

func (s *Server) handleExtendTest(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.manageTest(w, r); !ok {
		return
	}
	var req struct {
		Minutes int `json:"minutes"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	if req.Minutes < 1 || req.Minutes > 120 {
		writeErr(w, http.StatusBadRequest, "1–120 daqiqa qo'shish mumkin")
		return
	}
	code, body := s.withTest(r.PathValue("id"), func(t *Test) (int, any) {
		if t.Status != StatusActive || t.StartedAt == nil {
			return http.StatusConflict, map[string]string{"error": "Faqat faol testni uzaytirish mumkin"}
		}
		if t.DeadlineAt != nil { // muddatli test: muddat suriladi, har kimning vaqti o'zgarmaydi
			d := *t.DeadlineAt + int64(req.Minutes)*60000
			t.DeadlineAt = &d
			t.Reminded = false
		} else {
			t.DurationMin += req.Minutes
		}
		t.ClosesAt = HHMM(time.UnixMilli(t.EndsAt()))
		_ = s.store.save()
		return http.StatusOK, *t
	})
	writeJSON(w, code, body)
}

func (s *Server) handleFinishTest(w http.ResponseWriter, r *http.Request) {
	t, ok := s.manageTest(w, r)
	if !ok {
		return
	}
	// Jonli musobaqa: natijalar o'yin holatidan yoziladi (lock tartibi: game.mu -> store.mu)
	if t.Live && t.Status == StatusActive {
		g := s.live.game(t)
		g.mu.Lock()
		g.finishLocked()
		g.mu.Unlock()
		fresh, _ := s.snapshotTest(t.ID)
		writeJSON(w, http.StatusOK, fresh)
		return
	}
	code, body := s.withTest(r.PathValue("id"), func(t *Test) (int, any) {
		if t.Status != StatusActive {
			return http.StatusConflict, map[string]string{"error": "Faqat faol testni yakunlash mumkin"}
		}
		finalizeTestLocked(s.store, t, s.bot)
		_ = s.store.save()
		return http.StatusOK, *t
	})
	writeJSON(w, code, body)
}

// ===================== Imtihon (o'quvchi) =====================

// GET /api/tests/{id}/exam
func (s *Server) handleGetExam(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	t, ok := s.snapshotTest(r.PathValue("id"))
	if !ok {
		writeJSON(w, http.StatusOK, map[string]any{"state": "notfound"})
		return
	}
	if s.auth.DevAuth {
		if forced := r.URL.Query().Get("state"); forced != "" { // faqat lokal demo uchun
			writeJSON(w, http.StatusOK, map[string]any{"state": forced, "test": t})
			return
		}
	}
	role := s.testRole(me, t)
	// Flesh-kartalar: sessiya yo'q, hamma narsa brauzerda. O'qituvchi ham ko'ra oladi.
	cardsOpen := (t.Status != StatusDraft && t.Status != StatusScheduled) || t.Library
	if t.Mode == ModeCards && (role == MemberAdmin || (role == MemberMember && cardsOpen)) {
		s.store.mu.RLock()
		bank := s.store.GetBank(t.ID, t.Questions)
		why, cid := "", ""
		if role == MemberMember {
			why, cid = s.store.courseGateLocked(t.ID, me.StudentID, time.Now().UnixMilli())
		}
		s.store.mu.RUnlock()
		if why != "" {
			writeJSON(w, http.StatusOK, map[string]any{"state": "locked", "test": t, "why": why, "courseId": cid})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"state": "cards", "test": t, "bank": bank})
		return
	}
	switch role {
	case MemberNone:
		writeJSON(w, http.StatusOK, map[string]any{"state": "notmember", "test": t})
		return
	case MemberMember:
		// Jonli musobaqa alohida sahifada (SSE)
		if t.Live && t.Status != StatusDraft && t.Status != StatusScheduled {
			writeJSON(w, http.StatusOK, map[string]any{"state": "live", "test": t})
			return
		}
	case MemberAdmin:
		// Guruh admini testni ishlamaydi — frontend uni Radar'ga yo'naltiradi
		writeJSON(w, http.StatusOK, map[string]any{"state": "admin", "test": t})
		return
	}

	s.store.mu.Lock()
	defer s.store.mu.Unlock()

	key := t.ID + ":" + me.StudentID
	sess := s.store.Data.Sessions[key]
	now := time.Now().UnixMilli()

	if t.Status == StatusDraft || t.Status == StatusScheduled {
		writeJSON(w, http.StatusOK, map[string]any{"state": "notstarted", "test": t})
		return
	}
	if t.Status == StatusFinished && (sess == nil || !sess.Finished) {
		writeJSON(w, http.StatusOK, map[string]any{"state": "closed", "test": t})
		return
	}

	// Muddatli test: shaxsiy taymer o'quvchi "Boshlash"ni bosgandagina ishga tushadi
	if sess == nil && t.DeadlineAt != nil && t.Status == StatusActive && r.URL.Query().Get("start") != "1" {
		writeJSON(w, http.StatusOK, map[string]any{"state": "ready", "test": t, "serverNow": now})
		return
	}
	// Muddatli test: shaxsiy vaqti tugagan, topshirilmagan — saqlangan javoblar bilan topshiriladi
	if sess != nil && !sess.Finished && t.DeadlineAt != nil && t.Status == StatusActive && now > t.EndsAtFor(sess)+submitGraceMs {
		for i := range s.store.Data.Tests {
			if s.store.Data.Tests[i].ID == t.ID {
				s.store.submitLocked(&s.store.Data.Tests[i], sess, me, sess.Answers, sess.Left, now)
				t = s.store.Data.Tests[i]
				break
			}
		}
	}
	// Birinchi ochilishda sessiya ochiladi: vaqtni SERVER hisoblaydi
	if sess == nil {
		sess = &ExamSession{TestID: t.ID, StudentID: me.StudentID, StartedAt: now, Answers: map[string]Answer{}}
		s.store.Data.Sessions[key] = sess
		s.store.touch("session", key)
	}

	resp := map[string]any{
		"state":     "ok",
		"test":      t,
		"session":   sess,
		"endsAt":    t.EndsAtFor(sess),
		"serverNow": now,
	}
	if sess.Finished && t.Format != "" {
		for _, row := range s.store.Data.Results[t.ID] {
			if row.Student.ID == me.StudentID {
				resp["exam"] = row.Exam
				// Insho tahlili o'qituvchi Writing bahosini qo'ygandan keyin ko'rinadi
				if row.Exam != nil {
					if _, graded := row.Exam.Manual[SkWriting]; graded {
						if ai := s.store.Data.EssayAI[key]; ai != nil {
							resp["essayAi"] = ai
						}
					}
				}
			}
		}
	}
	if t.Mode == ModeQuestions {
		bank := s.store.GetBank(t.ID, t.Questions)
		safe := make([]SafeQuestion, len(bank))
		for i, q := range bank {
			safe[i] = q.Safe()
		}
		resp["safeBank"] = safe
		// To'g'ri javoblar faqat test yopilgandan keyin
		if t.Status == StatusFinished {
			resp["bank"] = bank
		}
	} else {
		sh := s.store.Data.Sheets[t.ID]
		resp["safeSheet"] = SafeSheetInfo{ImageURL: sh.ImageURL, Count: len(sh.Keys)}
		if t.Status == StatusFinished {
			resp["sheet"] = sh
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

// sanitizeAnswers faqat mavjud savollar va to'g'ri variant indekslarini qoldiradi. store.mu ushlab turilganda.
func (s *Server) sanitizeAnswers(t Test, in map[string]Answer) map[string]Answer {
	out := map[string]Answer{}
	if t.Mode == ModeQuestions {
		for _, q := range s.store.GetBank(t.ID, t.Questions) {
			if v, ok := in[q.ID]; ok {
				if clean, ok := SanitizeAnswer(q, v); ok {
					out[q.ID] = clean
				}
			}
		}
	} else if t.Mode == ModeSheet {
		n := len(s.store.Data.Sheets[t.ID].Keys)
		for k, v := range in {
			if i, err := strconv.Atoi(k); err == nil && i >= 0 && i < n && v.C != nil && *v.C >= 0 && *v.C <= 3 {
				out[strconv.Itoa(i)] = Answer{C: intp(*v.C)}
			}
		}
	}
	return out
}

// canStillSubmit: test faol (yoki yaqinda yopilgan — kechikkan avtomat topshirish uchun)
func canStillSubmit(t Test, sess *ExamSession, now int64) bool {
	switch t.Status {
	case StatusActive:
		return now <= t.EndsAtFor(sess)+submitGraceMs
	case StatusFinished:
		return t.FinishedAt != nil && now <= *t.FinishedAt+submitGraceMs
	}
	return false
}

// POST /api/tests/{id}/progress — javoblarni oraliq saqlash
func (s *Server) handleExamProgress(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	t, ok := s.snapshotTest(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "Test topilmadi")
		return
	}
	if s.roleIn(me, t.GroupIDs) != MemberMember {
		writeErr(w, http.StatusForbidden, "Bu test sizning guruhingiz uchun emas")
		return
	}
	if t.Mode == ModeCards {
		writeErr(w, http.StatusBadRequest, "Flesh-kartalar topshirilmaydi")
		return
	}
	var req struct {
		Answers map[string]Answer `json:"answers"`
		Left    int               `json:"left"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}

	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	now := time.Now().UnixMilli()
	key := t.ID + ":" + me.StudentID
	sess := s.store.Data.Sessions[key]
	if t.Status != StatusActive || (sess != nil && now > t.EndsAtFor(sess)) || now > t.EndsAt() {
		writeErr(w, http.StatusConflict, "Test yopilgan")
		return
	}
	if sess == nil {
		sess = &ExamSession{TestID: t.ID, StudentID: me.StudentID, StartedAt: now, Answers: map[string]Answer{}}
		s.store.Data.Sessions[key] = sess
	}
	if sess.Finished {
		writeErr(w, http.StatusConflict, "Siz allaqachon topshirgansiz")
		return
	}
	if req.Answers != nil {
		sess.Answers = s.sanitizeAnswers(t, req.Answers)
	}
	if req.Left > sess.Left { // chiqishlar soni faqat oshadi
		sess.Left = req.Left
	}
	s.store.touch("session", key)
	writeJSON(w, http.StatusOK, sess)
}

// POST /api/tests/{id}/submit — faqat bir marta, faqat faol testga; vaqtni server hisoblaydi
func (s *Server) handleExamSubmit(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	t, ok := s.snapshotTest(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "Test topilmadi")
		return
	}
	if s.roleIn(me, t.GroupIDs) != MemberMember {
		writeErr(w, http.StatusForbidden, "Bu test sizning guruhingiz uchun emas")
		return
	}
	if t.Mode == ModeCards {
		writeErr(w, http.StatusBadRequest, "Flesh-kartalar topshirilmaydi")
		return
	}
	var req struct {
		Answers map[string]Answer `json:"answers"`
		Left    int               `json:"left"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri JSON")
		return
	}

	s.store.mu.Lock()
	defer s.store.mu.Unlock()

	var test *Test
	for i := range s.store.Data.Tests {
		if s.store.Data.Tests[i].ID == t.ID {
			test = &s.store.Data.Tests[i]
			break
		}
	}
	if test == nil {
		writeErr(w, http.StatusNotFound, "Test topilmadi")
		return
	}
	now := time.Now().UnixMilli()
	key := test.ID + ":" + me.StudentID
	sess := s.store.Data.Sessions[key]
	if sess != nil && sess.Finished {
		writeErr(w, http.StatusConflict, "Siz bu testni allaqachon topshirgansiz")
		return
	}
	answers := req.Answers
	if !canStillSubmit(*test, sess, now) {
		// Muddatli testda shaxsiy vaqt tugagan (masalan, ilova yopilib qolgan): saqlangan javoblar topshiriladi
		if test.Status != StatusActive || test.DeadlineAt == nil || sess == nil {
			writeErr(w, http.StatusConflict, "Test yopilgan, javob qabul qilinmaydi")
			return
		}
		answers = sess.Answers
	}
	if sess == nil {
		sess = &ExamSession{TestID: test.ID, StudentID: me.StudentID, StartedAt: now}
		s.store.Data.Sessions[key] = sess
	}
	left := sess.Left
	if req.Left > left {
		left = req.Left
	}
	row, rank, of, gains := s.store.submitLocked(test, sess, me, s.sanitizeAnswers(*test, answers), left, now)

	top3 := s.store.Data.Results[test.ID]
	if len(top3) > 3 {
		top3 = top3[:3]
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"correct": row.Correct,
		"total":   row.Total,
		"pct":     row.Pct,
		"seconds": row.Seconds,
		"left":    row.Left,
		"rank":    rank,
		"of":      of,
		"top3":    top3,
		"exam":    row.Exam,
		"game":    gains,
	})
}

// submitLocked: javoblarni baholaydi, sessiyani yopadi va natijalar jadvaliga yozadi (saqlamaydi).
// store.mu ushlab turilganda chaqiriladi. Qaytaradi: qator, o'rin, jami topshirganlar.
func (st *Store) submitLocked(test *Test, sess *ExamSession, me Identity, answers map[string]Answer, left int, now int64) (ResultRow, int, int, *Gains) {
	correct, total := 0, 0
	var boolAnswers []bool
	var exam *ExamScore
	if test.Mode == ModeQuestions && test.Format != "" {
		qs := gradeDetail(st.GetBank(test.ID, test.Questions), answers)
		boolAnswers = make([]bool, len(qs))
		for i, q := range qs {
			correct += q.got
			total += q.max
			boolAnswers[i] = q.full
		}
		exam = scoreExam(test, qs, nil, st.Data.Calib[test.ID])
	} else if test.Mode == ModeQuestions {
		correct, total, boolAnswers = gradeBank(st.GetBank(test.ID, test.Questions), answers)
	} else {
		keys := st.Data.Sheets[test.ID].Keys
		total = len(keys)
		boolAnswers = make([]bool, total)
		for i, k := range keys {
			if v, ok := answers[strconv.Itoa(i)]; ok && v.C != nil && *v.C == k {
				correct++
				boolAnswers[i] = true
			}
		}
	}
	pct := pctOf(correct, total)
	if exam != nil {
		pct = exam.pct()
	}

	// Sarflangan vaqt: sessiya ochilgandan topshirishgacha, tugash vaqtidan oshmaydi (klientga ishonmaymiz)
	end := now
	if e := test.EndsAtFor(sess); e > 0 && e < end {
		end = e
	}
	seconds := int((end - sess.StartedAt) / 1000)
	if seconds < 0 {
		seconds = 0
	}

	// Ism Telegram'dan olinadi, so'rovdan emas
	student, _ := st.studentByID(me.StudentID)
	if student.ID == "" {
		student = Student{ID: me.StudentID, Name: me.Name}
	}

	finishedAt := now
	sess.Answers = answers
	sess.Left = left
	sess.Finished = true
	sess.FinishedAt = &finishedAt
	sess.Correct, sess.Total, sess.Pct, sess.Seconds = correct, total, pct, seconds

	rows := st.Data.Results[test.ID]
	newRow := ResultRow{
		Student: student, Correct: correct, Total: total, Pct: pct,
		Seconds: seconds, Left: left, Answers: boolAnswers, Exam: exam,
	}
	// Bir o'quvchiga bitta qator (masalan, demo natijasi bo'lsa — almashtiriladi)
	for i := range rows {
		if rows[i].Student.ID == student.ID {
			rows = append(rows[:i:i], rows[i+1:]...)
			break
		}
	}
	// Ro'yxat doim tartibda (foiz kamayishi, vaqt o'sishi): butunini qayta saralash o'rniga
	// joyini ikkilik qidiruv bilan topamiz — 10 000 natijada ham har topshirish arzon.
	// Eski (tartiblanmagan) ma'lumot bo'lsa — bir marta saralanadi.
	less := func(i, j int) bool {
		if rows[i].Pct != rows[j].Pct {
			return rows[i].Pct > rows[j].Pct
		}
		return rows[i].Seconds < rows[j].Seconds
	}
	if !sort.SliceIsSorted(rows, less) {
		sort.SliceStable(rows, less)
	}
	idx := sort.Search(len(rows), func(i int) bool {
		r := rows[i]
		return r.Pct < newRow.Pct || (r.Pct == newRow.Pct && r.Seconds > newRow.Seconds)
	})
	rows = append(rows, ResultRow{})
	copy(rows[idx+1:], rows[idx:])
	rows[idx] = newRow
	st.Data.Results[test.ID] = rows
	test.Submitted = len(rows)
	if (test.Format == FmtCert || test.Format == FmtSAT) && raschCheckpoints[st.calibPoolCountLocked(test)] && st.recalibrateLocked(test) {
		// Qayta kalibrlash natijalar tartibini o'zgartiradi — o'rinni qayta topamiz
		rows = st.Data.Results[test.ID]
		for i := range rows {
			if rows[i].Student.ID == student.ID {
				idx, newRow = i, rows[i]
			}
		}
	}
	if test.Status == StatusFinished { // kechikib kelgan topshirish — o'rtachani yangilaymiz
		sum := 0
		for _, rw := range rows {
			sum += rw.Pct
		}
		avg := int(math.Round(float64(sum) / float64(len(rows))))
		test.Avg = &avg
	}
	rank := idx + 1
	st.touch("session", test.ID+":"+sess.StudentID)
	st.touch("result", test.ID)
	st.touch("test", test.ID)
	gains := st.awardTestLocked(test, newRow, rank, len(rows) == 1, time.UnixMilli(now))
	st.onSubmitGrowthLocked(test, student.ID, len(rows), now)
	return newRow, rank, len(rows), gains
}

// autoSubmitExpiredLocked: muddatli testda shaxsiy vaqti tugagan, lekin topshirmagan o'quvchilarning
// saqlangan javoblari topshiriladi (all=true — test yopilayotganda hammasi). store.mu ushlab turilganda.
func (st *Store) autoSubmitExpiredLocked(test *Test, now int64, all bool) bool {
	if test.DeadlineAt == nil {
		return false
	}
	changed := false
	for _, sess := range st.Data.Sessions {
		if sess.TestID != test.ID || sess.Finished || len(sess.Answers) == 0 {
			continue
		}
		if !all && now <= test.EndsAtFor(sess)+submitGraceMs {
			continue
		}
		st.submitLocked(test, sess, Identity{StudentID: sess.StudentID}, sess.Answers, sess.Left, now)
		changed = true
	}
	return changed
}

// ===================== Radar va natijalar (o'qituvchi) =====================

// GET /api/tests/{id}/radar — faqat haqiqiy sessiyalar
func (s *Server) handleRadar(w http.ResponseWriter, r *http.Request) {
	t, ok := s.manageTest(w, r)
	if !ok {
		return
	}
	// JSON lock'dan tashqarida yoziladi: katta guruhda ham yozuvchilar kutib qolmaydi
	s.store.mu.RLock()
	seen := map[string]bool{}
	rows := []LiveRow{}
	for _, gid := range t.GroupIDs {
		for _, st := range s.store.GetGroupMembers(gid) {
			if seen[st.ID] {
				continue
			}
			seen[st.ID] = true
			row := LiveRow{Student: st}
			if sess, ok := s.store.Data.Sessions[t.ID+":"+st.ID]; ok {
				row.Joined = true
				row.Answered = len(sess.Answers)
				row.Correct = sess.Correct
				row.Left = sess.Left
				row.Finished = sess.Finished
			}
			rows = append(rows, row)
		}
	}
	// Natijasi bor, lekin a'zolar ro'yxatida yo'q o'quvchilar (masalan, demo natijalar)
	for _, rw := range s.store.Data.Results[t.ID] {
		if !seen[rw.Student.ID] {
			seen[rw.Student.ID] = true
			rows = append(rows, LiveRow{Student: rw.Student, Joined: true, Answered: rw.Total, Correct: rw.Correct, Left: rw.Left, Finished: true})
		}
	}
	s.store.mu.RUnlock()
	writeJSON(w, http.StatusOK, map[string]any{"test": t, "rows": rows})
}

// GET /api/tests/{id}/results
func (s *Server) handleTestResults(w http.ResponseWriter, r *http.Request) {
	test, ok := s.manageTest(w, r)
	if !ok {
		return
	}
	s.store.mu.RLock()
	// Nusxa: topshirishlar ro'yxatni joyida o'zgartiradi (tartib bilan qo'shish)
	rows := append([]ResultRow{}, s.store.Data.Results[test.ID]...)
	bank := s.store.GetBank(test.ID, test.Questions)
	s.store.mu.RUnlock()

	n := len(rows)
	total := test.Questions
	wrongPct := make([]int, total)
	avg, best, avgSec := 0, 0, 0
	if n > 0 {
		sumPct, sumSec := 0, 0
		for _, row := range rows {
			sumPct += row.Pct
			sumSec += row.Seconds
			if row.Pct > best {
				best = row.Pct
			}
		}
		avg = int(math.Round(float64(sumPct) / float64(n)))
		avgSec = int(math.Round(float64(sumSec) / float64(n)))
		for qi := 0; qi < total; qi++ {
			wrongCnt := 0
			for _, row := range rows {
				if qi >= len(row.Answers) || !row.Answers[qi] {
					wrongCnt++
				}
			}
			wrongPct[qi] = int(math.Round(float64(wrongCnt) / float64(n) * 100))
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"test": test, "rows": rows, "bank": bank,
		"avg": avg, "best": best, "avgSec": avgSec, "wrongPct": wrongPct,
	})
}

// writeResultsCSV: natijalar jadvali (UTF-8 BOM bilan, Excel ochadi)
func (s *Server) writeResultsCSV(w io.Writer, test Test) {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	rows := s.store.Data.Results[test.ID]
	_, _ = w.Write([]byte("\xEF\xBB\xBF"))
	cw := csv.NewWriter(w)
	_ = cw.Write([]string{"№", "Ism", "Guruh", "To'g'ri", "Jami", "Foiz", "Vaqt (soniya)", "Chiqib ketgan"})
	// Guruh — testning o'quvchi a'zo bo'lgan guruh(lar)i (Student.GroupID — faqat birinchi guruhi, ko'p guruhlida noto'g'ri)
	gNames := map[string]string{}
	for _, g := range s.store.Data.Groups {
		gNames[g.ID] = g.Name
	}
	for i, row := range rows {
		var names []string
		for _, gid := range test.GroupIDs {
			if s.store.Data.Memberships[row.Student.ID][gid] == MemberMember {
				names = append(names, gNames[gid])
			}
		}
		if len(names) == 0 && len(test.GroupIDs) == 1 {
			names = append(names, gNames[test.GroupIDs[0]])
		}
		gName := strings.Join(names, ", ")
		_ = cw.Write([]string{
			strconv.Itoa(i + 1), row.Student.Name, gName,
			strconv.Itoa(row.Correct), strconv.Itoa(row.Total), strconv.Itoa(row.Pct),
			strconv.Itoa(row.Seconds), strconv.Itoa(row.Left),
		})
	}
	cw.Flush()
}

func (s *Server) handleTestResultsCSV(w http.ResponseWriter, r *http.Request) {
	test, ok := s.manageTest(w, r)
	if !ok {
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=\"natija-%s.csv\"", test.ID))
	s.writeResultsCSV(w, test)
}

// POST /api/tests/{id}/results/send — jadvalni botdan o'qituvchining shaxsiy chatiga yuboradi
// (Telegram ichki brauzeri faylni yuklab olmaydi: sahifa jadvalga almashib qolardi)
func (s *Server) handleSendResultsCSV(w http.ResponseWriter, r *http.Request) {
	test, ok := s.manageTest(w, r)
	if !ok {
		return
	}
	me := identityFrom(r)
	if s.tg == nil || me.TgID == 0 {
		writeErr(w, http.StatusNotImplemented, "Bu rejimda botga yuborib bo'lmaydi")
		return
	}
	var buf bytes.Buffer
	s.writeResultsCSV(&buf, test)
	caption := fmt.Sprintf("📊 %s — natijalar jadvali", test.Title)
	if err := s.tg.SendDocument(me.TgID, fmt.Sprintf("natija-%s.csv", test.ID), buf.Bytes(), caption); err != nil {
		log.Printf("[results-send] %v", err)
		writeErr(w, http.StatusBadGateway, "Botga yuborib bo'lmadi. Avval botga /start yozing, keyin qayta urining")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// ===================== Reyting =====================

// GET /api/rating?period=month|all&groupId=<id>|all
// groupId: o'zim a'zo yoki admin bo'lgan guruh; "all" — admin bo'lgan barcha guruhlarim birga.
// Guruhlar jangi (groupStats) faqat adminlarga: o'z guruhlari o'rtasida.
func (s *Server) handleRating(w http.ResponseWriter, r *http.Request) {
	period := Period(r.URL.Query().Get("period"))
	if period != PeriodAll {
		period = PeriodMonth
	}
	me := identityFrom(r)
	admin, member := s.myGroups(me)
	adminIDs, memberIDs := idSet(admin), idSet(member)

	gid := r.URL.Query().Get("groupId")
	if gid == "" { // standart: o'quvchi bo'lgan birinchi guruh, bo'lmasa admin bo'lgani
		switch {
		case len(member) > 0:
			gid = member[0].ID
		case len(admin) > 0:
			gid = "all"
		}
	}
	scope := map[string]bool{}
	courseID := r.URL.Query().Get("courseId")
	if courseID != "" { // kurs reytingi: guruhi va kanali birga
		c, _, ok := s.courseByID(courseID)
		if !ok {
			writeErr(w, http.StatusNotFound, "Kurs topilmadi")
			return
		}
		allowed := adminIDs[c.GroupID]
		for _, id := range c.chats() { // o'quvchi: e'lon qilingan kursining guruhi yoki kanalida
			allowed = allowed || c.Published && memberIDs[id]
		}
		if !allowed {
			writeErr(w, http.StatusForbidden, "Bu kurs natijalarini ko'ra olmaysiz")
			return
		}
		gid = c.GroupID
		for _, id := range c.chats() {
			scope[id] = true
		}
	}
	switch {
	case courseID != "":
	case gid == "all" && len(admin) > 0:
		scope = adminIDs
	case adminIDs[gid] || memberIDs[gid]:
		scope[gid] = true
	case gid != "":
		writeErr(w, http.StatusForbidden, "Bu guruh reytingini ko'ra olmaysiz")
		return
	}

	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	now := time.Now()
	stats := []GroupStat{}
	if len(admin) > 0 && (gid == "all" || adminIDs[gid]) {
		stats = s.store.ComputeGroupStats(admin, period, now)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"groupId":    gid,
		"rows":       s.store.ComputeRating(scope, period, now),
		"groupStats": stats,
	})
}

// GET /api/students/{id} — o'quvchi o'zini, admin esa o'z guruhi o'quvchisini ko'radi
func (s *Server) handleStudentDetail(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	me := identityFrom(r)
	isAdmin := false
	mine := map[string]bool{} // o'qituvchi faqat o'zi admin bo'lgan guruhlardagi natijalarni ko'radi
	if me.StudentID != id {
		s.store.mu.RLock()
		stGroups := s.store.GetStudentGroups(id)
		s.store.mu.RUnlock()
		if s.roleIn(me, stGroups) != MemberAdmin {
			writeErr(w, http.StatusForbidden, "Faqat o'z natijalaringizni ko'ra olasiz")
			return
		}
		isAdmin = true
		admin, _ := s.myGroups(me)
		mine = idSet(admin)
		for _, g := range s.groupsByID(stGroups) {
			mine[g.ID] = mine[g.ID] || s.members.Status(g, me) == MemberAdmin
		}
	}
	shown := func(ids []string) bool {
		for _, g := range ids {
			if mine[g] {
				return true
			}
		}
		return !isAdmin
	}

	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	var student *Student
	for _, st := range s.store.Data.Students {
		if st.ID == id {
			c := st
			student = &c
			break
		}
	}
	if student == nil {
		writeErr(w, http.StatusNotFound, "O'quvchi topilmadi")
		return
	}

	type HistoryEntry struct {
		Test Test      `json:"test"`
		Row  ResultRow `json:"row"`
		Rank int       `json:"rank"`
		Of   int       `json:"of"`
	}
	history := []HistoryEntry{}
	for _, test := range s.store.Data.Tests {
		if test.Status != StatusActive && test.Status != StatusFinished || !shown(test.GroupIDs) {
			continue
		}
		rows := s.store.Data.Results[test.ID]
		for i, row := range rows {
			if row.Student.ID == id {
				// Test yopilmaguncha o'quvchiga qaysi savol to'g'ri ekanini ko'rsatmaymiz
				if !isAdmin && test.Status != StatusFinished {
					row.Answers = nil
				}
				history = append(history, HistoryEntry{Test: test, Row: row, Rank: i + 1, Of: len(rows)})
				break
			}
		}
	}
	groups := []string{}
	for _, g := range s.store.GetStudentGroups(id) {
		if shown([]string{g}) {
			groups = append(groups, g)
		}
	}
	if isAdmin && len(groups) > 0 && !containsStr(groups, student.GroupID) {
		student.GroupID = groups[0]
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"student": student,
		"groups":  groups,
		"history": history,
	})
}

// ===================== AI skaner (adminlar) =====================

// Limit — o'qituvchi obunasidan (oyiga Plan.Scans). Obunasi yo'q yangi o'qituvchiga bepul haftani boshlaydi.
func (s *Server) handleAiScan(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	isSample := r.URL.Query().Get("sample") == "true"
	if isSample {
		writeJSON(w, http.StatusOK, map[string]any{"questions": BuildQuadratic(12, 77), "aiUsed": 0})
		return
	}
	// 1. Obuna va limitni tekshiramiz (tarmoq so'rovi paytida lock ushlamaymiz)
	admin := s.adminGroupsOf(me)
	checkQuota := func() (int, string) {
		s.store.mu.Lock()
		defer s.store.mu.Unlock()
		now := time.Now().UnixMilli()
		sub := s.store.scanSubLocked(me.StudentID, now)
		if !sub.Active(now) {
			if s.store.trialForScanLocked(me.StudentID, admin, now) {
				return 0, "" // bepul hafta skaner muvaffaqiyatli bo'lgach boshlanadi
			}
			return http.StatusForbidden, "AI skaner uchun faol obuna kerak"
		}
		p, _ := GetPlan(sub.Plan)
		if sub.AiUsage[sub.usageKey(now)] >= p.Scans {
			return http.StatusForbidden, "AI skaner limiti tugagan. Tarifni oshiring."
		}
		return 0, ""
	}
	if code, msg := checkQuota(); code != 0 {
		writeErr(w, code, msg)
		return
	}
	// 2. Fayllar
	r.Body = http.MaxBytesReader(w, r.Body, aiScanMaxBytes+(1<<20))
	if err := r.ParseMultipartForm(8 << 20); err != nil {
		writeErr(w, http.StatusBadRequest, "Fayllar juda katta (jami 18 MB gacha) yoki noto'g'ri yuborildi")
		return
	}
	var files []scanFile
	for _, fh := range r.MultipartForm.File["files"] {
		if len(files) >= aiScanMaxFiles {
			break
		}
		f, err := fh.Open()
		if err != nil {
			continue
		}
		data, _ := io.ReadAll(f)
		f.Close()
		mime := strings.ToLower(http.DetectContentType(data))
		name := strings.ToLower(fh.Filename)
		switch {
		case strings.HasPrefix(mime, "image/jpeg"), strings.HasPrefix(mime, "image/png"), strings.HasPrefix(mime, "image/webp"), strings.HasPrefix(mime, "image/gif"):
			mime = strings.SplitN(mime, ";", 2)[0]
		case strings.HasPrefix(mime, "application/pdf"):
			mime = "application/pdf"
		case strings.HasSuffix(name, ".docx"):
			mime = "docx"
		default:
			writeErr(w, http.StatusBadRequest, fh.Filename+": faqat rasm (JPG/PNG), PDF yoki DOCX qabul qilinadi")
			return
		}
		files = append(files, scanFile{name: fh.Filename, mime: mime, data: data})
	}
	if len(files) == 0 {
		writeErr(w, http.StatusBadRequest, "Fayl tanlanmagan")
		return
	}
	// 3. AI
	qs, unknown, err := scanQuestions(r.Context(), files)
	if err != nil {
		code := http.StatusBadGateway
		if strings.Contains(err.Error(), "sozlanmagan") {
			code = http.StatusNotImplemented
		}
		log.Printf("[ai-scan] %v", err)
		writeErr(w, code, err.Error())
		return
	}
	// 4. Muvaffaqiyatli bo'lsa — limitdan bittasini ayiramiz
	s.store.mu.Lock()
	now := time.Now().UnixMilli()
	sub := s.store.scanSubLocked(me.StudentID, now)
	if sub == nil && s.store.trialForScanLocked(me.StudentID, admin, now) {
		sub = s.store.startTrialLocked(me, "", now)
	}
	used := 0
	if sub != nil { // skaner davomida obuna tugab qolgan bo'lishi mumkin
		if sub.AiUsage == nil {
			sub.AiUsage = map[string]int{}
		}
		key := sub.usageKey(now)
		sub.AiUsage[key]++
		used = sub.AiUsage[key]
		s.store.touch("subscription", sub.Key())
	}
	s.store.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"questions": qs, "aiUsed": used, "keyUnknown": unknown})
}

// ===================== Demo =====================

func (s *Server) handleDemoLogs(w http.ResponseWriter, r *http.Request) {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	logs := s.store.Data.TgLogs
	if logs == nil {
		logs = []TgLogMessage{}
	}
	writeJSON(w, http.StatusOK, logs)
}

func (s *Server) handleDemoReset(w http.ResponseWriter, r *http.Request) {
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	s.store.seedInitialData()
	s.store.ensureMaps()
	s.store.Data.Gamers, s.store.Data.GameBackfilled = map[string]*Gamer{}, false
	s.store.backfillGameLocked()
	s.store.demoGameLocked()
	s.store.Data.Crm, s.store.Data.Att = map[string]*CenterCRM{}, map[string]*AttSheet{}
	s.store.demoCRMLocked()
	s.store.Data.Calib = map[string]*ExamCalib{}
	s.store.demoExamsLocked()
	s.store.Data.Refs = map[string]*RefAccount{}
	s.store.Data.Challenges = map[string]*Challenge{}
	s.store.Data.Profiles = map[string]*TeacherProfile{}
	s.store.demoGrowthLocked()
	s.store.demoRegionsLocked()
	_ = s.store.save()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
