package main

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
)

// 5-etap, 1-qadam: o'quv markaz.
//
// Markaz = xodimlar superguruhi (Telegram guruhi, Group.Staff). Rollar shu guruhdan:
//   ega     — markazni yaratgan (xodimlar guruhida admin bo'lishi shart);
//   admin   — xodimlar guruhi adminlari;
//   o'qituvchi — xodimlar guruhining oddiy a'zolari.
// Sinf guruhini markazga o'qituvchi (istalgan xodim) ulaydi: u o'sha guruhda admin bo'lishi kerak.
// Ulagan xodim — guruh o'qituvchisi (CenterGroup.TeacherID). Guruh faqat bitta markazda bo'ladi.
// Ega va adminlar markazning barcha guruhlari bo'yicha o'quvchi tahlilini ko'radi.
// Xodimlar guruhi sinf guruhi emas: unda test chiqarilmaydi, u "Guruhlarim"da ko'rinmaydi.

type CenterGroup struct {
	GroupID   string `json:"groupId"`
	TeacherID string `json:"teacherId"` // ulagan xodim
	At        int64  `json:"at"`
}

type Center struct {
	ID           string            `json:"id"`
	Name         string            `json:"name"`
	StaffGroupID string            `json:"staffGroupId"`
	OwnerID      string            `json:"ownerId"`
	CreatedAt    int64             `json:"createdAt"`
	Subjects     map[string]string `json:"subjects"` // xodim ID -> fan
	// Roles: xodim ID -> qo'shimcha rol (cashier — kassir, registrar — davomatchi)
	Roles map[string]CenterRole `json:"roles,omitempty"`
	Groups       []CenterGroup     `json:"groups"`
	// 5-etap, 3-qadam: dars jadvali (schedule.go)
	Lessons   []Lesson       `json:"lessons,omitempty"`
	Cancels   []LessonCancel `json:"cancels,omitempty"`
	RemindMin *int           `json:"remindMin,omitempty"` // nil — standart (60), 0 — eslatma o'chiq
	// Reminded: dars ID -> oxirgi eslatma yuborilgan sana (YYYY-MM-DD) — qayta yuborilmasin
	Reminded map[string]string `json:"reminded,omitempty"`
	// LeaguePublic: fan ligasida begona guruhlarga markaz nomi ko'rinadi (egasi yoqadi; standart — yashirin)
	LeaguePublic bool `json:"leaguePublic,omitempty"`
}

type CenterRole string

const (
	CenterNone    CenterRole = ""
	CenterOwner   CenterRole = "owner"
	CenterAdmin   CenterRole = "admin"
	CenterTeacher CenterRole = "teacher"
	// Qo'shimcha (tor) rollar — ega belgilaydi, xodimlar guruhi a'zosiga
	CenterCashier   CenterRole = "cashier"   // faqat moliya: to'lov, qarz, xarajat
	CenterRegistrar CenterRole = "registrar" // barcha guruhlar davomati
)

func (r CenterRole) manager() bool { return r == CenterOwner || r == CenterAdmin }

// canFinance: moliya bo'limi (ega, admin, kassir)
func (r CenterRole) canFinance() bool { return r.manager() || r == CenterCashier }

// canAttendance: barcha guruhlar davomati (ega, admin, davomatchi)
func (r CenterRole) canAttendance() bool { return r.manager() || r == CenterRegistrar }

func validExtraRole(r CenterRole) bool { return r == CenterCashier || r == CenterRegistrar }

func (c *Center) hasGroup(id string) bool {
	for _, g := range c.Groups {
		if g.GroupID == id {
			return true
		}
	}
	return false
}

// ===================== Store (store.mu ushlab turilganda) =====================

// centerOfGroupLocked: sinf guruhi ulangan markaz yoki guruh xodimlar guruhi bo'lgan markaz
func (st *Store) centerOfGroupLocked(groupID string) *Center {
	for _, c := range st.Data.Centers {
		if c.StaffGroupID == groupID || c.hasGroup(groupID) {
			return c
		}
	}
	return nil
}

func (st *Store) groupLocked(id string) (Group, bool) {
	for _, g := range st.Data.Groups {
		if g.ID == id {
			return g, true
		}
	}
	return Group{}, false
}

func (st *Store) studentLocked(id string) (Student, bool) {
	for _, s := range st.Data.Students {
		if s.ID == id {
			return s, true
		}
	}
	return Student{}, false
}

func (st *Store) nextCenterIDLocked() string {
	max := 0
	for id := range st.Data.Centers {
		if n, err := strconv.Atoi(strings.TrimPrefix(id, "c")); err == nil && n > max {
			max = n
		}
	}
	return fmt.Sprintf("c%d", max+1)
}

// ===================== Rollar =====================

func (s *Server) centerByID(id string) (Center, bool) {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	c := s.store.Data.Centers[id]
	if c == nil {
		return Center{}, false
	}
	return c.copy(), true
}

func (c *Center) copy() Center {
	out := *c
	out.Groups = append([]CenterGroup(nil), c.Groups...)
	out.Lessons = make([]Lesson, len(c.Lessons))
	for i, l := range c.Lessons {
		out.Lessons[i] = l
		out.Lessons[i].Days = append([]int(nil), l.Days...)
	}
	out.Cancels = append([]LessonCancel(nil), c.Cancels...)
	out.Reminded = nil // ichki holat — tashqariga berilmaydi
	if c.RemindMin != nil {
		v := *c.RemindMin
		out.RemindMin = &v
	}
	if c.Roles != nil {
		out.Roles = make(map[string]CenterRole, len(c.Roles))
		for k, v := range c.Roles {
			out.Roles[k] = v
		}
	}
	out.Subjects = make(map[string]string, len(c.Subjects))
	for k, v := range c.Subjects {
		out.Subjects[k] = v
	}
	return out
}

// centerRole: foydalanuvchining markazdagi roli (Telegram so'rovi bo'lishi mumkin — lock'siz chaqiriladi)
func (s *Server) centerRole(c Center, me Identity) CenterRole {
	if me.StudentID != "" && me.StudentID == c.OwnerID {
		return CenterOwner
	}
	g, ok := s.groupsByIDAll(c.StaffGroupID)
	if !ok {
		return CenterNone
	}
	st := s.members.Status(g, me)
	if st == MemberNone {
		return CenterNone
	}
	if r := c.Roles[me.StudentID]; validExtraRole(r) {
		return r
	}
	if st == MemberAdmin {
		return CenterAdmin
	}
	return CenterTeacher
}

// groupsByIDAll: guruh (xodimlar guruhi ham)
func (s *Server) groupsByIDAll(id string) (Group, bool) {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	return s.store.groupLocked(id)
}

// myCenters: foydalanuvchi ega/xodim bo'lgan markazlar va roli
func (s *Server) myCenters(me Identity) ([]Center, []CenterRole) {
	s.store.mu.RLock()
	cands := []Center{}
	known := s.store.Data.Memberships[me.StudentID]
	for _, c := range s.store.Data.Centers {
		_, member := known[c.StaffGroupID]
		if c.OwnerID == me.StudentID || member || s.auth.DevAuth {
			cands = append(cands, c.copy())
		}
	}
	s.store.mu.RUnlock()
	sort.Slice(cands, func(i, j int) bool { return cands[i].CreatedAt < cands[j].CreatedAt })
	out, roles := []Center{}, []CenterRole{}
	for _, c := range cands {
		if r := s.centerRole(c, me); r != CenterNone {
			out = append(out, c)
			roles = append(roles, r)
		}
	}
	return out, roles
}

// loadCenter: markaz va so'rovchining roli; xodim bo'lmasa — 403 (javob yozilgan, ok=false)
func (s *Server) loadCenter(w http.ResponseWriter, r *http.Request) (Center, CenterRole, bool) {
	c, ok := s.centerByID(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return Center{}, CenterNone, false
	}
	role := s.centerRole(c, identityFrom(r))
	if role == CenterNone {
		writeErr(w, http.StatusForbidden, "Siz bu markaz xodimi emassiz")
		return Center{}, CenterNone, false
	}
	return c, role, true
}

// ===================== Ro'yxat va yaratish =====================

type CenterBrief struct {
	ID     string     `json:"id"`
	Name   string     `json:"name"`
	Role   CenterRole `json:"role"`
	Groups int        `json:"groups"`
}

type StaffCandidate struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// GET /api/centers — mening markazlarim va xodimlar guruhi bo'la oladigan guruhlarim
func (s *Server) handleListCenters(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	centers, roles := s.myCenters(me)
	out := []CenterBrief{}
	for i, c := range centers {
		out = append(out, CenterBrief{ID: c.ID, Name: c.Name, Role: roles[i], Groups: len(c.Groups)})
	}
	admin, _ := s.myGroups(me)
	cands := []StaffCandidate{}
	// Ineligible: admin bo'lgan, lekin xodimlar guruhi bo'la olmaydigan guruhlar — sababi bilan
	type ineligible struct {
		ID     string `json:"id"`
		Name   string `json:"name"`
		Reason string `json:"reason"`
	}
	bad := []ineligible{}
	s.store.mu.RLock()
	for _, g := range admin {
		if why := s.staffCandidateLocked(g.ID); why == "" {
			cands = append(cands, StaffCandidate{ID: g.ID, Name: g.Name})
		} else {
			bad = append(bad, ineligible{g.ID, g.Name, why})
		}
	}
	s.store.mu.RUnlock()
	writeJSON(w, http.StatusOK, map[string]any{"centers": out, "staffCandidates": cands, "ineligible": bad})
}

// staffCandidateLocked: guruhni xodimlar guruhi qilish mumkinmi (bo'sh — mumkin)
func (st *Server) staffCandidateLocked(groupID string) string {
	d := &st.store.Data
	if c := st.store.centerOfGroupLocked(groupID); c != nil {
		return fmt.Sprintf("Bu guruh allaqachon «%s» markaziga ulangan", c.Name)
	}
	for _, t := range d.Tests {
		if containsStr(t.GroupIDs, groupID) {
			return "Bu guruhda testlar bor — xodimlar uchun alohida guruh oching"
		}
	}
	return ""
}

// POST /api/centers {groupId, name} — xodimlar guruhidan markaz yaratish
func (s *Server) handleCreateCenter(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	var req struct {
		GroupID string `json:"groupId"`
		Name    string `json:"name"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	name := strings.TrimSpace(req.Name)
	if n := len([]rune(name)); n < 2 || n > 60 {
		writeErr(w, http.StatusBadRequest, "Markaz nomi 2–60 belgi bo'lsin")
		return
	}
	g, ok := s.groupsByIDAll(req.GroupID)
	if !ok || g.Inactive || g.Staff || s.members.Status(g, me) != MemberAdmin {
		writeErr(w, http.StatusForbidden, "Xodimlar guruhida admin bo'lishingiz kerak")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	if msg := s.staffCandidateLocked(g.ID); msg != "" {
		writeErr(w, http.StatusConflict, msg)
		return
	}
	c := &Center{
		ID: s.store.nextCenterIDLocked(), Name: name, StaffGroupID: g.ID, OwnerID: me.StudentID,
		CreatedAt: time.Now().UnixMilli(), Subjects: map[string]string{}, Groups: []CenterGroup{},
	}
	s.store.Data.Centers[c.ID] = c
	for i := range s.store.Data.Groups {
		if s.store.Data.Groups[i].ID == g.ID {
			s.store.Data.Groups[i].Staff = true
		}
	}
	s.bot.recordAndSend([]string{g.ID}, "center_created", fmt.Sprintf(
		"🏫 «%s» o'quv markazi ochildi!\n\nBu guruh — markaz xodimlari guruhi. O'qituvchilar ilovada «O'quv markaz» bo'limidan o'z sinf guruhlarini markazga ulaydi.", name),
		"📱 Ilovani ochish", s.bot.miniAppLink)
	_ = s.store.save()
	writeJSON(w, http.StatusCreated, CenterBrief{ID: c.ID, Name: c.Name, Role: CenterOwner})
}

// ===================== Guruhlarni ulash =====================

// POST /api/centers/{id}/groups {groupId} — xodim o'zi admin bo'lgan sinf guruhini ulaydi
func (s *Server) handleLinkCenterGroup(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	me := identityFrom(r)
	var req struct {
		GroupID string `json:"groupId"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	g, found := s.groupsByIDAll(req.GroupID)
	if !found || g.Inactive || g.Staff {
		writeErr(w, http.StatusBadRequest, "Guruh topilmadi")
		return
	}
	if s.members.Status(g, me) != MemberAdmin {
		writeErr(w, http.StatusForbidden, "Faqat o'zingiz admin bo'lgan guruhni ulay olasiz")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	if other := s.store.centerOfGroupLocked(g.ID); other != nil {
		writeErr(w, http.StatusConflict, fmt.Sprintf("Guruh allaqachon «%s» markazida", other.Name))
		return
	}
	cur.Groups = append(cur.Groups, CenterGroup{GroupID: g.ID, TeacherID: me.StudentID, At: time.Now().UnixMilli()})
	teacher := me.Name
	if st, ok := s.store.studentLocked(me.StudentID); ok && st.Name != "" {
		teacher = st.Name
	}
	s.bot.recordAndSend([]string{cur.StaffGroupID}, "center_group_linked",
		fmt.Sprintf("📎 %s «%s» guruhini markazga uladi.", teacher, g.Name), "", "")
	_ = s.store.save()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// DELETE /api/centers/{id}/groups/{gid} — ega/admin yoki guruhni ulagan o'qituvchi
func (s *Server) handleUnlinkCenterGroup(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	me := identityFrom(r)
	gid := r.PathValue("gid")
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	next := []CenterGroup{}
	found := false
	for _, g := range cur.Groups {
		if g.GroupID == gid {
			if !role.manager() && g.TeacherID != me.StudentID {
				writeErr(w, http.StatusForbidden, "Guruhni faqat ega, admin yoki uni ulagan o'qituvchi ajrata oladi")
				return
			}
			found = true
			continue
		}
		next = append(next, g)
	}
	if !found {
		writeErr(w, http.StatusNotFound, "Guruh markazda emas")
		return
	}
	cur.Groups = next
	cur.dropGroupLessons(gid)
	_ = s.store.save()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// POST /api/centers/{id}/subjects {teacherId, subject} — ega/admin o'qituvchiga fan belgilaydi (bo'sh — olib tashlash)
func (s *Server) handleSetTeacherSubject(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	if !role.manager() {
		writeErr(w, http.StatusForbidden, "Fanni faqat ega yoki admin belgilaydi")
		return
	}
	var req struct {
		TeacherID string `json:"teacherId"`
		Subject   string `json:"subject"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	if req.Subject != "" && !isSubject(req.Subject) {
		writeErr(w, http.StatusBadRequest, "Fan ro'yxatda yo'q")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil || !s.staffIDLocked(cur, req.TeacherID) {
		writeErr(w, http.StatusNotFound, "Xodim topilmadi")
		return
	}
	if cur.Subjects == nil {
		cur.Subjects = map[string]string{}
	}
	if req.Subject == "" {
		delete(cur.Subjects, req.TeacherID)
	} else {
		cur.Subjects[req.TeacherID] = req.Subject
	}
	_ = s.store.save()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// POST /api/centers/{id}/roles {staffId, role: ""|"cashier"|"registrar"} — faqat ega
func (s *Server) handleSetStaffRole(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	if role != CenterOwner {
		writeErr(w, http.StatusForbidden, "Rollarni faqat markaz egasi belgilaydi")
		return
	}
	var req struct {
		StaffID string     `json:"staffId"`
		Role    CenterRole `json:"role"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	if req.Role != CenterNone && !validExtraRole(req.Role) {
		writeErr(w, http.StatusBadRequest, "Noma'lum rol")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil || req.StaffID == cur.OwnerID || !s.staffIDLocked(cur, req.StaffID) {
		writeErr(w, http.StatusNotFound, "Xodim topilmadi")
		return
	}
	if req.Role == CenterNone {
		delete(cur.Roles, req.StaffID)
	} else {
		if cur.Roles == nil {
			cur.Roles = map[string]CenterRole{}
		}
		cur.Roles[req.StaffID] = req.Role
	}
	_ = s.store.save()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// ===================== Markaz ko'rinishi va tahlil =====================

type StaffMember struct {
	Student Student    `json:"student"`
	Role    CenterRole `json:"role"`
	Subject string     `json:"subject,omitempty"`
	Groups  int        `json:"groups"` // ulagan sinf guruhlari
}

type CenterGroupView struct {
	Group     Group  `json:"group"`
	TeacherID string `json:"teacherId"`
	Teacher   string `json:"teacher"`
	Students  int    `json:"students"`
	Tests     int    `json:"tests"` // yakunlangan
	Avg       *int   `json:"avg,omitempty"`
	Covered   bool   `json:"covered"` // markaz tarifi qamragan
}

type SubjectAvg struct {
	Subject string `json:"subject"`
	Avg     int    `json:"avg"`
	Tests   int    `json:"tests"`
}

type CenterStudentRow struct {
	Student  Student      `json:"student"`
	Groups   []string     `json:"groups"` // guruh nomlari
	Tests    int          `json:"tests"`
	Avg      *int         `json:"avg,omitempty"`
	Subjects []SubjectAvg `json:"subjects"`
	LastAt   int64        `json:"lastAt,omitempty"`
}

type CenterView struct {
	Center   Center             `json:"center"`
	Role     CenterRole         `json:"role"`
	Staff    []StaffMember      `json:"staff"`
	Groups   []CenterGroupView  `json:"groups"`
	Students []CenterStudentRow `json:"students,omitempty"` // faqat ega va adminlarga
	Avg      *int               `json:"avg,omitempty"`
	Tests    int                `json:"tests"`
	// Ulash mumkin bo'lgan guruhlarim (men admin, hech qaysi markazda emas)
	Linkable []StaffCandidate `json:"linkable"`
	Subjects []string         `json:"subjects"`
	// 5-etap, 4-qadam: markaz tarifi (hech olinmagan bo'lsa — yo'q)
	Plan *CenterPlanBrief `json:"plan,omitempty"`
}

// staffIDLocked: xodimlar guruhi a'zosi yoki egasi
func (s *Server) staffIDLocked(c *Center, id string) bool {
	if id == "" {
		return false
	}
	if id == c.OwnerID {
		return true
	}
	_, ok := s.store.Data.Memberships[id][c.StaffGroupID]
	return ok
}

// staffLocked: xodimlar ro'yxati (Telegram a'zolarni ro'yxat qilib bermaydi — ilovani ochgan
// yoki guruhga kirib-chiqqani yozilgan xodimlar ko'rinadi)
func (s *Server) staffLocked(c *Center) []StaffMember {
	d := &s.store.Data
	linked := map[string]int{}
	for _, g := range c.Groups {
		linked[g.TeacherID]++
	}
	out := []StaffMember{}
	seen := map[string]bool{}
	add := func(id string, role CenterRole) {
		if seen[id] {
			return
		}
		st, ok := s.store.studentLocked(id)
		if !ok {
			st = Student{ID: id, Name: id}
			if id == "dev-teacher" {
				st.Name = "Dev O'qituvchi"
			}
		}
		seen[id] = true
		if r := c.Roles[id]; role != CenterOwner && validExtraRole(r) {
			role = r
		}
		out = append(out, StaffMember{Student: st, Role: role, Subject: c.Subjects[id], Groups: linked[id]})
	}
	add(c.OwnerID, CenterOwner)
	for sid, m := range d.Memberships {
		switch m[c.StaffGroupID] {
		case MemberAdmin:
			add(sid, CenterAdmin)
		case MemberMember:
			add(sid, CenterTeacher)
		}
	}
	rank := map[CenterRole]int{CenterOwner: 0, CenterAdmin: 1, CenterCashier: 2, CenterRegistrar: 3, CenterTeacher: 4}
	sort.SliceStable(out, func(i, j int) bool {
		if rank[out[i].Role] != rank[out[j].Role] {
			return rank[out[i].Role] < rank[out[j].Role]
		}
		return out[i].Student.Name < out[j].Student.Name
	})
	return out
}

type pctAcc struct{ sum, n int }

func (a *pctAcc) add(p int) { a.sum += p; a.n++ }
func (a pctAcc) avg() *int {
	if a.n == 0 {
		return nil
	}
	v := int(math.Round(float64(a.sum) / float64(a.n)))
	return &v
}

// centerResultsLocked: markaz guruhlaridagi yakunlangan testlar natijalarini aylanadi.
// fn(test, qator, o'quvchi a'zo bo'lgan markaz guruhlari ichida test guruhlari)
func (s *Server) centerResultsLocked(c *Center, fn func(t Test, row ResultRow, groups []string)) {
	d := &s.store.Data
	in := map[string]bool{}
	for _, g := range c.Groups {
		in[g.GroupID] = true
	}
	for _, t := range d.Tests {
		if t.Status != StatusFinished {
			continue
		}
		tg := []string{}
		for _, gid := range t.GroupIDs {
			if in[gid] {
				tg = append(tg, gid)
			}
		}
		if len(tg) == 0 {
			continue
		}
		for _, row := range d.Results[t.ID] {
			mine := []string{}
			for _, gid := range tg {
				if d.Memberships[row.Student.ID][gid] == MemberMember {
					mine = append(mine, gid)
				}
			}
			if len(mine) == 0 { // a'zolik yozilmagan yoki o'quvchi keyin chiqqan — testning markaz guruhlari
				mine = tg
			}
			fn(t, row, mine)
		}
	}
}

func (s *Server) centerViewLocked(c *Center, role CenterRole) CenterView {
	d := &s.store.Data
	v := CenterView{Center: c.copy(), Role: role, Staff: s.staffLocked(c), Groups: []CenterGroupView{}, Subjects: subjects}

	names := map[string]string{}
	for _, st := range v.Staff {
		names[st.Student.ID] = st.Student.Name
	}
	gAcc := map[string]*pctAcc{}
	gTests := map[string]map[string]bool{}
	type stAcc struct {
		all    pctAcc
		subj   map[string]*pctAcc
		lastAt int64
	}
	sAcc := map[string]*stAcc{}
	var total pctAcc
	tests := map[string]bool{}
	s.centerResultsLocked(c, func(t Test, row ResultRow, groups []string) {
		tests[t.ID] = true
		total.add(row.Pct)
		for _, gid := range groups {
			if gAcc[gid] == nil {
				gAcc[gid], gTests[gid] = &pctAcc{}, map[string]bool{}
			}
			gAcc[gid].add(row.Pct)
			gTests[gid][t.ID] = true
		}
		a := sAcc[row.Student.ID]
		if a == nil {
			a = &stAcc{subj: map[string]*pctAcc{}}
			sAcc[row.Student.ID] = a
		}
		a.all.add(row.Pct)
		subj := t.Subject
		if subj == "" {
			subj = "Boshqa"
		}
		if a.subj[subj] == nil {
			a.subj[subj] = &pctAcc{}
		}
		a.subj[subj].add(row.Pct)
		if at := testDate(t); at > a.lastAt {
			a.lastAt = at
		}
	})
	v.Tests = len(tests)
	v.Avg = total.avg()
	var covered map[string]bool
	v.Plan, covered = s.store.centerPlanBriefLocked(c, time.Now().UnixMilli())

	members := map[string][]string{} // o'quvchi -> markaz guruhlari
	for _, cg := range c.Groups {
		g, ok := s.store.groupLocked(cg.GroupID)
		if !ok {
			continue
		}
		gv := CenterGroupView{Group: g, TeacherID: cg.TeacherID, Teacher: names[cg.TeacherID], Covered: covered[g.ID]}
		if gv.Teacher == "" {
			if st, ok := s.store.studentLocked(cg.TeacherID); ok {
				gv.Teacher = st.Name
			}
		}
		for sid, m := range d.Memberships {
			if m[g.ID] == MemberMember {
				gv.Students++
				members[sid] = append(members[sid], g.Name)
			}
		}
		if gv.Students == 0 {
			gv.Students = g.Students
		}
		if a := gAcc[g.ID]; a != nil {
			gv.Avg = a.avg()
			gv.Tests = len(gTests[g.ID])
		}
		v.Groups = append(v.Groups, gv)
	}

	if role.manager() {
		v.Students = []CenterStudentRow{}
		for sid, gs := range members {
			st, ok := s.store.studentLocked(sid)
			if !ok {
				continue
			}
			sort.Strings(gs)
			row := CenterStudentRow{Student: st, Groups: gs, Subjects: []SubjectAvg{}}
			if a := sAcc[sid]; a != nil {
				row.Tests, row.Avg, row.LastAt = a.all.n, a.all.avg(), a.lastAt
				for subj, sa := range a.subj {
					row.Subjects = append(row.Subjects, SubjectAvg{Subject: subj, Avg: *sa.avg(), Tests: sa.n})
				}
				sort.Slice(row.Subjects, func(i, j int) bool { return row.Subjects[i].Subject < row.Subjects[j].Subject })
			}
			v.Students = append(v.Students, row)
		}
		sort.Slice(v.Students, func(i, j int) bool {
			a, b := v.Students[i], v.Students[j]
			if (a.Avg == nil) != (b.Avg == nil) {
				return a.Avg != nil
			}
			if a.Avg != nil && *a.Avg != *b.Avg {
				return *a.Avg > *b.Avg
			}
			return a.Student.Name < b.Student.Name
		})
	}
	return v
}

// GET /api/centers/{id}
func (s *Server) handleGetCenter(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	me := identityFrom(r)
	admin, _ := s.myGroups(me)
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	v := s.centerViewLocked(cur, role)
	v.Linkable = []StaffCandidate{}
	for _, g := range admin {
		if s.store.centerOfGroupLocked(g.ID) == nil {
			v.Linkable = append(v.Linkable, StaffCandidate{ID: g.ID, Name: g.Name})
		}
	}
	writeJSON(w, http.StatusOK, v)
}

type CenterHistoryItem struct {
	TestID  string `json:"testId"`
	Title   string `json:"title"`
	Subject string `json:"subject"`
	Group   string `json:"group"`
	At      int64  `json:"at"`
	Correct int    `json:"correct"`
	Total   int    `json:"total"`
	Pct     int    `json:"pct"`
	Rank    int    `json:"rank"`
	Of      int    `json:"of"`
}

// GET /api/centers/{id}/students/{sid} — o'quvchining markazdagi barcha fanlar bo'yicha natijalari (ega/admin)
func (s *Server) handleCenterStudent(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	if !role.manager() {
		writeErr(w, http.StatusForbidden, "O'quvchi tahlilini ega va adminlar ko'radi")
		return
	}
	sid := r.PathValue("sid")
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	cur := s.store.Data.Centers[c.ID]
	st, found := s.store.studentLocked(sid)
	if cur == nil || !found {
		writeErr(w, http.StatusNotFound, "O'quvchi topilmadi")
		return
	}
	groups, memberIDs := []string{}, []string{}
	centerGroups := []StaffCandidate{} // qo'shish/chiqarish uchun: markazning barcha guruhlari
	for _, cg := range cur.Groups {
		g, ok := s.store.groupLocked(cg.GroupID)
		if !ok {
			continue
		}
		centerGroups = append(centerGroups, StaffCandidate{ID: g.ID, Name: g.Name})
		if s.store.Data.Memberships[sid][cg.GroupID] == MemberMember {
			groups = append(groups, g.Name)
			memberIDs = append(memberIDs, g.ID)
		}
	}
	history := []CenterHistoryItem{}
	subj := map[string]*pctAcc{}
	var all pctAcc
	s.centerResultsLocked(cur, func(t Test, row ResultRow, gs []string) {
		if row.Student.ID != sid {
			return
		}
		rank, of := 0, len(s.store.Data.Results[t.ID])
		for i, x := range s.store.Data.Results[t.ID] {
			if x.Student.ID == sid {
				rank = i + 1
			}
		}
		gname := ""
		if len(gs) > 0 {
			if g, ok := s.store.groupLocked(gs[0]); ok {
				gname = g.Name
			}
		}
		history = append(history, CenterHistoryItem{TestID: t.ID, Title: t.Title, Subject: t.Subject, Group: gname,
			At: testDate(t), Correct: row.Correct, Total: row.Total, Pct: row.Pct, Rank: rank, Of: of})
		key := t.Subject
		if key == "" {
			key = "Boshqa"
		}
		if subj[key] == nil {
			subj[key] = &pctAcc{}
		}
		subj[key].add(row.Pct)
		all.add(row.Pct)
	})
	sort.Slice(history, func(i, j int) bool { return history[i].At > history[j].At })
	subjects := []SubjectAvg{}
	for k, a := range subj {
		subjects = append(subjects, SubjectAvg{Subject: k, Avg: *a.avg(), Tests: a.n})
	}
	sort.Slice(subjects, func(i, j int) bool { return subjects[i].Avg > subjects[j].Avg })
	writeJSON(w, http.StatusOK, map[string]any{
		"student": st, "groups": groups, "memberIds": memberIDs, "centerGroups": centerGroups,
		"avg": all.avg(), "tests": all.n,
		"subjects": subjects, "history": history,
	})
}
