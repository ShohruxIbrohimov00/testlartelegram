package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
)

// 5-etap, 3-qadam: dars jadvali.
//
// Dars — markazdagi sinf guruhining haftalik takrorlanadigan mashg'uloti: hafta kunlari,
// boshlanish vaqti (Uzbekiston vaqti), davomiyligi, xona. O'qituvchisi — guruhni ulagan xodim.
// Jadvalni hamma xodim ko'radi; ega/admin barcha darslarni, o'qituvchi faqat o'z guruhlarinikini
// o'zgartiradi. Bir vaqtda bitta guruh, bitta o'qituvchi yoki bitta xonada ikki dars bo'lmaydi.
//
// Eslatma: darsdan RemindMin daqiqa oldin (standart 60) sinf guruhiga xabar, o'qituvchiga shaxsan.
// Bekor qilish — bitta sana uchun (sabab bilan); guruhga darhol xabar boradi. Qaytarish ham mumkin.
// Jadval o'zgarsa — guruhga yangi jadval yuboriladi. Eslatma holati diskka yoziladi (Reminded),
// server qayta ishga tushsa ham ikki marta yuborilmaydi.

const (
	defaultRemindMin = 60
	maxLessons       = 300
	scheduleDays     = 14 // ko'rinishda bugundan boshlab necha kun
	maxCancelAhead   = 60 // necha kun oldinga bekor qilish mumkin
)

var remindChoices = []int{0, 15, 30, 60, 120}

type Lesson struct {
	ID          string `json:"id"`
	GroupID     string `json:"groupId"`
	Days        []int  `json:"days"`  // 1 — dushanba ... 7 — yakshanba
	Start       string `json:"start"` // "HH:MM", Uzbekiston vaqti
	DurationMin int    `json:"durationMin"`
	Room        string `json:"room,omitempty"`
	Note        string `json:"note,omitempty"`
	CreatedAt   int64  `json:"createdAt"`
}

type LessonCancel struct {
	LessonID string `json:"lessonId"`
	Date     string `json:"date"` // YYYY-MM-DD
	Reason   string `json:"reason,omitempty"`
	By       string `json:"by"`
	At       int64  `json:"at"`
}

var uzDayShort = [...]string{"", "Du", "Se", "Cho", "Pa", "Ju", "Sha", "Ya"}

// isoDay: Go hafta kuni -> 1..7 (dushanba = 1)
func isoDay(t time.Time) int {
	d := int(t.Weekday())
	if d == 0 {
		return 7
	}
	return d
}

func parseHHMM(s string) (int, bool) {
	h, m, ok := strings.Cut(s, ":")
	if !ok || len(h) != 2 || len(m) != 2 {
		return 0, false
	}
	hh, err1 := strconv.Atoi(h)
	mm, err2 := strconv.Atoi(m)
	if err1 != nil || err2 != nil || hh < 0 || hh > 23 || mm < 0 || mm > 59 {
		return 0, false
	}
	return hh*60 + mm, true
}

func fmtMin(m int) string { return fmt.Sprintf("%02d:%02d", (m/60)%24, m%60) }

func (l Lesson) startMin() int { m, _ := parseHHMM(l.Start); return m }
func (l Lesson) End() string   { return fmtMin(l.startMin() + l.DurationMin) }
func (l Lesson) on(day int) bool {
	for _, d := range l.Days {
		if d == day {
			return true
		}
	}
	return false
}

// at: dars shu sanada boshlanadigan vaqt
func (l Lesson) at(date time.Time) time.Time {
	y, mo, d := date.In(uzTime).Date()
	return time.Date(y, mo, d, 0, 0, 0, 0, uzTime).Add(time.Duration(l.startMin()) * time.Minute)
}

func daysLabel(days []int) string {
	parts := []string{}
	for _, d := range days {
		parts = append(parts, uzDayShort[d])
	}
	return strings.Join(parts, ", ")
}

func dateKey(t time.Time) string { return t.In(uzTime).Format("2006-01-02") }

func (c *Center) remindMin() int {
	if c.RemindMin == nil {
		return defaultRemindMin
	}
	return *c.RemindMin
}

func (c *Center) teacherOf(groupID string) string {
	for _, g := range c.Groups {
		if g.GroupID == groupID {
			return g.TeacherID
		}
	}
	return ""
}

func (c *Center) cancelOf(lessonID, date string) *LessonCancel {
	for i := range c.Cancels {
		if c.Cancels[i].LessonID == lessonID && c.Cancels[i].Date == date {
			return &c.Cancels[i]
		}
	}
	return nil
}

func (c *Center) nextLessonID() string {
	max := 0
	for _, l := range c.Lessons {
		if n, err := strconv.Atoi(strings.TrimPrefix(l.ID, "l")); err == nil && n > max {
			max = n
		}
	}
	return fmt.Sprintf("l%d", max+1)
}

// dropGroupLessons: guruh markazdan ajratilganda uning darslari ham o'chadi
func (c *Center) dropGroupLessons(groupID string) {
	keep := c.Lessons[:0]
	gone := map[string]bool{}
	for _, l := range c.Lessons {
		if l.GroupID == groupID {
			gone[l.ID] = true
			continue
		}
		keep = append(keep, l)
	}
	c.Lessons = keep
	c.dropCancels(func(x LessonCancel) bool { return gone[x.LessonID] })
	for id := range gone {
		delete(c.Reminded, id)
	}
}

func (c *Center) dropCancels(drop func(LessonCancel) bool) {
	keep := []LessonCancel{}
	for _, x := range c.Cancels {
		if !drop(x) {
			keep = append(keep, x)
		}
	}
	c.Cancels = keep
}

// ===================== Ruxsat va tekshiruv =====================

// canEditGroup: ega/admin — hamma guruh, o'qituvchi — o'zi ulagan guruh
func canEditGroup(c *Center, role CenterRole, me Identity, groupID string) bool {
	if !c.hasGroup(groupID) {
		return false
	}
	return role.manager() || c.teacherOf(groupID) == me.StudentID
}

type lessonInput struct {
	GroupID     string `json:"groupId"`
	Days        []int  `json:"days"`
	Start       string `json:"start"`
	DurationMin int    `json:"durationMin"`
	Room        string `json:"room"`
	Note        string `json:"note"`
}

func (in *lessonInput) normalize() string {
	seen := map[int]bool{}
	days := []int{}
	for _, d := range in.Days {
		if d < 1 || d > 7 {
			return "Hafta kuni noto'g'ri"
		}
		if !seen[d] {
			seen[d] = true
			days = append(days, d)
		}
	}
	if len(days) == 0 {
		return "Kamida bitta hafta kunini tanlang"
	}
	sort.Ints(days)
	in.Days = days
	if _, ok := parseHHMM(in.Start); !ok {
		return "Boshlanish vaqti HH:MM ko'rinishida bo'lsin"
	}
	if in.DurationMin < 15 || in.DurationMin > 300 {
		return "Dars 15 daqiqadan 5 soatgacha bo'ladi"
	}
	start, _ := parseHHMM(in.Start)
	if start+in.DurationMin > 24*60 {
		return "Dars yarim tundan oshmasin"
	}
	in.Room = strings.TrimSpace(in.Room)
	in.Note = strings.TrimSpace(in.Note)
	if len([]rune(in.Room)) > 30 {
		return "Xona nomi 30 belgigacha"
	}
	if len([]rune(in.Note)) > 120 {
		return "Izoh 120 belgigacha"
	}
	return ""
}

// conflictLocked: shu vaqtda guruh, o'qituvchi yoki xona band bo'lsa — sababi (bo'sh — band emas)
func (s *Server) conflictLocked(c *Center, l Lesson, skipID string) string {
	teacher := c.teacherOf(l.GroupID)
	room := strings.ToLower(l.Room)
	a0, a1 := l.startMin(), l.startMin()+l.DurationMin
	for _, o := range c.Lessons {
		if o.ID == skipID {
			continue
		}
		b0, b1 := o.startMin(), o.startMin()+o.DurationMin
		if a0 >= b1 || b0 >= a1 {
			continue
		}
		day := 0
		for _, d := range l.Days {
			if o.on(d) {
				day = d
				break
			}
		}
		if day == 0 {
			continue
		}
		when := fmt.Sprintf("%s %s–%s", uzDayShort[day], o.Start, o.End())
		g, _ := s.store.groupLocked(o.GroupID)
		switch {
		case o.GroupID == l.GroupID:
			return fmt.Sprintf("«%s» guruhining shu vaqtda darsi bor (%s)", g.Name, when)
		case teacher != "" && c.teacherOf(o.GroupID) == teacher:
			return fmt.Sprintf("O'qituvchi shu vaqtda «%s» guruhida dars o'tadi (%s)", g.Name, when)
		case room != "" && strings.ToLower(o.Room) == room:
			return fmt.Sprintf("«%s» xonasi shu vaqtda band: «%s» (%s)", o.Room, g.Name, when)
		}
	}
	return ""
}

// ===================== Ko'rinish =====================

type LessonView struct {
	Lesson
	End       string `json:"end"`
	Group     string `json:"group"`
	Subject   string `json:"subject"`
	TeacherID string `json:"teacherId"`
	Teacher   string `json:"teacher"`
	CanEdit   bool   `json:"canEdit"`
}

type LessonOcc struct {
	LessonID  string `json:"lessonId"`
	GroupID   string `json:"groupId"`
	Group     string `json:"group"`
	Subject   string `json:"subject"`
	TeacherID string `json:"teacherId"`
	Teacher   string `json:"teacher"`
	Start     string `json:"start"`
	End       string `json:"end"`
	Room      string `json:"room,omitempty"`
	Note      string `json:"note,omitempty"`
	At        int64  `json:"at"`
	Cancelled bool   `json:"cancelled"`
	Reason    string `json:"reason,omitempty"`
	Past      bool   `json:"past"` // tugagan
	Now       bool   `json:"now"`  // hozir ketyapti
	CanEdit   bool   `json:"canEdit"`
}

type ScheduleDay struct {
	Date  string      `json:"date"`
	Day   int         `json:"day"` // 1..7
	Items []LessonOcc `json:"items"`
}

type ScheduleView struct {
	RemindMin     int             `json:"remindMin"`
	RemindChoices []int           `json:"remindChoices"`
	Lessons       []LessonView    `json:"lessons"`
	Days          []ScheduleDay   `json:"days"`
	Groups        []ScheduleGroup `json:"groups"` // dars qo'shish mumkin bo'lgan guruhlar
	CanSettings   bool            `json:"canSettings"`
}

type ScheduleGroup struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Subject string `json:"subject"`
}

func (s *Server) nameLocked(id string) string {
	if st, ok := s.store.studentLocked(id); ok && st.Name != "" {
		return st.Name
	}
	if id == "dev-teacher" {
		return "Dev O'qituvchi"
	}
	return ""
}

func (s *Server) lessonViewLocked(c *Center, l Lesson, role CenterRole, me Identity) LessonView {
	g, _ := s.store.groupLocked(l.GroupID)
	tid := c.teacherOf(l.GroupID)
	subj := c.Subjects[tid]
	if g.Subject != "" {
		subj = g.Subject
	}
	return LessonView{Lesson: l, End: l.End(), Group: g.Name, Subject: subj, TeacherID: tid,
		Teacher: s.nameLocked(tid), CanEdit: canEditGroup(c, role, me, l.GroupID)}
}

func (s *Server) scheduleViewLocked(c *Center, role CenterRole, me Identity, now time.Time) ScheduleView {
	v := ScheduleView{RemindMin: c.remindMin(), RemindChoices: remindChoices, Lessons: []LessonView{},
		Days: []ScheduleDay{}, Groups: []ScheduleGroup{}, CanSettings: role.manager()}
	views := map[string]LessonView{}
	for _, l := range c.Lessons {
		lv := s.lessonViewLocked(c, l, role, me)
		views[l.ID] = lv
		v.Lessons = append(v.Lessons, lv)
	}
	sort.Slice(v.Lessons, func(i, j int) bool {
		a, b := v.Lessons[i], v.Lessons[j]
		if a.Group != b.Group {
			return a.Group < b.Group
		}
		return a.Start < b.Start
	})
	for _, cg := range c.Groups {
		if !canEditGroup(c, role, me, cg.GroupID) {
			continue
		}
		if g, ok := s.store.groupLocked(cg.GroupID); ok {
			v.Groups = append(v.Groups, ScheduleGroup{ID: g.ID, Name: g.Name, Subject: g.Subject})
		}
	}
	today := now.In(uzTime)
	for i := 0; i < scheduleDays; i++ {
		day := today.AddDate(0, 0, i)
		sd := ScheduleDay{Date: dateKey(day), Day: isoDay(day), Items: []LessonOcc{}}
		for _, l := range c.Lessons {
			if !l.on(sd.Day) {
				continue
			}
			lv := views[l.ID]
			at := l.at(day)
			end := at.Add(time.Duration(l.DurationMin) * time.Minute)
			occ := LessonOcc{LessonID: l.ID, GroupID: l.GroupID, Group: lv.Group, Subject: lv.Subject,
				TeacherID: lv.TeacherID, Teacher: lv.Teacher, Start: l.Start, End: lv.End, Room: l.Room, Note: l.Note,
				At: at.UnixMilli(), Past: !now.Before(end), Now: !now.Before(at) && now.Before(end), CanEdit: lv.CanEdit}
			if x := c.cancelOf(l.ID, sd.Date); x != nil {
				occ.Cancelled, occ.Reason = true, x.Reason
			}
			sd.Items = append(sd.Items, occ)
		}
		sort.Slice(sd.Items, func(a, b int) bool { return sd.Items[a].Start < sd.Items[b].Start })
		v.Days = append(v.Days, sd)
	}
	return v
}

// ===================== API =====================

// GET /api/centers/{id}/schedule — barcha xodimlar
func (s *Server) handleGetSchedule(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	writeJSON(w, http.StatusOK, s.scheduleViewLocked(cur, role, identityFrom(r), time.Now()))
}

// POST /api/centers/{id}/lessons — yangi dars; PUT /api/centers/{id}/lessons/{lid} — o'zgartirish
func (s *Server) handleSaveLesson(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	me := identityFrom(r)
	var in lessonInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	if msg := in.normalize(); msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	lid := r.PathValue("lid")
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	idx := -1
	if lid != "" {
		for i, l := range cur.Lessons {
			if l.ID == lid {
				idx = i
			}
		}
		if idx < 0 {
			writeErr(w, http.StatusNotFound, "Dars topilmadi")
			return
		}
		if !canEditGroup(cur, role, me, cur.Lessons[idx].GroupID) {
			writeErr(w, http.StatusForbidden, "Bu darsni faqat ega, admin yoki guruh o'qituvchisi o'zgartiradi")
			return
		}
	} else if len(cur.Lessons) >= maxLessons {
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("Markazda ko'pi bilan %d ta dars", maxLessons))
		return
	}
	if !canEditGroup(cur, role, me, in.GroupID) {
		writeErr(w, http.StatusForbidden, "Faqat o'z guruhingizga dars qo'sha olasiz")
		return
	}
	l := Lesson{GroupID: in.GroupID, Days: in.Days, Start: in.Start, DurationMin: in.DurationMin,
		Room: in.Room, Note: in.Note, CreatedAt: time.Now().UnixMilli()}
	oldGroup := ""
	if idx >= 0 {
		old := cur.Lessons[idx]
		l.ID, l.CreatedAt, oldGroup = old.ID, old.CreatedAt, old.GroupID
	} else {
		l.ID = cur.nextLessonID()
	}
	if msg := s.conflictLocked(cur, l, l.ID); msg != "" {
		writeErr(w, http.StatusConflict, msg)
		return
	}
	if idx >= 0 {
		cur.Lessons[idx] = l
		// vaqt yoki kun o'zgardi — eski bekor qilishlar va eslatma endi mos emas
		cur.dropCancels(func(x LessonCancel) bool { return x.LessonID == l.ID })
		delete(cur.Reminded, l.ID)
	} else {
		cur.Lessons = append(cur.Lessons, l)
	}
	s.postGroupScheduleLocked(cur, l.GroupID)
	if oldGroup != "" && oldGroup != l.GroupID {
		s.postGroupScheduleLocked(cur, oldGroup)
	}
	_ = s.store.save()
	writeJSON(w, http.StatusOK, s.lessonViewLocked(cur, l, role, me))
}

// DELETE /api/centers/{id}/lessons/{lid}
func (s *Server) handleDeleteLesson(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	me := identityFrom(r)
	lid := r.PathValue("lid")
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	for i, l := range cur.Lessons {
		if l.ID != lid {
			continue
		}
		if !canEditGroup(cur, role, me, l.GroupID) {
			writeErr(w, http.StatusForbidden, "Bu darsni faqat ega, admin yoki guruh o'qituvchisi o'chiradi")
			return
		}
		cur.Lessons = append(cur.Lessons[:i], cur.Lessons[i+1:]...)
		cur.dropCancels(func(x LessonCancel) bool { return x.LessonID == lid })
		delete(cur.Reminded, lid)
		s.postGroupScheduleLocked(cur, l.GroupID)
		_ = s.store.save()
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
		return
	}
	writeErr(w, http.StatusNotFound, "Dars topilmadi")
}

// POST /api/centers/{id}/lessons/{lid}/cancel {date, reason, undo} — bitta sanadagi darsni bekor qilish yoki qaytarish
func (s *Server) handleCancelLesson(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	me := identityFrom(r)
	var req struct {
		Date   string `json:"date"`
		Reason string `json:"reason"`
		Undo   bool   `json:"undo"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	req.Reason = strings.TrimSpace(req.Reason)
	if len([]rune(req.Reason)) > 200 {
		writeErr(w, http.StatusBadRequest, "Sabab 200 belgigacha")
		return
	}
	day, err := time.ParseInLocation("2006-01-02", req.Date, uzTime)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "Sana noto'g'ri")
		return
	}
	lid := r.PathValue("lid")
	now := time.Now()
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	var l *Lesson
	for i := range cur.Lessons {
		if cur.Lessons[i].ID == lid {
			l = &cur.Lessons[i]
		}
	}
	if l == nil {
		writeErr(w, http.StatusNotFound, "Dars topilmadi")
		return
	}
	if !canEditGroup(cur, role, me, l.GroupID) {
		writeErr(w, http.StatusForbidden, "Darsni faqat ega, admin yoki guruh o'qituvchisi bekor qiladi")
		return
	}
	at := l.at(day)
	if !l.on(isoDay(day)) {
		writeErr(w, http.StatusBadRequest, "Bu kuni dars yo'q")
		return
	}
	if !now.Before(at.Add(time.Duration(l.DurationMin) * time.Minute)) {
		writeErr(w, http.StatusBadRequest, "Dars allaqachon o'tib bo'lgan")
		return
	}
	if at.Sub(now) > maxCancelAhead*24*time.Hour {
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("%d kundan uzoq oldinga bekor qilib bo'lmaydi", maxCancelAhead))
		return
	}
	// eskirgan yozuvlar tozalanadi
	yesterday := dateKey(now.In(uzTime).AddDate(0, 0, -1))
	cur.dropCancels(func(x LessonCancel) bool { return x.Date < yesterday })

	g, _ := s.store.groupLocked(l.GroupID)
	when := fmt.Sprintf("%s %s–%s", lessonDayLabel(at, now), l.Start, l.End())
	if req.Undo {
		if cur.cancelOf(l.ID, req.Date) == nil {
			writeErr(w, http.StatusConflict, "Dars bekor qilinmagan")
			return
		}
		cur.dropCancels(func(x LessonCancel) bool { return x.LessonID == l.ID && x.Date == req.Date })
		s.bot.recordAndSend([]string{l.GroupID}, "lesson_restored",
			fmt.Sprintf("✅ Dars bo'ladi!\n\n%s darsi %s — rejadagidek o'tadi.", g.Name, when), "", "")
	} else {
		if cur.cancelOf(l.ID, req.Date) != nil {
			writeErr(w, http.StatusConflict, "Dars allaqachon bekor qilingan")
			return
		}
		cur.Cancels = append(cur.Cancels, LessonCancel{LessonID: l.ID, Date: req.Date, Reason: req.Reason,
			By: me.StudentID, At: now.UnixMilli()})
		text := fmt.Sprintf("❌ Dars bekor qilindi\n\n%s darsi %s bo'lmaydi.", g.Name, when)
		if req.Reason != "" {
			text += "\nSabab: " + req.Reason
		}
		s.bot.recordAndSend([]string{l.GroupID}, "lesson_cancelled", text, "", "")
		by := s.nameLocked(me.StudentID)
		if by == "" {
			by = me.Name
		}
		s.bot.recordAndSend([]string{cur.StaffGroupID}, "lesson_cancelled",
			fmt.Sprintf("❌ %s: «%s» darsi %s bekor qilindi.", by, g.Name, when), "", "")
		if tid := cur.teacherOf(l.GroupID); tid != me.StudentID {
			if t, ok := s.store.studentLocked(tid); ok {
				s.bot.SendPrivate(t.TgID, "lesson_cancelled", text, "📅 Jadval", s.bot.scheduleLink(cur.ID))
			}
		}
	}
	_ = s.store.save()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// POST /api/centers/{id}/remind {minutes} — ega/admin: eslatma vaqti (0 — o'chiq)
func (s *Server) handleSetRemind(w http.ResponseWriter, r *http.Request) {
	c, ok := s.managerCenter(w, r)
	if !ok {
		return
	}
	var req struct {
		Minutes int `json:"minutes"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	valid := false
	for _, m := range remindChoices {
		valid = valid || m == req.Minutes
	}
	if !valid {
		writeErr(w, http.StatusBadRequest, "Eslatma vaqti noto'g'ri")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	m := req.Minutes
	cur.RemindMin = &m
	_ = s.store.save()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// POST /api/centers/{id}/league {public} — fan ligasida markaz nomini ko'rsatish
func (s *Server) handleCenterLeague(w http.ResponseWriter, r *http.Request) {
	c, ok := s.managerCenter(w, r)
	if !ok {
		return
	}
	var req struct {
		Public bool `json:"public"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	cur.LeaguePublic = req.Public
	_ = s.store.save()
	writeJSON(w, http.StatusOK, map[string]bool{"public": cur.LeaguePublic})
}

// ===================== Bot xabarlari =====================

// lessonDayLabel: "bugun", "ertaga" yoki "07.12 (dushanba)"
func lessonDayLabel(at, now time.Time) string {
	switch dateKey(at) {
	case dateKey(now):
		return "bugun"
	case dateKey(now.In(uzTime).AddDate(0, 0, 1)):
		return "ertaga"
	}
	t := at.In(uzTime)
	return fmt.Sprintf("%02d.%02d (%s)", t.Day(), int(t.Month()), uzWeekdays[t.Weekday()])
}

func plural(n int, unit string) string { return fmt.Sprintf("%d %s", n, unit) }

func minutesLabel(m int) string {
	if m >= 60 && m%60 == 0 {
		return plural(m/60, "soat")
	}
	return plural(m, "daqiqa")
}

// postGroupScheduleLocked: sinf guruhiga uning to'liq haftalik jadvali
func (s *Server) postGroupScheduleLocked(c *Center, groupID string) {
	ls := []Lesson{}
	for _, l := range c.Lessons {
		if l.GroupID == groupID {
			ls = append(ls, l)
		}
	}
	g, _ := s.store.groupLocked(groupID)
	if len(ls) == 0 {
		s.bot.recordAndSend([]string{groupID}, "schedule", fmt.Sprintf("📅 «%s» guruhining dars jadvali bo'shatildi.", g.Name), "", "")
		return
	}
	var sb strings.Builder
	fmt.Fprintf(&sb, "📅 Dars jadvali — %s\n", g.Name)
	for d := 1; d <= 7; d++ {
		for _, l := range ls {
			if !l.on(d) {
				continue
			}
			fmt.Fprintf(&sb, "\n%s · %s–%s", strings.ToUpper(uzWeekdays[d%7][:1])+uzWeekdays[d%7][1:], l.Start, l.End())
			if l.Room != "" {
				fmt.Fprintf(&sb, " · %s", l.Room)
			}
		}
	}
	if t := s.nameLocked(c.teacherOf(groupID)); t != "" {
		fmt.Fprintf(&sb, "\n\n👤 O'qituvchi: %s", t)
	}
	if m := c.remindMin(); m > 0 {
		fmt.Fprintf(&sb, "\n🔔 Har darsdan %s oldin eslataman.", minutesLabel(m))
	}
	s.bot.recordAndSend([]string{groupID}, "schedule", sb.String(), "", "")
}

// checkLessonsLocked: darsdan oldin eslatma (scheduler'dan, store.mu ushlab). Nimadir o'zgarsa true.
func (s *Store) checkLessonsLocked(bot *BotNotifier, now time.Time) bool {
	changed := false
	for _, c := range s.Data.Centers {
		m := c.remindMin()
		if m <= 0 || len(c.Lessons) == 0 {
			continue
		}
		nowUz := now.In(uzTime)
		for _, l := range c.Lessons {
			// bugungi va ertangi dars (yarim tundan keyingi dars uchun eslatma kechasi boshlanadi)
			for i := 0; i < 2; i++ {
				day := nowUz.AddDate(0, 0, i)
				date := dateKey(day)
				if !l.on(isoDay(day)) || c.Reminded[l.ID] == date || c.cancelOf(l.ID, date) != nil {
					continue
				}
				at := l.at(day)
				if now.Before(at.Add(-time.Duration(m)*time.Minute)) || !now.Before(at) {
					continue
				}
				if c.Reminded == nil {
					c.Reminded = map[string]string{}
				}
				c.Reminded[l.ID] = date
				changed = true
				s.notifyLessonLocked(bot, c, l, at, now)
			}
		}
	}
	return changed
}

func (s *Store) notifyLessonLocked(bot *BotNotifier, c *Center, l Lesson, at, now time.Time) {
	g, _ := s.groupLocked(l.GroupID)
	left := int(at.Sub(now).Round(time.Minute) / time.Minute)
	var sb strings.Builder
	fmt.Fprintf(&sb, "🔔 Dars eslatmasi\n\n📘 %s — %s %s–%s", g.Name, lessonDayLabel(at, now), l.Start, l.End())
	if left > 0 {
		fmt.Fprintf(&sb, " (%s qoldi)", minutesLabel(left))
	}
	if l.Room != "" {
		fmt.Fprintf(&sb, "\n🚪 Xona: %s", l.Room)
	}
	tid := c.teacherOf(l.GroupID)
	t, hasT := s.studentLocked(tid)
	if hasT && t.Name != "" {
		fmt.Fprintf(&sb, "\n👤 O'qituvchi: %s", t.Name)
	}
	if l.Note != "" {
		fmt.Fprintf(&sb, "\n📝 %s", l.Note)
	}
	bot.recordAndSend([]string{l.GroupID}, "lesson_reminder", sb.String(), "", "")
	if hasT {
		bot.SendPrivate(t.TgID, "lesson_reminder", fmt.Sprintf("🔔 %s darsingiz bor: «%s», %s–%s%s",
			lessonDayLabel(at, now), g.Name, l.Start, l.End(), roomSuffix(l.Room)), "📅 Jadval", bot.scheduleLink(c.ID))
	}
}

// scheduleLink: Mini App markaz jadvali bilan ochiladi (xodimlar uchun)
func (b *BotNotifier) scheduleLink(centerID string) string {
	if b.miniAppLink == "" {
		return ""
	}
	return b.miniAppLink + "?startapp=schedule_" + centerID
}

func roomSuffix(room string) string {
	if room == "" {
		return ""
	}
	return ", xona: " + room
}
