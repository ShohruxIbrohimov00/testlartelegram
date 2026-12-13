package main

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Uzbekiston vaqti (UTC+5, yozgi vaqt yo'q): server qaysi zonada bo'lmasin, guruhga shu vaqt yoziladi
var uzTime = time.FixedZone("UZT", 5*3600)

func HHMM(t time.Time) string {
	t = t.In(uzTime)
	return fmt.Sprintf("%02d:%02d", t.Hour(), t.Minute())
}

var uzWeekdays = [...]string{"yakshanba", "dushanba", "seshanba", "chorshanba", "payshanba", "juma", "shanba"}

// DeadlineLabel: "05.12 (juma) 20:00"
func DeadlineLabel(ms int64) string {
	t := time.UnixMilli(ms).In(uzTime)
	return fmt.Sprintf("%02d.%02d (%s) %s", t.Day(), int(t.Month()), uzWeekdays[t.Weekday()], HHMM(t))
}

type PersistedState struct {
	Groups      []Group             `json:"groups"`
	Students    []Student           `json:"students"`
	ExtraGroups map[string][]string `json:"extraGroups,omitempty"` // eski format (migratsiya uchun)
	// Memberships: studentID -> groupID -> oxirgi tekshirilgan rol (Telegram'dan)
	Memberships map[string]map[string]MemberStatus `json:"memberships"`
	Tests       []Test                             `json:"tests"`
	Banks       map[string][]Question              `json:"banks"`
	Sheets      map[string]SheetInfo               `json:"sheets"`
	Results     map[string][]ResultRow             `json:"results"`
	Sessions    map[string]*ExamSession            `json:"sessions"`
	// Practice: "testID:studentID" -> kutubxona mashqlari
	Practice map[string]*PracticeStat `json:"practice,omitempty"`
	// Parents: "parentTg:studentID" -> ota-ona ulanishi
	Parents map[string]*ParentLink `json:"parents,omitempty"`
	// ParentInvites: studentID -> ulash kodi
	ParentInvites map[string]*ParentInvite `json:"parentInvites,omitempty"`
	// Langs: Telegram ID -> bot xabarlari tili (i18n.go)
	Langs map[string]*ChatLang `json:"langs,omitempty"`
	// WebSessions: sha256(token) -> brauzerdan kirish sessiyasi (weblogin.go)
	WebSessions map[string]*WebSession `json:"webSessions,omitempty"`
	// Cards: "testID:studentID" -> flesh-kartalar o'rganish holati
	Cards map[string]*CardStat `json:"cards,omitempty"`
	// 4-etap: obunalar (o'qituvchi ID -> obuna) va to'lov buyurtmalari
	Subscriptions map[string]*Subscription `json:"subscriptions,omitempty"`
	Orders        map[string]*Order        `json:"orders,omitempty"`
	// 5-etap: o'quv markazlar (center.go)
	Centers map[string]*Center `json:"centers,omitempty"`
	// LastTestID: berilgan eng katta test ID'si. O'chirilgan testning ID'si qayta berilmasin —
	// aks holda guruhdagi eski "Testni boshlash" tugmasi yangi testni ochib qoladi.
	LastTestID int `json:"lastTestId,omitempty"`
	// Gamifikatsiya (gamify.go): o'quvchi ID -> profil; yakunlangan oxirgi liga haftasi
	Gamers map[string]*Gamer `json:"gamers,omitempty"`
	// CRM (crm.go): markaz -> moliya; "markaz|dars|sana" -> davomat varag'i
	Crm map[string]*CenterCRM `json:"crm,omitempty"`
	Att map[string]*AttSheet  `json:"att,omitempty"`
	// Rasch kalibrlash (exam.go): test -> savollar qiyinligi
	Calib map[string]*ExamCalib `json:"calib,omitempty"`
	// Taklif (growth.go): foydalanuvchi -> kod, kim taklif qilgan, bonus kunlar, do'st havolalari
	Refs map[string]*RefAccount `json:"refs,omitempty"`
	// Chaqiruvlar (challenge.go): kod -> chaqiruv
	Challenges map[string]*Challenge `json:"challenges,omitempty"`
	// O'qituvchilarning ochiq profillari (profile.go): o'quvchi ID -> profil
	Profiles map[string]*TeacherProfile `json:"profiles,omitempty"`
	// Kurslar (course.go): kurs ID -> kurs; "kurs:o'quvchi" -> progress
	Courses    map[string]*Course         `json:"courses,omitempty"`
	CourseProg map[string]*CourseProgress `json:"courseProg,omitempty"`
	// Dars materiallari (material.go): "guruh:xabar" -> kanal/guruh posti
	Materials map[string]*Material `json:"materials,omitempty"`
	// IELTS/CEFR Speaking ovozli javoblari (speaking.go): "test:o'quvchi"
	Speaking map[string]*SpeakingRec `json:"speaking,omitempty"`
	// Xatolar ustida ishlash (mistakes.go): o'quvchi -> daftar
	Mistakes map[string]*MistakeBook `json:"mistakes,omitempty"`
	// Insho AI tahlili (essay_ai.go): "test:o'quvchi"
	EssayAI map[string]*EssayReview `json:"essayAi,omitempty"`
	// Sinf makonlari (space.go): makon ID -> yopiq kanal + muhokama guruhi + o'quvchilar ro'yxati
	Spaces     map[string]*Space         `json:"spaces,omitempty"`
	CoursePays map[string]*CoursePayment `json:"coursePays,omitempty"`
	Books      map[string]*Book          `json:"books,omitempty"`
	BookProg   map[string]*BookProgress  `json:"bookProg,omitempty"`
	LeagueDone string                    `json:"leagueDone,omitempty"`
	// Viloyatlar reytingi (region.go): kanal va oxirgi e'lon qilingan hafta
	RatingChannel  *RatingChannel `json:"ratingChannel,omitempty"`
	RegionDone     string         `json:"regionDone,omitempty"`
	GameBackfilled bool           `json:"gameBackfilled,omitempty"`
	TgLogs         []TgLogMessage `json:"tgLogs"`
}

type Store struct {
	mu      sync.RWMutex
	persist *SQLPersister
	Data    PersistedState
	wb      writeBehind // diskka kechiktirib yozish (writebehind.go)
	sidx    studentIndex
	// growthOut: taklif mukofotlari xabarlari (growth.go) — growthTick yuboradi, diskka yozilmaydi
	growthOut []growthNote
	langs     LangBook // bot xabarlari tili: odam va guruhlar (i18n.go)
}

// NewStore SQLite bazasini ochadi va holatni xotiraga yuklaydi.
// Baza bo'sh bo'lsa: legacyJSON (eski db.json) mavjud bo'lsa — undan import qilinadi,
// aks holda demo rejimda demo ma'lumot, productionda bo'sh baza.
func NewStore(dbPath string, seedDemo bool, legacyJSON string) (*Store, error) {
	p, err := OpenSQL(dbPath)
	if err != nil {
		return nil, err
	}
	s := &Store{persist: p}
	s.startWriter()
	empty, err := p.Empty()
	if err != nil {
		return nil, err
	}
	if !empty {
		if err := p.Load(&s.Data); err != nil {
			return nil, fmt.Errorf("bazani o'qib bo'lmadi: %w", err)
		}
		s.ensureMaps()
		s.mu.Lock()
		s.backfillGameLocked()
		s.mu.Unlock()
		return s, nil
	}
	seeded := false
	if raw, err := os.ReadFile(legacyJSON); legacyJSON != "" && err == nil {
		if err := json.Unmarshal(raw, &s.Data); err != nil {
			return nil, fmt.Errorf("%s: %w", legacyJSON, err)
		}
		log.Printf("📦 %s SQLite'ga import qilindi (%d guruh, %d o'quvchi, %d test). Eski fayl o'zgartirilmadi.",
			legacyJSON, len(s.Data.Groups), len(s.Data.Students), len(s.Data.Tests))
	} else if seedDemo {
		s.seedInitialData()
		seeded = true
	}
	s.ensureMaps()
	s.backfillGameLocked()
	if seeded {
		s.demoGameLocked()
		s.demoCRMLocked()
		s.demoExamsLocked()
		s.demoGrowthLocked()
		s.demoRegionsLocked()
		s.demoBooksLocked()
	}
	_ = s.save()
	if err := s.Flush(); err != nil {
		return nil, err
	}
	return s, nil
}

// Close yozilmagan o'zgarishlarni diskka yozadi va bazani yopadi
func (s *Store) Close() error {
	s.wb.stopOnce.Do(func() { close(s.wb.done) })
	if err := s.Flush(); err != nil {
		log.Printf("❌ Yopishda yozib bo'lmadi: %v", err)
	}
	return s.persist.Close()
}

func (s *Store) ensureMaps() {
	d := &s.Data
	if d.Banks == nil {
		d.Banks = map[string][]Question{}
	}
	if d.Sheets == nil {
		d.Sheets = map[string]SheetInfo{}
	}
	if d.Results == nil {
		d.Results = map[string][]ResultRow{}
	}
	if d.Sessions == nil {
		d.Sessions = map[string]*ExamSession{}
	}
	if d.Practice == nil {
		d.Practice = map[string]*PracticeStat{}
	}
	if d.ParentInvites == nil {
		d.ParentInvites = map[string]*ParentInvite{}
	}
	if d.Langs == nil {
		d.Langs = map[string]*ChatLang{}
	}
	for id, v := range d.Langs {
		if n, err := strconv.ParseInt(id, 10, 64); err == nil {
			s.langs.Set(n, v.Lang)
		}
	}
	for _, g := range d.Groups {
		if g.Lang != "" {
			s.langs.Set(g.TgChatID, g.Lang)
		}
	}
	if d.WebSessions == nil {
		d.WebSessions = map[string]*WebSession{}
	}
	if d.Parents == nil {
		d.Parents = map[string]*ParentLink{}
	}
	if d.Cards == nil {
		d.Cards = map[string]*CardStat{}
	}
	if d.Subscriptions == nil {
		d.Subscriptions = map[string]*Subscription{}
	}
	if d.Orders == nil {
		d.Orders = map[string]*Order{}
	}
	if d.Centers == nil {
		d.Centers = map[string]*Center{}
	}
	if d.Gamers == nil {
		d.Gamers = map[string]*Gamer{}
	}
	if d.Crm == nil {
		d.Crm = map[string]*CenterCRM{}
	}
	if d.Att == nil {
		d.Att = map[string]*AttSheet{}
	}
	if d.Calib == nil {
		d.Calib = map[string]*ExamCalib{}
	}
	if d.Refs == nil {
		d.Refs = map[string]*RefAccount{}
	}
	if d.Profiles == nil {
		d.Profiles = map[string]*TeacherProfile{}
	}
	if d.Challenges == nil {
		d.Challenges = map[string]*Challenge{}
	}
	if d.Courses == nil {
		d.Courses = map[string]*Course{}
	}
	if d.CourseProg == nil {
		d.CourseProg = map[string]*CourseProgress{}
	}
	if d.Materials == nil {
		d.Materials = map[string]*Material{}
	}
	if d.Mistakes == nil {
		d.Mistakes = map[string]*MistakeBook{}
	}
	if d.EssayAI == nil {
		d.EssayAI = map[string]*EssayReview{}
	}
	if d.Speaking == nil {
		d.Speaking = map[string]*SpeakingRec{}
	}
	if d.CoursePays == nil {
		d.CoursePays = map[string]*CoursePayment{}
	}
	if d.Spaces == nil {
		d.Spaces = map[string]*Space{}
	}
	if d.Books == nil {
		d.Books = map[string]*Book{}
	}
	if d.BookProg == nil {
		d.BookProg = map[string]*BookProgress{}
	}
	if d.Memberships == nil {
		// Migratsiya: eski GroupID + ExtraGroups -> Memberships
		d.Memberships = map[string]map[string]MemberStatus{}
		for _, st := range d.Students {
			if st.GroupID == "" {
				continue
			}
			m := map[string]MemberStatus{st.GroupID: MemberMember}
			for _, g := range d.ExtraGroups[st.ID] {
				m[g] = MemberMember
			}
			d.Memberships[st.ID] = m
		}
		d.ExtraGroups = nil
	}
}

// nextTestIDLocked: yangi test ID'si — hech qachon qayta ishlatilmaydi (LastTestID saqlanadi).
// store.mu ushlab turilganda; chaqiruvchi keyin save() qiladi.
func (s *Store) nextTestIDLocked() string {
	maxID := s.Data.LastTestID
	bump := func(id string) {
		if n, err := strconv.Atoi(id); err == nil && n > maxID {
			maxID = n
		}
	}
	for _, x := range s.Data.Tests {
		bump(x.ID)
	}
	if s.Data.LastTestID == 0 {
		// Eski baza (hisoblagichsiz): o'chirilgan testlardan qolgan yozuvlar ham hisobga olinsin
		for k := range s.Data.Cards {
			bump(strings.SplitN(k, ":", 2)[0])
		}
	}
	s.Data.LastTestID = maxID + 1
	return strconv.Itoa(maxID + 1)
}

// RecordMembership Telegram'dan tekshirilgan rolni eslab qoladi
func (s *Store) RecordMembership(studentID, groupID string, st MemberStatus) {
	if studentID == "" {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	cur := s.Data.Memberships[studentID]
	if cur[groupID] == st || (cur == nil && st == MemberNone) {
		return
	}
	if st == MemberNone {
		delete(cur, groupID)
	} else {
		if cur == nil {
			cur = map[string]MemberStatus{}
			s.Data.Memberships[studentID] = cur
		}
		cur[groupID] = st
		if i := s.studentPos(studentID, 0); i >= 0 && s.Data.Students[i].GroupID == "" && st == MemberMember {
			s.Data.Students[i].GroupID = groupID
			s.touch("student", studentID)
		}
	}
	s.touch("membership", studentID)
}

// KnownStatus: oxirgi tekshirilgan rol (Telegram'dan), noma'lum bo'lsa MemberNone (lock oladi)
func (s *Store) KnownStatus(studentID, groupID string) MemberStatus {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if st, ok := s.Data.Memberships[studentID][groupID]; ok {
		return st
	}
	return MemberNone
}

// GroupIDsOf foydalanuvchi shu rol bilan ma'lum bo'lgan guruhlar (lock oladi)
func (s *Store) GroupIDsOf(studentID string, st MemberStatus) []string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := []string{}
	for gid, v := range s.Data.Memberships[studentID] {
		if v == st {
			out = append(out, gid)
		}
	}
	sort.Strings(out)
	return out
}

// GroupMemberIDs guruhning ma'lum o'quvchilari (lock oladi)
func (s *Store) GroupMemberIDs(groupID string) []string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := []string{}
	for sid, m := range s.Data.Memberships {
		if m[groupID] == MemberMember {
			out = append(out, sid)
		}
	}
	return out
}

// GetStudentGroups o'quvchi a'zo bo'lgan guruhlar. store.mu ushlab turilganda chaqiriladi.
func (s *Store) GetStudentGroups(studentID string) []string {
	res := []string{}
	for gid, v := range s.Data.Memberships[studentID] {
		if v == MemberMember {
			res = append(res, gid)
		}
	}
	sort.Strings(res)
	return res
}

// GetGroupMembers guruhning ma'lum o'quvchilari. store.mu ushlab turilganda chaqiriladi.
func (s *Store) GetGroupMembers(groupID string) []Student {
	out := []Student{}
	for _, st := range s.Data.Students {
		if s.Data.Memberships[st.ID][groupID] == MemberMember {
			out = append(out, st)
		}
	}
	return out
}

func (s *Store) GetBank(testID string, qCount int) []Question {
	if b, ok := s.Data.Banks[testID]; ok && len(b) > 0 {
		return b
	}
	return []Question{}
}
