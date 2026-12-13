package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// Kurs CRM — o'qituvchining "O'quvchilar" sahifasi:
//
//   - bitta havola: t.me/<bot>?start=kurs_<kod>. O'quvchi botni ochadi, bot unga kurs kanali va guruhining
//     qo'shilish tugmalarini beradi, so'rovni bot o'zi (yoki o'qituvchi) qabul qiladi. Telegram bir bosishda
//     ikki chatga qo'shishga yo'l qo'ymaydi, shuning uchun tugma ikkita, lekin tarqatiladigan havola bitta.
//   - chiqarish: kanal va guruhdan birdan (space.go).
//   - to'lov: o'qituvchi narx va kartalarini bir marta yozadi; o'quvchi o'tkazib, chekini yuklaydi;
//     o'qituvchi ilovada yoki botdagi tugma bilan tasdiqlaydi. Pul o'qituvchining o'z kartasiga tushadi.

const (
	PayWait     = "pending"  // chek yuklangan, o'qituvchi tekshiradi
	PayPaid     = "paid"     // tasdiqlangan yoki o'qituvchi o'zi belgilagan
	PayRejected = "rejected" // chek rad etilgan
	PayVoid     = "void"     // o'qituvchi to'lovni bekor qilgan

	courseInvitePrefix = "kurs_"
	payCbOK            = "cpok:"
	payCbNo            = "cpno:"
	payMaxCards        = 4
	payMaxPrice        = 100_000_000
)

type CoursePay struct {
	Price   int64     `json:"price"`
	Monthly bool      `json:"monthly"` // har oy; aks holda kurs uchun bir marta
	Cards   []PayCard `json:"cards"`
	Note    string    `json:"note,omitempty"`
}

type PayCard struct {
	Number string `json:"number"`
	Holder string `json:"holder"`
}

type CoursePayment struct {
	ID        string `json:"id"`
	CourseID  string `json:"courseId"`
	StudentID string `json:"studentId"`
	Amount    int64  `json:"amount"`
	Status    string `json:"status"`
	Months    int    `json:"months,omitempty"` // oylik to'lovda necha oyga
	Until     int64  `json:"until,omitempty"`  // shu vaqtgacha to'langan (oylik)
	Manual    bool   `json:"manual,omitempty"` // o'qituvchi cheksiz belgilagan (naqd)
	Ext       string `json:"ext,omitempty"`    // chek rasmi
	Hash      string `json:"hash,omitempty"`
	CreatedAt int64  `json:"createdAt"`
	DecidedAt int64  `json:"decidedAt,omitempty"`
	By        string `json:"by,omitempty"`
	Note      string `json:"note,omitempty"` // rad etish sababi
}

func (p *CoursePayment) path() string { return filepath.Join(receiptsDir(), p.ID+p.Ext) }

// dropCoursePayLocked: to'lov yozuvi va chek rasmini o'chiradi (kurs o'chirilganda)
func (st *Store) dropCoursePayLocked(id string) {
	if p := st.Data.CoursePays[id]; p != nil && p.Ext != "" {
		_ = os.Remove(p.path())
	}
	delete(st.Data.CoursePays, id)
	st.touch("coursepay", id)
}

// coursePaysLocked: kurs to'lovlari (sid bo'sh — hammasi), yangisi oldinda
func (st *Store) coursePaysLocked(cid, sid string) []*CoursePayment {
	out := []*CoursePayment{}
	for _, p := range st.Data.CoursePays {
		if p.CourseID == cid && (sid == "" || p.StudentID == sid) {
			out = append(out, p)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].CreatedAt != out[j].CreatedAt {
			return out[i].CreatedAt > out[j].CreatedAt
		}
		return out[i].ID > out[j].ID
	})
	return out
}

// PayState: o'quvchining shu kurs bo'yicha to'lov holati
type PayState struct {
	State string `json:"state"` // off (narx qo'yilmagan) | paid | unpaid
	Until int64  `json:"until,omitempty"`
	Wait  string `json:"wait,omitempty"` // tekshirilmagan chek (to'lov ID)
	Total int64  `json:"total"`          // jami to'lagan
}

func payStateOf(c *Course, list []*CoursePayment, now int64) PayState {
	v := PayState{State: "unpaid"}
	paid := false
	for _, p := range list {
		switch p.Status {
		case PayWait:
			v.Wait = p.ID
		case PayPaid:
			paid = true
			v.Total += p.Amount
			v.Until = max(v.Until, p.Until)
		}
	}
	switch {
	case c.Pay == nil || c.Pay.Price == 0:
		v.State = "off"
	case c.Pay.Monthly && v.Until > now, !c.Pay.Monthly && paid:
		v.State = "paid"
	}
	if c.Pay == nil || !c.Pay.Monthly {
		v.Until = 0
	}
	return v
}

// markPaidLocked: to'lovni tasdiqlaydi; oylikda muddat oxirgi to'langan kundan (o'tib ketgan bo'lsa — bugundan) uzayadi
func (st *Store) markPaidLocked(c *Course, p *CoursePayment, by string, now time.Time) {
	p.Status, p.DecidedAt, p.By, p.Note = PayPaid, now.UnixMilli(), by, ""
	if c.Pay != nil && c.Pay.Monthly {
		p.Months = max(p.Months, 1)
		from := now
		for _, x := range st.coursePaysLocked(c.ID, p.StudentID) {
			if x.ID != p.ID && x.Status == PayPaid && x.Until > from.UnixMilli() {
				from = time.UnixMilli(x.Until)
			}
		}
		p.Until = from.In(uzTime).AddDate(0, p.Months, 0).UnixMilli()
	}
	st.touch("coursepay", p.ID)
}

func (b *BotNotifier) coursePayLink(courseID string) string {
	if b.miniAppLink == "" {
		return ""
	}
	return b.miniAppLink + "?startapp=pay_" + courseID
}

// ===================== Makon va havola =====================

// ensureCourseSpaceLocked: kursning kanal va guruhi bitta makonda bo'lsin (kirish va chiqarish shu orqali)
func (st *Store) ensureCourseSpaceLocked(c *Course, me Identity, now int64) (*Space, string) {
	sp := st.courseSpaceLocked(c)
	if sp == nil {
		sp = &Space{ID: fmt.Sprintf("sp%d", now), Title: c.Title, OwnerID: me.StudentID, Policy: SpacePolicyAuto,
			Links: map[string]string{}, Members: map[string]*SpaceMember{}, CreatedAt: now}
		for st.Data.Spaces[sp.ID] != nil {
			now++
			sp.ID = fmt.Sprintf("sp%d", now)
		}
	}
	for _, gid := range c.chats() {
		if containsStr(sp.chats(), gid) {
			continue
		}
		g, ok := st.groupLocked(gid)
		if !ok {
			continue
		}
		if x := st.spaceOfChatLocked(gid); x != nil {
			return nil, fmt.Sprintf("«%s» boshqa makonda turibdi: «%s»", g.Name, x.Title)
		}
		switch {
		case g.Kind == "channel" && sp.ChannelID == "":
			sp.ChannelID = gid
		case g.Kind != "channel" && sp.ChatID == "":
			sp.ChatID = gid
		}
	}
	if sp.Invite == "" {
		sp.Invite = newParentCode()
	}
	st.Data.Spaces[sp.ID] = sp
	st.seedSpaceLocked(sp, now)
	st.touch("space", sp.ID)
	return sp, ""
}

func (s *Server) courseInviteLink(code string) string {
	if code == "" {
		return ""
	}
	return fmt.Sprintf("https://t.me/%s?start=%s%s", strings.TrimPrefix(s.auth.BotUsername, "@"), courseInvitePrefix, code)
}

// onCourseInvite: bot /start kurs_<kod> — kanal va guruhga qo'shilish tugmalari
func (s *Server) onCourseInvite(chatID int64, from TgUser, code string) {
	stu := s.store.EnsureStudentByTg(from.ID, from.FullName())
	s.store.mu.RLock()
	var sp *Space
	for _, x := range s.store.Data.Spaces {
		if code != "" && x.Invite == code {
			sp = x.clone()
		}
	}
	names, title, courseID := map[string]Group{}, "", ""
	if sp != nil {
		title = sp.Title
		for _, gid := range sp.closed() {
			if g, ok := s.store.groupLocked(gid); ok {
				names[gid] = g
			}
			if c := s.store.courseOfChatLocked(gid, ""); c != nil {
				title, courseID = c.Title, c.ID
			}
		}
	}
	s.store.mu.RUnlock()
	if s.tg == nil {
		return
	}
	if sp == nil {
		s.tg.Post(chatID, PrioHigh, "Bu havola eskirgan. O'qituvchidan yangi havola so'rang.", "", "")
		return
	}
	rows := [][]map[string]string{}
	in := []string{}
	if m := sp.Members[stu.ID]; m != nil && m.Status == SpaceActive {
		in = m.In
	}
	for _, gid := range sp.closed() {
		if containsStr(in, gid) || sp.Links[gid] == "" {
			continue
		}
		label := "💬 Guruhga qo'shilish"
		if gid == sp.ChannelID {
			label = "📺 Kanalga qo'shilish"
		}
		rows = append(rows, []map[string]string{{"text": label, "url": sp.Links[gid]}})
	}
	text := fmt.Sprintf("🎓 «%s» kursiga xush kelibsiz!\n\n", title)
	switch {
	case len(rows) == 0:
		text = fmt.Sprintf("✅ Siz «%s» kursidasiz.", title)
	case len(rows) == 1:
		text += "Pastdagi tugmani bosing va so'rov yuboring."
	default:
		text += "Ikkala tugmani ham bosing va so'rov yuboring: darslar kanalda, savol-javob guruhda."
	}
	if len(rows) > 0 {
		if sp.Policy == SpacePolicyAuto {
			text += " So'rov darrov qabul qilinadi."
		} else {
			text += " O'qituvchi tasdiqlashi bilan sizga xabar beraman."
		}
	}
	if l := s.bot.courseLink(courseID); courseID != "" && l != "" {
		rows = append(rows, []map[string]string{{"text": "📚 Kursni ochish", "url": l}})
	}
	payload := map[string]any{"chat_id": chatID, "text": text}
	if len(rows) > 0 {
		payload["reply_markup"] = map[string]any{"inline_keyboard": rows}
	}
	s.tg.Queue(chatID, PrioHigh, "sendMessage", func() error { return s.tg.callJSON("sendMessage", payload, nil) })
}

// ===================== O'qituvchi API =====================

type CrmRow struct {
	Student  Student  `json:"student"`
	Username string   `json:"username,omitempty"`
	JoinedAt int64    `json:"joinedAt,omitempty"`
	Pay      PayState `json:"pay"`
}

type CrmPayment struct {
	CoursePayment
	Name string `json:"name"`
}

type CourseCrm struct {
	CourseID string         `json:"courseId"`
	Title    string         `json:"title"`
	Pay      *CoursePay     `json:"pay,omitempty"`
	Chats    []SpaceChat    `json:"chats"`
	SpaceID  string         `json:"spaceId,omitempty"`
	Link     string         `json:"link,omitempty"`
	Policy   string         `json:"policy"`
	Rows     []CrmRow       `json:"rows"`
	Requests []*SpaceMember `json:"requests"`
	Payments []CrmPayment   `json:"payments"`
	Month    int64          `json:"month"` // shu oydagi tushum
	// Telegram huquqi yetmagan joylar
	Warnings []string `json:"warnings,omitempty"`
}

func (s *Server) courseCrmLocked(c *Course, now time.Time) CourseCrm {
	st := s.store
	v := CourseCrm{CourseID: c.ID, Title: c.Title, Pay: c.Pay, Policy: SpacePolicyAuto, Chats: []SpaceChat{}, Rows: []CrmRow{}, Requests: []*SpaceMember{}, Payments: []CrmPayment{}}
	sp := st.courseSpaceLocked(c)
	for _, gid := range c.chats() {
		if g, ok := st.groupLocked(gid); ok {
			role := "chat"
			if g.Kind == "channel" {
				role = "channel"
			}
			v.Chats = append(v.Chats, SpaceChat{ID: gid, Name: g.Name, Role: role, Inactive: g.Inactive})
		}
	}
	if sp != nil {
		v.SpaceID, v.Policy, v.Link = sp.ID, sp.Policy, s.courseInviteLink(sp.Invite)
		for _, m := range sp.Members {
			if m.Status == SpacePending {
				x := *m
				v.Requests = append(v.Requests, &x)
			}
		}
		sort.Slice(v.Requests, func(i, j int) bool { return v.Requests[i].RequestedAt > v.Requests[j].RequestedAt })
	}
	byStudent := map[string][]*CoursePayment{}
	local := now.In(uzTime)
	month := time.Date(local.Year(), local.Month(), 1, 0, 0, 0, 0, uzTime).UnixMilli()
	names := map[string]string{}
	for _, x := range st.Data.Students {
		names[x.ID] = x.Name
	}
	for _, p := range st.coursePaysLocked(c.ID, "") {
		byStudent[p.StudentID] = append(byStudent[p.StudentID], p)
		if p.Status == PayPaid && p.DecidedAt >= month {
			v.Month += p.Amount
		}
		x := CrmPayment{CoursePayment: *p, Name: names[p.StudentID]}
		x.Hash = ""
		v.Payments = append(v.Payments, x)
	}
	for _, stu := range st.courseMembersLocked(c) {
		r := CrmRow{Student: stu, Pay: payStateOf(c, byStudent[stu.ID], now.UnixMilli())}
		if sp != nil {
			if m := sp.Members[stu.ID]; m != nil {
				if m.Status == SpaceRemoved {
					continue // hozirgina chiqarilgan
				}
				r.Username, r.JoinedAt = m.Username, m.JoinedAt
			}
		}
		v.Rows = append(v.Rows, r)
	}
	sort.SliceStable(v.Rows, func(i, j int) bool {
		return strings.ToLower(v.Rows[i].Student.Name) < strings.ToLower(v.Rows[j].Student.Name)
	})
	return v
}

func (s *Server) writeCourseCrm(w http.ResponseWriter, id string, warnings []string) {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	c := s.store.Data.Courses[id]
	if c == nil {
		writeErr(w, http.StatusNotFound, "Kurs topilmadi")
		return
	}
	v := s.courseCrmLocked(c, time.Now())
	v.Warnings = warnings
	writeJSON(w, http.StatusOK, v)
}

// GET /api/courses/{id}/crm
func (s *Server) handleCourseCrm(w http.ResponseWriter, r *http.Request) {
	if c, _, ok := s.courseAdmin(w, r); ok {
		s.writeCourseCrm(w, c.ID, nil)
	}
}

// POST /api/courses/{id}/invite {policy?, rotate?} — tarqatiladigan havola (makon bo'lmasa ochiladi)
func (s *Server) handleCourseInvite(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	me := identityFrom(r)
	var req struct {
		Policy string `json:"policy"`
		Rotate bool   `json:"rotate"`
	}
	_ = jsonDecodeLimited(w, r, &req)
	if req.Policy != "" && req.Policy != SpacePolicyAuto && req.Policy != SpacePolicyManual {
		writeErr(w, http.StatusBadRequest, "Noma'lum qoida")
		return
	}
	s.store.mu.Lock()
	live := s.store.Data.Courses[c.ID]
	if live == nil {
		s.store.mu.Unlock()
		writeErr(w, http.StatusNotFound, "Kurs topilmadi")
		return
	}
	sp, msg := s.store.ensureCourseSpaceLocked(live, me, time.Now().UnixMilli())
	if msg != "" {
		s.store.mu.Unlock()
		writeErr(w, http.StatusConflict, msg)
		return
	}
	if req.Policy != "" {
		sp.Policy = req.Policy
	}
	if req.Rotate {
		sp.Invite = newParentCode()
	}
	missing := false
	for _, gid := range sp.closed() {
		missing = missing || sp.Links[gid] == ""
	}
	id := sp.ID
	s.store.mu.Unlock()
	var warn []string
	if missing {
		warn = s.refreshSpaceLinks(id)
	}
	s.writeCourseCrm(w, c.ID, warn)
}

// POST /api/courses/{id}/students/{sid}/remove — kanal va guruhdan birdan
func (s *Server) handleCourseRemoveStudent(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	me, sid := identityFrom(r), r.PathValue("sid")
	s.store.mu.Lock()
	live := s.store.Data.Courses[c.ID]
	var stu *Student
	if live != nil {
		for _, m := range s.store.courseMembersLocked(live) {
			if m.ID == sid {
				x := m
				stu = &x
			}
		}
	}
	if stu == nil {
		s.store.mu.Unlock()
		writeErr(w, http.StatusNotFound, "O'quvchi bu kursda emas")
		return
	}
	sp, msg := s.store.ensureCourseSpaceLocked(live, me, time.Now().UnixMilli())
	if msg != "" {
		s.store.mu.Unlock()
		writeErr(w, http.StatusConflict, msg)
		return
	}
	sp.member(*stu)
	chats := sp.closed()
	spaceID := sp.ID
	s.store.mu.Unlock()

	_, errs, err := s.spaceDecide(spaceID, sid, "remove", me.Name)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	s.store.mu.Lock()
	if len(errs) > 0 { // Telegram chiqarmadi: ro'yxatda qolsin, o'qituvchi sababini ko'rsin
		if x := s.store.Data.Spaces[spaceID]; x != nil && x.Members[sid] != nil {
			x.Members[sid].Status, x.Members[sid].In = SpaceActive, chats
			s.store.touch("space", spaceID)
		}
		s.store.mu.Unlock()
		writeErr(w, http.StatusConflict, "Telegram chiqarishga ruxsat bermadi. Bot guruh va kanalda admin bo'lsin, «foydalanuvchilarni bloklash» huquqi yoqilsin")
		return
	}
	for _, gid := range chats {
		if s.store.Data.Memberships[sid][gid] == MemberMember {
			delete(s.store.Data.Memberships[sid], gid)
		}
	}
	s.store.touch("membership", sid)
	s.store.mu.Unlock()
	s.writeCourseCrm(w, c.ID, nil)
}

// PUT /api/courses/{id}/pay {price, monthly, cards, note} — bir marta sozlanadi; price 0 — to'lov o'chadi
func (s *Server) handleCoursePaySettings(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	var p CoursePay
	if err := jsonDecodeLimited(w, r, &p); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	if p.Price < 0 || p.Price > payMaxPrice {
		writeErr(w, http.StatusBadRequest, "Narx noto'g'ri")
		return
	}
	p.Note = strings.TrimSpace(p.Note)
	if len([]rune(p.Note)) > 300 {
		writeErr(w, http.StatusBadRequest, "Izoh 300 belgigacha")
		return
	}
	cards := []PayCard{}
	for _, x := range p.Cards {
		n := strings.Map(func(r rune) rune {
			if r == ' ' || r == '-' {
				return -1
			}
			return r
		}, x.Number)
		x.Holder = strings.TrimSpace(x.Holder)
		if n == "" && x.Holder == "" {
			continue
		}
		if len(n) != 16 || strings.Trim(n, "0123456789") != "" {
			writeErr(w, http.StatusBadRequest, "Karta raqami 16 ta raqam bo'lsin")
			return
		}
		if x.Holder == "" || len([]rune(x.Holder)) > 60 {
			writeErr(w, http.StatusBadRequest, "Karta egasining ismini yozing")
			return
		}
		cards = append(cards, PayCard{Number: n, Holder: x.Holder})
	}
	if len(cards) > payMaxCards {
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("Ko'pi bilan %d ta karta", payMaxCards))
		return
	}
	if p.Price > 0 && len(cards) == 0 {
		writeErr(w, http.StatusBadRequest, "Kamida bitta karta raqamini yozing")
		return
	}
	p.Cards = cards
	s.store.mu.Lock()
	if live := s.store.Data.Courses[c.ID]; live != nil {
		live.Pay = &p
		s.store.touch("course", live.ID)
	}
	s.store.mu.Unlock()
	s.writeCourseCrm(w, c.ID, nil)
}

func (p *CoursePay) label() string {
	if p.Monthly {
		return fmtSum(int(p.Price)) + " / oy"
	}
	return fmtSum(int(p.Price))
}

// POST /api/courses/{id}/pay/remind {students} — to'lov xabari; students bo'sh — hamma to'lamaganlarga
func (s *Server) handleCoursePayRemind(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	var req struct {
		Students []string `json:"students"`
	}
	if err := jsonDecodeLimited(w, r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	now := time.Now()
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	live := s.store.Data.Courses[c.ID]
	if live == nil || live.Pay == nil || live.Pay.Price == 0 {
		writeErr(w, http.StatusConflict, "Avval kurs narxi va kartani yozing")
		return
	}
	sent := 0
	for _, row := range s.courseCrmLocked(live, now).Rows {
		if row.Student.TgID == 0 && s.tg != nil {
			continue
		}
		if len(req.Students) > 0 {
			if !containsStr(req.Students, row.Student.ID) {
				continue
			}
		} else if row.Pay.State != "unpaid" || row.Pay.Wait != "" {
			continue
		}
		text := fmt.Sprintf("💳 «%s» kursi uchun to'lov: %s", live.Title, live.Pay.label())
		if row.Pay.Until > now.UnixMilli() {
			text += fmt.Sprintf("\nTo'langan muddat: %s gacha", time.UnixMilli(row.Pay.Until).In(uzTime).Format("02.01.2006"))
		}
		text += "\n\nPastdagi tugmani bosing: karta raqami va chek yuklash joyi shu yerda."
		s.bot.SendPrivate(row.Student.TgID, "course_pay", text, "💳 To'lov qilish", s.bot.coursePayLink(live.ID))
		sent++
	}
	writeJSON(w, http.StatusOK, map[string]any{"sent": sent})
}

// POST /api/courses/{id}/payments {studentId, amount, months} — naqd yoki cheksiz to'lovni belgilash
func (s *Server) handleCourseManualPay(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	me := identityFrom(r)
	var req struct {
		StudentID string `json:"studentId"`
		Amount    int64  `json:"amount"`
		Months    int    `json:"months"`
	}
	if err := jsonDecodeLimited(w, r, &req); err != nil || req.Amount < 0 || req.Amount > payMaxPrice || req.Months < 0 || req.Months > 12 {
		writeErr(w, http.StatusBadRequest, "Summa yoki muddat noto'g'ri")
		return
	}
	now := time.Now()
	s.store.mu.Lock()
	live := s.store.Data.Courses[c.ID]
	found := false
	if live != nil {
		for _, m := range s.store.courseMembersLocked(live) {
			found = found || m.ID == req.StudentID
		}
	}
	if !found || live.Pay == nil || live.Pay.Price == 0 {
		s.store.mu.Unlock()
		writeErr(w, http.StatusConflict, "Avval kurs narxini yozing")
		return
	}
	p := &CoursePayment{ID: newCourseID("cp"), CourseID: c.ID, StudentID: req.StudentID, Amount: req.Amount, Months: req.Months, Manual: true, CreatedAt: now.UnixMilli()}
	s.store.Data.CoursePays[p.ID] = p
	s.store.markPaidLocked(live, p, me.Name, now)
	s.store.mu.Unlock()
	s.writeCourseCrm(w, c.ID, nil)
}

// decideCoursePay: approve | reject | void. O'quvchiga xabar boradi.
func (s *Server) decideCoursePay(cid, pid, action, note, by string) (string, error) {
	now := time.Now()
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	p, c := s.store.Data.CoursePays[pid], s.store.Data.Courses[cid]
	if p == nil || c == nil || p.CourseID != cid {
		return "", fmt.Errorf("To'lov topilmadi")
	}
	stu, _ := s.store.studentLocked(p.StudentID)
	text := ""
	switch action {
	case "approve":
		if p.Status != PayWait {
			return "", fmt.Errorf("Bu chek allaqachon ko'rib chiqilgan")
		}
		s.store.markPaidLocked(c, p, by, now)
		text = fmt.Sprintf("✅ «%s» kursi uchun to'lovingiz qabul qilindi: %s", c.Title, fmtSum(int(p.Amount)))
		if p.Until > 0 {
			text += "\nMuddat: " + time.UnixMilli(p.Until).In(uzTime).Format("02.01.2006") + " gacha"
		}
	case "reject":
		if p.Status != PayWait {
			return "", fmt.Errorf("Bu chek allaqachon ko'rib chiqilgan")
		}
		p.Status, p.DecidedAt, p.By, p.Note = PayRejected, now.UnixMilli(), by, note
		text = fmt.Sprintf("❌ «%s» kursi uchun chekingiz qabul qilinmadi.", c.Title)
		if note != "" {
			text += "\nSabab: " + note
		}
		text += "\nTo'g'ri chekni qayta yuklang yoki o'qituvchiga yozing."
	case "void":
		if p.Status != PayPaid {
			return "", fmt.Errorf("Faqat tasdiqlangan to'lov bekor qilinadi")
		}
		p.Status, p.DecidedAt, p.By = PayVoid, now.UnixMilli(), by
	default:
		return "", fmt.Errorf("Noma'lum amal")
	}
	s.store.touch("coursepay", p.ID)
	if text != "" {
		s.bot.SendPrivate(stu.TgID, "course_pay", text, "📚 Kursni ochish", s.bot.courseLink(c.ID))
	}
	return stu.Name, nil
}

// POST /api/courses/{id}/payments/{pid} {action, note}
func (s *Server) handleCoursePayDecide(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.courseAdmin(w, r)
	if !ok {
		return
	}
	var req struct {
		Action string `json:"action"`
		Note   string `json:"note"`
	}
	if err := jsonDecodeLimited(w, r, &req); err != nil || len([]rune(req.Note)) > 300 {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	if _, err := s.decideCoursePay(c.ID, r.PathValue("pid"), req.Action, strings.TrimSpace(req.Note), identityFrom(r).Name); err != nil {
		writeErr(w, http.StatusConflict, err.Error())
		return
	}
	s.writeCourseCrm(w, c.ID, nil)
}

// onCoursePayCallback: botdagi "Tasdiqlash / Rad etish"
func (s *Server) onCoursePayCallback(cb *tgCallback) {
	yes := strings.HasPrefix(cb.Data, payCbOK)
	pid := strings.TrimPrefix(strings.TrimPrefix(cb.Data, payCbOK), payCbNo)
	me := Identity{StudentID: s.studentIDByTg(cb.From.ID), TgID: cb.From.ID, Name: cb.From.FullName()}
	s.store.mu.RLock()
	cid := ""
	if p := s.store.Data.CoursePays[pid]; p != nil {
		cid = p.CourseID
	}
	s.store.mu.RUnlock()
	_, g, ok := s.courseByID(cid)
	reply := ""
	if !ok {
		reply = "Bu to'lov topilmadi."
	} else if s.members.Status(g, me) != MemberAdmin {
		reply = "Faqat kurs o'qituvchisi tasdiqlay oladi."
	} else {
		action := "reject"
		if yes {
			action = "approve"
		}
		name, err := s.decideCoursePay(cid, pid, action, "", me.Name)
		switch {
		case err != nil:
			reply = err.Error()
		case yes:
			reply = "✅ " + name + ": to'lov tasdiqlandi."
		default:
			reply = "❌ " + name + ": chek rad etildi."
		}
	}
	if s.tg == nil {
		return
	}
	s.tg.Queue(cb.From.ID, PrioHigh, "answerCallbackQuery", func() error {
		_ = s.tg.callJSON("answerCallbackQuery", map[string]any{"callback_query_id": cb.ID}, nil)
		if cb.Message != nil {
			return s.tg.callJSON("editMessageText", map[string]any{
				"chat_id": cb.Message.Chat.ID, "message_id": cb.Message.MessageID, "text": reply}, nil)
		}
		return s.tg.SendMessage(cb.From.ID, reply, "", "")
	})
}

// ===================== O'quvchi API =====================

// coursePayAccess: kurs o'quvchisi (yoki qo'shilish so'rovi kutayotgan odam) va o'qituvchi
func (s *Server) coursePayAccess(w http.ResponseWriter, r *http.Request) (*Course, Identity, bool) {
	me := identityFrom(r)
	c, g, ok := s.courseByID(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "Kurs topilmadi")
		return nil, me, false
	}
	if s.courseRole(c, g, me) != MemberNone {
		return c, me, true
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	if sp := s.store.courseSpaceLocked(c); sp != nil {
		if m := sp.Members[me.StudentID]; m != nil && m.Status == SpacePending {
			return c, me, true
		}
	}
	writeErr(w, http.StatusForbidden, "To'lov sahifasi kurs o'quvchilari uchun")
	return nil, me, false
}

func (s *Server) writeMyPay(w http.ResponseWriter, c *Course, sid string) {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	list := s.store.coursePaysLocked(c.ID, sid)
	out := []CoursePayment{}
	for _, p := range list {
		x := *p
		x.Hash, x.By = "", ""
		out = append(out, x)
	}
	writeJSON(w, http.StatusOK, map[string]any{"courseId": c.ID, "title": c.Title, "pay": c.Pay,
		"state": payStateOf(c, list, time.Now().UnixMilli()), "payments": out})
}

// GET /api/courses/{id}/pay
func (s *Server) handleMyCoursePay(w http.ResponseWriter, r *http.Request) {
	if c, me, ok := s.coursePayAccess(w, r); ok {
		s.writeMyPay(w, c, me.StudentID)
	}
}

// receiptUpload: so'rovdagi chek rasmi ("file", 8 MB gacha). Xato bo'lsa, javobni o'zi yozadi.
func receiptUpload(w http.ResponseWriter, r *http.Request) (data []byte, ext, hash string, ok bool) {
	r.Body = http.MaxBytesReader(w, r.Body, 9<<20)
	if err := r.ParseMultipartForm(9 << 20); err != nil {
		writeErr(w, http.StatusBadRequest, "Rasm juda katta (8 MB gacha)")
		return
	}
	f, _, err := r.FormFile("file")
	if err != nil {
		writeErr(w, http.StatusBadRequest, "Chek rasmini tanlang")
		return
	}
	defer f.Close()
	data, _ = io.ReadAll(io.LimitReader(f, 8<<20))
	ext = map[string]string{"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}[http.DetectContentType(data)]
	if ext == "" {
		writeErr(w, http.StatusBadRequest, "Faqat rasm (JPG, PNG) yuklang")
		return
	}
	sum := sha256.Sum256(data)
	return data, ext, hex.EncodeToString(sum[:]), true
}

// POST /api/courses/{id}/pay/receipt — o'quvchi chekini yuklaydi
func (s *Server) handleCourseReceipt(w http.ResponseWriter, r *http.Request) {
	c, me, ok := s.coursePayAccess(w, r)
	if !ok {
		return
	}
	data, ext, hash, ok := receiptUpload(w, r)
	if !ok {
		return
	}
	now := time.Now()
	s.store.mu.Lock()
	live := s.store.Data.Courses[c.ID]
	if live == nil || live.Pay == nil || live.Pay.Price == 0 {
		s.store.mu.Unlock()
		writeErr(w, http.StatusConflict, "Bu kursda to'lov yoqilmagan")
		return
	}
	var p *CoursePayment
	for _, x := range s.store.Data.CoursePays {
		mine := x.CourseID == c.ID && x.StudentID == me.StudentID
		if mine && x.Status == PayWait {
			p = x // tekshirilmagan chek o'rniga yangisi
			continue
		}
		if x.Hash == hash && x.Status != PayRejected && x.Status != PayVoid {
			s.store.mu.Unlock()
			writeErr(w, http.StatusConflict, "Bu chek avval yuborilgan. Yangi to'lov chekini yuklang")
			return
		}
	}
	old := ""
	if p == nil {
		p = &CoursePayment{ID: newCourseID("cp"), CourseID: c.ID, StudentID: me.StudentID, Status: PayWait}
	} else if p.Ext != ext {
		old = p.path()
	}
	np := *p
	np.Amount, np.Ext, np.Hash, np.CreatedAt = live.Pay.Price, ext, hash, now.UnixMilli()
	if live.Pay.Monthly {
		np.Months = 1
	}
	err := os.MkdirAll(receiptsDir(), 0o755)
	if err == nil {
		err = os.WriteFile(np.path(), data, 0o600)
	}
	if err != nil {
		s.store.mu.Unlock()
		writeErr(w, http.StatusInternalServerError, "Chekni saqlab bo'lmadi, qayta urining")
		return
	}
	if old != "" {
		_ = os.Remove(old)
	}
	s.store.Data.CoursePays[np.ID] = &np
	s.store.touch("coursepay", np.ID)
	stu, _ := s.store.studentLocked(me.StudentID)
	owner, _ := s.store.studentLocked(live.CreatedBy)
	title := live.Title
	s.store.mu.Unlock()

	if s.tg != nil && owner.TgID != 0 {
		id := owner.TgID
		caption := fmt.Sprintf("💳 Yangi chek: %s\n«%s» · %s", stu.Name, title, fmtSum(int(np.Amount)))
		s.tg.Queue(id, PrioHigh, "sendPhoto", func() error { return s.tg.SendPhoto(id, "chek"+ext, data, caption) })
		s.tg.Queue(id, PrioHigh, "sendMessage", func() error {
			return s.tg.callJSON("sendMessage", map[string]any{
				"chat_id": id, "text": fmt.Sprintf("%s: pul kartangizga tushganini tekshirib, tasdiqlang.", stu.Name),
				"reply_markup": map[string]any{"inline_keyboard": [][]map[string]string{{
					{"text": "✅ Tasdiqlash", "callback_data": payCbOK + np.ID},
					{"text": "❌ Rad etish", "callback_data": payCbNo + np.ID},
				}}},
			}, nil)
		})
	}
	s.writeMyPay(w, c, me.StudentID)
}

// GET /api/courses/{id}/payments/{pid}/receipt — chek rasmi: to'lov egasi yoki kurs o'qituvchisi
func (s *Server) handleCourseReceiptImage(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	s.store.mu.RLock()
	var p CoursePayment
	if x := s.store.Data.CoursePays[r.PathValue("pid")]; x != nil {
		p = *x
	}
	s.store.mu.RUnlock()
	allowed := p.ID != "" && p.Ext != "" && p.CourseID == r.PathValue("id")
	if allowed && p.StudentID != me.StudentID {
		_, g, ok := s.courseByID(p.CourseID)
		allowed = ok && s.members.Status(g, me) == MemberAdmin
	}
	if !allowed {
		writeErr(w, http.StatusNotFound, "Chek topilmadi")
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	http.ServeFile(w, r, p.path())
}
