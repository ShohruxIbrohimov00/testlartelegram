package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// 2-etap, 4-qadam: /test_ishlaylik — guruh o'zi test so'raydi.
//
// Oddiy a'zolar guruhda /test_ishlaylik yozadi. Yetarli odam so'rasa (askThreshold), bot guruh
// kutubxonasidagi testlardan so'rovnoma ochadi. 2 daqiqadan keyin eng ko'p ovoz olgan test
// (teng bo'lsa — yangirog'i) avto rejimdagi jonli musobaqa bo'lib boshlanadi: o'qituvchi kerak emas.
// Admin /test_ishlaylik yozsa — ovoz berish darhol boshlanadi.
//
// So'rovlar faqat xotirada: server qayta ishga tushsa, yig'ilgan so'rovlar yo'qoladi (30 daqiqalik narsa).

const (
	askWindow      = 30 * time.Minute
	pollMaxOptions = 10
	pollOptionMax  = 100 // Telegram cheklovi (belgi)
	autoLiveSec    = 20
)

// askThreshold: guruhdagi o'quvchilar soniga qarab nechta so'rov kerak (ROADMAP jadvali)
func askThreshold(n int) int {
	pct := func(p int) int { return (n*p + 99) / 100 } // yuqoriga yaxlitlash
	switch {
	case n > 40:
		return 11
	case n > 30:
		return pct(25)
	case n > 20:
		return pct(30)
	case n >= 10:
		return pct(40)
	case n < 1:
		return 1
	default:
		return pct(50)
	}
}

// groupAskNeed: guruh sozlamasini hisobga olgan chegara. 0 — o'quvchilar so'rovi o'chirilgan.
func groupAskNeed(pct, n int) int {
	switch {
	case pct < 0:
		return 0
	case pct == 0:
		return askThreshold(n)
	}
	if pct > 100 {
		pct = 100
	}
	need := (n*pct + 99) / 100
	if need < 1 {
		need = 1
	}
	return need
}

type groupAsks struct {
	who    map[string]int64 // studentID -> so'ragan vaqt (ms)
	voting bool
}

// AskBook: har guruh bo'yicha so'rovlar va ovoz berish holati
type AskBook struct {
	mu     sync.Mutex
	groups map[string]*groupAsks
	period time.Duration // ovoz berish davomiyligi (testlarda qisqartiriladi)
}

func NewAskBook() *AskBook {
	return &AskBook{groups: map[string]*groupAsks{}, period: 2 * time.Minute}
}

func (b *AskBook) getLocked(groupID string) *groupAsks {
	ga := b.groups[groupID]
	if ga == nil {
		ga = &groupAsks{who: map[string]int64{}}
		b.groups[groupID] = ga
	}
	return ga
}

func (b *AskBook) setVoting(groupID string, on bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.getLocked(groupID).voting = on
}

// say: guruhga bot xabari (store.mu'ni o'zi oladi)
func (s *Server) say(g Group, msgType, text, btnText, btnURL string) {
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	s.bot.recordAndSend([]string{g.ID}, msgType, text, btnText, btnURL)
}

// liveCompatibleBank: jonli musobaqaga kiradigan savollar (bitta / ko'p javobli)
func liveCompatibleBank(bank []Question) []Question {
	out := []Question{}
	for _, q := range bank {
		if k := q.Kind(); k == QSingle || k == QMulti {
			out = append(out, q)
		}
	}
	return out
}

// voteCandidates: guruh kutubxonasidagi, musobaqaga mos testlar — yangilari birinchi
func (s *Server) voteCandidates(groupID string) []Test {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	out := []Test{}
	for _, t := range s.store.Data.Tests {
		if !containsStr(t.GroupIDs, groupID) || !practiceOpen(t) {
			continue
		}
		// Kurs testi musobaqaga chiqmaydi: qulflangan bosqich javoblari oldindan ochilib qolmasin
		if len(s.store.coursesWithTestLocked(t.ID, []string{groupID})) > 0 {
			continue
		}
		if len(liveCompatibleBank(s.store.GetBank(t.ID, t.Questions))) == 0 {
			continue
		}
		out = append(out, t)
	}
	sort.SliceStable(out, func(i, j int) bool { return testIDNum(out[i].ID) > testIDNum(out[j].ID) })
	if len(out) > pollMaxOptions {
		out = out[:pollMaxOptions]
	}
	return out
}

func testIDNum(id string) int {
	n, _ := strconv.Atoi(id)
	return n
}

// activeLiveIn: guruhda hozir ketayotgan jonli musobaqa
func (s *Server) activeLiveIn(groupID string) (Test, bool) {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	for _, t := range s.store.Data.Tests {
		if t.Live && t.Status == StatusActive && containsStr(t.GroupIDs, groupID) {
			return t, true
		}
	}
	return Test{}, false
}

// askTest: /test_ishlaylik. Javob matnini qaytaradi (u guruhga ham yuboriladi); ovoz berish
// boshlansa — bo'sh satr. Telegram so'rovlari sinxron, shuning uchun webhook'dan goroutine'da chaqiriladi.
func (s *Server) askTest(g Group, id Identity, name string) string {
	role := s.members.Status(g, id)
	if role == MemberNone {
		return ""
	}
	// Guruhda kurs bo'lsa — har javob kurs (bosqichlar, peshqadamlar) va uni ochish tugmasi bilan
	courseText, courseBtn, courseLink := s.courseInvite(g)
	reply := func(text string) string {
		if courseText != "" {
			text = courseText + "\n\n" + text
			s.say(g, "ask_reply", text, courseBtn, courseLink)
			return text
		}
		s.say(g, "ask_reply", text, "", "")
		return text
	}
	if g.AskPct < 0 && role != MemberAdmin {
		if courseText != "" {
			return reply("⚡ Jonli musobaqani admin boshlaydi.")
		}
		return reply("🔒 Bu guruhda musobaqani faqat admin boshlaydi.")
	}
	if t, ok := s.activeLiveIn(g.ID); ok {
		text := fmt.Sprintf("⚡ Hozir \"%s\" musobaqasi ketyapti — qo'shiling!", t.Title)
		s.say(g, "ask_reply", text, "⚡ Musobaqaga kirish", s.bot.testLink(t.ID))
		return text
	}
	cands := s.voteCandidates(g.ID)
	if len(cands) == 0 && courseText != "" {
		s.say(g, "ask_reply", courseText, courseBtn, courseLink)
		return courseText
	}
	if len(cands) == 0 {
		return reply("📚 Guruh kutubxonasida musobaqaga mos test yo'q.\nAdmin kutubxonaga bitta yoki bir nechta javobli savollardan iborat test qo'shsa, /test_ishlaylik ishlaydi.")
	}
	s.store.mu.Lock()
	noSub := s.store.chargeTestLocked(Identity{}, []string{g.ID}, time.Now().UnixMilli(), false) != ""
	s.store.mu.Unlock()
	if noSub {
		return reply("💳 Guruh obunasi tugagan — musobaqa boshlab bo'lmaydi.\nGuruh admini obunani uzaytirsa, /test_ishlaylik yana ishlaydi.")
	}
	need := groupAskNeed(g.AskPct, s.members.StudentCount(g))

	b := s.asks
	b.mu.Lock()
	ga := b.getLocked(g.ID)
	if ga.voting {
		b.mu.Unlock()
		return reply("🗳 Ovoz berish ketyapti — yuqoridagi so'rovnomada test tanlang.")
	}
	now := time.Now().UnixMilli()
	for k, at := range ga.who {
		if now-at > askWindow.Milliseconds() {
			delete(ga.who, k)
		}
	}
	if role == MemberAdmin {
		ga.voting, ga.who = true, map[string]int64{}
		b.mu.Unlock()
		s.startVote(g, cands, fmt.Sprintf("🗳 %s ovoz berishni boshladi!", name))
		return ""
	}
	if _, dup := ga.who[id.StudentID]; dup {
		n := len(ga.who)
		b.mu.Unlock()
		return reply(fmt.Sprintf("%s, so'rovingiz hisobga olingan: %d/%d. Yana %d kishi kerak.", name, n, need, need-n))
	}
	ga.who[id.StudentID] = now
	n := len(ga.who)
	if n >= need {
		ga.voting, ga.who = true, map[string]int64{}
		b.mu.Unlock()
		s.startVote(g, cands, fmt.Sprintf("🙋 %d kishi test so'radi — ovoz berish boshlandi!", n))
		return ""
	}
	b.mu.Unlock()
	return reply(fmt.Sprintf("🙋 %s test so'radi: %d/%d.\nYana %d kishi /test_ishlaylik yozsa — ovoz berish boshlanadi. So'rovlar 30 daqiqa amal qiladi.", name, n, need, need-n))
}

func pollLabel(t Test) string {
	label := t.Title
	if t.Subject != "" {
		label += " · " + t.Subject
	}
	if r := []rune(label); len(r) > pollOptionMax {
		label = string(r[:pollOptionMax-1]) + "…"
	}
	return label
}

// startVote: bitta nomzod bo'lsa — darhol musobaqa, aks holda so'rovnoma (period'dan keyin yopiladi)
func (s *Server) startVote(g Group, cands []Test, intro string) {
	if len(cands) == 1 {
		s.say(g, "vote_started", intro+fmt.Sprintf("\nKutubxonada bitta mos test bor: \"%s\".", cands[0].Title), "", "")
		s.launchGroupLive(g, cands[0])
		return
	}
	labels := make([]string, len(cands))
	for i, t := range cands {
		labels[i] = pollLabel(t)
	}
	mins := int(s.asks.period.Minutes())
	if mins < 1 {
		mins = 1
	}
	question := fmt.Sprintf("Qaysi testni ishlaymiz? ⏱ %d daqiqa", mins)

	var msgID int64
	if s.tg != nil && g.TgChatID != 0 {
		s.say(g, "vote_started", intro+"\nG'olib test jonli musobaqa bo'lib boshlanadi.", "", "")
		id, err := s.tg.SendPoll(g.TgChatID, question, labels)
		if err != nil {
			log.Printf("[vote] sendPoll: %v", err)
			s.say(g, "vote_finished", "So'rovnomani ochib bo'lmadi — eng yangi test boshlanadi.", "", "")
			s.launchGroupLive(g, cands[0])
			return
		}
		msgID = id
	} else { // demo: so'rovnoma o'rniga log
		s.say(g, "vote_started", intro+"\n"+question+"\n• "+strings.Join(labels, "\n• "), "", "")
	}
	time.AfterFunc(s.asks.period, func() { s.finishVote(g, cands, msgID) })
}

// finishVote: ovozlarni sanaydi va g'olib testni boshlaydi
func (s *Server) finishVote(g Group, cands []Test, msgID int64) {
	counts := make([]int, len(cands))
	if msgID != 0 && s.tg != nil {
		if c, err := s.tg.StopPoll(g.TgChatID, msgID); err != nil {
			log.Printf("[vote] stopPoll: %v", err)
		} else {
			copy(counts, c)
		}
	}
	win := pickWinner(counts)
	s.say(g, "vote_finished", fmt.Sprintf("🗳 Ovoz berish yakunlandi: \"%s\" — %d ovoz.", cands[win].Title, counts[win]), "", "")
	s.launchGroupLive(g, cands[win])
}

// pickWinner: eng ko'p ovoz; teng bo'lsa — oldinroq turgani (nomzodlar yangisidan boshlab tartiblangan)
func pickWinner(counts []int) int {
	win := 0
	for i, c := range counts {
		if c > counts[win] {
			win = i
		}
	}
	return win
}

// launchGroupLive: kutubxona testidan avto rejimdagi jonli musobaqa yaratadi
func (s *Server) launchGroupLive(g Group, src Test) {
	defer s.asks.setVoting(g.ID, false)
	if t, ok := s.activeLiveIn(g.ID); ok { // shu orada admin boshlab qo'ygan bo'lsa
		s.say(g, "ask_reply", fmt.Sprintf("⚡ \"%s\" musobaqasi allaqachon ketyapti.", t.Title), "⚡ Musobaqaga kirish", s.bot.testLink(t.ID))
		return
	}
	total := s.members.StudentCount(g)

	s.store.mu.Lock()
	bank := liveCompatibleBank(s.store.GetBank(src.ID, src.Questions))
	t := Test{
		Title: src.Title, Subject: src.Subject, GroupIDs: []string{g.ID},
		Questions: len(bank), Status: StatusActive, Mode: ModeQuestions,
		Live: true, LiveSec: autoLiveSec, LiveAuto: true, Total: total,
	}
	if msg := validateLive(&t, bank); msg != "" || len(bank) == 0 {
		s.store.mu.Unlock()
		log.Printf("[vote] %s: %s", src.ID, msg)
		return
	}
	now := time.Now()
	ms := now.UnixMilli()
	t.ID = s.store.nextTestIDLocked()
	t.StartedAt = &ms
	t.ClosesAt = HHMM(now.Add(time.Duration(t.DurationMin) * time.Minute))
	s.store.Data.Tests = append([]Test{t}, s.store.Data.Tests...)
	s.store.Data.Banks[t.ID] = bank
	s.bot.NotifyTestStarted(t)
	_ = s.store.save()
	s.store.mu.Unlock()

	s.live.game(t) // kutish zali taymeri shu yerda ishga tushadi
}

// ===================== Telegram yangilanishlari =====================

// isCommand: "/test_ishlaylik" yoki "/test_ishlaylik@bot ..." ko'rinishidagi buyruq
func isCommand(text, cmd string) bool {
	f := strings.Fields(text)
	if len(f) == 0 {
		return false
	}
	name, _, _ := strings.Cut(f[0], "@")
	return strings.EqualFold(name, "/"+cmd)
}

func (s *Server) groupByChat(chatID int64) (Group, bool) {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	for _, g := range s.store.Data.Groups {
		if g.TgChatID == chatID && !g.Inactive {
			return g, true
		}
	}
	return Group{}, false
}

func (s *Server) onAskCommand(chatID int64, from TgUser) {
	g, ok := s.groupByChat(chatID)
	if !ok || g.Staff || from.IsBot || from.ID == 0 { // xodimlar guruhida test o'ynalmaydi
		return
	}
	st := s.store.EnsureStudentByTg(from.ID, from.FullName())
	s.askTest(g, Identity{StudentID: st.ID, TgID: from.ID, Name: st.Name}, st.Name)
}

// onChatMember: kim guruhga kirdi / chiqdi / admin bo'ldi — a'zolik va o'quvchilar soni yangilanadi
func (s *Server) onChatMember(chatID int64, m TgChatMember) {
	g, ok := s.groupByChat(chatID)
	if !ok || m.User.IsBot || m.User.ID == 0 {
		return
	}
	st := MemberNone
	switch m.Status {
	case "creator", "administrator":
		st = MemberAdmin
	case "member":
		st = MemberMember
	case "restricted":
		if m.IsMember {
			st = MemberMember
		}
	}
	sid := s.studentIDByTg(m.User.ID)
	if sid == "" && st != MemberNone {
		sid = s.store.EnsureStudentByTg(m.User.ID, m.User.FullName()).ID
	}
	s.store.RecordMembership(sid, g.ID, st)
	s.members.Forget(chatID) // eski rol va o'quvchilar soni keshda qolmasin
}

func (s *Server) studentIDByTg(tgID int64) string {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	if i := s.store.studentPos("", tgID); i >= 0 {
		return s.store.Data.Students[i].ID
	}
	return ""
}

// POST /api/demo/ask {groupId, studentId} — faqat DEV_AUTH: guruhda /test_ishlaylik yozishni taqlid qiladi
func (s *Server) handleDemoAsk(w http.ResponseWriter, r *http.Request) {
	var req struct {
		GroupID   string `json:"groupId"`
		StudentID string `json:"studentId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	gs := s.groupsByID([]string{req.GroupID})
	if len(gs) == 0 {
		writeErr(w, http.StatusNotFound, "Guruh topilmadi")
		return
	}
	id := Identity{StudentID: req.StudentID, DevTeacher: req.StudentID == ""}
	name := "O'qituvchi"
	if req.StudentID != "" {
		name = s.playerName(id)
	}
	writeJSON(w, http.StatusOK, map[string]string{"reply": s.askTest(gs[0], id, name)})
}
