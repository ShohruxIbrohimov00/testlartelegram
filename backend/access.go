package main

import (
	"net/http"
	"sort"
	"sync"
)

// Ruxsatlar modeli:
//   Telegram guruhi = kurs.
//   Guruh admini (creator/administrator) = o'qituvchi: shu guruh testlarini yaratadi va boshqaradi.
//   Guruh a'zosi = o'quvchi: shu guruh testlarini ishlaydi.
// Rol Telegram'dan (getChatMember) olinadi, har bir guruh uchun alohida.
//
// Muhim: bu yerdagi funksiyalar store.mu ni o'zi oladi — ularni lock ushlab turgan holda chaqirmang.

// candidateGroups foydalanuvchi bo'lishi mumkin bo'lgan guruhlar (keyin Telegram'da tekshiriladi)
func (s *Server) candidateGroups(id Identity) []Group {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	known := s.store.Data.Memberships[id.StudentID]
	out := []Group{}
	for _, g := range s.store.Data.Groups {
		if g.Inactive || g.Staff { // markaz xodimlari guruhi — sinf guruhi emas
			continue
		}
		if _, ok := known[g.ID]; ok || s.auth.DevAuth {
			out = append(out, g)
		}
	}
	return out
}

// myGroups foydalanuvchi admin va a'zo bo'lgan guruhlar
func (s *Server) myGroups(id Identity) (admin, member []Group) {
	admin, member = []Group{}, []Group{}
	gs := s.candidateGroups(id)
	// Har guruh Telegram'dan alohida tekshirilishi mumkin — parallel (10 ta guruh 10 baravar kutmasin)
	sts := make([]MemberStatus, len(gs))
	var wg sync.WaitGroup
	for i, g := range gs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			sts[i] = s.members.Status(g, id)
		}()
	}
	wg.Wait()
	for i, g := range gs {
		switch sts[i] {
		case MemberAdmin:
			admin = append(admin, g)
		case MemberMember:
			member = append(member, g)
		}
	}
	return
}

func (s *Server) groupsByID(ids []string) []Group {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	out := []Group{}
	for _, id := range ids {
		for _, g := range s.store.Data.Groups {
			if g.ID == id {
				out = append(out, g)
				break
			}
		}
	}
	return out
}

// roleIn: berilgan guruhlardagi eng yuqori rol (admin > member > none)
func (s *Server) roleIn(id Identity, groupIDs []string) MemberStatus {
	best := MemberNone
	for _, g := range s.groupsByID(groupIDs) {
		switch s.members.Status(g, id) {
		case MemberAdmin:
			return MemberAdmin
		case MemberMember:
			best = MemberMember
		}
	}
	return best
}

// adminOfAll: barcha guruhlarda admin (test yaratish uchun)
func (s *Server) adminOfAll(id Identity, groupIDs []string) bool {
	gs := s.groupsByID(groupIDs)
	if len(gs) == 0 || len(gs) != len(groupIDs) {
		return false
	}
	for _, g := range gs {
		if g.Staff || s.members.Status(g, id) != MemberAdmin { // xodimlar guruhiga test chiqarilmaydi
			return false
		}
	}
	return true
}

func (s *Server) isAnyAdmin(id Identity) bool {
	for _, g := range s.candidateGroups(id) {
		if s.members.Status(g, id) == MemberAdmin {
			return true
		}
	}
	return false
}

func (s *Server) snapshotTest(testID string) (Test, bool) {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	for _, t := range s.store.Data.Tests {
		if t.ID == testID {
			return t, true
		}
	}
	return Test{}, false
}

// manageTest: testni topadi va so'rovchi uning guruhida admin ekanini tekshiradi.
// false qaytsa, javob allaqachon yozilgan.
func (s *Server) manageTest(w http.ResponseWriter, r *http.Request) (Test, bool) {
	t, ok := s.snapshotTest(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "Test topilmadi")
		return Test{}, false
	}
	if s.roleIn(identityFrom(r), t.GroupIDs) != MemberAdmin {
		writeErr(w, http.StatusForbidden, "Faqat guruh adminlari bu testni boshqara oladi")
		return Test{}, false
	}
	return t, true
}

// requireAnyAdmin: kamida bitta guruhda admin bo'lishi shart (billing, AI skaner)
func (s *Server) requireAnyAdmin(h http.HandlerFunc) http.HandlerFunc {
	return s.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		if !s.isAnyAdmin(identityFrom(r)) {
			writeErr(w, http.StatusForbidden, "Bu bo'lim faqat guruh adminlari uchun")
			return
		}
		h(w, r)
	})
}

// GET /api/me — kim ekanim va qaysi guruhlarda qanday rolim bor
func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	id := identityFrom(r)
	admin, member := s.myGroups(id)
	role := RoleStudent
	if len(admin) > 0 {
		role = RoleTeacher
	}
	sort.Slice(admin, func(i, j int) bool { return admin[i].Name < admin[j].Name })
	sort.Slice(member, func(i, j int) bool { return member[i].Name < member[j].Name })
	writeJSON(w, http.StatusOK, map[string]any{
		"studentId":     id.StudentID,
		"tgId":          id.TgID,
		"name":          id.Name,
		"role":          role, // admin bo'lgan guruhi bo'lsa — o'qituvchi ko'rinishi ochiladi
		"adminGroups":   admin,
		"memberGroups":  member,
		"platformAdmin": isPlatformAdmin(id, s.auth.DevAuth),
	})
}
