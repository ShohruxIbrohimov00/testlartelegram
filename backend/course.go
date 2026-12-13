package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Kurslar: Telegram guruhi — onlayn kurs.
//
// O'qituvchi (guruh admini) guruh uchun kurs tuzadi: ketma-ket topshiriqlar (bosqichlar).
//   test    — guruhning savolli testi (bir/ko'p javobli, yozma, juftlash, bo'sh joy, matn...) yoki flesh-kartalar
//   lesson  — dars materiali: matn va havola (video, maqola); "O'qidim" bilan yakunlanadi
// Har bosqich uchun cheklovlar o'qituvchida:
//   PassPct  — o'tish foizi (savolli testda — eng yaxshi mashq natijasi, kartalarda — o'rganilgan kartalar ulushi)
//   MaxTries — urinishlar soni (0 — cheksiz); tugasa, o'qituvchi qo'shimcha urinish beradi
//   OpensAt  — shu vaqtgacha yopiq (masalan, haftalik dars)
// Sequential — oldingi bosqich o'tilmaguncha keyingisi qulf.
//
// Bosqich o'tilganda XP (yulduzlar bilan), kurs tugaganda katta mukofot va guruhga e'lon.
// Kurs testlari kutubxonada turadi, lekin qulflangan bosqich testini mashq qilib bo'lmaydi.
// Guruhda /test_ishlaylik — kurs tugmasi va peshqadamlar.

const (
	CourseTest   = "test"
	CourseLesson = "lesson"

	courseMaxSteps    = 100
	courseTitleMax    = 120
	courseBodyMax     = 8000
	courseAnnounceTop = 10 // tugatganlardan nechtasi guruhga e'lon qilinadi
	courseStepXP      = 15
	courseStarXP      = 5
	courseDoneXP      = 100
)

// courseNoSub: obunasiz kurs ochish yoki dars qo'shish
const courseNoSub = "Bu kurs obunaga kirmagan. Obuna bo'limida tarif tanlang, keyin davom ettirasiz."

type Course struct {
	ID         string       `json:"id"`
	GroupID    string       `json:"groupId"`
	Title      string       `json:"title"`
	Desc       string       `json:"desc,omitempty"`
	Sequential bool         `json:"sequential"`
	Published  bool         `json:"published"`
	Steps      []CourseStep `json:"steps"`
	CreatedBy  string       `json:"createdBy,omitempty"`
	CreatedAt  int64        `json:"createdAt"`
	UpdatedAt  int64        `json:"updatedAt"`
	Announced  bool         `json:"announced,omitempty"`
	// Tugatganlar tartibi (e'lon va "N-bo'lib tugatdi" uchun)
	Finishers []string `json:"finishers,omitempty"`
	// Ulangan kanallar/guruhlar: obunachilari ham kursni o'tadi, e'lonlar u yerga ham boradi
	Linked []string `json:"linked,omitempty"`
	// Bo'limlar (modullar) va haftalik dars jadvali — course_hub.go
	Sections  []CourseSection   `json:"sections,omitempty"`
	Lessons   []Lesson          `json:"lessons,omitempty"`
	Cancels   []LessonCancel    `json:"cancels,omitempty"`
	RemindMin *int              `json:"remindMin,omitempty"`
	Reminded  map[string]string `json:"reminded,omitempty"`
	// O'qituvchining o'ziga: darsdan necha daqiqa oldin, ertalabki ro'yxat oxirgi yuborilgan kun
	TeacherMin *int   `json:"teacherMin,omitempty"`
	Digest     string `json:"digest,omitempty"`
	// Darsga tayyorlik (readiness.go): dars vaqti -> o'qituvchi o'zi tanlagan ishlar
	Targets map[string][]string `json:"targets,omitempty"`
	// Kurs narxi va to'lov kartalari (course_crm.go). Joyida o'zgartirilmaydi, to'liq almashtiriladi
	Pay *CoursePay `json:"pay,omitempty"`
}

// chats: kursning asosiy guruhi va ulangan chatlar
func (c *Course) chats() []string { return append([]string{c.GroupID}, c.Linked...) }

func courseInChats(c *Course, groups []string) bool {
	for _, id := range c.chats() {
		if containsStr(groups, id) {
			return true
		}
	}
	return false
}

// courseMembersLocked: kurs chatlarining barcha a'zolari (o'quvchilar)
func (st *Store) courseMembersLocked(c *Course) []Student {
	seen := map[string]bool{}
	out := []Student{}
	for _, gid := range c.chats() {
		for _, s := range st.GetGroupMembers(gid) {
			if !seen[s.ID] {
				seen[s.ID] = true
				out = append(out, s)
			}
		}
	}
	return out
}

type CourseStep struct {
	ID       string `json:"id"`
	Kind     string `json:"kind"`
	Title    string `json:"title"`
	TestID   string `json:"testId,omitempty"`
	Body     string `json:"body,omitempty"`
	Link     string `json:"link,omitempty"`
	PassPct  int    `json:"passPct"`
	MaxTries int    `json:"maxTries,omitempty"`
	OpensAt  *int64 `json:"opensAt,omitempty"`
	// Dars materiali: kurs kanalidagi/guruhidagi post (video, PDF, rasm...) — Telegram'da ochiladi
	Media *StepMedia `json:"media,omitempty"`
	// Bo'lim (Course.Sections) va turi: dars — "solution"; test — "midterm" | "mock" | "final"
	SectionID string `json:"sectionId,omitempty"`
	Tag       string `json:"tag,omitempty"`
	// Kursga qo'shilgan vaqt (server yozadi): qaysi darsga berilganini bilish uchun
	AddedAt int64 `json:"addedAt,omitempty"`
	// Kitobdan vazifa (Kind "book", course_book.go)
	BookID string `json:"bookId,omitempty"`
	TaskID string `json:"taskId,omitempty"`
}

type StepMedia struct {
	GroupID string `json:"groupId"`
	MsgID   int64  `json:"msgId"`
	Kind    string `json:"kind"` // video | document | audio | photo | post
	Title   string `json:"title,omitempty"`
	Count   int    `json:"count,omitempty"` // albomdagi rasmlar soni
}

// CourseProgress: "kursID:o'quvchiID"
type CourseProgress struct {
	CourseID  string           `json:"courseId"`
	StudentID string           `json:"studentId"`
	Done      map[string]int64 `json:"done,omitempty"`  // bosqich -> o'tilgan vaqt
	Score     map[string]int   `json:"score,omitempty"` // bosqich -> o'tilgandagi (va keyingi eng yaxshi) foiz
	Tries     map[string]int   `json:"tries,omitempty"` // bosqich -> o'tilguncha urinishlar
	Extra     map[string]int   `json:"extra,omitempty"` // o'qituvchi bergan qo'shimcha urinishlar
	Read      map[string]int64 `json:"read,omitempty"`  // dars bosqichi "O'qidim"
	Finished  int64            `json:"finished,omitempty"`
	LastAt    int64            `json:"lastAt,omitempty"`
	Badges    map[string]int64 `json:"badges,omitempty"` // kurs nishoni -> olingan vaqt
}

func (c *Course) clone() *Course {
	x := *c
	x.Steps = append(make([]CourseStep, 0, len(c.Steps)), c.Steps...) // bo'sh kurs ham [] bo'lsin (null — ilova qulaydi)
	for i := range x.Steps {
		if v := c.Steps[i].OpensAt; v != nil {
			o := *v
			x.Steps[i].OpensAt = &o
		}
		if m := c.Steps[i].Media; m != nil {
			mm := *m
			x.Steps[i].Media = &mm
		}
	}
	x.Finishers = append([]string(nil), c.Finishers...)
	x.Linked = append([]string(nil), c.Linked...)
	x.Sections = append([]CourseSection(nil), c.Sections...)
	x.Lessons = append([]Lesson(nil), c.Lessons...)
	x.Cancels = append([]LessonCancel(nil), c.Cancels...)
	x.Reminded = cloneMap(c.Reminded)
	x.Targets = cloneMap(c.Targets)
	return &x
}

func cloneMap[K comparable, V any](m map[K]V) map[K]V {
	if m == nil {
		return nil
	}
	out := make(map[K]V, len(m))
	for k, v := range m {
		out[k] = v
	}
	return out
}

func (p *CourseProgress) clone() *CourseProgress {
	x := *p
	x.Done, x.Score, x.Tries, x.Extra, x.Read = cloneMap(p.Done), cloneMap(p.Score), cloneMap(p.Tries), cloneMap(p.Extra), cloneMap(p.Read)
	x.Badges = cloneMap(p.Badges)
	return &x
}

func newCourseID(prefix string) string {
	b := make([]byte, 5)
	_, _ = rand.Read(b)
	return prefix + hex.EncodeToString(b)
}

func courseProgKey(courseID, sid string) string { return courseID + ":" + sid }

// starsFor: 1★ — o'tdi, 2★ — 90%+, 3★ — 100%
func starsFor(pct int) int {
	switch {
	case pct >= 100:
		return 3
	case pct >= 90:
		return 2
	}
	return 1
}

// ===================== Holat hisobi =====================

// StepView: o'quvchi ko'radigan bosqich holati
type StepView struct {
	CourseStep
	State     string `json:"state"` // done | open | locked | blocked | soon
	Why       string `json:"why,omitempty"`
	Best      int    `json:"best"`  // eng yaxshi natija (foiz)
	Stars     int    `json:"stars"` // o'tilgan bo'lsa 1..3
	Tries     int    `json:"tries"`
	TriesLeft int    `json:"triesLeft"` // -1 — cheksiz
	Questions int    `json:"questions,omitempty"`
	Mode      string `json:"mode,omitempty"`
	Missing   bool   `json:"missing,omitempty"`  // test o'chirilgan
	MediaURL  string `json:"mediaUrl,omitempty"` // dars materiali posti (Telegram'da ochiladi)
	// Kitobdan vazifa: sahifalar va muddat
	From int   `json:"from,omitempty"`
	To   int   `json:"to,omitempty"`
	Due  int64 `json:"due,omitempty"`
}

func (st *Store) courseProgLocked(courseID, sid string, create bool) *CourseProgress {
	key := courseProgKey(courseID, sid)
	p := st.Data.CourseProg[key]
	if p == nil && create {
		p = &CourseProgress{CourseID: courseID, StudentID: sid}
		st.Data.CourseProg[key] = p
	}
	if p != nil {
		if p.Done == nil {
			p.Done = map[string]int64{}
		}
		if p.Score == nil {
			p.Score = map[string]int{}
		}
		if p.Tries == nil {
			p.Tries = map[string]int{}
		}
		if p.Extra == nil {
			p.Extra = map[string]int{}
		}
		if p.Read == nil {
			p.Read = map[string]int64{}
		}
	}
	return p
}

// stepResultLocked: bosqich bo'yicha o'quvchining hozirgi natijasi (foiz) va biror urinish bo'lganmi
func (st *Store) stepResultLocked(s CourseStep, sid string, p *CourseProgress) (pct int, tried bool) {
	switch s.Kind {
	case CourseLesson:
		if p != nil && p.Read[s.ID] > 0 {
			return 100, true
		}
		return 0, false
	case CourseBook:
		if st.bookStepDoneLocked(s, sid) > 0 {
			return 100, true
		}
		return 0, false
	}
	t := st.testByIDLocked(s.TestID)
	if t == nil {
		return 0, false
	}
	if t.Mode == ModeCards {
		cs := st.Data.Cards[s.TestID+":"+sid]
		if cs == nil {
			return 0, false
		}
		n := len(st.GetBank(t.ID, t.Questions))
		if n == 0 {
			return 0, cs.Opens > 0
		}
		return pctOf(len(cs.Known), n), cs.Opens > 0 || len(cs.Known) > 0
	}
	ps := st.Data.Practice[s.TestID+":"+sid]
	if ps == nil || ps.Attempts == 0 {
		return 0, false
	}
	return ps.Best, true
}

func stepPassed(s CourseStep, pct int, tried bool) bool {
	if !tried {
		return false
	}
	return pct >= s.PassPct
}

// courseViewLocked: bosqichlar holati. Hisoblashdan oldin syncCourseLocked chaqirilgan bo'lishi kerak.
func (st *Store) courseViewLocked(c *Course, sid string, now int64) []StepView {
	p := st.courseProgLocked(c.ID, sid, false)
	out := make([]StepView, 0, len(c.Steps))
	prevDone := true
	for _, s := range c.Steps {
		v := StepView{CourseStep: s, TriesLeft: -1}
		if s.Kind == CourseLesson {
			v.Body, v.Link = s.Body, s.Link
			if s.Media != nil {
				if g, ok := st.groupLocked(s.Media.GroupID); ok {
					v.MediaURL = postLink(g.TgChatID, s.Media.MsgID, "")
				}
			}
		}
		if s.Kind == CourseTest {
			if t := st.testByIDLocked(s.TestID); t != nil {
				v.Questions, v.Mode = t.Questions, string(t.Mode)
			} else {
				v.Missing = true
			}
		}
		if s.Kind == CourseBook {
			if _, t := st.bookTaskLocked(s.BookID, s.TaskID); t != nil {
				v.From, v.To, v.Due = t.From, t.To, t.Due
			}
		}
		pct, _ := st.stepResultLocked(s, sid, p)
		v.Best = pct
		done := p != nil && p.Done[s.ID] > 0
		if p != nil {
			v.Tries = p.Tries[s.ID]
			if sc, ok := p.Score[s.ID]; ok && sc > v.Best {
				v.Best = sc
			}
		}
		if s.MaxTries > 0 && !done {
			extra := 0
			if p != nil {
				extra = p.Extra[s.ID]
			}
			v.TriesLeft = s.MaxTries + extra - v.Tries
			if v.TriesLeft < 0 {
				v.TriesLeft = 0
			}
		}
		switch {
		case done:
			v.State, v.Stars = "done", starsFor(v.Best)
		case s.OpensAt != nil && *s.OpensAt > now:
			v.State, v.Why = "soon", "Ochiladi: "+DeadlineLabel(*s.OpensAt)
		case s.Kind == CourseBook: // muddatli uy ishi oldingi bosqichni kutmaydi
			v.State = "open"
		case c.Sequential && !prevDone:
			v.State, v.Why = "locked", "Avval oldingi topshiriqni bajaring"
		case v.Missing:
			v.State, v.Why = "locked", "Topshiriq o'chirilgan — o'qituvchiga yozing"
		case v.TriesLeft == 0:
			v.State, v.Why = "blocked", "Urinishlar tugadi — o'qituvchi qo'shimcha urinish berishi mumkin"
		default:
			v.State = "open"
		}
		// O'chirilgan test ketma-ketlikni to'xtatmaydi (o'quvchi aybsiz qolib ketmasin)
		if !done && !v.Missing {
			prevDone = false
		}
		out = append(out, v)
	}
	return out
}

// CourseGain: bitta hodisadan keyingi kurs yangiliklari (frontend tabrik ko'rsatadi)
type CourseGain struct {
	CourseID  string   `json:"courseId"`
	Title     string   `json:"title"`
	StepID    string   `json:"stepId,omitempty"`
	StepTitle string   `json:"stepTitle,omitempty"`
	PassPct   int      `json:"passPct"`
	Passed    bool     `json:"passed"`             // shu bosqich (endi yoki oldin) o'tilgan
	JustDone  []string `json:"justDone,omitempty"` // shu hodisada o'tilgan bosqichlar nomlari
	Stars     int      `json:"stars,omitempty"`
	Next      string   `json:"next,omitempty"` // endi ochilgan keyingi bosqich
	NextID    string   `json:"nextId,omitempty"`
	TriesLeft int      `json:"triesLeft"`
	Finished  bool     `json:"finished,omitempty"` // kurs shu hodisada tugadi
	Place     int      `json:"place,omitempty"`    // nechanchi bo'lib tugatdi
	Done      int      `json:"done"`
	Total     int      `json:"total"`
	Game      *Gains   `json:"game,omitempty"`
}

// syncCourseLocked: shartlari bajarilgan ochiq bosqichlarni "o'tildi" deb belgilaydi, XP beradi.
// Kurs e'lon qilinmagan bo'lsa yoki o'quvchi guruh a'zosi bo'lmasa chaqirilmaydi.
func (st *Store) syncCourseLocked(c *Course, sid string, bot *BotNotifier, now time.Time) *CourseGain {
	nowMs := now.UnixMilli()
	p := st.courseProgLocked(c.ID, sid, false)
	if p == nil { // faoliyat bo'lmaguncha yozuv yaratilmaydi
		p = &CourseProgress{CourseID: c.ID, StudentID: sid, Done: map[string]int64{}, Score: map[string]int{},
			Tries: map[string]int{}, Extra: map[string]int{}, Read: map[string]int64{}}
	}
	g := &CourseGain{CourseID: c.ID, Title: c.Title, TriesLeft: -1, Total: len(c.Steps)}
	prevDone := true
	newly, books, stars3, starsSum := 0, 0, 0, 0
	for _, s := range c.Steps {
		done := p.Done[s.ID] > 0
		pct, tried := st.stepResultLocked(s, sid, p)
		if done {
			if pct > p.Score[s.ID] { // keyin yaxshilangan natija yulduzlarni oshiradi
				p.Score[s.ID] = pct
			}
			continue
		}
		missing := s.Kind == CourseTest && st.testByIDLocked(s.TestID) == nil
		open := (!c.Sequential || prevDone || s.Kind == CourseBook) && (s.OpensAt == nil || *s.OpensAt <= nowMs) && !missing
		if open && stepPassed(s, pct, tried) {
			p.Done[s.ID] = nowMs
			p.Score[s.ID] = pct
			newly++
			if s.Kind == CourseBook {
				books++
				g.JustDone = append(g.JustDone, s.Title)
				continue
			}
			sc := starsFor(pct)
			starsSum += sc
			if sc == 3 {
				stars3++
			}
			g.JustDone = append(g.JustDone, s.Title)
			continue
		}
		if !missing {
			if open && g.Next == "" && newly > 0 {
				g.Next, g.NextID = s.Title, s.ID
			}
			prevDone = false
		}
	}
	for _, s := range c.Steps {
		if p.Done[s.ID] > 0 {
			g.Done++
		}
	}
	allDone := g.Done == len(c.Steps) && len(c.Steps) > 0
	if newly == 0 && (!allDone || p.Finished > 0) {
		return g
	}
	st.Data.CourseProg[courseProgKey(c.ID, sid)] = p
	p.LastAt = nowMs
	xp := (newly-books)*courseStepXP + starsSum*courseStarXP
	ev := GameEvent{Kind: "course", Steps: newly - books, Stars3: stars3, XP: xp, Groups: []string{c.GroupID}, At: now}
	if allDone && p.Finished == 0 {
		p.Finished = nowMs
		g.Finished = true
		ev.CourseDone = true
		ev.XP += courseDoneXP
		c.Finishers = append(c.Finishers, sid)
		g.Place = len(c.Finishers)
		st.touch("course", c.ID)
		if bot != nil && g.Place <= courseAnnounceTop {
			name := "O'quvchi"
			if stu, ok := st.studentLocked(sid); ok {
				name = maskName(stu.Name)
			}
			medal := map[int]string{1: "🥇", 2: "🥈", 3: "🥉"}[g.Place]
			if medal == "" {
				medal = "🎓"
			}
			bot.recordAndSend(c.chats(), "course_finished",
				fmt.Sprintf("%s %s «%s» kursini %d-bo'lib tugatdi! Tabriklaymiz 🎉", medal, name, c.Title, g.Place),
				"📚 Kursni ochish", bot.courseLink(c.ID))
		}
	}
	if t := st.groupSubjectLocked(c.GroupID); t != "" {
		ev.Subject = t
	}
	g.Game = st.awardLocked(sid, ev)
	st.touch("courseprog", courseProgKey(c.ID, sid))
	return g
}

func (st *Store) groupSubjectLocked(gid string) string {
	if g, ok := st.groupLocked(gid); ok {
		return g.Subject
	}
	return ""
}

// coursesWithTestLocked: test qatnashgan e'lon qilingan kurslar (o'quvchi a'zo bo'lgan guruhlarda)
func (st *Store) coursesWithTestLocked(testID string, groups []string) []*Course {
	out := []*Course{}
	for _, c := range st.Data.Courses {
		if !c.Published || !courseInChats(c, groups) {
			continue
		}
		for _, s := range c.Steps {
			if s.Kind == CourseTest && s.TestID == testID {
				out = append(out, c)
				break
			}
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt < out[j].CreatedAt })
	return out
}

// memberGroupsLocked: o'quvchi a'zo (admin emas) bo'lgan guruhlar
func (st *Store) memberGroupsLocked(sid string) []string {
	out := []string{}
	for gid, role := range st.Data.Memberships[sid] {
		if role == MemberMember {
			out = append(out, gid)
		}
	}
	return out
}

// courseGateLocked: test o'quvchi uchun kurs ichida qulflanganmi. Bo'sh satr — ochiq.
// Test bir nechta kursda bo'lsa — biror kursda ochiq bo'lsa yetarli.
func (st *Store) courseGateLocked(testID, sid string, now int64) (string, string) {
	cs := st.coursesWithTestLocked(testID, st.memberGroupsLocked(sid))
	if len(cs) == 0 {
		return "", ""
	}
	why, cid := "", ""
	for _, c := range cs {
		for _, v := range st.courseViewLocked(c, sid, now) {
			if v.Kind != CourseTest || v.TestID != testID {
				continue
			}
			if v.State == "open" || v.State == "done" {
				return "", ""
			}
			if why == "" {
				why, cid = v.Why, c.ID
			}
		}
	}
	return why, cid
}

// courseAttemptLocked: mashq topshirilganda (natija yozilgandan keyin) — urinish va bosqich holati
func (st *Store) courseAttemptLocked(t Test, sid string, bot *BotNotifier, now time.Time, countTry bool) *CourseGain {
	cs := st.coursesWithTestLocked(t.ID, st.memberGroupsLocked(sid))
	var out *CourseGain
	for _, c := range cs {
		// Urinish faqat ochiq va hali o'tilmagan bosqichga yoziladi
		before := st.courseViewLocked(c, sid, now.UnixMilli())
		var step *StepView
		for i := range before {
			if before[i].Kind == CourseTest && before[i].TestID == t.ID {
				step = &before[i]
				break
			}
		}
		if step == nil || (step.State != "open" && step.State != "done") {
			continue
		}
		if countTry && step.State == "open" {
			p := st.courseProgLocked(c.ID, sid, true)
			p.Tries[step.ID]++
			p.LastAt = now.UnixMilli()
			st.touch("courseprog", courseProgKey(c.ID, sid))
		}
		g := st.syncCourseLocked(c, sid, bot, now)
		g.StepID, g.StepTitle, g.PassPct = step.ID, step.Title, step.PassPct
		for _, v := range st.courseViewLocked(c, sid, now.UnixMilli()) {
			if v.ID == step.ID {
				g.Passed = v.State == "done"
				g.Stars = v.Stars
				g.TriesLeft = v.TriesLeft
			}
		}
		if out == nil {
			out = g
		}
	}
	return out
}

// ===================== Ro'yxat va ko'rinishlar =====================

type CourseSummary struct {
	Course   Course `json:"course"`
	Done     int    `json:"done"`
	Total    int    `json:"total"`
	Stars    int    `json:"stars"`
	Finished bool   `json:"finished,omitempty"`
	Next     string `json:"next,omitempty"`
	Teacher  string `json:"teacher,omitempty"` // o'quvchida bir nechta o'qituvchining kursi bo'lishi mumkin
	// O'qituvchi uchun
	Started   int `json:"started,omitempty"`
	Finishers int `json:"finishers,omitempty"`
	AvgPct    int `json:"avgPct,omitempty"`
	Pending   int `json:"pending,omitempty"` // makonga qo'shilish so'rovlari
	Books     int `json:"books,omitempty"`
	Homework  int `json:"homework,omitempty"` // muddati o'tmagan kitob vazifalari
	// Shu va keyingi hafta darslari (dushanbadan)
	Lessons []CourseOcc `json:"lessons,omitempty"`
}

type CourseLeader struct {
	Rank     int    `json:"rank"`
	Student  string `json:"studentId"`
	Name     string `json:"name"`
	Done     int    `json:"done"`
	Stars    int    `json:"stars"`
	Finished int64  `json:"finished,omitempty"`
	Me       bool   `json:"me,omitempty"`
}

// courseLeadersLocked: bosqichlar, keyin yulduzlar, keyin kim oldin tugatgan
func (st *Store) courseLeadersLocked(c *Course, me string) []CourseLeader {
	members := map[string]Student{}
	for _, s := range st.courseMembersLocked(c) {
		members[s.ID] = s
	}
	rows := []CourseLeader{}
	for key, p := range st.Data.CourseProg {
		if !strings.HasPrefix(key, c.ID+":") {
			continue
		}
		stu, ok := members[p.StudentID]
		if !ok {
			continue
		}
		r := CourseLeader{Student: p.StudentID, Name: stu.Name, Finished: p.Finished, Me: p.StudentID == me}
		for _, s := range c.Steps {
			if p.Done[s.ID] > 0 {
				r.Done++
				r.Stars += starsFor(p.Score[s.ID])
			}
		}
		if r.Done > 0 {
			rows = append(rows, r)
		}
	}
	sort.SliceStable(rows, func(i, j int) bool {
		a, b := rows[i], rows[j]
		if a.Done != b.Done {
			return a.Done > b.Done
		}
		if a.Stars != b.Stars {
			return a.Stars > b.Stars
		}
		if a.Finished != b.Finished {
			if a.Finished == 0 || b.Finished == 0 {
				return a.Finished != 0
			}
			return a.Finished < b.Finished
		}
		return a.Name < b.Name
	})
	for i := range rows {
		rows[i].Rank = i + 1
	}
	return rows
}

func (st *Store) courseSummaryLocked(c *Course, sid string, now int64) CourseSummary {
	sum := CourseSummary{Course: *c.clone(), Total: len(c.Steps)}
	sum.Course.Finishers = nil
	if t, ok := st.studentLocked(c.CreatedBy); ok {
		sum.Teacher = t.Name
	}
	for _, v := range st.courseViewLocked(c, sid, now) {
		if v.State == "done" {
			sum.Done++
			sum.Stars += v.Stars
		} else if sum.Next == "" && v.State == "open" {
			sum.Next = v.Title
		}
	}
	if p := st.courseProgLocked(c.ID, sid, false); p != nil && p.Finished > 0 {
		sum.Finished = true
	}
	sum.Lessons = st.courseLessonsLocked(c, weekStart(time.UnixMilli(now)), 14)
	return sum
}

func (st *Store) courseTeacherSummaryLocked(c *Course) CourseSummary {
	sum := CourseSummary{Course: *c.clone(), Total: len(c.Steps), Finishers: len(c.Finishers)}
	sum.Course.Finishers = nil
	members := map[string]bool{}
	for _, s := range st.courseMembersLocked(c) {
		members[s.ID] = true
	}
	total := 0
	for key, p := range st.Data.CourseProg {
		if !strings.HasPrefix(key, c.ID+":") || !members[p.StudentID] {
			continue
		}
		n := 0
		for _, s := range c.Steps {
			if p.Done[s.ID] > 0 {
				n++
			}
		}
		if n > 0 || len(p.Tries) > 0 || len(p.Read) > 0 {
			sum.Started++
			total += pctOf(n, len(c.Steps))
		}
	}
	if sum.Started > 0 {
		sum.AvgPct = int(math.Round(float64(total) / float64(sum.Started)))
	}
	now := time.Now()
	sum.Lessons = st.courseLessonsLocked(c, weekStart(now), 14)
	for _, b := range st.courseBooksLocked(c) {
		sum.Books++
		for _, t := range b.Tasks {
			if t.Due == 0 || t.Due > now.UnixMilli() {
				sum.Homework++
			}
		}
	}
	if sp := st.courseSpaceLocked(c); sp != nil {
		for _, m := range sp.Members {
			if m.Status == SpacePending {
				sum.Pending++
			}
		}
	}
	return sum
}

// ===================== Ruxsatlar =====================

func (s *Server) courseByID(id string) (*Course, Group, bool) {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	c := s.store.Data.Courses[id]
	if c == nil {
		return nil, Group{}, false
	}
	g, ok := s.store.groupLocked(c.GroupID)
	if !ok {
		return nil, Group{}, false
	}
	return c.clone(), g, true
}

// ===================== HTTP =====================

// GET /api/groups/{id}/courses — admin: barcha kurslar statistikasi bilan; a'zo: e'lon qilinganlar va progress
func (s *Server) handleGroupCourses(w http.ResponseWriter, r *http.Request) {
	gs := s.groupsByID([]string{r.PathValue("id")})
	if len(gs) == 0 {
		writeErr(w, http.StatusNotFound, "Guruh topilmadi")
		return
	}
	me := identityFrom(r)
	role := s.members.Status(gs[0], me)
	if role == MemberNone {
		writeErr(w, http.StatusForbidden, "Siz bu guruh a'zosi emassiz")
		return
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	now := time.Now().UnixMilli()
	out := []CourseSummary{}
	for _, c := range s.store.sortedCoursesLocked(gs[0].ID) {
		if role == MemberAdmin {
			if c.GroupID == gs[0].ID {
				out = append(out, s.store.courseTeacherSummaryLocked(c))
			}
		} else if c.Published {
			out = append(out, s.store.courseSummaryLocked(c, me.StudentID, now))
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"courses": out, "admin": role == MemberAdmin})
}

func (st *Store) sortedCoursesLocked(gid string) []*Course {
	out := []*Course{}
	for _, c := range st.Data.Courses {
		if c.GroupID == gid || containsStr(c.Linked, gid) {
			out = append(out, c)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt < out[j].CreatedAt })
	return out
}

// GET /api/courses — o'quvchining barcha guruhlaridagi e'lon qilingan kurslar (bosh sahifa uchun)
func (s *Server) handleMyCourses(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	_, memberGroups := s.myGroups(me)
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	now := time.Now()
	out := []CourseSummary{}
	seen := map[string]bool{}
	for _, g := range memberGroups {
		for _, c := range s.store.sortedCoursesLocked(g.ID) {
			if !c.Published || seen[c.ID] {
				continue
			}
			seen[c.ID] = true
			s.store.syncCourseLocked(c, me.StudentID, s.bot, now)
			out = append(out, s.store.courseSummaryLocked(c, me.StudentID, now.UnixMilli()))
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"courses": out})
}

type courseReq struct {
	Title      *string          `json:"title"`
	Desc       *string          `json:"desc"`
	Sequential *bool            `json:"sequential"`
	Steps      *[]CourseStep    `json:"steps"`
	Linked     *[]string        `json:"linked"`
	Sections   *[]CourseSection `json:"sections"`
}

// POST /api/groups/{id}/courses — yangi kurs (admin)
func (s *Server) handleCreateCourse(w http.ResponseWriter, r *http.Request) {
	gs := s.groupsByID([]string{r.PathValue("id")})
	if len(gs) == 0 {
		writeErr(w, http.StatusNotFound, "Guruh topilmadi")
		return
	}
	g := gs[0]
	me := identityFrom(r)
	if s.members.Status(g, me) != MemberAdmin {
		writeErr(w, http.StatusForbidden, "Kursni faqat guruh adminlari tuzadi")
		return
	}
	if g.Staff {
		writeErr(w, http.StatusBadRequest, "Xodimlar guruhida kurs bo'lmaydi")
		return
	}
	var req courseReq
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	now := time.Now().UnixMilli()
	c := &Course{ID: newCourseID("k"), GroupID: g.ID, Sequential: true, CreatedBy: me.StudentID, CreatedAt: now, UpdatedAt: now}
	if req.Linked == nil { // makondagi yopiq kanal/guruh kursga o'zi ulanadi
		s.store.mu.RLock()
		if sp := s.store.spaceOfChatLocked(g.ID); sp != nil && containsStr(sp.closed(), g.ID) {
			ids := sp.closed()
			req.Linked = &ids
		}
		s.store.mu.RUnlock()
	}
	if req.Linked != nil {
		if msg := s.checkLinked(c, *req.Linked, me); msg != "" {
			writeErr(w, http.StatusBadRequest, msg)
			return
		}
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	if code, msg := s.applyCourseReqLocked(c, req, me); msg != "" {
		writeErr(w, code, msg)
		return
	}
	if c.Title == "" {
		writeErr(w, http.StatusBadRequest, "Kurs nomini yozing")
		return
	}
	if msg := s.store.chatsBusyLocked(c.chats(), c.ID); msg != "" {
		writeErr(w, http.StatusConflict, msg)
		return
	}
	// Kurs ochishning o'zi bepul haftani boshlamaydi (u birinchi dars yoki testdan boshlanadi)
	if !s.store.canCourseLocked(me.StudentID, g.ID, now) {
		writeErr(w, http.StatusPaymentRequired, s.store.noCourseMsg(me.StudentID, now))
		return
	}
	if !s.store.canTrialLocked(me.StudentID, g.ID, now) {
		s.store.bindCourseLocked(me.StudentID, g.ID, now)
	}
	s.store.syncBookStepsLocked(c)
	s.store.Data.Courses[c.ID] = c
	s.store.touch("course", c.ID)
	writeJSON(w, http.StatusCreated, s.store.courseTeacherSummaryLocked(c))
}

// applyCourseReqLocked: so'rovdagi maydonlarni tekshirib kursga yozadi
func (s *Server) applyCourseReqLocked(c *Course, req courseReq, me Identity) (int, string) {
	if req.Title != nil {
		t := strings.TrimSpace(*req.Title)
		if len([]rune(t)) > courseTitleMax {
			return http.StatusBadRequest, "Kurs nomi juda uzun"
		}
		if t == "" {
			return http.StatusBadRequest, "Kurs nomini yozing"
		}
		c.Title = t
	}
	if req.Desc != nil {
		d := strings.TrimSpace(*req.Desc)
		if len([]rune(d)) > 1000 {
			return http.StatusBadRequest, "Tavsif 1000 belgidan oshmasin"
		}
		c.Desc = d
	}
	if req.Sequential != nil {
		c.Sequential = *req.Sequential
	}
	if req.Linked != nil { // ruxsat handler'da (lock'dan oldin) tekshirilgan
		c.Linked = []string{}
		for _, id := range *req.Linked {
			if id != c.GroupID && !containsStr(c.Linked, id) {
				c.Linked = append(c.Linked, id)
			}
		}
		s.store.inheritSubjectLocked(c)
	}
	if req.Sections != nil {
		if len(*req.Sections) > courseMaxSections {
			return http.StatusBadRequest, fmt.Sprintf("Kursda ko'pi bilan %d ta bo'lim", courseMaxSections)
		}
		secs, ids := []CourseSection{}, map[string]bool{}
		for _, x := range *req.Sections {
			x.Title = strings.TrimSpace(x.Title)
			if x.Title == "" || len([]rune(x.Title)) > courseTitleMax {
				return http.StatusBadRequest, "Bo'lim nomi 1–120 belgi bo'lsin"
			}
			if x.ID == "" || len(x.ID) > 24 || ids[x.ID] {
				x.ID = newCourseID("m")
			}
			ids[x.ID] = true
			secs = append(secs, x)
		}
		c.Sections = secs
		if req.Steps == nil { // o'chirilgan bo'limdagi bosqichlar bo'limsiz qoladi
			for i := range c.Steps {
				if !ids[c.Steps[i].SectionID] {
					c.Steps[i].SectionID = ""
				}
			}
		}
	}
	if req.Steps == nil {
		c.sortSections()
		return 0, ""
	}
	secOK := map[string]bool{}
	for _, x := range c.Sections {
		secOK[x.ID] = true
	}
	steps := *req.Steps
	if len(steps) > courseMaxSteps {
		return http.StatusBadRequest, fmt.Sprintf("Kursda ko'pi bilan %d ta topshiriq", courseMaxSteps)
	}
	seen := map[string]bool{}
	seenTest := map[string]bool{}
	added, nowMs := map[string]int64{}, time.Now().UnixMilli()
	for _, x := range c.Steps {
		added[x.ID] = x.AddedAt
	}
	out := make([]CourseStep, 0, len(steps))
	for i, st := range steps {
		n := i + 1
		st.Title = strings.TrimSpace(st.Title)
		if !secOK[st.SectionID] {
			st.SectionID = ""
		}
		if (st.Kind == CourseLesson && !lessonTags[st.Tag]) || (st.Kind == CourseTest && !testTags[st.Tag]) {
			return http.StatusBadRequest, fmt.Sprintf("%d-topshiriq: noma'lum yorliq", n)
		}
		if st.ID == "" || seen[st.ID] || len(st.ID) > 24 {
			st.ID = newCourseID("s")
		}
		seen[st.ID] = true
		if at, ok := added[st.ID]; ok {
			st.AddedAt = at
		} else {
			st.AddedAt = nowMs
		}
		if st.PassPct < 0 || st.PassPct > 100 {
			return http.StatusBadRequest, fmt.Sprintf("%d-topshiriq: o'tish foizi 0–100", n)
		}
		if st.MaxTries < 0 || st.MaxTries > 50 {
			return http.StatusBadRequest, fmt.Sprintf("%d-topshiriq: urinishlar 0–50", n)
		}
		switch st.Kind {
		case CourseTest:
			t := s.store.testByIDLocked(st.TestID)
			if t == nil || !containsStr(t.GroupIDs, c.GroupID) {
				return http.StatusBadRequest, fmt.Sprintf("%d-topshiriq: test bu guruhda topilmadi", n)
			}
			if seenTest[t.ID] {
				return http.StatusBadRequest, fmt.Sprintf("«%s» testi kursda ikki marta", t.Title)
			}
			seenTest[t.ID] = true
			if msg := courseTestAllowed(*t); msg != "" {
				return http.StatusBadRequest, fmt.Sprintf("%d-topshiriq: %s", n, msg)
			}
			if !t.Library { // kurs testi kutubxonada turadi (mashq orqali ishlanadi)
				if !t.Charged {
					if msg := s.store.chargeTestLocked(me, t.GroupIDs, time.Now().UnixMilli(), true); msg != "" {
						return http.StatusPaymentRequired, msg
					}
					t.Charged = true
				}
				t.Library = true
				s.store.touch("test", t.ID)
			}
			if st.Title == "" {
				st.Title = t.Title
			}
			st.Body, st.Link, st.Media, st.BookID, st.TaskID = "", "", nil, "", ""
		case CourseLesson:
			st.TestID, st.MaxTries, st.PassPct, st.BookID, st.TaskID = "", 0, 0, "", ""
			if st.Media != nil {
				m := *st.Media
				st.Media = &m
			}
			st.Body = strings.TrimSpace(st.Body)
			if len([]rune(st.Body)) > courseBodyMax {
				return http.StatusBadRequest, fmt.Sprintf("%d-dars matni juda uzun", n)
			}
			st.Link = strings.TrimSpace(st.Link)
			// Kurs kanali/guruhi posti havolasi — material sifatida (Telegram'da ochiladi)
			if m := postLinkRe.FindStringSubmatch(st.Link); m != nil && st.Media == nil {
				if g, ok := s.store.chatByInternalLocked(m[1]); ok && containsStr(c.chats(), g.ID) {
					msg, _ := strconv.ParseInt(m[2], 10, 64)
					st.Media = &StepMedia{GroupID: g.ID, MsgID: msg, Kind: "post"}
					st.Link = ""
				}
			}
			if st.Media != nil {
				if !containsStr(c.chats(), st.Media.GroupID) || st.Media.MsgID <= 0 {
					return http.StatusBadRequest, fmt.Sprintf("%d-dars: material kurs kanali yoki guruhidan bo'lsin", n)
				}
				if mt := s.store.Data.Materials[materialKey(st.Media.GroupID, st.Media.MsgID)]; mt != nil {
					st.Media.Kind, st.Media.Title, st.Media.Count = mt.Kind, mt.Title, mt.photoCount()
				} else if st.Media.Kind == "" {
					st.Media.Kind = "post"
				}
				if r := []rune(st.Media.Title); len(r) > 120 {
					st.Media.Title = string(r[:120])
				}
			}
			if st.Link != "" {
				u, err := url.Parse(st.Link)
				if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" {
					return http.StatusBadRequest, fmt.Sprintf("%d-dars: havola https:// bilan boshlansin", n)
				}
			}
			if st.Title == "" {
				return http.StatusBadRequest, fmt.Sprintf("%d-dars nomini yozing", n)
			}
			if st.Body == "" && st.Link == "" && st.Media == nil {
				return http.StatusBadRequest, fmt.Sprintf("«%s»: dars matni, video/fayl yoki havola kerak", st.Title)
			}
		case CourseBook: // nomi, muddati va o'chirilishi kitobda boshqariladi (syncBookStepsLocked)
			_, t := s.store.bookTaskLocked(st.BookID, st.TaskID)
			if t == nil {
				continue
			}
			st = CourseStep{ID: st.ID, Kind: CourseBook, Title: t.Title, BookID: st.BookID, TaskID: st.TaskID, SectionID: st.SectionID, AddedAt: t.At}
		default:
			return http.StatusBadRequest, fmt.Sprintf("%d-topshiriq turi noma'lum", n)
		}
		if len([]rune(st.Title)) > courseTitleMax {
			return http.StatusBadRequest, fmt.Sprintf("%d-topshiriq nomi juda uzun", n)
		}
		out = append(out, st)
	}
	c.Steps = out
	c.sortSections()
	s.store.syncBookStepsLocked(c)
	return 0, ""
}

// inheritSubjectLocked: ulangan kanalning fani tanlanmagan bo'lsa, kurs guruhining fani yoziladi
// (imtihon ikkalasiga birga chiqariladi, test esa bitta fandan bo'ladi)
func (st *Store) inheritSubjectLocked(c *Course) {
	subj := st.groupSubjectLocked(c.GroupID)
	if subj == "" {
		return
	}
	for i := range st.Data.Groups {
		if g := &st.Data.Groups[i]; g.Subject == "" && containsStr(c.Linked, g.ID) {
			g.Subject = subj
			_ = st.save()
		}
	}
}

func courseTestAllowed(t Test) string {
	switch {
	case t.Format != "":
		return "imtihon formatidagi test kursga qo'shilmaydi"
	case t.Mode == ModeSheet:
		return "javoblar varag'i testi kursga qo'shilmaydi"
	case t.Questions == 0:
		return "savolsiz test"
	case t.Mode == ModeCards:
		if t.Status == StatusScheduled {
			return "rejadagi kartalar to'plami"
		}
		return ""
	case t.Status == StatusActive || t.Status == StatusScheduled:
		return "test hozir rasmiy o'tkazilyapti — yakunlangach qo'shing"
	}
	return ""
}

// GET /api/courses/{id} — admin: tuzilma, testlar va o'quvchilar progressi; a'zo: bosqichlar holati
func (s *Server) handleGetCourse(w http.ResponseWriter, r *http.Request) {
	c, g, ok := s.courseByID(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "Kurs topilmadi")
		return
	}
	me := identityFrom(r)
	role := s.courseRole(c, g, me)
	now := time.Now()
	switch role {
	case MemberNone:
		writeJSON(w, http.StatusOK, map[string]any{"state": "notmember", "group": g.Name})
		return
	case MemberMember:
		if !c.Published {
			writeJSON(w, http.StatusOK, map[string]any{"state": "draft"})
			return
		}
		s.store.mu.Lock()
		defer s.store.mu.Unlock()
		live := s.store.Data.Courses[c.ID]
		if live == nil {
			writeErr(w, http.StatusNotFound, "Kurs topilmadi")
			return
		}
		gain := s.store.syncCourseLocked(live, me.StudentID, s.bot, now)
		resp := map[string]any{
			"state":   "ok",
			"course":  s.store.courseSummaryLocked(live, me.StudentID, now.UnixMilli()),
			"steps":   s.store.courseViewLocked(live, me.StudentID, now.UnixMilli()),
			"leaders": topLeaders(s.store.courseLeadersLocked(live, me.StudentID), 10),
			"group":   g.Name,
			"hub":     s.store.courseHubLocked(live, me.StudentID, false, now),
		}
		if len(gain.JustDone) > 0 || gain.Finished {
			resp["gain"] = gain
		}
		writeJSON(w, http.StatusOK, resp)
		return
	}
	// Admin
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	live := s.store.Data.Courses[c.ID]
	if live == nil {
		writeErr(w, http.StatusNotFound, "Kurs topilmadi")
		return
	}
	tests := []Test{}
	for _, t := range s.store.Data.Tests {
		if containsStr(t.GroupIDs, g.ID) && courseTestAllowed(t) == "" && !t.LiveAuto {
			tests = append(tests, t)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"state":    "admin",
		"course":   s.store.courseTeacherSummaryLocked(live),
		"tests":    tests,
		"students": s.store.courseMatrixLocked(live, now.UnixMilli()),
		"group":    g.Name,
		"hub":      s.store.courseHubLocked(live, me.StudentID, true, now),
	})
}

func topLeaders(rows []CourseLeader, n int) []CourseLeader {
	out := []CourseLeader{}
	for i, r := range rows {
		if i < n || r.Me {
			out = append(out, r)
		}
	}
	return out
}

// CourseStudentRow: o'qituvchi jadvali — har o'quvchining bosqichlar holati
type CourseStudentRow struct {
	Student Student       `json:"student"`
	Done    int           `json:"done"`
	Stars   int           `json:"stars"`
	Steps   []StudentCell `json:"steps"`
	LastAt  int64         `json:"lastAt,omitempty"`
}

type StudentCell struct {
	State     string `json:"state"`
	Best      int    `json:"best"`
	Tries     int    `json:"tries"`
	TriesLeft int    `json:"triesLeft"`
}

func (st *Store) courseMatrixLocked(c *Course, now int64) []CourseStudentRow {
	rows := []CourseStudentRow{}
	for _, stu := range st.courseMembersLocked(c) {
		row := CourseStudentRow{Student: stu, Steps: []StudentCell{}}
		for _, v := range st.courseViewLocked(c, stu.ID, now) {
			row.Steps = append(row.Steps, StudentCell{State: v.State, Best: v.Best, Tries: v.Tries, TriesLeft: v.TriesLeft})
			if v.State == "done" {
				row.Done++
				row.Stars += v.Stars
			}
		}
		if p := st.courseProgLocked(c.ID, stu.ID, false); p != nil {
			row.LastAt = p.LastAt
		}
		rows = append(rows, row)
	}
	sort.SliceStable(rows, func(i, j int) bool {
		if rows[i].Done != rows[j].Done {
			return rows[i].Done > rows[j].Done
		}
		return rows[i].Student.Name < rows[j].Student.Name
	})
	return rows
}

// courseAdmin: kursni topadi va so'rovchi guruh admini ekanini tekshiradi
func (s *Server) courseAdmin(w http.ResponseWriter, r *http.Request) (*Course, Group, bool) {
	c, g, ok := s.courseByID(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "Kurs topilmadi")
		return nil, g, false
	}
	if s.members.Status(g, identityFrom(r)) != MemberAdmin {
		writeErr(w, http.StatusForbidden, "Kursni faqat guruh adminlari o'zgartiradi")
		return nil, g, false
	}
	return c, g, true
}

// PUT /api/courses/{id} — nom, tavsif, tartib va topshiriqlar (to'liq ro'yxat)
func (s *Server) handleSaveCourse(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	var req courseReq
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2<<20)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	if req.Linked != nil {
		if msg := s.checkLinked(c, *req.Linked, identityFrom(r)); msg != "" {
			writeErr(w, http.StatusBadRequest, msg)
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
	if req.Linked != nil {
		add := []string{}
		for _, id := range *req.Linked {
			if !containsStr(live.chats(), id) {
				add = append(add, id)
			}
		}
		if msg := s.store.chatsBusyLocked(add, c.ID); msg != "" {
			writeErr(w, http.StatusConflict, msg)
			return
		}
	}
	draft := live.clone()
	if code, msg := s.applyCourseReqLocked(draft, req, identityFrom(r)); msg != "" {
		writeErr(w, code, msg)
		return
	}
	if draft.Published && len(draft.Steps) == 0 {
		writeErr(w, http.StatusBadRequest, "E'lon qilingan kursda kamida bitta topshiriq bo'lsin")
		return
	}
	s.store.syncBookStepsLocked(draft)
	// Yangi dars qo'shish obuna ichida; tahrirlash, tartiblash va o'chirish doim ochiq
	if len(draft.Steps) > len(live.Steps) && !s.store.coverOrTrialLocked(identityFrom(r), c.GroupID, time.Now().UnixMilli()) {
		writeErr(w, http.StatusPaymentRequired, s.store.noCourseMsg(identityFrom(r).StudentID, time.Now().UnixMilli()))
		return
	}
	draft.UpdatedAt = time.Now().UnixMilli()
	s.store.Data.Courses[c.ID] = draft
	s.store.touch("course", c.ID)
	writeJSON(w, http.StatusOK, s.store.courseTeacherSummaryLocked(draft))
}

// POST /api/courses/{id}/publish {on} — o'quvchilarga ochish; birinchi marta guruhga e'lon
func (s *Server) handlePublishCourse(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	var req struct {
		On     bool `json:"on"`
		Notify bool `json:"notify"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	live := s.store.Data.Courses[c.ID]
	if live == nil {
		writeErr(w, http.StatusNotFound, "Kurs topilmadi")
		return
	}
	if req.On && len(live.Steps) == 0 {
		writeErr(w, http.StatusBadRequest, "Avval kamida bitta topshiriq qo'shing")
		return
	}
	live.Published = req.On
	live.UpdatedAt = time.Now().UnixMilli()
	if req.On && (!live.Announced || req.Notify) {
		live.Announced = true
		s.bot.NotifyCourse(*live, s.store.courseFirstPassLocked(live))
	}
	s.store.touch("course", c.ID)
	writeJSON(w, http.StatusOK, s.store.courseTeacherSummaryLocked(live))
}

// courseFirstPassLocked: birinchi test bosqichining o'tish foizi (e'lon matni uchun)
func (st *Store) courseFirstPassLocked(c *Course) int {
	for _, s := range c.Steps {
		if s.Kind == CourseTest {
			return s.PassPct
		}
	}
	return 0
}

// DELETE /api/courses/{id}
func (s *Server) handleDeleteCourse(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	delete(s.store.Data.Courses, c.ID)
	s.store.touch("course", c.ID)
	for key := range s.store.Data.CourseProg {
		if strings.HasPrefix(key, c.ID+":") {
			delete(s.store.Data.CourseProg, key)
			s.store.touch("courseprog", key)
		}
	}
	for id, p := range s.store.Data.CoursePays {
		if p.CourseID == c.ID {
			s.store.dropCoursePayLocked(id)
		}
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// POST /api/courses/{id}/grant {studentId, stepId, tries} — o'qituvchi qo'shimcha urinish beradi
func (s *Server) handleCourseGrant(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	var req struct {
		StudentID string `json:"studentId"`
		StepID    string `json:"stepId"`
		Tries     int    `json:"tries"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Tries < 1 || req.Tries > 20 {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri so'rov")
		return
	}
	found := false
	for _, st := range c.Steps {
		found = found || st.ID == req.StepID
	}
	if !found {
		writeErr(w, http.StatusNotFound, "Topshiriq topilmadi")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	if !courseInChats(c, s.store.memberGroupsLocked(req.StudentID)) {
		writeErr(w, http.StatusNotFound, "O'quvchi bu guruhda emas")
		return
	}
	p := s.store.courseProgLocked(c.ID, req.StudentID, true)
	p.Extra[req.StepID] += req.Tries
	s.store.touch("courseprog", courseProgKey(c.ID, req.StudentID))
	if stu, ok := s.store.studentLocked(req.StudentID); ok && stu.TgID != 0 {
		s.bot.SendPrivate(stu.TgID, "course_grant",
			fmt.Sprintf("🔓 O'qituvchi «%s» kursida sizga yana %d ta urinish berdi. Omad!", c.Title, req.Tries),
			"📚 Kursni ochish", s.bot.courseLink(c.ID))
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// POST /api/courses/{id}/steps/{sid}/read — o'quvchi darsni o'qidi
func (s *Server) handleCourseRead(w http.ResponseWriter, r *http.Request) {
	c, g, ok := s.courseByID(r.PathValue("id"))
	if !ok || !c.Published {
		writeErr(w, http.StatusNotFound, "Kurs topilmadi")
		return
	}
	me := identityFrom(r)
	if s.courseRole(c, g, me) != MemberMember {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true}) // o'qituvchi ko'rib chiqyapti
		return
	}
	stepID := r.PathValue("sid")
	now := time.Now()
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	live := s.store.Data.Courses[c.ID]
	if live == nil {
		writeErr(w, http.StatusNotFound, "Kurs topilmadi")
		return
	}
	var step *StepView
	for _, v := range s.store.courseViewLocked(live, me.StudentID, now.UnixMilli()) {
		if v.ID == stepID {
			v := v
			step = &v
		}
	}
	if step == nil || step.Kind != CourseLesson {
		writeErr(w, http.StatusNotFound, "Dars topilmadi")
		return
	}
	if step.State != "open" && step.State != "done" {
		writeErr(w, http.StatusForbidden, step.Why)
		return
	}
	p := s.store.courseProgLocked(c.ID, me.StudentID, true)
	if p.Read[stepID] == 0 {
		p.Read[stepID] = now.UnixMilli()
	}
	g2 := s.store.syncCourseLocked(live, me.StudentID, s.bot, now)
	g2.StepID, g2.StepTitle, g2.Passed = step.ID, step.Title, true
	s.store.touch("courseprog", courseProgKey(c.ID, me.StudentID))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "course": g2})
}

// ===================== Bot =====================

func (b *BotNotifier) courseLink(courseID string) string {
	if b.miniAppLink == "" {
		return ""
	}
	return b.miniAppLink + "?startapp=course_" + courseID
}

// NotifyCourse — store.mu ushlab turilganda
func (b *BotNotifier) NotifyCourse(c Course, pass int) {
	tests, lessons := 0, 0
	for _, s := range c.Steps {
		if s.Kind == CourseTest || s.Kind == CourseBook {
			tests++
		} else {
			lessons++
		}
	}
	parts := []string{}
	if lessons > 0 {
		parts = append(parts, fmt.Sprintf("%d ta dars", lessons))
	}
	if tests > 0 {
		parts = append(parts, fmt.Sprintf("%d ta topshiriq", tests))
	}
	text := fmt.Sprintf("📚 Yangi kurs: %s\n\n%s", c.Title, strings.Join(parts, " · "))
	if c.Desc != "" {
		text += "\n" + c.Desc
	}
	if c.Sequential {
		if pass > 0 {
			text += fmt.Sprintf("\n\n🔒 Bosqichma-bosqich: topshiriqni kamida %d%% bilan bajarsangiz, keyingisi ochiladi.", pass)
		} else {
			text += "\n\n🔒 Bosqichma-bosqich: oldingisini bajarsangiz, keyingisi ochiladi."
		}
	}
	text += "\n⭐ Har bosqich — XP va yulduzlar, kursni tugatganlar guruhda e'lon qilinadi.\n\nGuruhda /test_ishlaylik — kurs va peshqadamlar 👇"
	b.recordAndSend(c.chats(), "course_published", text, "📚 Kursni boshlash", b.courseLink(c.ID))
}

// courseInvite: guruhdagi /test_ishlaylik uchun kurs matni va tugmasi. Kurs bo'lmasa — bo'sh.
func (s *Server) courseInvite(g Group) (string, string, string) {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	cs := []*Course{}
	for _, c := range s.store.sortedCoursesLocked(g.ID) {
		if c.Published && len(c.Steps) > 0 {
			cs = append(cs, c)
		}
	}
	if len(cs) == 0 {
		return "", "", ""
	}
	var lines []string
	for _, c := range cs {
		line := fmt.Sprintf("📚 «%s» — %d ta bosqich", c.Title, len(c.Steps))
		leaders := s.store.courseLeadersLocked(c, "")
		if len(c.Finishers) > 0 {
			line += fmt.Sprintf(" · 🎓 %d kishi tugatdi", len(c.Finishers))
		}
		if len(leaders) > 0 {
			top := []string{}
			medals := []string{"🥇", "🥈", "🥉"}
			for i, l := range leaders {
				if i >= 3 {
					break
				}
				top = append(top, fmt.Sprintf("%s %s %d/%d", medals[i], maskName(l.Name), l.Done, len(c.Steps)))
			}
			line += "\n" + strings.Join(top, "  ")
		}
		lines = append(lines, line)
	}
	text := strings.Join(lines, "\n\n") + "\n\nO'z bosqichingizni ochib, davom eting 👇"
	link := s.bot.courseLink(cs[0].ID)
	if len(cs) > 1 && s.bot.miniAppLink != "" {
		link = s.bot.miniAppLink + "?startapp=courses"
	}
	return text, "📚 Kursni ochish", link
}

// groupCommands: guruhlarda "/" bosilganda chiqadigan buyruqlar
var groupCommands = []map[string]string{
	{"command": "test_ishlaylik", "description": "Kurs, testlar va jonli musobaqa"},
}

// SetGroupCommands: buyruqlar menyusini Telegram'ga yozadi (ishga tushganda bir marta)
func (c *TgClient) SetGroupCommands() error {
	for _, scope := range []string{"all_group_chats", "all_chat_administrators"} {
		payload := map[string]any{"commands": groupCommands, "scope": map[string]string{"type": scope}}
		if err := c.callJSON("setMyCommands", payload, nil); err != nil {
			return err
		}
		payload["language_code"] = LangRu // ruscha Telegram'dagi odamlarga
		payload["commands"] = []map[string]string{{"command": groupCommands[0]["command"], "description": trRu(groupCommands[0]["description"])}}
		if err := c.callJSON("setMyCommands", payload, nil); err != nil {
			return err
		}
	}
	return nil
}
