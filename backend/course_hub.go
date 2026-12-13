package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"
)

// Kurs markazi: bitta guruh (va unga ulangan kanal) — bitta kurs. Kursga tegishli hamma narsa shu yerda
// jamlanadi: dars jadvali, bo'limlar, kitoblar va ulardagi vazifalar, nishonlar, kirish nazorati (makon).
//
// Dars jadvali kursning o'zida turadi (Course.Lessons) — markazsiz ishlaydigan o'qituvchi uchun ham.
// Guruh o'quv markazga ulangan bo'lsa, markaz jadvalidagi darslari ham qo'shilib ko'rinadi.
// Keyingi dars kuni vazifa muddatini o'zi taklif qilish uchun ham shu yerdan olinadi.

const (
	courseMaxLessons  = 14
	courseMaxSections = 30
	courseLessonDays  = 28 // necha kun oldinga dars kunlari hisoblanadi
)

// CourseSection: kurs bo'limi ("1-modul. Kasrlar"). Bosqichlar SectionID orqali biriktiriladi.
type CourseSection struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

// lastSection: yangi topshiriq odatda shu bo'limga tushadi
func (c *Course) lastSection() string {
	if n := len(c.Sections); n > 0 {
		return c.Sections[n-1].ID
	}
	return ""
}

// sortSections: bosqichlar ro'yxati doim bo'limlar tartibida turadi — o'quvchi ko'radigan tartib bilan
// qulflash tartibi bir xil bo'lsin. Bo'limi yo'q bosqich (yangi qo'shilgan yoki bo'limi o'chirilgan)
// o'zidan oldingi bosqich bo'limiga kiradi.
func (c *Course) sortSections() {
	if len(c.Sections) == 0 {
		return
	}
	at := map[string]int{"": 0}
	for i, x := range c.Sections {
		at[x.ID] = i + 1
	}
	for i := 1; i < len(c.Steps); i++ {
		if c.Steps[i].SectionID == "" {
			c.Steps[i].SectionID = c.Steps[i-1].SectionID
		}
	}
	sort.SliceStable(c.Steps, func(i, j int) bool { return at[c.Steps[i].SectionID] < at[c.Steps[j].SectionID] })
}

// Bosqich turi yorlig'i: dars — odatiy, yechim; test — odatiy, oraliq nazorat, mock, yakuniy
var (
	lessonTags = map[string]bool{"": true, "solution": true}
	testTags   = map[string]bool{"": true, "midterm": true, "mock": true, "final": true}
)

// CourseOcc: aniq sanadagi dars
type CourseOcc struct {
	LessonID  string `json:"lessonId"`
	At        int64  `json:"at"`
	EndAt     int64  `json:"endAt"`
	Date      string `json:"date"` // YYYY-MM-DD, Uzbekiston vaqti
	Day       int    `json:"day"`  // 1 — dushanba
	Start     string `json:"start"`
	End       string `json:"end"`
	Room      string `json:"room,omitempty"`
	Note      string `json:"note,omitempty"`
	Center    bool   `json:"center,omitempty"` // markaz jadvalidan (u yerda o'zgartiriladi)
	Cancelled bool   `json:"cancelled,omitempty"`
	Reason    string `json:"reason,omitempty"`
}

func (c *Course) cancelOf(lessonID, date string) *LessonCancel {
	for i := range c.Cancels {
		if c.Cancels[i].LessonID == lessonID && c.Cancels[i].Date == date {
			return &c.Cancels[i]
		}
	}
	return nil
}

func (c *Course) remindMin() int {
	if c.RemindMin == nil {
		return defaultRemindMin
	}
	return *c.RemindMin
}

func (c *Course) teacherMin() int {
	if c.TeacherMin == nil {
		return defaultRemindMin
	}
	return *c.TeacherMin
}

// courseOfChatLocked: chat qaysi kursda (asosiy guruh yoki ulangan kanal sifatida)
func (st *Store) courseOfChatLocked(gid, skip string) *Course {
	for _, c := range st.sortedCoursesLocked(gid) {
		if c.ID != skip {
			return c
		}
	}
	return nil
}

// chatsBusyLocked: bitta guruh/kanal — bitta kurs. Band bo'lsa sababi.
func (st *Store) chatsBusyLocked(chats []string, skip string) string {
	for _, gid := range chats {
		if c := st.courseOfChatLocked(gid, skip); c != nil {
			g, _ := st.groupLocked(gid)
			return fmt.Sprintf("«%s»ning kursi bor: «%s». Bitta guruh va kanal — bitta kurs; yangi mavzular uchun shu kursga bo'lim qo'shing", g.Name, c.Title)
		}
	}
	return ""
}

// weekStart: shu haftaning dushanbasi, 00:00 (Uzbekiston vaqti). Jadval ekranda doim dushanbadan boshlanadi.
func weekStart(t time.Time) time.Time {
	t = t.In(uzTime)
	return time.Date(t.Year(), t.Month(), t.Day()-isoDay(t)+1, 0, 0, 0, 0, uzTime)
}

// courseLessonsLocked: faqat shu kursning darslari — from dan keyin tugaydiganlari, vaqt bo'yicha.
// Kursning o'z jadvali bo'lmasa, guruhning o'quv markazdagi jadvali olinadi. Ikkalasi birga ko'rsatilmaydi:
// aks holda bitta dars ikki xil vaqtda ikki marta chiqib qolardi.
func (st *Store) courseLessonsLocked(c *Course, from time.Time, days int) []CourseOcc {
	if len(c.Lessons) > 0 {
		return lessonOccs(nil, c.Lessons, from, days, false, c.cancelOf)
	}
	return st.centerLessonsLocked(c.chats(), from, days)
}

func (st *Store) centerLessonsLocked(chats []string, from time.Time, days int) []CourseOcc {
	out := []CourseOcc{}
	for _, c := range st.Data.Centers {
		own := []Lesson{}
		for _, l := range c.Lessons {
			if containsStr(chats, l.GroupID) {
				own = append(own, l)
			}
		}
		out = lessonOccs(out, own, from, days, true, c.cancelOf)
	}
	return out
}

// chatLessonsLocked: shu chatlardagi hamma darslar (kitob bir nechta guruhga berilgan bo'lishi mumkin)
func (st *Store) chatLessonsLocked(chats []string, from time.Time, days int) []CourseOcc {
	out, rest := []CourseOcc{}, append([]string(nil), chats...)
	for _, c := range st.Data.Courses {
		if len(c.Lessons) == 0 || !courseInChats(c, chats) {
			continue
		}
		out = append(out, st.courseLessonsLocked(c, from, days)...)
		left := rest[:0]
		for _, g := range rest {
			if !containsStr(c.chats(), g) {
				left = append(left, g)
			}
		}
		rest = left
	}
	out = append(out, st.centerLessonsLocked(rest, from, days)...)
	sortOccs(out)
	return out
}

func sortOccs(list []CourseOcc) {
	sort.Slice(list, func(i, j int) bool {
		if list[i].At != list[j].At {
			return list[i].At < list[j].At
		}
		return list[i].LessonID < list[j].LessonID
	})
}

// lessonOccs: haftalik darslardan aniq sanalar
func lessonOccs(out []CourseOcc, list []Lesson, from time.Time, days int, center bool, cancel func(lid, date string) *LessonCancel) []CourseOcc {
	if out == nil {
		out = []CourseOcc{}
	}
	first := from.In(uzTime)
	for _, l := range list {
		for i := 0; i < days; i++ {
			day := first.AddDate(0, 0, i)
			if !l.on(isoDay(day)) {
				continue
			}
			at := l.at(day)
			end := at.Add(time.Duration(l.DurationMin) * time.Minute)
			if !from.Before(end) {
				continue
			}
			o := CourseOcc{LessonID: l.ID, At: at.UnixMilli(), EndAt: end.UnixMilli(), Date: dateKey(day), Day: isoDay(day),
				Start: l.Start, End: l.End(), Room: l.Room, Note: l.Note, Center: center}
			if x := cancel(l.ID, o.Date); x != nil {
				o.Cancelled, o.Reason = true, x.Reason
			}
			out = append(out, o)
		}
	}
	sortOccs(out)
	return out
}

// courseBooksLocked: kurs chatlaridan biriga berilgan kitoblar
func (st *Store) courseBooksLocked(c *Course) []*Book {
	out := []*Book{}
	for _, b := range st.Data.Books {
		for _, gid := range b.Groups {
			if containsStr(c.chats(), gid) {
				out = append(out, b)
				break
			}
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt < out[j].CreatedAt })
	return out
}

func (st *Store) courseSpaceLocked(c *Course) *Space {
	for _, gid := range c.chats() {
		if sp := st.spaceOfChatLocked(gid); sp != nil {
			return sp
		}
	}
	return nil
}

// ===================== Nishonlar =====================

// CourseBadge: shu kursning o'z nishoni. O'quvchiga — olganmi va qancha qolgani, o'qituvchiga — nechta o'quvchi olgani.
type CourseBadge struct {
	Key    string `json:"key"`
	Icon   string `json:"icon"`
	Title  string `json:"title"`
	Text   string `json:"text"`
	Have   int    `json:"have"`
	Need   int    `json:"need"`
	At     int64  `json:"at,omitempty"`     // olingan vaqt
	Earned int    `json:"earned,omitempty"` // o'qituvchi uchun: nechta o'quvchida bor
}

// courseBadgesLocked: nishonlar ro'yxati va o'quvchining hozirgi holati (kurs tarkibiga qarab tuziladi)
func (st *Store) courseBadgesLocked(c *Course, sid string) []CourseBadge {
	p := st.courseProgLocked(c.ID, sid, false)
	done := map[string]bool{}
	stars3, tests := 0, 0
	for _, s := range c.Steps {
		if s.Kind == CourseTest {
			tests++
		}
		if p != nil && p.Done[s.ID] > 0 {
			done[s.ID] = true
			if s.Kind == CourseTest && p.Score[s.ID] >= 100 {
				stars3++
			}
		}
	}
	books := st.courseBooksLocked(c)
	onTime, pages := 0, 0
	for _, b := range books {
		bp := st.bookProgLocked(b.ID, sid, false)
		if bp == nil {
			continue
		}
		pages += len(bp.Seen)
		for _, t := range b.Tasks {
			if at := bp.Done[t.ID]; at > 0 && (t.Due == 0 || at <= t.Due) {
				onTime++
			}
		}
	}
	out := []CourseBadge{}
	add := func(key, icon, title, text string, have, need int) {
		b := CourseBadge{Key: key, Icon: icon, Title: title, Text: text, Have: min(have, need), Need: need}
		if p != nil && p.Badges[key] > 0 {
			b.At, b.Have = p.Badges[key], need
		}
		out = append(out, b)
	}
	n := len(c.Steps)
	if n > 0 {
		add("first", "footprints", "Birinchi qadam", "Kursdagi birinchi bosqichni o'ting", len(done), 1)
	}
	for i, sec := range c.Sections {
		total, have := 0, 0
		for _, s := range c.Steps {
			if s.SectionID == sec.ID {
				total++
				if done[s.ID] {
					have++
				}
			}
		}
		if total > 0 {
			add("sec:"+sec.ID, "medal", fmt.Sprintf("%d-bo'lim egasi", i+1), fmt.Sprintf("«%s» bo'limini to'liq o'ting", sec.Title), have, total)
		}
	}
	if n >= 4 {
		add("half", "mountain", "Yarim yo'l", "Kursning yarmidan o'ting", len(done), (n+1)/2)
	}
	if tests > 0 {
		add("perfect", "star", "Xatosiz", "Topshiriqni 100% bajaring", stars3, 1)
	}
	if tests >= 5 {
		add("perfect5", "gem", "Mukammal", "5 ta topshiriqni 100% bajaring", stars3, 5)
	}
	if len(books) > 0 {
		add("hw5", "clipboard", "Vazifa ustasi", "Kitobdan 5 ta vazifani o'z vaqtida bajaring", onTime, 5)
		add("hw20", "shield", "Temir intizom", "Kitobdan 20 ta vazifani o'z vaqtida bajaring", onTime, 20)
		add("read50", "book", "Kitobxon", "Kurs kitoblaridan 50 bet o'qing", pages, 50)
	}
	if n > 0 {
		top := 0
		for i, f := range c.Finishers {
			if f == sid && i < 3 {
				top = 1
			}
		}
		add("finish", "cap", "Bitiruvchi", "Kursni oxirigacha tugating", len(done), n)
		add("top3", "trophy", "Birinchi uchlik", "Kursni birinchi uchtalikda tugating", top, 1)
	}
	return out
}

// awardBadgesLocked: yangi olingan nishonlarni yozib qo'yadi (keyin kurs o'zgarsa ham yo'qolmaydi)
func (st *Store) awardBadgesLocked(c *Course, sid string, now int64) (list []CourseBadge, fresh []string) {
	list = st.courseBadgesLocked(c, sid)
	for i, b := range list {
		if b.At == 0 && b.Have >= b.Need {
			p := st.courseProgLocked(c.ID, sid, true)
			if p.Badges == nil {
				p.Badges = map[string]int64{}
			}
			p.Badges[b.Key], list[i].At = now, now
			fresh = append(fresh, b.Title)
			st.touch("courseprog", courseProgKey(c.ID, sid))
		}
	}
	return list, fresh
}

// ===================== Kurs markazi ko'rinishi =====================

type CourseHub struct {
	Lessons   []CourseOcc `json:"lessons"`  // yaqin darslar
	Schedule  []Lesson    `json:"schedule"` // kursning haftalik jadvali
	RemindMin int         `json:"remindMin"`
	// O'qituvchining o'ziga shaxsiy eslatma (daqiqa, 0 — yo'q)
	TeacherMin int           `json:"teacherMin"`
	Books      []BookView    `json:"books"`
	Badges     []CourseBadge `json:"badges"`
	NewBadges  []string      `json:"newBadges,omitempty"`
	Chats      []CourseChat  `json:"chats"`
	Space      *CourseSpace  `json:"space,omitempty"`
}

type CourseChat struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Kind string `json:"kind,omitempty"`
	URL  string `json:"url,omitempty"`
}

type CourseSpace struct {
	ID      string `json:"id"`
	Pending int    `json:"pending"`
	Active  int    `json:"active"`
}

func (st *Store) courseHubLocked(c *Course, sid string, teacher bool, now time.Time) CourseHub {
	h := CourseHub{Lessons: st.courseLessonsLocked(c, weekStart(now), courseLessonDays+7), Schedule: c.Lessons,
		RemindMin: c.remindMin(), TeacherMin: c.teacherMin(), Books: []BookView{}, Chats: []CourseChat{}}
	if h.Schedule == nil {
		h.Schedule = []Lesson{}
	}
	for _, b := range st.courseBooksLocked(c) {
		if teacher {
			role := BookTeacher
			if b.OwnerID == sid {
				role = BookOwner
			}
			h.Books = append(h.Books, st.bookViewLocked(b, role, sid, false))
		} else if b.Ready {
			h.Books = append(h.Books, st.bookViewLocked(b, BookStudent, sid, false))
		}
	}
	for _, gid := range c.chats() {
		if g, ok := st.groupLocked(gid); ok {
			h.Chats = append(h.Chats, CourseChat{ID: g.ID, Name: g.Name, Kind: g.Kind, URL: postLink(g.TgChatID, 1, "")})
		}
	}
	if !teacher {
		h.Badges, h.NewBadges = st.awardBadgesLocked(c, sid, now.UnixMilli())
		return h
	}
	h.Badges = st.courseBadgesLocked(c, "")
	for _, m := range st.courseMembersLocked(c) {
		for i, b := range st.courseBadgesLocked(c, m.ID) {
			if b.Have >= b.Need {
				h.Badges[i].Earned++
			}
		}
	}
	if sp := st.courseSpaceLocked(c); sp != nil {
		cs := CourseSpace{ID: sp.ID}
		for _, m := range sp.Members {
			switch m.Status {
			case SpacePending:
				cs.Pending++
			case SpaceActive:
				cs.Active++
			}
		}
		h.Space = &cs
	}
	return h
}

// ===================== Jadval API =====================

// PUT /api/courses/{id}/schedule {lessons: [{days, start, durationMin, room, note}], remindMin, notify}
func (s *Server) handleCourseSchedule(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	var req struct {
		Lessons []struct {
			ID string `json:"id"`
			lessonInput
		} `json:"lessons"`
		RemindMin  *int `json:"remindMin"`
		TeacherMin *int `json:"teacherMin"`
		Notify     bool `json:"notify"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	if len(req.Lessons) > courseMaxLessons {
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("Haftasiga ko'pi bilan %d xil dars vaqti", courseMaxLessons))
		return
	}
	for _, v := range []*int{req.RemindMin, req.TeacherMin} {
		if v == nil {
			continue
		}
		valid := false
		for _, m := range remindChoices {
			valid = valid || m == *v
		}
		if !valid {
			writeErr(w, http.StatusBadRequest, "Eslatma vaqti noto'g'ri")
			return
		}
	}
	now := time.Now()
	out := []Lesson{}
	for i := range req.Lessons {
		in := &req.Lessons[i]
		if msg := in.normalize(); msg != "" {
			writeErr(w, http.StatusBadRequest, msg)
			return
		}
		l := Lesson{ID: in.ID, GroupID: c.GroupID, Days: in.Days, Start: in.Start, DurationMin: in.DurationMin, Room: in.Room, Note: in.Note, CreatedAt: now.UnixMilli()}
		for _, o := range out {
			if l.ID == o.ID {
				l.ID = ""
			}
			for _, d := range l.Days {
				if o.on(d) && l.startMin() < o.startMin()+o.DurationMin && o.startMin() < l.startMin()+l.DurationMin {
					writeErr(w, http.StatusBadRequest, fmt.Sprintf("%s kuni ikki dars ustma-ust tushdi: %s–%s va %s–%s", uzDayShort[d], o.Start, o.End(), l.Start, l.End()))
					return
				}
			}
		}
		if l.ID == "" || len(l.ID) > 24 {
			l.ID = newCourseID("cl")
		}
		out = append(out, l)
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	live := s.store.Data.Courses[c.ID]
	if live == nil {
		writeErr(w, http.StatusNotFound, "Kurs topilmadi")
		return
	}
	draft := live.clone()
	draft.Lessons = out
	if req.RemindMin != nil {
		draft.RemindMin = req.RemindMin
	}
	if req.TeacherMin != nil {
		draft.TeacherMin = req.TeacherMin
	}
	// Vaqti o'zgargan yoki olib tashlangan darsning bekor qilish va eslatma yozuvlari endi mos emas
	same := map[string]bool{}
	for _, l := range out {
		for _, o := range live.Lessons {
			if o.ID == l.ID && o.Start == l.Start && daysLabel(o.Days) == daysLabel(l.Days) {
				same[l.ID] = true
			}
		}
	}
	cancels := []LessonCancel{}
	for _, x := range draft.Cancels {
		if same[x.LessonID] {
			cancels = append(cancels, x)
		}
	}
	draft.Cancels = cancels
	for id := range draft.Reminded {
		if id != "nudge" && !same[strings.TrimPrefix(id, "t:")] {
			delete(draft.Reminded, id)
		}
	}
	draft.UpdatedAt = now.UnixMilli()
	s.store.Data.Courses[c.ID] = draft
	s.store.touch("course", c.ID)
	if req.Notify && len(out) > 0 {
		s.bot.recordAndSend(draft.chats(), "schedule", courseScheduleText(draft), "📚 Kursni ochish", s.bot.courseLink(draft.ID))
		_ = s.store.save()
	}
	writeJSON(w, http.StatusOK, s.store.courseHubLocked(draft, identityFrom(r).StudentID, true, now))
}

func courseScheduleText(c *Course) string {
	var sb strings.Builder
	fmt.Fprintf(&sb, "📅 Dars jadvali — %s\n", c.Title)
	for d := 1; d <= 7; d++ {
		for _, l := range c.Lessons {
			if l.on(d) {
				name := uzWeekdays[d%7]
				fmt.Fprintf(&sb, "\n%s · %s–%s", strings.ToUpper(name[:1])+name[1:], l.Start, l.End())
				if l.Room != "" {
					fmt.Fprintf(&sb, " · %s", l.Room)
				}
			}
		}
	}
	if m := c.remindMin(); m > 0 {
		fmt.Fprintf(&sb, "\n\n🔔 Har darsdan %s oldin eslataman.", minutesLabel(m))
	}
	return sb.String()
}

// POST /api/courses/{id}/schedule/cancel {lessonId, date, reason, undo} — bitta kundagi dars
func (s *Server) handleCourseCancelLesson(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	me := identityFrom(r)
	var req struct {
		LessonID string `json:"lessonId"`
		Date     string `json:"date"`
		Reason   string `json:"reason"`
		Undo     bool   `json:"undo"`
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
	now := time.Now()
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	live := s.store.Data.Courses[c.ID]
	if live == nil {
		writeErr(w, http.StatusNotFound, "Kurs topilmadi")
		return
	}
	var occ *CourseOcc
	for _, o := range s.store.courseLessonsLocked(live, now, courseLessonDays) {
		if !o.Center && o.LessonID == req.LessonID && o.Date == req.Date {
			occ = &o
			break
		}
	}
	if occ == nil {
		writeErr(w, http.StatusNotFound, "Bu kuni dars topilmadi")
		return
	}
	if occ.Cancelled != req.Undo {
		writeErr(w, http.StatusConflict, "Dars holati allaqachon o'zgargan — sahifani yangilang")
		return
	}
	draft := live.clone()
	yesterday := dateKey(now.In(uzTime).AddDate(0, 0, -1))
	keep := []LessonCancel{}
	for _, x := range draft.Cancels {
		if x.Date >= yesterday && !(x.LessonID == req.LessonID && x.Date == req.Date) {
			keep = append(keep, x)
		}
	}
	draft.Cancels = keep
	when := fmt.Sprintf("%s %s–%s", lessonDayLabel(time.UnixMilli(occ.At), now), occ.Start, occ.End)
	text := fmt.Sprintf("✅ Dars bo'ladi!\n\n«%s» darsi %s — rejadagidek o'tadi.", draft.Title, when)
	kind := "lesson_restored"
	if !req.Undo {
		draft.Cancels = append(draft.Cancels, LessonCancel{LessonID: req.LessonID, Date: req.Date, Reason: req.Reason, By: me.StudentID, At: now.UnixMilli()})
		kind, text = "lesson_cancelled", fmt.Sprintf("❌ Dars bekor qilindi\n\n«%s» darsi %s bo'lmaydi.", draft.Title, when)
		if req.Reason != "" {
			text += "\nSabab: " + req.Reason
		}
	}
	s.store.Data.Courses[c.ID] = draft
	s.store.touch("course", c.ID)
	s.bot.recordAndSend(draft.chats(), kind, text, "", "")
	_ = s.store.save()
	writeJSON(w, http.StatusOK, s.store.courseHubLocked(draft, me.StudentID, true, now))
}

// checkCourseLessonsLocked: darsdan oldin kurs guruhi va kanaliga, o'qituvchining o'ziga eslatma (scheduler'dan)
func (st *Store) checkCourseLessonsLocked(bot *BotNotifier, now time.Time) bool {
	changed := false
	for _, c := range st.Data.Courses {
		if len(c.Lessons) == 0 {
			continue
		}
		for _, l := range c.Lessons {
			for i := 0; i < 2; i++ {
				day := now.In(uzTime).AddDate(0, 0, i)
				date := dateKey(day)
				at := l.at(day)
				if !l.on(isoDay(day)) || !now.Before(at) || c.cancelOf(l.ID, date) != nil {
					continue
				}
				// due: vaqti keldi va bu sana uchun hali yuborilmagan
				due := func(key string, min int) bool {
					if min <= 0 || c.Reminded[key] == date || now.Before(at.Add(-time.Duration(min)*time.Minute)) {
						return false
					}
					if c.Reminded == nil {
						c.Reminded = map[string]string{}
					}
					c.Reminded[key] = date
					changed = true
					st.touch("course", c.ID)
					return true
				}
				info := fmt.Sprintf("📘 %s — %s %s–%s", c.Title, lessonDayLabel(at, now), l.Start, l.End())
				if left := int(at.Sub(now).Round(time.Minute) / time.Minute); left > 0 {
					info += fmt.Sprintf(" (%s qoldi)", minutesLabel(left))
				}
				if l.Room != "" {
					info += "\n📍 " + l.Room
				}
				if l.Note != "" {
					info += "\n📝 " + l.Note
				}
				if c.Published && due(l.ID, c.remindMin()) {
					bot.recordAndSend(c.chats(), "lesson_reminder", "🔔 Dars eslatmasi\n\n"+info, "📚 Kursni ochish", bot.courseLink(c.ID))
				}
				if due("t:"+l.ID, c.teacherMin()) {
					if u, ok := st.studentByID(c.CreatedBy); ok {
						bot.SendPrivate(u.TgID, "teacher_lesson", "⏰ Darsingiz yaqinlashdi\n\n"+info, "📚 Kursni ochish", bot.courseLink(c.ID))
					}
				}
			}
		}
	}
	return st.teacherDigestLocked(bot, now) || changed
}

// teacherDigestLocked: ertalab 07:00–10:00 oralig'ida o'qituvchiga bugungi hamma darslari bitta xabarda.
// Shaxsiy eslatmasi o'chirilgan kurs kirmaydi.
func (st *Store) teacherDigestLocked(bot *BotNotifier, now time.Time) bool {
	day := now.In(uzTime)
	if day.Hour() < 7 || day.Hour() >= 10 {
		return false
	}
	type item struct {
		at   int64
		text string
	}
	today, byTeacher := dateKey(day), map[string][]item{}
	changed := false
	for _, c := range st.Data.Courses {
		if len(c.Lessons) == 0 || c.Digest == today || c.teacherMin() <= 0 || c.CreatedBy == "" {
			continue
		}
		c.Digest = today
		changed = true
		st.touch("course", c.ID)
		for _, o := range st.courseLessonsLocked(c, now, 1) {
			if o.Cancelled {
				continue
			}
			t := fmt.Sprintf("🕐 %s–%s · %s", o.Start, o.End, c.Title)
			if o.Room != "" {
				t += " · " + o.Room
			}
			byTeacher[c.CreatedBy] = append(byTeacher[c.CreatedBy], item{o.At, t})
		}
	}
	for sid, list := range byTeacher {
		u, ok := st.studentByID(sid)
		if !ok || u.TgID == 0 {
			continue
		}
		sort.Slice(list, func(i, j int) bool { return list[i].at < list[j].at })
		text := fmt.Sprintf("☀️ Xayrli tong! Bugun %d ta darsingiz bor:\n", len(list))
		for _, x := range list {
			text += "\n" + x.text
		}
		bot.SendPrivate(u.TgID, "teacher_day", text, "📅 Jadvalni ochish", bot.miniAppLink)
	}
	return changed
}
