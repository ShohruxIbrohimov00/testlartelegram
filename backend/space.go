package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Sinf makoni — o'qituvchining Telegram'dagi bitta kursi bir butun sifatida:
//
//	yopiq kanal (darslar, videolar)  +  unga ulangan muhokama guruhi  (+ ixtiyoriy ochiq kanal — reklama)
//
// Makonning o'z o'quvchilar ro'yxati bor. Kirish eshigi — qo'shilish so'rovi bilan ishlaydigan havola
// (createChatInviteLink, creates_join_request): o'quvchi "Qo'shilish"ni bosadi, so'rov botga keladi,
// bot qoidaga ko'ra o'zi qabul qiladi yoki o'qituvchiga "Qabul / Rad" tugmalari bilan yuboradi.
// Bir chatga qabul qilingan o'quvchining makonning boshqa chatiga so'rovi o'zi qabul qilinadi.
// Chiqarish — makonning barcha yopiq chatlaridan bitta amal bilan (ban + unban: keyin yana so'rov yubora oladi).
//
// Cheklov (Telegram): bot chat a'zolari ro'yxatini so'rab ololmaydi. Shuning uchun ro'yxat bot ko'rgan
// a'zolardan (chat_member, ilovani ochganlar) boshlanadi va keyin har bir so'rov/kirish bilan to'ladi.

const (
	SpacePending  = "pending"  // so'rov yubordi, o'qituvchi qarorini kutyapti
	SpaceActive   = "active"   // makon a'zosi
	SpaceDeclined = "declined" // so'rovi rad etilgan
	SpaceRemoved  = "removed"  // o'qituvchi chiqargan
	SpaceLeft     = "left"     // o'zi barcha chatlardan chiqib ketgan

	SpacePolicyManual = "manual" // har so'rovni o'qituvchi tasdiqlaydi
	SpacePolicyAuto   = "auto"   // so'rov darhol qabul qilinadi

	spaceCbOK = "spok:"
	spaceCbNo = "spno:"
)

type Space struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	OwnerID string `json:"ownerId"`
	// Yopiq kanal va muhokama guruhi (Group.ID) — kamida bittasi bo'lishi shart
	ChannelID string `json:"channelId,omitempty"`
	ChatID    string `json:"chatId,omitempty"`
	// Ochiq kanal: reklama va yangi o'quvchilarni jalb qilish (a'zolari ro'yxatga kirmaydi)
	PublicID string `json:"publicId,omitempty"`
	Policy   string `json:"policy"`
	// Kursga bitta havola: t.me/<bot>?start=kurs_<Invite> (course_crm.go)
	Invite string `json:"invite,omitempty"`
	// Yopiq chat -> qo'shilish so'rovi havolasi
	Links     map[string]string       `json:"links,omitempty"`
	Members   map[string]*SpaceMember `json:"members,omitempty"`
	CreatedAt int64                   `json:"createdAt"`
}

type SpaceMember struct {
	StudentID string `json:"studentId"`
	Name      string `json:"name"`
	TgID      int64  `json:"tgId,omitempty"`
	Username  string `json:"username,omitempty"`
	Status    string `json:"status"`
	// Hozir a'zo bo'lgan yopiq chatlar va javob kutayotgan so'rovlar (Group.ID)
	In          []string `json:"in,omitempty"`
	Req         []string `json:"req,omitempty"`
	Bio         string   `json:"bio,omitempty"`
	RequestedAt int64    `json:"requestedAt,omitempty"`
	JoinedAt    int64    `json:"joinedAt,omitempty"`
	ChangedAt   int64    `json:"changedAt,omitempty"`
	// Qaror qilgan xodim ismi
	By string `json:"by,omitempty"`
	// O'qituvchiga botda yuborilgan "Qabul qilish / Rad etish" xabarlari
	Asks []BotMsg `json:"asks,omitempty"`
}

// closed: makonning yopiq chatlari (ro'yxat va kirish nazorati shularda)
func (sp *Space) closed() []string {
	out := []string{}
	for _, id := range []string{sp.ChannelID, sp.ChatID} {
		if id != "" {
			out = append(out, id)
		}
	}
	return out
}

func (sp *Space) chats() []string {
	out := sp.closed()
	if sp.PublicID != "" {
		out = append(out, sp.PublicID)
	}
	return out
}

func (sp *Space) clone() *Space {
	x := *sp
	x.Links = make(map[string]string, len(sp.Links))
	for k, v := range sp.Links {
		x.Links[k] = v
	}
	x.Members = make(map[string]*SpaceMember, len(sp.Members))
	for k, m := range sp.Members {
		c := *m
		c.In = append([]string(nil), m.In...)
		c.Req = append([]string(nil), m.Req...)
		c.Asks = append([]BotMsg(nil), m.Asks...)
		x.Members[k] = &c
	}
	return &x
}

func addStr(list []string, v string) []string {
	if containsStr(list, v) {
		return list
	}
	return append(list, v)
}

func dropStr(list []string, v string) []string {
	out := list[:0:0]
	for _, x := range list {
		if x != v {
			out = append(out, x)
		}
	}
	return out
}

// ===================== Store (store.mu ushlab turilganda) =====================

// spaceOfChatLocked: chat qaysi makonda (yopiq yoki ochiq) — har chat ko'pi bilan bitta makonda
func (st *Store) spaceOfChatLocked(groupID string) *Space {
	for _, sp := range st.Data.Spaces {
		if containsStr(sp.chats(), groupID) {
			return sp
		}
	}
	return nil
}

func (sp *Space) member(s Student) *SpaceMember {
	if sp.Members == nil {
		sp.Members = map[string]*SpaceMember{}
	}
	m := sp.Members[s.ID]
	if m == nil {
		m = &SpaceMember{StudentID: s.ID, Name: s.Name, TgID: s.TgID}
		sp.Members[s.ID] = m
	}
	if s.Name != "" {
		m.Name = s.Name
	}
	if s.TgID != 0 {
		m.TgID = s.TgID
	}
	return m
}

// seedSpaceLocked: bot allaqachon ko'rgan a'zolar ro'yxatga faol bo'lib tushadi
func (st *Store) seedSpaceLocked(sp *Space, now int64) {
	for _, gid := range sp.closed() {
		for _, s := range st.GetGroupMembers(gid) {
			m := sp.member(s)
			m.In = addStr(m.In, gid)
			if m.Status == "" {
				m.Status, m.JoinedAt, m.ChangedAt = SpaceActive, now, now
			}
		}
	}
}

// ===================== Telegram =====================

// CreateJoinRequestLink: ko'p martalik havola, har kirish qo'shilish so'rovi bo'lib botga keladi
func (c *TgClient) CreateJoinRequestLink(chatID int64, name string) (string, error) {
	var out struct {
		InviteLink string `json:"invite_link"`
	}
	err := c.call("createChatInviteLink", url.Values{
		"chat_id":              {strconv.FormatInt(chatID, 10)},
		"name":                 {name},
		"creates_join_request": {"true"},
	}, &out)
	return out.InviteLink, err
}

func (c *TgClient) ApproveJoinRequest(chatID, userID int64) error {
	return c.call("approveChatJoinRequest", url.Values{
		"chat_id": {strconv.FormatInt(chatID, 10)},
		"user_id": {strconv.FormatInt(userID, 10)},
	}, nil)
}

func (c *TgClient) DeclineJoinRequest(chatID, userID int64) error {
	return c.call("declineChatJoinRequest", url.Values{
		"chat_id": {strconv.FormatInt(chatID, 10)},
		"user_id": {strconv.FormatInt(userID, 10)},
	}, nil)
}

// LinkedChat: kanalga ulangan muhokama guruhi (yoki guruh ulangan kanal) — getChat.linked_chat_id
func (c *TgClient) LinkedChat(chatID int64) (int64, error) {
	var out struct {
		LinkedChatID int64 `json:"linked_chat_id"`
	}
	err := c.call("getChat", url.Values{"chat_id": {strconv.FormatInt(chatID, 10)}}, &out)
	return out.LinkedChatID, err
}

type tgJoinRequest struct {
	Chat       tgChat `json:"chat"`
	From       TgUser `json:"from"`
	UserChatID int64  `json:"user_chat_id"`
	Bio        string `json:"bio"`
	Date       int64  `json:"date"`
}

// onJoinRequest: makon chatiga qo'shilish so'rovi keldi
func (s *Server) onJoinRequest(req tgJoinRequest) {
	g, ok := s.groupByChat(req.Chat.ID)
	if !ok || req.From.ID == 0 || req.From.IsBot {
		return
	}
	stu := s.store.EnsureStudentByTg(req.From.ID, req.From.FullName())
	now := time.Now().UnixMilli()

	s.store.mu.Lock()
	sp := s.store.spaceOfChatLocked(g.ID)
	if sp == nil || !containsStr(sp.closed(), g.ID) {
		s.store.mu.Unlock()
		return
	}
	m := sp.member(stu)
	m.Username = req.From.Username
	if req.Bio != "" {
		m.Bio = req.Bio
	}
	// Faol a'zo makonning boshqa chatiga so'rasa — darhol; avtomatik rejimda — darhol;
	// chiqarilgan yoki rad etilgan odam qayta so'rasa — har doim o'qituvchi hal qiladi.
	approve := m.Status == SpaceActive || (sp.Policy == SpacePolicyAuto && m.Status != SpaceRemoved && m.Status != SpaceDeclined)
	if approve {
		if m.Status != SpaceActive {
			m.JoinedAt = now
		}
		m.Status, m.ChangedAt = SpaceActive, now
		m.Req = dropStr(m.Req, g.ID)
	} else {
		m.Status, m.RequestedAt, m.ChangedAt = SpacePending, now, now
		m.Req = addStr(m.Req, g.ID)
	}
	spaceID, title, ownerID := sp.ID, sp.Title, sp.OwnerID
	var ownerTg int64
	if i := s.store.studentPos(ownerID, 0); i >= 0 {
		ownerTg = s.store.Data.Students[i].TgID
	}
	s.store.touch("space", sp.ID)
	s.store.mu.Unlock()

	if s.tg == nil {
		return
	}
	userChat := req.UserChatID
	if userChat == 0 {
		userChat = req.From.ID
	}
	if approve {
		s.tg.Queue(req.Chat.ID, PrioHigh, "approveChatJoinRequest", func() error { return s.tg.ApproveJoinRequest(req.Chat.ID, req.From.ID) })
		return
	}
	// O'quvchiga: so'rov qabul qilindi, o'qituvchi ko'rib chiqadi
	s.tg.Post(userChat, PrioHigh, fmt.Sprintf("📝 «%s» kursiga so'rovingiz o'qituvchiga yuborildi. Tasdiqlansa, shu yerga xabar keladi.", title), "", "")
	if ownerTg == 0 {
		return
	}
	who := stu.Name
	if req.From.Username != "" {
		who += " (@" + req.From.Username + ")"
	}
	text := fmt.Sprintf("🙋 Yangi so'rov — «%s»\n\n%s\nChat: %s", title, who, g.Name)
	if req.Bio != "" {
		text += "\nBio: " + req.Bio
	}
	data := spaceID + ":" + stu.ID
	s.tg.Queue(ownerTg, PrioHigh, "sendMessage", func() error {
		msg, err := s.tg.sendAsk(ownerTg, text, "✅ Qabul qilish", spaceCbOK+data, "❌ Rad etish", spaceCbNo+data)
		if err != nil {
			return err
		}
		s.store.mu.Lock()
		defer s.store.mu.Unlock()
		if sp := s.store.Data.Spaces[spaceID]; sp != nil && sp.Members[stu.ID] != nil {
			m := sp.Members[stu.ID]
			if m.Asks = append(m.Asks, msg); m.Status != SpacePending {
				s.closeJoinAsksLocked(sp, m) // javob kutilayotganda ilovada hal qilingan
			}
			s.store.touch("space", spaceID)
		}
		return nil
	})
}

// joinResult: so'rovning hozirgi holati — botdagi xabar uchun
func joinResult(sp *Space, m *SpaceMember) string {
	switch m.Status {
	case SpaceActive:
		return fmt.Sprintf("✅ %s «%s» kursiga qabul qilindi.", m.Name, sp.Title)
	case SpaceDeclined:
		return fmt.Sprintf("❌ %s: so'rovi rad etildi.", m.Name)
	case SpaceRemoved:
		return fmt.Sprintf("%s kursdan chiqarilgan.", m.Name)
	}
	return fmt.Sprintf("%s kursdan chiqib ketgan.", m.Name)
}

// closeJoinAsksLocked: qaror qabul qilindi — botdagi tugmalar o'rniga natija yoziladi
func (s *Server) closeJoinAsksLocked(sp *Space, m *SpaceMember) {
	if len(m.Asks) == 0 || m.Status == SpacePending {
		return
	}
	s.tg.closeAsks(m.Asks, joinResult(sp, m))
	m.Asks = nil
}

// spaceOnMember: makon chatida kimdir kirdi yoki chiqdi (chat_member)
func (s *Server) spaceOnMember(chatID int64, nm TgChatMember) {
	if nm.User.ID == 0 || nm.User.IsBot {
		return
	}
	g, ok := s.groupByChat(chatID)
	if !ok {
		return
	}
	in := nm.Status == "member" || (nm.Status == "restricted" && nm.IsMember)
	if nm.Status == "creator" || nm.Status == "administrator" {
		return // adminlar — o'qituvchilar, o'quvchilar ro'yxatiga kirmaydi
	}
	now := time.Now().UnixMilli()
	var stu Student
	if in {
		stu = s.store.EnsureStudentByTg(nm.User.ID, nm.User.FullName())
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	sp := s.store.spaceOfChatLocked(g.ID)
	if sp == nil || !containsStr(sp.closed(), g.ID) {
		return
	}
	if in {
		m := sp.member(stu)
		m.In = addStr(m.In, g.ID)
		m.Req = dropStr(m.Req, g.ID)
		if m.Status != SpaceActive {
			m.Status, m.JoinedAt, m.ChangedAt = SpaceActive, now, now
		}
		s.closeJoinAsksLocked(sp, m) // Telegram'ning o'zida qabul qilingan bo'lishi mumkin
	} else {
		var m *SpaceMember
		for _, x := range sp.Members {
			if x.TgID == nm.User.ID {
				m = x
			}
		}
		if m == nil {
			return
		}
		m.In = dropStr(m.In, g.ID)
		if len(m.In) == 0 && m.Status == SpaceActive {
			m.Status, m.ChangedAt = SpaceLeft, now
		}
	}
	s.store.touch("space", sp.ID)
}

// spaceDecide: approve | decline | remove. by — qaror qilgan xodim ismi.
// Telegram so'rovlari lock'dan tashqarida; natijada xatolar matni qaytadi (bo'sh — hammasi joyida).
func (s *Server) spaceDecide(spaceID, studentID, action, by string) (SpaceMember, []string, error) {
	now := time.Now().UnixMilli()
	s.store.mu.Lock()
	sp := s.store.Data.Spaces[spaceID]
	if sp == nil {
		s.store.mu.Unlock()
		return SpaceMember{}, nil, fmt.Errorf("Sinf makoni topilmadi")
	}
	m := sp.Members[studentID]
	if m == nil {
		s.store.mu.Unlock()
		return SpaceMember{}, nil, fmt.Errorf("O'quvchi makonda yo'q")
	}
	reqs := append([]string(nil), m.Req...)
	in := append([]string(nil), m.In...)
	switch action {
	case "approve":
		if m.Status != SpaceActive {
			m.JoinedAt = now
		}
		m.Status, m.Req = SpaceActive, nil
	case "decline":
		if m.Status != SpacePending {
			s.store.mu.Unlock()
			return *m, nil, fmt.Errorf("Bu o'quvchi so'rov kutmayapti")
		}
		m.Status, m.Req = SpaceDeclined, nil
	case "remove":
		m.Status, m.Req, m.In = SpaceRemoved, nil, nil
		in = sp.closed() // a'zolik ma'lumoti eskirgan bo'lishi mumkin — barcha yopiq chatlardan
	default:
		s.store.mu.Unlock()
		return *m, nil, fmt.Errorf("Noma'lum amal")
	}
	m.ChangedAt, m.By = now, by
	s.closeJoinAsksLocked(sp, m)
	tgID := m.TgID
	out := *m
	title := sp.Title
	links := map[string]string{}
	for k, v := range sp.Links {
		links[k] = v
	}
	chatOf := map[string]Group{}
	for _, gid := range sp.chats() {
		if g, ok := s.store.groupLocked(gid); ok {
			chatOf[gid] = g
		}
	}
	s.store.touch("space", sp.ID)
	s.store.mu.Unlock()

	errs := []string{}
	if s.tg == nil || tgID == 0 {
		return out, errs, nil
	}
	switch action {
	case "approve":
		for _, gid := range reqs {
			if g, ok := chatOf[gid]; ok {
				if err := s.tg.ApproveJoinRequest(g.TgChatID, tgID); err != nil && !strings.Contains(err.Error(), "USER_ALREADY_PARTICIPANT") {
					errs = append(errs, g.Name+": "+err.Error())
				}
			}
		}
		// Makonning qolgan yopiq chatlari: havola (so'rovi o'zi qabul qilinadi)
		var rest []string
		for gid, l := range links {
			if !containsStr(reqs, gid) && !containsStr(in, gid) {
				if g, ok := chatOf[gid]; ok {
					rest = append(rest, fmt.Sprintf("• %s: %s", g.Name, l))
				}
			}
		}
		sort.Strings(rest)
		msg := fmt.Sprintf("✅ «%s» kursiga qabul qildingiz! Xush kelibsiz.", title)
		if len(rest) > 0 {
			msg += "\n\nKursning boshqa chatlariga ham qo'shiling (so'rov o'zi tasdiqlanadi):\n" + strings.Join(rest, "\n")
		}
		s.tg.Post(tgID, PrioHigh, msg, "", "")
	case "decline":
		for _, gid := range reqs {
			if g, ok := chatOf[gid]; ok {
				_ = s.tg.DeclineJoinRequest(g.TgChatID, tgID)
			}
		}
	case "remove":
		for _, gid := range in {
			g, ok := chatOf[gid]
			if !ok {
				continue
			}
			if err := s.tg.BanChatMember(g.TgChatID, tgID); err != nil {
				if !strings.Contains(err.Error(), "not found") && !strings.Contains(err.Error(), "PARTICIPANT_ID_INVALID") {
					errs = append(errs, g.Name+": "+err.Error())
				}
				continue
			}
			_ = s.tg.UnbanChatMember(g.TgChatID, tgID)
			s.members.Forget(g.TgChatID)
		}
		for _, gid := range reqs {
			if g, ok := chatOf[gid]; ok {
				_ = s.tg.DeclineJoinRequest(g.TgChatID, tgID)
			}
		}
	}
	if len(errs) > 0 {
		log.Printf("[space] %s %s: %v", action, studentID, errs)
	}
	return out, errs, nil
}

// spaceAdminLocked: foydalanuvchi makon chatlaridan birida admin (yoki makon egasi)
func (s *Server) spaceAdmin(sp *Space, me Identity) bool {
	if sp.OwnerID == me.StudentID {
		return true
	}
	return s.roleIn(me, sp.closed()) == MemberAdmin
}

// onSpaceCallback: bot xabaridagi "Qabul qilish / Rad etish"
func (s *Server) onSpaceCallback(cb *tgCallback) {
	yes := strings.HasPrefix(cb.Data, spaceCbOK)
	rest := strings.TrimPrefix(strings.TrimPrefix(cb.Data, spaceCbOK), spaceCbNo)
	spaceID, sid, _ := strings.Cut(rest, ":")
	me := Identity{StudentID: s.studentIDByTg(cb.From.ID), TgID: cb.From.ID, Name: cb.From.FullName()}

	s.store.mu.RLock()
	var sp *Space
	if x := s.store.Data.Spaces[spaceID]; x != nil {
		sp = x.clone()
	}
	s.store.mu.RUnlock()

	reply := ""
	switch {
	case sp == nil:
		reply = "Bu sinf makoni o'chirilgan."
	case !s.spaceAdmin(sp, me):
		reply = "Faqat kurs o'qituvchisi qaror qila oladi."
	case sp.Members[sid] == nil:
		reply = "Bu so'rov topilmadi."
	case sp.Members[sid].Status != SpacePending:
		reply = joinResult(sp, sp.Members[sid])
	default:
		action := "decline"
		if yes {
			action = "approve"
		}
		m, _, err := s.spaceDecide(spaceID, sid, action, me.Name)
		if reply = joinResult(sp, &m); err != nil {
			reply = err.Error()
		}
	}
	s.tg.answerAsk(cb, reply)
}

// ===================== API =====================

type SpaceChat struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Role     string `json:"role"` // channel | chat | public
	Link     string `json:"link,omitempty"`
	Inactive bool   `json:"inactive,omitempty"`
}

type SpaceCounts struct {
	Pending  int `json:"pending"`
	Active   int `json:"active"`
	Left     int `json:"left"`
	Removed  int `json:"removed"`
	Declined int `json:"declined"`
}

type SpaceView struct {
	ID        string         `json:"id"`
	Title     string         `json:"title"`
	Policy    string         `json:"policy"`
	CreatedAt int64          `json:"createdAt"`
	Owner     bool           `json:"owner"`
	Chats     []SpaceChat    `json:"chats"`
	Counts    SpaceCounts    `json:"counts"`
	Members   []*SpaceMember `json:"members,omitempty"`
}

func (st *Store) spaceViewLocked(sp *Space, me Identity, withMembers bool) SpaceView {
	v := SpaceView{ID: sp.ID, Title: sp.Title, Policy: sp.Policy, CreatedAt: sp.CreatedAt, Owner: sp.OwnerID == me.StudentID, Chats: []SpaceChat{}}
	add := func(id, role string) {
		if id == "" {
			return
		}
		c := SpaceChat{ID: id, Role: role, Link: sp.Links[id]}
		if g, ok := st.groupLocked(id); ok {
			c.Name, c.Inactive = g.Name, g.Inactive
		}
		v.Chats = append(v.Chats, c)
	}
	add(sp.ChannelID, "channel")
	add(sp.ChatID, "chat")
	add(sp.PublicID, "public")
	for _, m := range sp.Members {
		switch m.Status {
		case SpacePending:
			v.Counts.Pending++
		case SpaceActive:
			v.Counts.Active++
		case SpaceLeft:
			v.Counts.Left++
		case SpaceRemoved:
			v.Counts.Removed++
		case SpaceDeclined:
			v.Counts.Declined++
		}
		if withMembers {
			c := *m
			c.Asks = nil
			v.Members = append(v.Members, &c)
		}
	}
	if withMembers {
		sort.Slice(v.Members, func(i, j int) bool {
			a, b := v.Members[i], v.Members[j]
			if (a.Status == SpacePending) != (b.Status == SpacePending) {
				return a.Status == SpacePending
			}
			if a.Status == SpacePending {
				return a.RequestedAt > b.RequestedAt
			}
			return strings.ToLower(a.Name) < strings.ToLower(b.Name)
		})
		if v.Members == nil {
			v.Members = []*SpaceMember{}
		}
	}
	return v
}

// mySpaces: makon chatlaridan birida admin bo'lgan makonlar
func (s *Server) mySpaces(me Identity) []*Space {
	admin := map[string]bool{}
	for _, g := range s.adminGroupsOf(me) {
		admin[g.ID] = true
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	out := []*Space{}
	for _, sp := range s.store.Data.Spaces {
		ok := sp.OwnerID == me.StudentID
		for _, gid := range sp.closed() {
			ok = ok || admin[gid]
		}
		if ok {
			out = append(out, sp.clone())
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt > out[j].CreatedAt })
	return out
}

// GET /api/spaces — makonlar va makonga hali kirmagan (admin bo'lgan) guruh/kanallar
func (s *Server) handleSpaces(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	spaces := s.mySpaces(me)
	groups := s.adminGroupsOf(me)
	type option struct {
		Group  Group  `json:"group"`
		Linked string `json:"linked,omitempty"` // Telegram'da ulangan kanal/guruh (Group.ID)
	}
	s.store.mu.RLock()
	views := make([]SpaceView, 0, len(spaces))
	for _, sp := range spaces {
		views = append(views, s.store.spaceViewLocked(sp, me, false))
	}
	free := []option{}
	for _, g := range groups {
		if s.store.spaceOfChatLocked(g.ID) == nil {
			free = append(free, option{Group: g})
		}
	}
	s.store.mu.RUnlock()
	// Kanal <-> muhokama guruhi bog'lanishi (Telegram'dan, faqat kanallar uchun)
	if s.tg != nil {
		for i := range free {
			if free[i].Group.Kind != "channel" || free[i].Group.TgChatID == 0 {
				continue
			}
			if lid, err := s.tg.LinkedChat(free[i].Group.TgChatID); err == nil && lid != 0 {
				if lg, ok := s.groupByChat(lid); ok {
					free[i].Linked = lg.ID
				}
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"spaces": views, "options": free})
}

// POST /api/spaces {title, channelId, chatId, publicId, policy}
func (s *Server) handleCreateSpace(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	var req struct {
		Title     string `json:"title"`
		ChannelID string `json:"channelId"`
		ChatID    string `json:"chatId"`
		PublicID  string `json:"publicId"`
		Policy    string `json:"policy"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	req.Title = strings.TrimSpace(req.Title)
	if req.ChannelID == "" && req.ChatID == "" {
		writeErr(w, http.StatusBadRequest, "Yopiq kanal yoki muhokama guruhini tanlang")
		return
	}
	if len([]rune(req.Title)) > 80 {
		writeErr(w, http.StatusBadRequest, "Nomi juda uzun")
		return
	}
	if req.Policy != SpacePolicyAuto {
		req.Policy = SpacePolicyManual
	}
	ids := []string{}
	for _, id := range []string{req.ChannelID, req.ChatID, req.PublicID} {
		if id != "" {
			if containsStr(ids, id) {
				writeErr(w, http.StatusBadRequest, "Bitta chat ikki marta tanlangan")
				return
			}
			ids = append(ids, id)
		}
	}
	if !s.adminOfAll(me, ids) {
		writeErr(w, http.StatusForbidden, "Tanlangan barcha kanal va guruhlarda admin bo'lishingiz kerak")
		return
	}
	now := time.Now().UnixMilli()
	s.store.mu.Lock()
	for _, id := range ids {
		if x := s.store.spaceOfChatLocked(id); x != nil {
			g, _ := s.store.groupLocked(id)
			s.store.mu.Unlock()
			writeErr(w, http.StatusConflict, fmt.Sprintf("«%s» allaqachon «%s» makonida", g.Name, x.Title))
			return
		}
	}
	if req.ChannelID != "" {
		if g, _ := s.store.groupLocked(req.ChannelID); g.Kind != "channel" {
			s.store.mu.Unlock()
			writeErr(w, http.StatusBadRequest, "Yopiq kanal sifatida kanal tanlang")
			return
		}
	}
	if req.ChatID != "" {
		if g, _ := s.store.groupLocked(req.ChatID); g.Kind == "channel" {
			s.store.mu.Unlock()
			writeErr(w, http.StatusBadRequest, "Muhokama uchun guruh tanlang (kanal emas)")
			return
		}
	}
	if req.Title == "" {
		first := req.ChannelID
		if first == "" {
			first = req.ChatID
		}
		g, _ := s.store.groupLocked(first)
		req.Title = g.Name
	}
	sp := &Space{ID: fmt.Sprintf("sp%d", now), Title: req.Title, OwnerID: me.StudentID, ChannelID: req.ChannelID, ChatID: req.ChatID,
		PublicID: req.PublicID, Policy: req.Policy, Links: map[string]string{}, Members: map[string]*SpaceMember{}, CreatedAt: now}
	for s.store.Data.Spaces[sp.ID] != nil {
		now++
		sp.ID = fmt.Sprintf("sp%d", now)
	}
	s.store.seedSpaceLocked(sp, now)
	s.store.Data.Spaces[sp.ID] = sp
	s.store.touch("space", sp.ID)
	// Makon chatlaridan birining kursi bo'lsa — ikkinchisi ham shu kursga ulanadi (bitta makon — bitta kurs)
	for _, id := range sp.closed() {
		c := s.store.courseOfChatLocked(id, "")
		if c == nil {
			continue
		}
		for _, other := range sp.closed() {
			if !containsStr(c.chats(), other) && s.store.courseOfChatLocked(other, c.ID) == nil {
				c.Linked = append(c.Linked, other)
				s.store.touch("course", c.ID)
			}
		}
		break
	}
	s.store.mu.Unlock()

	linkErrs := s.refreshSpaceLinks(sp.ID)
	s.writeSpace(w, sp.ID, me, linkErrs)
}

// refreshSpaceLinks: yopiq chatlar uchun yangi qo'shilish so'rovi havolalari
func (s *Server) refreshSpaceLinks(spaceID string) []string {
	if s.tg == nil {
		return nil
	}
	s.store.mu.RLock()
	sp := s.store.Data.Spaces[spaceID]
	if sp == nil {
		s.store.mu.RUnlock()
		return nil
	}
	title := sp.Title
	chats := []Group{}
	for _, gid := range sp.closed() {
		if g, ok := s.store.groupLocked(gid); ok {
			chats = append(chats, g)
		}
	}
	s.store.mu.RUnlock()
	links := map[string]string{}
	errs := []string{}
	for _, g := range chats {
		name := "TestAI: " + title
		if r := []rune(name); len(r) > 32 {
			name = string(r[:32])
		}
		l, err := s.tg.CreateJoinRequestLink(g.TgChatID, name)
		if err != nil {
			errs = append(errs, g.Name+": botda «foydalanuvchilarni taklif qilish» huquqi yo'q")
			continue
		}
		links[g.ID] = l
	}
	s.store.mu.Lock()
	if sp := s.store.Data.Spaces[spaceID]; sp != nil {
		if sp.Links == nil {
			sp.Links = map[string]string{}
		}
		for k, v := range links {
			sp.Links[k] = v
		}
		s.store.touch("space", sp.ID)
	}
	s.store.mu.Unlock()
	return errs
}

// loadSpace: makon va so'rovchi uning admini ekanini tekshiradi
func (s *Server) loadSpace(w http.ResponseWriter, r *http.Request) (*Space, Identity, bool) {
	me := identityFrom(r)
	s.store.mu.RLock()
	var sp *Space
	if x := s.store.Data.Spaces[r.PathValue("id")]; x != nil {
		sp = x.clone()
	}
	s.store.mu.RUnlock()
	if sp == nil {
		writeErr(w, http.StatusNotFound, "Sinf makoni topilmadi")
		return nil, me, false
	}
	if !s.spaceAdmin(sp, me) {
		writeErr(w, http.StatusForbidden, "Bu makonni faqat uning o'qituvchilari boshqaradi")
		return nil, me, false
	}
	return sp, me, true
}

func (s *Server) writeSpace(w http.ResponseWriter, id string, me Identity, warnings []string) {
	s.store.mu.RLock()
	sp := s.store.Data.Spaces[id]
	if sp == nil {
		s.store.mu.RUnlock()
		writeErr(w, http.StatusNotFound, "Sinf makoni topilmadi")
		return
	}
	v := s.store.spaceViewLocked(sp, me, true)
	s.store.mu.RUnlock()
	if warnings == nil {
		warnings = []string{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"space": v, "warnings": warnings})
}

// GET /api/spaces/{id}
func (s *Server) handleSpace(w http.ResponseWriter, r *http.Request) {
	sp, me, ok := s.loadSpace(w, r)
	if !ok {
		return
	}
	s.writeSpace(w, sp.ID, me, nil)
}

// POST /api/spaces/{id}/settings {title?, policy?}
func (s *Server) handleSpaceSettings(w http.ResponseWriter, r *http.Request) {
	sp, me, ok := s.loadSpace(w, r)
	if !ok {
		return
	}
	var req struct {
		Title  *string `json:"title"`
		Policy *string `json:"policy"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if req.Title != nil {
		t := strings.TrimSpace(*req.Title)
		if t == "" || len([]rune(t)) > 80 {
			writeErr(w, http.StatusBadRequest, "Nomi 1–80 belgi bo'lsin")
			return
		}
		req.Title = &t
	}
	if req.Policy != nil && *req.Policy != SpacePolicyAuto && *req.Policy != SpacePolicyManual {
		writeErr(w, http.StatusBadRequest, "Noma'lum qoida")
		return
	}
	s.store.mu.Lock()
	if x := s.store.Data.Spaces[sp.ID]; x != nil {
		if req.Title != nil {
			x.Title = *req.Title
		}
		if req.Policy != nil {
			x.Policy = *req.Policy
		}
		s.store.touch("space", x.ID)
	}
	s.store.mu.Unlock()
	s.writeSpace(w, sp.ID, me, nil)
}

// POST /api/spaces/{id}/links — havolalarni yangilash (eskisi ishlashda davom etadi, Telegram'da bekor qilinmaydi)
func (s *Server) handleSpaceLinks(w http.ResponseWriter, r *http.Request) {
	sp, me, ok := s.loadSpace(w, r)
	if !ok {
		return
	}
	errs := s.refreshSpaceLinks(sp.ID)
	s.writeSpace(w, sp.ID, me, errs)
}

// POST /api/spaces/{id}/members/{sid} {action: approve|decline|remove}
func (s *Server) handleSpaceMember(w http.ResponseWriter, r *http.Request) {
	sp, me, ok := s.loadSpace(w, r)
	if !ok {
		return
	}
	var req struct {
		Action string `json:"action"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	by := me.Name
	if by == "" {
		s.store.mu.RLock()
		if i := s.store.studentPos(me.StudentID, 0); i >= 0 {
			by = s.store.Data.Students[i].Name
		}
		s.store.mu.RUnlock()
	}
	_, errs, err := s.spaceDecide(sp.ID, r.PathValue("sid"), req.Action, by)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	s.writeSpace(w, sp.ID, me, errs)
}

// DELETE /api/spaces/{id} — makonni tarqatish (Telegram'dagi kanal va guruh, a'zolar o'z joyida qoladi)
func (s *Server) handleDeleteSpace(w http.ResponseWriter, r *http.Request) {
	sp, me, ok := s.loadSpace(w, r)
	if !ok {
		return
	}
	if sp.OwnerID != me.StudentID && !me.DevTeacher {
		writeErr(w, http.StatusForbidden, "Makonni faqat uni yaratgan o'qituvchi o'chira oladi")
		return
	}
	s.store.mu.Lock()
	delete(s.store.Data.Spaces, sp.ID)
	s.store.touch("space", sp.ID)
	s.store.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
