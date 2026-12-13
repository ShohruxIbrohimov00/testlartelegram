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

// Darsga tayyorlik: o'qituvchi onlayn kursni o'zi yuritadi (dars o'tadi, vazifa beradi, keyingi darsni vaqtiga
// qo'yadi), shuning uchun "kursni boshlagan / tugatgan" unga hech narsa demaydi. Kerakli savol boshqa:
// keyingi darsgacha berilgan ishni kim qildi, kim tugatay deb qoldi, kim hali boshlamadi.
//
// Darslar — kurs jadvalidan. Jadval bo'lmasa, bosqichlarning ochilish vaqtlari (OpensAt) dars o'rniga o'tadi.
// Darsga tegishli ish — oldingi dars bilan shu dars orasida berilgan bosqichlar (ochilgan yoki qo'shilgan vaqti
// bo'yicha) va muddati shu darsga to'g'ri kelgan kitob vazifalari. Dars boshlanishiga yaqin (readySlack) ochilgan
// bosqich shu darsning yangi mavzusi hisoblanadi, uni keyingi darsgacha qilishadi.
// Orada hech narsa berilmagan bo'lsa — ko'pchilik hozir turgan mavzu olinadi. O'qituvchi ro'yxatni o'zi ham tanlaydi.

const (
	readySlack    = 3 * time.Hour
	readyPast     = 5 // tanlagichda necha o'tgan dars
	readyMaxAuto  = 3 // birdan bundan ko'p mavzu qo'shilsa, kurs oldindan tayyorlangan deb olinadi
	readyCooldown = 2 * time.Hour
)

type ReadyItem struct {
	Key   string `json:"key"`  // bosqich ID yoki "hw:kitob:vazifa"
	Kind  string `json:"kind"` // lesson | test | cards | homework
	Title string `json:"title"`
	Done  int    `json:"done"` // nechta o'quvchi bajargan
}

type ReadyCell struct {
	State string `json:"state"` // done | late | part | blocked | todo
	Pct   int    `json:"pct"`
}

type ReadyRow struct {
	Student Student     `json:"student"`
	State   string      `json:"state"` // ready | near | going | idle
	Pct     int         `json:"pct"`
	Cells   []ReadyCell `json:"cells"`
	Late    bool        `json:"late,omitempty"`    // darsdan keyin bajargan
	Blocked bool        `json:"blocked,omitempty"` // urinishi tugagan — o'qituvchi yordami kerak
	Behind  string      `json:"behind,omitempty"`  // oldinroqdagi tugatilmagan bosqich
}

type ReadyView struct {
	Source  string      `json:"source"` // schedule | opens | none
	Lesson  *CourseOcc  `json:"lesson,omitempty"`
	Past    bool        `json:"past,omitempty"`
	Lessons []CourseOcc `json:"lessons"` // tanlash uchun: o'tganlar va keyingisi
	Mode    string      `json:"mode"`    // auto | custom | current
	Items   []ReadyItem `json:"items"`
	Choices []ReadyItem `json:"choices"` // o'qituvchi tanlashi mumkin bo'lgan ishlar
	Rows    []ReadyRow  `json:"rows"`
	// Vaqti kelib ochiladigan keyingi bosqich
	OpensTitle string `json:"opensTitle,omitempty"`
	OpensAt    int64  `json:"opensAt,omitempty"`
	NudgedAt   int64  `json:"nudgedAt,omitempty"`
}

func readyTargetKey(at int64) string { return strconv.FormatInt(at, 10) }

// readyLessonsLocked: o'tgan darslar va keyingisi, vaqt bo'yicha
func (st *Store) readyLessonsLocked(c *Course, now time.Time) ([]CourseOcc, string) {
	all := []CourseOcc{}
	source := "schedule"
	for _, o := range st.courseLessonsLocked(c, now.AddDate(0, 0, -35), 35+courseLessonDays) {
		if !o.Cancelled && (o.EndAt > now.UnixMilli() || o.At >= c.CreatedAt) {
			all = append(all, o)
		}
	}
	if len(all) == 0 {
		source = "opens"
		seen := map[int64]bool{}
		for _, s := range c.Steps {
			if s.OpensAt == nil || seen[*s.OpensAt] {
				continue
			}
			seen[*s.OpensAt] = true
			t := time.UnixMilli(*s.OpensAt).In(uzTime)
			all = append(all, CourseOcc{LessonID: "open", At: *s.OpensAt, EndAt: *s.OpensAt, Date: dateKey(t), Day: isoDay(t), Start: HHMM(t), End: HHMM(t)})
		}
		sortOccs(all)
	}
	out := []CourseOcc{}
	for _, o := range all {
		out = append(out, o)
		if o.EndAt > now.UnixMilli() {
			break
		}
	}
	if len(out) == 0 {
		source = "none"
	}
	return out, source
}

// stepGiven: bosqich o'quvchiga berilgan vaqt (0 — noma'lum, eski bosqich)
func stepGiven(s CourseStep) int64 {
	if s.OpensAt != nil {
		return *s.OpensAt
	}
	return s.AddedAt
}

// topics: ketma-ket bosqichlar mavzularga bo'linadi — har yangi dars yangi mavzu, undan keyingi testlar o'shaniki
func topics(steps []CourseStep) [][]CourseStep {
	out := [][]CourseStep{}
	for _, s := range steps {
		if len(out) == 0 || (s.Kind == CourseLesson && s.Tag != "solution") {
			out = append(out, nil)
		}
		out[len(out)-1] = append(out[len(out)-1], s)
	}
	return out
}

type readyWork struct {
	item ReadyItem
	step *CourseStep
	book *Book
	task *BookTask
}

func (st *Store) stepWork(s CourseStep) (readyWork, bool) {
	if s.Kind == CourseBook { // kitob vazifalari alohida hisoblanadi (hw:...)
		return readyWork{}, false
	}
	kind := s.Kind
	if s.Kind == CourseTest {
		t := st.testByIDLocked(s.TestID)
		if t == nil {
			return readyWork{}, false
		}
		if t.Mode == ModeCards {
			kind = "cards"
		}
	}
	return readyWork{item: ReadyItem{Key: s.ID, Kind: kind, Title: s.Title}, step: &s}, true
}

func (w readyWork) stateLocked(st *Store, sid string, p *CourseProgress) (done bool, at int64, pct int, blocked bool) {
	if w.task != nil {
		if bp := st.bookProgLocked(w.book.ID, sid, false); bp != nil && bp.Done[w.task.ID] > 0 {
			return true, bp.Done[w.task.ID], 100, false
		}
		return false, 0, 0, false
	}
	s := *w.step
	best, tried := st.stepResultLocked(s, sid, p)
	if p != nil && p.Done[s.ID] > 0 {
		return true, p.Done[s.ID], 100, false
	}
	if stepPassed(s, best, tried) {
		if p != nil {
			at = p.Read[s.ID]
		}
		return true, at, 100, false
	}
	if tried {
		pct = min(90, max(10, best*100/max(s.PassPct, 1)))
	}
	if p != nil && s.MaxTries > 0 && p.Tries[s.ID] >= s.MaxTries+p.Extra[s.ID] {
		blocked = true
	}
	return false, 0, pct, blocked
}

// readyWorkLocked: i-darsgacha qilinishi kerak bo'lgan ishlar
func (st *Store) readyWorkLocked(c *Course, lessons []CourseOcc, i int, source string, now int64) (work []readyWork, mode string) {
	opened := []CourseStep{}
	for _, s := range c.Steps {
		if s.OpensAt == nil || *s.OpensAt <= now {
			opened = append(opened, s)
		}
	}
	books := st.courseBooksLocked(c)
	if i >= 0 {
		if keys, ok := c.Targets[readyTargetKey(lessons[i].At)]; ok {
			for _, s := range c.Steps {
				if containsStr(keys, s.ID) {
					if w, ok := st.stepWork(s); ok {
						work = append(work, w)
					}
				}
			}
			for _, b := range books {
				for k := range b.Tasks {
					if key := "hw:" + b.ID + ":" + b.Tasks[k].ID; containsStr(keys, key) {
						work = append(work, readyWork{item: ReadyItem{Key: key, Kind: "homework", Title: b.Tasks[k].Title}, book: b, task: &b.Tasks[k]})
					}
				}
			}
			if len(work) > 0 {
				return work, "custom"
			}
		}

		// Chegaralar: oldingi dars va shu dars (boshlanishiga yaqin ochilgani — yangi mavzu)
		bound := func(k int) int64 {
			at := lessons[k].At
			if source != "schedule" {
				return at
			}
			slack := readySlack.Milliseconds()
			if k > 0 {
				slack = min(slack, (at-lessons[k-1].At)/2)
			}
			return at - slack
		}
		hi, lo := bound(i), int64(0)
		prevDay := ""
		if i > 0 {
			lo, prevDay = bound(i-1), lessons[i-1].Date
		} else if source == "schedule" {
			lo = lessons[i].At - 7*24*3600*1000
			prevDay = dateKey(time.UnixMilli(lo))
		}
		given, added := []CourseStep{}, []CourseStep{}
		for _, s := range opened {
			if g := stepGiven(s); g > 0 && g >= lo && g < hi {
				given = append(given, s)
				if s.OpensAt == nil {
					added = append(added, s)
				}
			}
		}
		bulk := len(topics(added)) > readyMaxAuto
		for _, s := range given {
			if bulk && s.OpensAt == nil {
				continue
			}
			if w, ok := st.stepWork(s); ok {
				work = append(work, w)
			}
		}
		for _, b := range books {
			for k := range b.Tasks {
				t := &b.Tasks[k]
				in := t.Due == 0 && t.At >= lo && t.At < hi
				if t.Due > 0 {
					d := dateKey(time.UnixMilli(t.Due))
					in = d > prevDay && d <= lessons[i].Date
				}
				if in {
					work = append(work, readyWork{item: ReadyItem{Key: "hw:" + b.ID + ":" + t.ID, Kind: "homework", Title: t.Title}, book: b, task: t})
				}
			}
		}
		if len(work) > 0 || lessons[i].EndAt <= now {
			return work, "auto"
		}
	}

	// Yangi ish berilmagan: faol o'quvchilarning ko'pchiligi hali tugatmagan birinchi mavzu
	ts := topics(opened)
	for k, topic := range ts {
		active, passed := 0, 0
		ws := []readyWork{}
		for _, s := range topic {
			if w, ok := st.stepWork(s); ok {
				ws = append(ws, w)
			}
		}
		if len(ws) == 0 {
			continue
		}
		for _, stu := range st.courseMembersLocked(c) {
			p := st.courseProgLocked(c.ID, stu.ID, false)
			if p == nil || len(p.Done) == 0 {
				continue
			}
			active++
			all := true
			for _, w := range ws {
				if done, _, _, _ := w.stateLocked(st, stu.ID, p); !done {
					all = false
					break
				}
			}
			if all {
				passed++
			}
		}
		work = ws
		if passed*2 < active || active == 0 || k == len(ts)-1 {
			break
		}
	}
	return work, "current"
}

func (st *Store) readinessLocked(c *Course, at int64, now time.Time) ReadyView {
	lessons, source := st.readyLessonsLocked(c, now)
	v := ReadyView{Source: source, Lessons: []CourseOcc{}, Items: []ReadyItem{}, Choices: []ReadyItem{}, Rows: []ReadyRow{}}
	i := len(lessons) - 1 // oxirgisi — keyingi dars (yoki jadval tugagan bo'lsa, oxirgi dars)
	if source == "opens" && i >= 0 && lessons[i].EndAt <= now.UnixMilli() {
		i = -1 // hamma bosqich ochilib bo'lgan, keyingi dars vaqti noma'lum
	}
	for k, o := range lessons {
		if at != 0 && o.At == at {
			i = k
		}
	}
	first := max(0, len(lessons)-readyPast-1)
	v.Lessons = append(v.Lessons, lessons[first:]...)
	if i >= 0 {
		o := lessons[i]
		v.Lesson, v.Past = &o, o.EndAt <= now.UnixMilli()
	}
	var work []readyWork
	work, v.Mode = st.readyWorkLocked(c, lessons, i, source, now.UnixMilli())

	for _, s := range c.Steps {
		if s.OpensAt != nil && *s.OpensAt > now.UnixMilli() {
			if v.OpensAt == 0 || *s.OpensAt < v.OpensAt {
				v.OpensAt, v.OpensTitle = *s.OpensAt, s.Title
			}
			continue
		}
		if w, ok := st.stepWork(s); ok {
			v.Choices = append(v.Choices, w.item)
		}
	}
	for _, b := range st.courseBooksLocked(c) {
		for _, t := range b.Tasks {
			v.Choices = append(v.Choices, ReadyItem{Key: "hw:" + b.ID + ":" + t.ID, Kind: "homework", Title: t.Title})
		}
	}
	if n, err := strconv.ParseInt(c.Reminded["nudge"], 10, 64); err == nil {
		v.NudgedAt = n
	}
	for _, w := range work {
		v.Items = append(v.Items, w.item)
	}
	if len(work) == 0 {
		return v
	}

	// Ketma-ket kursda oldingi bosqichda qolib ketganlar: ishdan oldingi bosqichlar
	before := []CourseStep{}
	if c.Sequential {
		for _, s := range c.Steps {
			if s.ID == work[0].item.Key {
				break
			}
			before = append(before, s)
		}
		if len(before) == len(c.Steps) {
			before = nil
		}
	}
	for _, stu := range st.courseMembersLocked(c) {
		p := st.courseProgLocked(c.ID, stu.ID, false)
		r := ReadyRow{Student: stu, Cells: []ReadyCell{}}
		sum, done := 0, 0
		for k, w := range work {
			ok, doneAt, pct, blocked := w.stateLocked(st, stu.ID, p)
			cell := ReadyCell{State: "todo", Pct: pct}
			switch {
			case ok && v.Past && doneAt > v.Lesson.At:
				cell.State, r.Late = "late", true
			case ok:
				cell.State = "done"
			case blocked:
				cell.State, r.Blocked = "blocked", true
			case pct > 0:
				cell.State = "part"
			}
			if ok {
				done++
				v.Items[k].Done++
			}
			sum += pct
			r.Cells = append(r.Cells, cell)
		}
		r.Pct = sum / len(work)
		switch {
		case done == len(work):
			r.State = "ready"
		case r.Pct >= 50:
			r.State = "near"
		case r.Pct > 0:
			r.State = "going"
		default:
			r.State = "idle"
		}
		if r.State != "ready" {
			for n, s := range before {
				w, ok := st.stepWork(s)
				if !ok || (s.OpensAt != nil && *s.OpensAt > now.UnixMilli()) {
					continue
				}
				if done, _, _, _ := w.stateLocked(st, stu.ID, p); !done {
					r.Behind = fmt.Sprintf("%d. %s", n+1, s.Title)
					break
				}
			}
		}
		v.Rows = append(v.Rows, r)
	}
	sort.SliceStable(v.Rows, func(a, b int) bool {
		x, y := v.Rows[a], v.Rows[b]
		if x.Pct != y.Pct {
			return x.Pct > y.Pct
		}
		return strings.ToLower(x.Student.Name) < strings.ToLower(y.Student.Name)
	})
	return v
}

// ===================== API =====================

// GET /api/courses/{id}/readiness?at=<dars vaqti> — at bo'lmasa, keyingi dars
func (s *Server) handleReadiness(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	at, _ := strconv.ParseInt(r.URL.Query().Get("at"), 10, 64)
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	live := s.store.Data.Courses[c.ID]
	if live == nil {
		writeErr(w, http.StatusNotFound, "Kurs topilmadi")
		return
	}
	writeJSON(w, http.StatusOK, s.store.readinessLocked(live, at, time.Now()))
}

// PUT /api/courses/{id}/readiness {at, items} — shu darsgacha nimalar qilinishi kerak; items bo'sh — yana avtomatik
func (s *Server) handleReadinessItems(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	var req struct {
		At    int64    `json:"at"`
		Items []string `json:"items"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&req); err != nil || len(req.Items) > courseMaxSteps {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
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
	lessons, _ := s.store.readyLessonsLocked(live, now)
	found := false
	for _, o := range lessons {
		found = found || o.At == req.At
	}
	if !found {
		writeErr(w, http.StatusBadRequest, "Bu dars jadvalda topilmadi, sahifani yangilang")
		return
	}
	allowed := map[string]bool{}
	for _, x := range s.store.readinessLocked(live, req.At, now).Choices {
		allowed[x.Key] = true
	}
	keys := []string{}
	for _, k := range req.Items {
		if allowed[k] {
			keys = addStr(keys, k)
		}
	}
	targets := map[string][]string{}
	old := now.AddDate(0, 0, -60).UnixMilli()
	for k, x := range live.Targets {
		if at, _ := strconv.ParseInt(k, 10, 64); at > old {
			targets[k] = x
		}
	}
	if len(keys) > 0 {
		targets[readyTargetKey(req.At)] = keys
	} else {
		delete(targets, readyTargetKey(req.At))
	}
	live.Targets = targets
	s.store.touch("course", live.ID)
	writeJSON(w, http.StatusOK, s.store.readinessLocked(live, req.At, now))
}

// POST /api/courses/{id}/readiness/remind — keyingi darsga tayyor bo'lmaganlarga shaxsiy eslatma
func (s *Server) handleReadinessRemind(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	now := time.Now()
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	live := s.store.Data.Courses[c.ID]
	if live == nil || !live.Published {
		writeErr(w, http.StatusConflict, "Avval kursni e'lon qiling")
		return
	}
	v := s.store.readinessLocked(live, 0, now)
	if len(v.Items) == 0 || v.Past {
		writeErr(w, http.StatusConflict, "Eslatadigan vazifa yo'q")
		return
	}
	if v.NudgedAt > 0 && now.Sub(time.UnixMilli(v.NudgedAt)) < readyCooldown {
		writeErr(w, http.StatusTooManyRequests, "Yaqinda eslatma yuborgansiz. Keyingisini 2 soatdan keyin yuborsangiz bo'ladi")
		return
	}
	sent := 0
	for _, row := range v.Rows {
		if row.State == "ready" || row.Student.TgID == 0 {
			continue
		}
		var sb strings.Builder
		fmt.Fprintf(&sb, "⏰ «%s»\n\n", live.Title)
		if v.Lesson != nil {
			o := v.Lesson
			if o.At > now.UnixMilli() {
				fmt.Fprintf(&sb, "Keyingi dars %s %s da. Shu darsgacha bajaring:\n", lessonDayLabel(time.UnixMilli(o.At), now), o.Start)
			} else {
				sb.WriteString("Dars boshlandi. Hali bajarilmagan ishlaringiz:\n")
			}
		} else {
			sb.WriteString("Hali bajarilmagan ishlaringiz bor:\n")
		}
		for k, cell := range row.Cells {
			if cell.State != "done" && cell.State != "late" {
				fmt.Fprintf(&sb, "• %s\n", v.Items[k].Title)
			}
		}
		if row.Behind != "" {
			fmt.Fprintf(&sb, "\nAvval shu bosqichni tugating: %s", row.Behind)
		}
		s.bot.SendPrivate(row.Student.TgID, "lesson_work", strings.TrimSpace(sb.String()), "📚 Kursni ochish", s.bot.courseLink(live.ID))
		sent++
	}
	if sent > 0 {
		if live.Reminded == nil {
			live.Reminded = map[string]string{}
		}
		live.Reminded["nudge"] = strconv.FormatInt(now.UnixMilli(), 10)
		s.store.touch("course", live.ID)
	}
	writeJSON(w, http.StatusOK, map[string]any{"sent": sent})
}
