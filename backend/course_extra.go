package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"
)

// Kurslar (davomi): kanal/guruh ulash, testlarni bir yo'la qo'shish (shu guruh, adminning boshqa
// guruhlari, tayyor testlar bazasi), namunaviy kurs va e'lon qilinmagan kurslarni e'lon qilish.

func (s *Server) setGroupKind(chatID int64, kind string) Group {
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	for i := range s.store.Data.Groups {
		g := &s.store.Data.Groups[i]
		if g.TgChatID == chatID {
			if g.Kind != kind {
				g.Kind = kind
				_ = s.store.save()
			}
			return *g
		}
	}
	return Group{}
}

// courseRole: asosiy guruhdagi rol; u yerda bo'lmasa — ulangan kanal/guruh a'zosi o'quvchi hisoblanadi
func (s *Server) courseRole(c *Course, g Group, me Identity) MemberStatus {
	if role := s.members.Status(g, me); role != MemberNone {
		return role
	}
	for _, lg := range s.groupsByID(c.Linked) {
		if s.members.Status(lg, me) != MemberNone {
			return MemberMember
		}
	}
	return MemberNone
}

// testRole: test guruhlaridagi rol; a'zo bo'lmasa — test e'lon qilingan kursda bo'lib, o'quvchi
// kursga ulangan kanal/guruh a'zosi bo'lsa ham o'quvchi (mashq va kartalar uchun)
func (s *Server) testRole(me Identity, t Test) MemberStatus {
	if role := s.roleIn(me, t.GroupIDs); role != MemberNone {
		return role
	}
	s.store.mu.RLock()
	linked := []string{}
	for _, c := range s.store.Data.Courses {
		if !c.Published || len(c.Linked) == 0 {
			continue
		}
		for _, st := range c.Steps {
			if st.Kind == CourseTest && st.TestID == t.ID {
				linked = append(linked, c.Linked...)
				break
			}
		}
	}
	s.store.mu.RUnlock()
	if len(linked) > 0 && s.roleIn(me, linked) != MemberNone {
		return MemberMember
	}
	return MemberNone
}

// checkLinked: ulanadigan chatlar mavjud, xodimlar guruhi emas va so'rovchi ularda admin
func (s *Server) checkLinked(c *Course, ids []string, me Identity) string {
	extra := 0
	for _, id := range ids {
		if id != c.GroupID {
			extra++
		}
	}
	if extra > 1 {
		return "Kursga bitta guruh va bitta kanal ulanadi"
	}
	for _, id := range ids {
		if id == c.GroupID {
			continue
		}
		gs := s.groupsByID([]string{id})
		if len(gs) == 0 || gs[0].Inactive {
			return "Kanal yoki guruh topilmadi"
		}
		if gs[0].Staff {
			return "Xodimlar guruhini ulab bo'lmaydi"
		}
		if s.members.Status(gs[0], me) != MemberAdmin {
			return fmt.Sprintf("«%s»da admin emassiz", gs[0].Name)
		}
	}
	return ""
}

// newCourseTestLocked: kurs guruhida yangi kutubxona testi (qoralama) yaratadi
func (s *Server) newCourseTestLocked(gid, title string, mode TestMode, bank []Question, me Identity, charge bool) (Test, int, string) {
	g, ok := s.store.groupLocked(gid)
	if !ok {
		return Test{}, http.StatusNotFound, "Guruh topilmadi"
	}
	cp := cloneBank(bank)
	t := Test{Title: title, Subject: g.Subject, GroupIDs: []string{gid}, DurationMin: 30, Status: StatusDraft,
		Mode: mode, Library: true}
	if msg := validateNewTest(&t, cp, nil, time.Now().UnixMilli()); msg != "" {
		return Test{}, http.StatusBadRequest, fmt.Sprintf("«%s»: %s", title, msg)
	}
	if charge {
		if msg := s.store.chargeTestLocked(me, t.GroupIDs, time.Now().UnixMilli(), true); msg != "" {
			return Test{}, http.StatusPaymentRequired, msg
		}
	}
	t.Charged = true
	t.ID = s.store.nextTestIDLocked()
	t.Total = len(s.store.GetGroupMembers(gid))
	s.store.Data.Tests = append([]Test{t}, s.store.Data.Tests...)
	s.store.Data.Banks[t.ID] = cp
	s.store.touch("test", t.ID)
	s.store.touch("bank", t.ID) // to'liq solishtirishga o'tadi
	return t, 0, ""
}

func cloneBank(b []Question) []Question {
	raw, _ := json.Marshal(b)
	var out []Question
	_ = json.Unmarshal(raw, &out)
	return out
}

// POST /api/courses/{id}/steps/add {items:[{testId}|{catalogId}], passPct?, maxTries}
// Bir yo'la bir nechta topshiriq: shu guruh testi — o'zi qo'shiladi; adminning boshqa guruhidagi
// test yoki tayyor testlar bazasidan — shu guruhga nusxa olinadi.
func (s *Server) handleCourseAddSteps(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	me := identityFrom(r)
	var req struct {
		Items []struct {
			TestID    string `json:"testId"`
			CatalogID string `json:"catalogId"`
		} `json:"items"`
		PassPct   *int   `json:"passPct"`
		MaxTries  int    `json:"maxTries"`
		SectionID string `json:"sectionId"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&req); err != nil || len(req.Items) == 0 || len(req.Items) > 30 {
		writeErr(w, http.StatusBadRequest, "1–30 ta topshiriq tanlang")
		return
	}
	if (req.PassPct != nil && (*req.PassPct < 0 || *req.PassPct > 100)) || req.MaxTries < 0 || req.MaxTries > 50 {
		writeErr(w, http.StatusBadRequest, "O'tish foizi 0–100, urinishlar 0–50")
		return
	}
	// Ruxsatlar (Telegram so'rovlari) — lock'dan oldin
	var catalog []CatalogItem
	for _, it := range req.Items {
		switch {
		case it.TestID != "":
			t, found := s.snapshotTest(it.TestID)
			if !found {
				writeErr(w, http.StatusNotFound, "Test topilmadi")
				return
			}
			if !containsStr(t.GroupIDs, c.GroupID) && s.roleIn(me, t.GroupIDs) != MemberAdmin {
				writeErr(w, http.StatusForbidden, fmt.Sprintf("«%s» sizning guruhingiz testi emas", t.Title))
				return
			}
		case it.CatalogID != "":
			if catalog == nil {
				items, err := loadCatalog()
				if err != nil || !s.catalogAllowed(me) {
					writeErr(w, http.StatusForbidden, "Tayyor testlar bazasi ochilmadi")
					return
				}
				catalog = items
			}
		default:
			writeErr(w, http.StatusBadRequest, "Noto'g'ri topshiriq")
			return
		}
	}

	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	live := s.store.Data.Courses[c.ID]
	if live == nil {
		writeErr(w, http.StatusNotFound, "Kurs topilmadi")
		return
	}
	if len(live.Steps)+len(req.Items) > courseMaxSteps {
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("Kursda ko'pi bilan %d ta topshiriq", courseMaxSteps))
		return
	}
	steps := append([]CourseStep(nil), live.Steps...)
	section := req.SectionID
	if section == "" {
		section = live.lastSection()
	}
	used := map[string]bool{}
	for _, st := range steps {
		used[st.TestID] = true
	}
	added := 0
	for _, it := range req.Items {
		var t Test
		switch {
		case it.TestID != "":
			src := s.store.testByIDLocked(it.TestID)
			if src == nil {
				continue
			}
			if containsStr(src.GroupIDs, c.GroupID) {
				if used[src.ID] {
					continue
				}
				t = *src
			} else { // boshqa guruhdan — nusxa
				if src.Format != "" || src.Mode == ModeSheet {
					writeErr(w, http.StatusBadRequest, fmt.Sprintf("«%s»: imtihon yoki varaq testi kursga qo'shilmaydi", src.Title))
					return
				}
				nt, code, msg := s.newCourseTestLocked(c.GroupID, src.Title, src.Mode, s.store.GetBank(src.ID, src.Questions), me, true)
				if msg != "" {
					writeErr(w, code, msg)
					return
				}
				t = nt
			}
		case it.CatalogID != "":
			var item *CatalogItem
			for i := range catalog {
				if catalog[i].ID == it.CatalogID {
					item = &catalog[i]
				}
			}
			if item == nil || item.Format != "" {
				writeErr(w, http.StatusBadRequest, "Imtihon formatidagi tayyor test kursga qo'shilmaydi")
				return
			}
			nt, code, msg := s.newCourseTestLocked(c.GroupID, item.Title, ModeQuestions, item.Questions, me, true)
			if msg != "" {
				writeErr(w, code, msg)
				return
			}
			t = nt
		}
		used[t.ID] = true
		pass := 70
		if t.Mode == ModeCards {
			pass = 80
		}
		if req.PassPct != nil {
			pass = *req.PassPct
		}
		tries := req.MaxTries
		if t.Mode == ModeCards {
			tries = 0
		}
		steps = append(steps, CourseStep{Kind: CourseTest, TestID: t.ID, Title: t.Title, PassPct: pass, MaxTries: tries, SectionID: section})
		added++
	}
	draft := live.clone()
	if code, msg := s.applyCourseReqLocked(draft, courseReq{Steps: &steps}, me); msg != "" {
		writeErr(w, code, msg)
		return
	}
	draft.UpdatedAt = time.Now().UnixMilli()
	s.store.Data.Courses[c.ID] = draft
	s.store.touch("course", c.ID)
	writeJSON(w, http.StatusOK, map[string]any{"added": added, "course": s.store.courseTeacherSummaryLocked(draft)})
}

// GET /api/courses/{id}/sources — kursga qo'shish uchun: adminning boshqa guruhlaridagi testlar
func (s *Server) handleCourseSources(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	admin, _ := s.myGroups(identityFrom(r))
	ids := map[string]bool{}
	for _, g := range admin {
		if g.ID != c.GroupID && !g.Staff {
			ids[g.ID] = true
		}
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	out := []Test{}
	for _, t := range s.store.Data.Tests {
		if containsStr(t.GroupIDs, c.GroupID) || t.LiveAuto || t.Format != "" || t.Mode == ModeSheet || t.Questions == 0 {
			continue
		}
		for _, gid := range t.GroupIDs {
			if ids[gid] {
				out = append(out, t)
				break
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"tests": out})
}

// POST /api/groups/{id}/courses/sample — namunaviy kurs (admin): platforma imkoniyatlari ko'rgazmasi
func (s *Server) handleSampleCourse(w http.ResponseWriter, r *http.Request) {
	gs := s.groupsByID([]string{r.PathValue("id")})
	if len(gs) == 0 {
		writeErr(w, http.StatusNotFound, "Guruh topilmadi")
		return
	}
	me := identityFrom(r)
	if s.members.Status(gs[0], me) != MemberAdmin {
		writeErr(w, http.StatusForbidden, "Kursni faqat guruh adminlari tuzadi")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	now := time.Now().UnixMilli()
	if !s.store.canCourseLocked(me.StudentID, gs[0].ID, now) {
		writeErr(w, http.StatusPaymentRequired, s.store.noCourseMsg(me.StudentID, now))
		return
	}
	if !s.store.canTrialLocked(me.StudentID, gs[0].ID, now) {
		s.store.bindCourseLocked(me.StudentID, gs[0].ID, now)
	}
	c, code, msg := s.sampleCourseLocked(gs[0].ID, me.StudentID)
	if msg != "" {
		writeErr(w, code, msg)
		return
	}
	writeJSON(w, http.StatusCreated, s.store.courseTeacherSummaryLocked(c))
}

// sampleCourseLocked: "Kasrlar va foizlar" namunaviy kursi — barcha bosqich va savol turlari bilan.
// Testlar obuna limitini yemaydi. Kurs qoralama bo'lib yaratiladi (admin ko'rib, e'lon qiladi).
func (s *Server) sampleCourseLocked(gid, by string) (*Course, int, string) {
	g, ok := s.store.groupLocked(gid)
	if !ok {
		return nil, http.StatusNotFound, "Guruh topilmadi"
	}
	if g.Staff {
		return nil, http.StatusBadRequest, "Xodimlar guruhida kurs bo'lmaydi"
	}
	if g.Subject == "" {
		return nil, http.StatusBadRequest, "Avval guruh fanini tanlang"
	}
	if msg := s.store.chatsBusyLocked([]string{gid}, ""); msg != "" {
		return nil, http.StatusConflict, msg
	}
	me := Identity{StudentID: by}
	ru := false
	if st, ok := s.store.studentByID(by); ok {
		ru = s.store.langs.Get(st.TgID) == LangRu
	}
	mk := func(title string, mode TestMode, bank []Question) (Test, int, string) {
		if ru {
			title, bank = trRu(title), ruCopy(bank)
		}
		return s.newCourseTestLocked(gid, title, mode, bank, me, false)
	}
	cards, c1, m1 := mk("Kasrlar lug'ati (flesh-kartalar)", ModeCards, sampleCards())
	basics, c2, m2 := mk("Kasrlar: asosiy amallar", ModeQuestions, sampleBasics())
	percent, c3, m3 := mk("Foizlar: moslashtirish, bo'sh joy, masala", ModeQuestions, samplePercent())
	final, c4, m4 := mk("Yakuniy nazorat", ModeQuestions, sampleFinal())
	for _, e := range []struct {
		code int
		msg  string
	}{{c1, m1}, {c2, m2}, {c3, m3}, {c4, m4}} {
		if e.msg != "" {
			return nil, e.code, e.msg
		}
	}
	now := time.Now().UnixMilli()
	c := &Course{
		ID: newCourseID("k"), GroupID: gid, Sequential: true, CreatedBy: by, CreatedAt: now, UpdatedAt: now,
		Title: "Kasrlar va foizlar — namunaviy kurs",
		Desc:  "TestAI kursi qanday ishlashini ko'rsatadigan namuna: darslar, flesh-kartalar, har xil turdagi savollar. Har bosqichni belgilangan foiz bilan o'tsangiz, keyingisi ochiladi. Kursni o'zingizga moslab o'zgartiring.",
		Steps: []CourseStep{
			{ID: newCourseID("s"), Kind: CourseLesson, Title: "Kursga xush kelibsiz: qanday ishlaydi",
				Body: "**Bu kurs bosqichma-bosqich ochiladi.**\n\n" +
					"- Dars — o'qib chiqib, «O'qidim»ni bosing\n" +
					"- Topshiriq — belgilangan foizga yetsangiz, keyingi bosqich ochiladi\n" +
					"- Yulduzlar: o'tdingiz — ⭐, 90% va undan yuqori — ⭐⭐, 100% — ⭐⭐⭐\n" +
					"- Ba'zi topshiriqlarda urinishlar soni cheklangan — shoshilmang!\n\n" +
					"Har bosqich XP beradi, kursni tugatganlar guruhda e'lon qilinadi. Guruhda /test_ishlaylik yozsangiz — peshqadamlar chiqadi."},
			{ID: newCourseID("s"), Kind: CourseLesson, Title: "1-dars. Kasr nima?",
				Body: "Kasr — butunning bir qismi. $\\frac{3}{4}$ da **4** — maxraj (butun nechta teng bo'lakka bo'lingan), **3** — surat (nechta bo'lak olingan).\n\n" +
					"**Qisqartirish:** surat va maxrajni bir xil songa bo'lamiz: $\\frac{6}{8} = \\frac{3}{4}$.\n\n" +
					"**Qo'shish:** maxrajlar bir xil bo'lsa, suratlar qo'shiladi: $\\frac{1}{5} + \\frac{2}{5} = \\frac{3}{5}$. Har xil bo'lsa — avval umumiy maxrajga keltiramiz: $\\frac{1}{2} + \\frac{1}{3} = \\frac{3}{6} + \\frac{2}{6} = \\frac{5}{6}$.\n\n" +
					"**Ko'paytirish:** surat suratga, maxraj maxrajga: $\\frac{2}{3} \\cdot \\frac{3}{5} = \\frac{6}{15} = \\frac{2}{5}$.",
				Link: "https://www.youtube.com/results?search_query=kasrlar+mavzusi+matematika"},
			{ID: newCourseID("s"), Kind: CourseTest, Title: cards.Title, TestID: cards.ID, PassPct: 80},
			{ID: newCourseID("s"), Kind: CourseTest, Title: basics.Title, TestID: basics.ID, PassPct: 70, MaxTries: 3},
			{ID: newCourseID("s"), Kind: CourseLesson, Title: "2-dars. Foizlar",
				Body: "Foiz — sonning yuzdan bir qismi: $1\\% = \\frac{1}{100}$.\n\n" +
					"- Sonning $p\\%$ ini topish: $a \\cdot \\frac{p}{100}$. Masalan, 200 ning 15% i $= 30$\n" +
					"- Narx 20% oshsa: yangi narx $= a \\cdot 1{,}2$\n" +
					"- Narx 20% arzonlasa: yangi narx $= a \\cdot 0{,}8$\n\n" +
					"**Eslab qoling:** $50\\% = \\frac{1}{2}$, $25\\% = \\frac{1}{4}$, $20\\% = \\frac{1}{5}$, $10\\% = \\frac{1}{10}$."},
			{ID: newCourseID("s"), Kind: CourseTest, Title: percent.Title, TestID: percent.ID, PassPct: 80},
			{ID: newCourseID("s"), Kind: CourseTest, Title: final.Title, TestID: final.ID, PassPct: 90, MaxTries: 2},
		},
	}
	if ru {
		c.Title, c.Desc, c.Steps = trRu(c.Title), trRu(c.Desc), ruCopy(c.Steps)
	}
	s.store.Data.Courses[c.ID] = c
	s.store.touch("course", c.ID)
	return c, 0, ""
}

func sampleCards() []Question {
	pairs := [][2]string{
		{"Surat", "Kasr chizig'i ustidagi son — nechta bo'lak olingani"},
		{"Maxraj", "Kasr chizig'i ostidagi son — butun nechta teng bo'lakka bo'lingani"},
		{"To'g'ri kasr", "Surati maxrajidan kichik kasr: 3/7"},
		{"Noto'g'ri kasr", "Surati maxrajidan katta yoki teng kasr: 9/4"},
		{"Aralash son", "Butun va kasr qismdan iborat son: 2 1/4"},
		{"Qisqartirish", "Surat va maxrajni bir xil songa bo'lish: 6/8 = 3/4"},
		{"Umumiy maxraj", "Ikki kasr maxrajlarining umumiy karralisi: 1/2 va 1/3 uchun 6"},
		{"Foiz", "Sonning yuzdan bir qismi: 1% = 1/100"},
	}
	out := make([]Question, len(pairs))
	for i, p := range pairs {
		out[i] = Question{ID: fmt.Sprintf("c%d", i+1), Type: QCard, Text: p[0], Back: p[1]}
	}
	return out
}

func sampleBasics() []Question {
	return []Question{
		{ID: "b1", Type: QSingle, Text: "$\\frac{6}{8}$ kasrni qisqartiring.", Options: []string{"$\\frac{3}{4}$", "$\\frac{2}{3}$", "$\\frac{6}{4}$", "$\\frac{1}{2}$"}, Correct: 0, Explain: "Surat va maxrajni 2 ga bo'lamiz."},
		{ID: "b2", Type: QSingle, Text: "$\\frac{1}{2} + \\frac{1}{3}$ = ?", Options: []string{"$\\frac{2}{5}$", "$\\frac{5}{6}$", "$\\frac{1}{6}$", "$\\frac{2}{6}$"}, Correct: 1, Explain: "Umumiy maxraj 6: 3/6 + 2/6 = 5/6."},
		{ID: "b3", Type: QMulti, Text: "Qaysi kasrlar $\\frac{1}{2}$ ga **teng**? (bir nechta javob)", Options: []string{"$\\frac{2}{4}$", "$\\frac{3}{5}$", "$\\frac{5}{10}$", "$\\frac{4}{8}$", "$\\frac{2}{3}$"}, Corrects: []int{0, 2, 3}, Explain: "2/4, 5/10 va 4/8 qisqartirilsa 1/2 bo'ladi."},
		{ID: "b4", Type: QText, Text: "$\\frac{2}{3} \\cdot \\frac{3}{5}$ ni hisoblang.", Accept: []string{"2/5", "0.4", "0,4"}, Hint: "Kasr ko'rinishida yozing, masalan: 3/7", Explain: "6/15 = 2/5."},
		{ID: "b5", Type: QSingle, Text: "Qaysi biri noto'g'ri kasr?", Options: []string{"$\\frac{3}{7}$", "$\\frac{1}{9}$", "$\\frac{9}{4}$", "$\\frac{4}{5}$"}, Correct: 2, Explain: "Surati maxrajidan katta."},
		{ID: "b6", Type: QText, Text: "$2\\frac{1}{4}$ aralash sonni noto'g'ri kasrga aylantiring.", Accept: []string{"9/4"}, Hint: "Kasr ko'rinishida yozing, masalan: 7/3", Explain: "2·4 + 1 = 9, ya'ni 9/4."},
	}
}

func samplePercent() []Question {
	return []Question{
		{ID: "p1", Type: QMatch, Text: "Foizni unga teng kasr bilan moslashtiring.", Pairs: []Pair{
			{Left: "50%", Right: "1/2"}, {Left: "25%", Right: "1/4"}, {Left: "20%", Right: "1/5"}, {Left: "10%", Right: "1/10"},
		}},
		{ID: "p2", Type: QCloze, Text: "200 ning 15% i .... ga teng. Narx 20% arzonlasa, yangi narx eski narxning ....% ini tashkil qiladi, ya'ni eski narx .... ga ko'paytiriladi.",
			Gaps: []Gap{{Accept: []string{"30"}}, {Options: []string{"80", "120", "20"}, Correct: 0}, {Options: []string{"0,8", "1,2", "0,2"}, Correct: 0}},
			Hint: "Birinchi bo'sh joyga son yozing"},
		{ID: "p3", Type: QPassage, Text: "Matnni o'qing va savollarga javob bering.",
			Passage: "Do'konda kurtka 400 000 so'm turardi. Bayram oldidan narx 25% ga tushirildi. Bir haftadan keyin yangi narx yana 10% ga oshirildi.",
			Items: []SubQuestion{
				{Text: "Chegirmadan keyin kurtka necha so'm bo'ldi?", Options: []string{"300 000", "375 000", "100 000", "320 000"}, Correct: 0},
				{Text: "Oxirgi narx necha so'm?", Options: []string{"340 000", "330 000", "400 000", "310 000"}, Correct: 1},
				{Text: "Oxirgi narx boshlang'ich narxdan qanday?", Options: []string{"Teng", "Qimmatroq", "Arzonroq"}, Correct: 2},
			}},
		{ID: "p4", Type: QText, Text: "Sinfda 30 o'quvchi bor, ulardan 12 tasi qiz bola. Qizlar necha foizni tashkil qiladi?", Accept: []string{"40", "40%"}, Hint: "Faqat sonni yozing", Explain: "12/30 = 0,4 = 40%."},
	}
}

func sampleFinal() []Question {
	return []Question{
		{ID: "f1", Type: QSingle, Text: "$\\frac{3}{4} - \\frac{1}{4}$ = ?", Options: []string{"$\\frac{1}{2}$", "$\\frac{2}{8}$", "$1$", "$\\frac{1}{4}$"}, Correct: 0},
		{ID: "f2", Type: QSingle, Text: "80 ning 25% i nechaga teng?", Options: []string{"20", "25", "40", "32"}, Correct: 0},
		{ID: "f3", Type: QMulti, Text: "Qaysilari $1$ dan **katta**?", Options: []string{"$\\frac{7}{6}$", "$\\frac{5}{8}$", "$1\\frac{1}{3}$", "$\\frac{9}{10}$"}, Corrects: []int{0, 2}},
		{ID: "f4", Type: QMatch, Text: "Amalni natijasi bilan moslashtiring.", Pairs: []Pair{
			{Left: "1/2 + 1/4", Right: "3/4"}, {Left: "1/2 · 1/4", Right: "1/8"}, {Left: "1/2 − 1/4", Right: "1/4"}, {Left: "1/2 : 1/4", Right: "2"},
		}},
		{ID: "f5", Type: QText, Text: "Telefon 2 000 000 so'm edi, 15% chegirma qilindi. Yangi narx necha so'm?", Accept: []string{"1700000", "1 700 000"}, Hint: "Faqat sonni yozing, masalan: 1500000", Explain: "2 000 000 · 0,85 = 1 700 000."},
	}
}

// announcePendingCourses: e'lon qilingan, lekin guruhga hali xabar bormagan kurslar (masalan,
// server buyrug'i bilan yaratilgan) — ishga tushganda bir marta e'lon qilinadi
func (s *Server) announcePendingCourses() {
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	for _, c := range s.store.Data.Courses {
		if c.Published && !c.Announced && len(c.Steps) > 0 {
			c.Announced = true
			s.bot.NotifyCourse(*c, s.store.courseFirstPassLocked(c))
			s.store.touch("course", c.ID)
		}
	}
}

// runSampleCourse: `testmarkaz sample-course [guruhID]` — server to'xtatilganda bazaga namunaviy kurs
// yozadi va e'lon qilingan deb belgilaydi (keyingi ishga tushishda guruhga e'lon boradi)
func runSampleCourse(dbPath string, args []string) error {
	store, err := NewStore(dbPath, false, "")
	if err != nil {
		return err
	}
	defer store.Close()
	store.mu.Lock()
	defer store.mu.Unlock()
	gid := ""
	if len(args) > 0 {
		gid = strings.TrimSpace(args[0])
	} else {
		active := []string{}
		for _, g := range store.Data.Groups {
			if !g.Inactive && !g.Staff {
				active = append(active, g.ID)
			}
		}
		if len(active) != 1 {
			return fmt.Errorf("guruh ID'sini ko'rsating: testmarkaz sample-course <guruhID> (guruhlar: %s)", strings.Join(active, ", "))
		}
		gid = active[0]
	}
	by := ""
	for sid, gs := range store.Data.Memberships {
		if gs[gid] == MemberAdmin {
			by = sid
			break
		}
	}
	srv := &Server{store: store}
	c, _, msg := srv.sampleCourseLocked(gid, by)
	if msg != "" {
		return fmt.Errorf("%s", msg)
	}
	c.Published = true
	if err := store.save(); err != nil {
		return err
	}
	log.Printf("✅ Namunaviy kurs: %s «%s», %d bosqich — guruh %s", c.ID, c.Title, len(c.Steps), gid)
	return nil
}

// GET /api/teacher/courses — o'qituvchining barcha guruh/kanallaridagi kurslar ("Kurslar" bo'limi)
func (s *Server) handleTeacherCourses(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	groups := s.adminGroupsOf(me)
	type groupCourses struct {
		Group   Group           `json:"group"`
		Courses []CourseSummary `json:"courses"`
	}
	out := []groupCourses{}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	for _, g := range groups {
		if g.Staff {
			continue
		}
		gc := groupCourses{Group: g, Courses: []CourseSummary{}}
		for _, c := range s.store.sortedCoursesLocked(g.ID) {
			if c.GroupID == g.ID {
				gc.Courses = append(gc.Courses, s.store.courseTeacherSummaryLocked(c))
			}
		}
		out = append(out, gc)
	}
	writeJSON(w, http.StatusOK, map[string]any{"groups": out})
}
