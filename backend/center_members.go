package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"
)

// 5-etap, 2-qadam: o'quvchini markazning bir nechta guruhiga bitta tugma bilan qo'shish yoki chiqarish.
//
// Qo'shish: bot foydalanuvchini o'zi qo'sha olmaydi — har guruh uchun bir martalik taklif havolasi
// (1 kishi, 7 kun) yaratiladi. O'quvchi botni ishga tushirgan bo'lsa, havolalar unga shaxsan yuboriladi;
// aks holda admin tayyor matnni ulashadi. Yangi (hali tanilmagan) o'quvchi uchun ham ishlaydi.
// Chiqarish: banChatMember + unbanChatMember — guruhdan chiqariladi, keyin yana kira oladi.
// Faqat ega va adminlar; guruh admini (o'qituvchi) chiqarilmaydi. Natija har guruh bo'yicha qaytadi,
// amal xodimlar guruhiga yoziladi.

const (
	inviteTTL       = 7 * 24 * time.Hour
	inviteMaxGroups = 30
)

type InviteLink struct {
	GroupID string `json:"groupId"`
	Group   string `json:"group"`
	URL     string `json:"url,omitempty"`
	Error   string `json:"error,omitempty"`
}

type GroupResult struct {
	GroupID string `json:"groupId"`
	Group   string `json:"group"`
	OK      bool   `json:"ok"`
	Error   string `json:"error,omitempty"`
}

// managerCenter: markaz, rol ega/admin bo'lishi shart
func (s *Server) managerCenter(w http.ResponseWriter, r *http.Request) (Center, bool) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return Center{}, false
	}
	if !role.manager() {
		writeErr(w, http.StatusForbidden, "Buni faqat markaz egasi yoki admini qila oladi")
		return Center{}, false
	}
	return c, true
}

// centerGroupsPick: so'ralgan guruhlar markazdagi ekanini tekshiradi (tartib saqlanadi, takrorsiz)
func (s *Server) centerGroupsPick(c Center, ids []string) ([]Group, string) {
	out := []Group{}
	seen := map[string]bool{}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	for _, id := range ids {
		if seen[id] {
			continue
		}
		seen[id] = true
		if !c.hasGroup(id) {
			return nil, "Guruh bu markazda emas"
		}
		g, ok := s.store.groupLocked(id)
		if !ok || g.Inactive {
			return nil, "Guruh topilmadi yoki bot undan chiqarilgan"
		}
		out = append(out, g)
	}
	if len(out) == 0 {
		return nil, "Kamida bitta guruh tanlang"
	}
	if len(out) > inviteMaxGroups {
		return nil, fmt.Sprintf("Bir martada ko'pi bilan %d ta guruh", inviteMaxGroups)
	}
	return out, ""
}

// POST /api/centers/{id}/invite {groupIds, studentId?, name?}
func (s *Server) handleCenterInvite(w http.ResponseWriter, r *http.Request) {
	c, ok := s.managerCenter(w, r)
	if !ok {
		return
	}
	me := identityFrom(r)
	var req struct {
		GroupIDs  []string `json:"groupIds"`
		StudentID string   `json:"studentId"`
		Name      string   `json:"name"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	groups, msg := s.centerGroupsPick(c, req.GroupIDs)
	if msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	label := strings.TrimSpace(req.Name)
	var target Student
	if req.StudentID != "" {
		s.store.mu.RLock()
		st, found := s.store.studentLocked(req.StudentID)
		s.store.mu.RUnlock()
		if !found {
			writeErr(w, http.StatusNotFound, "O'quvchi topilmadi")
			return
		}
		target, label = st, st.Name
	}
	if r := []rune(label); len(r) > 32 { // Telegram havola nomi chegarasi
		label = string(r[:32])
	}

	expire := time.Now().Add(inviteTTL)
	links := make([]InviteLink, 0, len(groups))
	for _, g := range groups {
		l := InviteLink{GroupID: g.ID, Group: g.Name}
		if target.ID != "" && s.store.memberStatus(target.ID, g.ID) != MemberNone {
			l.Error = "allaqachon guruhda"
			links = append(links, l)
			continue
		}
		switch {
		case s.tg != nil && g.TgChatID != 0:
			url, err := s.tg.CreateChatInviteLink(g.TgChatID, label, expire.Unix())
			if err != nil {
				log.Printf("[center] invite %s: %v", g.ID, err)
				l.Error = "havola yaratilmadi — bot guruhda admin va «taklif qilish» huquqi bormi?"
			} else {
				l.URL = url
			}
		case s.auth.DevAuth:
			l.URL = fmt.Sprintf("https://t.me/+demo_%s_%d", g.ID, time.Now().UnixNano()%1_000_000)
		default:
			l.Error = "bot ulanmagan"
		}
		links = append(links, l)
	}

	text := inviteText(c.Name, label, links, expire)
	n := 0
	for _, l := range links {
		if l.URL != "" {
			n++
		}
	}
	sent := false
	if n > 0 && target.TgID != 0 && s.tg != nil {
		sent = s.tg.Do(target.TgID, PrioHigh, "sendMessage", func() error {
			return s.tg.SendMessage(target.TgID, text, "", "")
		}) == nil // o'quvchi botni ishga tushirmagan bo'lsa — xato
	}
	if n > 0 {
		who := label
		if who == "" {
			who = "yangi o'quvchi"
		}
		s.store.mu.Lock()
		s.bot.recordAndSend([]string{c.StaffGroupID}, "center_invite",
			fmt.Sprintf("➕ %s: %s uchun %d ta guruhga taklif havolasi yaratildi.", s.personNameLocked(me), who, n), "", "")
		_ = s.store.save()
		s.store.mu.Unlock()
	}
	writeJSON(w, http.StatusOK, map[string]any{"links": links, "text": text, "sent": sent})
}

// personNameLocked: personName, store.mu ushlab turilganda
func (s *Server) personNameLocked(id Identity) string {
	if st, ok := s.store.studentLocked(id.StudentID); ok && st.Name != "" {
		return st.Name
	}
	if id.Name != "" {
		return id.Name
	}
	return "Admin"
}

func inviteText(center, name string, links []InviteLink, expire time.Time) string {
	var b strings.Builder
	if name != "" {
		fmt.Fprintf(&b, "Assalomu alaykum, %s!\n", name)
	}
	fmt.Fprintf(&b, "🏫 «%s» guruhlariga taklif:\n\n", center)
	for _, l := range links {
		if l.URL != "" {
			fmt.Fprintf(&b, "• %s — %s\n", l.Group, l.URL)
		}
	}
	fmt.Fprintf(&b, "\nHar bir havola bir kishilik, %s gacha amal qiladi.", dateLabel(expire.UnixMilli()))
	return b.String()
}

// memberStatus: yozilgan a'zolik (Telegram so'ralmaydi)
func (st *Store) memberStatus(studentID, groupID string) MemberStatus {
	st.mu.RLock()
	defer st.mu.RUnlock()
	if v, ok := st.Data.Memberships[studentID][groupID]; ok {
		return v
	}
	return MemberNone
}

// POST /api/centers/{id}/students/{sid}/remove {groupIds} — bo'sh bo'lsa: markazdagi barcha guruhlari
func (s *Server) handleCenterRemove(w http.ResponseWriter, r *http.Request) {
	c, ok := s.managerCenter(w, r)
	if !ok {
		return
	}
	me := identityFrom(r)
	sid := r.PathValue("sid")
	var req struct {
		GroupIDs []string `json:"groupIds"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)

	s.store.mu.RLock()
	st, found := s.store.studentLocked(sid)
	if len(req.GroupIDs) == 0 {
		for _, cg := range c.Groups {
			if s.store.Data.Memberships[sid][cg.GroupID] == MemberMember {
				req.GroupIDs = append(req.GroupIDs, cg.GroupID)
			}
		}
	}
	s.store.mu.RUnlock()
	if !found {
		writeErr(w, http.StatusNotFound, "O'quvchi topilmadi")
		return
	}
	if sid == me.StudentID || sid == c.OwnerID {
		writeErr(w, http.StatusBadRequest, "O'zingizni yoki markaz egasini chiqarib bo'lmaydi")
		return
	}
	groups, msg := s.centerGroupsPick(c, req.GroupIDs)
	if msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}

	results := make([]GroupResult, 0, len(groups))
	removed := 0
	for _, g := range groups {
		res := GroupResult{GroupID: g.ID, Group: g.Name}
		switch {
		case s.store.memberStatus(sid, g.ID) == MemberAdmin:
			res.Error = "guruh admini — chiqarilmaydi"
		case s.tg != nil && g.TgChatID != 0:
			if st.TgID == 0 {
				res.Error = "Telegram ID noma'lum"
				break
			}
			if err := s.tg.BanChatMember(g.TgChatID, st.TgID); err != nil {
				log.Printf("[center] ban %s/%s: %v", g.ID, sid, err)
				res.Error = "chiqarilmadi — bot guruhda admin va «cheklash» huquqi bormi?"
				break
			}
			if err := s.tg.UnbanChatMember(g.TgChatID, st.TgID); err != nil {
				log.Printf("[center] unban %s/%s: %v", g.ID, sid, err) // chiqarildi, lekin qayta kira olmasligi mumkin
			}
			res.OK = true
		case s.auth.DevAuth:
			res.OK = true
		default:
			res.Error = "bot ulanmagan"
		}
		if res.OK {
			removed++
			s.store.RecordMembership(sid, g.ID, MemberNone)
			s.members.Forget(g.TgChatID)
		}
		results = append(results, res)
	}
	if removed > 0 {
		s.store.mu.Lock()
		s.bot.recordAndSend([]string{c.StaffGroupID}, "center_remove",
			fmt.Sprintf("🚪 %s: %s %d ta guruhdan chiqarildi.", s.personNameLocked(me), st.Name, removed), "", "")
		_ = s.store.save()
		s.store.mu.Unlock()
	}
	writeJSON(w, http.StatusOK, map[string]any{"results": results})
}
