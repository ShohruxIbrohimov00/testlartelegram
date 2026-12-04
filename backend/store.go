package main

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"sort"
	"strconv"
	"sync"
	"time"
)

var Plans = []Plan{
	{
		ID:       PlanFree,
		Name:     "Bepul",
		Price:    0,
		Scans:    10,
		Groups:   2,
		Features: []string{"Oyiga 10 ta AI skaner", "2 tagacha guruh", "Asosiy reyting"},
	},
	{
		ID:       PlanPro,
		Name:     "Pro",
		Price:    99000,
		Scans:    200,
		Groups:   10,
		Features: []string{"Oyiga 200 ta AI skaner", "10 tagacha guruh", "Rentgen tahlili", "CSV eksport"},
	},
	{
		ID:       PlanCenter,
		Name:     "Markaz",
		Price:    299000,
		Scans:    1000,
		Groups:   50,
		Features: []string{"Oyiga 1000 ta AI skaner", "50 tagacha guruh", "Rentgen tahlili", "CSV eksport", "Ustuvor yordam"},
	},
}

func GetPlan(id PlanID) Plan {
	for _, p := range Plans {
		if p.ID == id {
			return p
		}
	}
	return Plans[0]
}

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
	Billing  BillingData              `json:"billing"`
	TgLogs   []TgLogMessage           `json:"tgLogs"`
}

type Store struct {
	mu      sync.RWMutex
	persist *SQLPersister
	Data    PersistedState
	wb      writeBehind // diskka kechiktirib yozish (writebehind.go)
	sidx    studentIndex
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
		return s, nil
	}
	if raw, err := os.ReadFile(legacyJSON); legacyJSON != "" && err == nil {
		if err := json.Unmarshal(raw, &s.Data); err != nil {
			return nil, fmt.Errorf("%s: %w", legacyJSON, err)
		}
		log.Printf("📦 %s SQLite'ga import qilindi (%d guruh, %d o'quvchi, %d test). Eski fayl o'zgartirilmadi.",
			legacyJSON, len(s.Data.Groups), len(s.Data.Students), len(s.Data.Tests))
	} else if seedDemo {
		s.seedInitialData()
	}
	s.ensureMaps()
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
	if d.Billing.Plan == "" {
		d.Billing.Plan = PlanFree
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

// nextTestIDLocked: yangi test ID'si (eng katta raqamli ID + 1). store.mu ushlab turilganda.
func (s *Store) nextTestIDLocked() string {
	maxID := 0
	for _, x := range s.Data.Tests {
		if n, err := strconv.Atoi(x.ID); err == nil && n > maxID {
			maxID = n
		}
	}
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
