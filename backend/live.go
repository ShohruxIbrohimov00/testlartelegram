package main

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"sort"
	"sync"
	"time"
)

// 2-etap: jonli musobaqa.
//
// Savollar hamma uchun bir vaqtda chiqadi, har savolga taymer. Bosqichlar:
//   lobby    — o'quvchilar kirib turadi, o'qituvchi "Boshlash" bosadi
//   question — savol ochiq, taymer ketadi; javob bir marta, o'zgartirilmaydi
//   reveal   — savol vaqti tugadi (yoki o'qituvchi erta ochdi): A/B/C... bo'yicha kim nimani tanlagani, top-5
//   done     — o'yin tugadi, natijalar rasmiy natijalarga yoziladi (reytingga kiradi)
//
// Avto rejim (LiveAuto, guruh /test_ishlaylik bilan tanlagan musobaqa): o'qituvchi kerak emas —
// kutish zali autoLobby'dan keyin o'zi boshlanadi, natija autoReveal ko'rsatilgach keyingi savol ochiladi.
//
// Ball: to'g'ri javob 500..1000 (qancha tez — shuncha ko'p), noto'g'ri — 0.
//
// Holat faqat xotirada (har o'yinning o'z lock'i bor, store.mu ga tegmaydi). Yangilanishlar
// SSE orqali yuboriladi: o'zgarish bo'lsa 250 ms'da bir marta, bosqich almashsa — darhol.
// Server o'yin o'rtasida qayta ishga tushsa, o'yin kutish zalidan qayta boshlanadi.
//
// Lock tartibi: game.mu -> store.mu (hech qachon teskari emas).

type LivePhase string

const (
	LiveLobby    LivePhase = "lobby"
	LiveQuestion LivePhase = "question"
	LiveReveal   LivePhase = "reveal"
	LiveDone     LivePhase = "done"
)

const (
	liveMinSec       = 5
	liveMaxSec       = 120
	liveMinReveal    = 3
	liveMaxReveal    = 30
	liveAnswerGrace  = 1500 // ms: tarmoq kechikishi
	liveBroadcastGap = 250 * time.Millisecond
	liveNamesPerOpt  = 20 // taqsimotda har variant uchun ko'rsatiladigan ismlar
	liveTopN         = 5
)

// liveGain: to'g'ri javob uchun ball (500..1000), tezlikka qarab
func liveGain(elapsedMs, limitMs int64) int {
	if limitMs <= 0 {
		return 500
	}
	left := float64(limitMs-elapsedMs) / float64(limitMs)
	left = math.Max(0, math.Min(1, left))
	return 500 + int(math.Round(500*left))
}

type liveAnswer struct {
	A       Answer
	Ms      int64 // savol ochilgandan beri
	Correct bool
	Gain    int
}

type livePlayer struct {
	ID      string
	Name    string
	Score   int
	Answers []*liveAnswer // savol indeksi bo'yicha
}

func (p *livePlayer) correctCount() (n int, ms int64) {
	for _, a := range p.Answers {
		if a != nil && a.Correct {
			n++
		}
		if a != nil {
			ms += a.Ms
		}
	}
	return
}

type liveSub struct {
	studentID string
	admin     bool
	ch        chan []byte // oxirgi holat yutadi (bufer 1)
}

func (s *liveSub) push(b []byte) {
	select {
	case s.ch <- b:
	default:
		select { // eski holatni tashlab, yangisini qo'yamiz
		case <-s.ch:
		default:
		}
		select {
		case s.ch <- b:
		default:
		}
	}
}

type liveGame struct {
	mu        sync.Mutex
	hub       *LiveHub
	test      Test
	startsAt  int64 // avto: kutish zali tugaydigan vaqt
	nextAt    int64 // avto: keyingi savol ochiladigan vaqt
	bank      []Question
	limitMs   int64
	phase     LivePhase
	index     int
	openedAt  int64 // joriy savol ochilgan vaqt (ms)
	deadline  int64
	players   map[string]*livePlayer
	order     []string // kirish tartibi
	subs      map[*liveSub]bool
	timer     *time.Timer
	dirty     bool
	finalized bool
}

// ===== Holat ko'rinishlari (JSON) =====

type LiveOption struct {
	Count int      `json:"count"`
	Names []string `json:"names"`
}

type LiveTop struct {
	StudentID string `json:"studentId"`
	Name      string `json:"name"`
	Score     int    `json:"score"`
	Correct   int    `json:"correct"`
}

type LiveState struct {
	TestID    string        `json:"testId"`
	Title     string        `json:"title"`
	Phase     LivePhase     `json:"phase"`
	Index     int           `json:"index"`
	Total     int           `json:"total"`
	Sec       int           `json:"sec"`
	Deadline  int64         `json:"deadline,omitempty"`
	ServerNow int64         `json:"serverNow"`
	Question  *SafeQuestion `json:"question,omitempty"`
	Players   int           `json:"players"`
	Answered  int           `json:"answered"`
	// reveal (o'quvchiga) yoki har doim (o'qituvchiga): har variant bo'yicha kim tanlagan
	Dist    []LiveOption `json:"dist,omitempty"`
	Correct []int        `json:"correct,omitempty"`
	Top     []LiveTop    `json:"top,omitempty"`
	// Kutish zalidagi ismlar (birinchi 50 tasi)
	Joined []string `json:"joined,omitempty"`
	// Avto rejim: o'yin o'zi boshlanadi (StartsAt) va o'zi davom etadi (NextAt)
	Auto     bool  `json:"auto,omitempty"`
	StartsAt int64 `json:"startsAt,omitempty"`
	NextAt   int64 `json:"nextAt,omitempty"`
}

type LiveMe struct {
	Joined   bool    `json:"joined"`
	Answer   *Answer `json:"answer,omitempty"`  // joriy savolga javobim
	Correct  *bool   `json:"correct,omitempty"` // faqat reveal'da
	Gain     int     `json:"gain"`
	Score    int     `json:"score"`
	Rank     int     `json:"rank"`
	CorrectN int     `json:"correctN"`
}

type liveEnvelope struct {
	State json.RawMessage `json:"state"`
	Me    *LiveMe         `json:"me,omitempty"`
}

// ===== Hub =====

type LiveHub struct {
	mu    sync.Mutex
	games map[string]*liveGame
	store *Store
	bot   *BotNotifier
	stop  chan struct{}
	// Avto rejim vaqtlari (testlarda qisqartiriladi)
	autoLobby  time.Duration
	autoReveal time.Duration
}

func NewLiveHub(store *Store, bot *BotNotifier) *LiveHub {
	h := &LiveHub{
		games: map[string]*liveGame{}, store: store, bot: bot, stop: make(chan struct{}),
		autoLobby: 60 * time.Second, autoReveal: 6 * time.Second,
	}
	go h.loop()
	return h
}

// auto: har savoldan keyin o'zi davom etadimi
func (g *liveGame) auto() bool { return g.test.LiveAuto || g.test.LiveNext }

// revealWait: natija ko'rsatilish vaqti (avto davom etganda)
func (g *liveGame) revealWait() time.Duration {
	if g.test.LiveAuto || g.test.LiveRevealSec <= 0 {
		return g.hub.autoReveal
	}
	return time.Duration(g.test.LiveRevealSec) * time.Second
}

func (h *LiveHub) Close() { close(h.stop) }

// loop: o'zgargan o'yinlar holatini partiya bilan yuboradi (har javobga emas)
func (h *LiveHub) loop() {
	t := time.NewTicker(liveBroadcastGap)
	defer t.Stop()
	for {
		select {
		case <-h.stop:
			return
		case <-t.C:
			h.mu.Lock()
			gs := make([]*liveGame, 0, len(h.games))
			for _, g := range h.games {
				gs = append(gs, g)
			}
			h.mu.Unlock()
			for _, g := range gs {
				g.mu.Lock()
				if g.dirty {
					g.broadcastLocked()
				}
				g.mu.Unlock()
			}
		}
	}
}

// game: faol jonli test uchun o'yinni qaytaradi (kerak bo'lsa yaratadi)
func (h *LiveHub) game(t Test) *liveGame {
	h.mu.Lock()
	defer h.mu.Unlock()
	if g, ok := h.games[t.ID]; ok {
		return g
	}
	h.store.mu.RLock()
	bank := append([]Question(nil), h.store.GetBank(t.ID, t.Questions)...)
	h.store.mu.RUnlock()
	g := &liveGame{
		hub: h, test: t, bank: bank,
		limitMs: int64(t.LiveSec) * 1000,
		phase:   LiveLobby, index: -1,
		players: map[string]*livePlayer{},
		subs:    map[*liveSub]bool{},
	}
	h.games[t.ID] = g
	if t.LiveAuto || t.LiveStartAt != nil {
		// Server qayta ishga tushgan bo'lsa ham o'quvchilar kirib olishga ulgursin
		start := time.Now().Add(h.autoLobby)
		if t.LiveStartAt != nil {
			// O'qituvchi belgilagan soat; o'tib ketgan bo'lsa (server qayta ishga tushgan) — tez orada
			start = time.UnixMilli(*t.LiveStartAt)
			if min := time.Now().Add(10 * time.Second); start.Before(min) {
				start = min
			}
		} else if t.StartedAt != nil {
			if at := time.UnixMilli(*t.StartedAt).Add(h.autoLobby); at.After(time.Now().Add(h.autoLobby / 4)) {
				start = at
			} else {
				start = time.Now().Add(h.autoLobby / 4)
			}
		}
		g.mu.Lock()
		g.startsAt = start.UnixMilli()
		g.timer = time.AfterFunc(time.Until(start), func() {
			g.mu.Lock()
			defer g.mu.Unlock()
			if g.phase != LiveLobby {
				return
			}
			if len(g.players) == 0 { // hech kim kirmadi
				g.finishLocked()
				return
			}
			g.nextLocked()
		})
		g.mu.Unlock()
	}
	return g
}

func (h *LiveHub) existing(testID string) *liveGame {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.games[testID]
}

// drop: test o'chirilganda
func (h *LiveHub) drop(testID string) {
	h.mu.Lock()
	g := h.games[testID]
	delete(h.games, testID)
	h.mu.Unlock()
	if g != nil {
		g.mu.Lock()
		if g.timer != nil {
			g.timer.Stop()
		}
		g.mu.Unlock()
	}
}

// ===== O'yin mantiqi (g.mu ushlab turilganda) =====

func (g *liveGame) addPlayerLocked(id, name string) *livePlayer {
	if p := g.players[id]; p != nil {
		return p
	}
	p := &livePlayer{ID: id, Name: name, Answers: make([]*liveAnswer, len(g.bank))}
	g.players[id] = p
	g.order = append(g.order, id)
	g.dirty = true
	return p
}

func (g *liveGame) answeredLocked() int {
	if g.index < 0 || g.index >= len(g.bank) {
		return 0
	}
	n := 0
	for _, p := range g.players {
		if p.Answers[g.index] != nil {
			n++
		}
	}
	return n
}

func (g *liveGame) openQuestionLocked(i int) {
	now := time.Now().UnixMilli()
	g.phase = LiveQuestion
	g.index = i
	g.openedAt = now
	g.deadline = now + g.limitMs
	if g.timer != nil {
		g.timer.Stop()
	}
	g.timer = time.AfterFunc(time.Duration(g.limitMs)*time.Millisecond, func() {
		g.mu.Lock()
		defer g.mu.Unlock()
		if g.phase == LiveQuestion && g.index == i {
			g.revealLocked()
		}
	})
	g.broadcastLocked()
}

func (g *liveGame) revealLocked() {
	if g.timer != nil {
		g.timer.Stop()
	}
	g.phase = LiveReveal
	g.nextAt = 0
	if g.auto() {
		i, wait := g.index, g.revealWait()
		// Keyingi savol vaqti savol yopilgan rejadagi vaqtdan (deadline) hisoblanadi — taymer kechiksa ham siljimaydi
		base := time.Now().UnixMilli()
		if g.deadline > 0 && g.deadline < base {
			base = g.deadline
		}
		g.nextAt = base + wait.Milliseconds()
		g.timer = time.AfterFunc(time.Until(time.UnixMilli(g.nextAt)), func() {
			g.mu.Lock()
			defer g.mu.Unlock()
			if g.phase == LiveReveal && g.index == i {
				g.nextLocked()
			}
		})
	}
	g.broadcastLocked()
}

// nextLocked: o'qituvchi "Keyingi" bosganda
func (g *liveGame) nextLocked() string {
	switch g.phase {
	case LiveLobby:
		if len(g.bank) == 0 {
			return "Savollar yo'q"
		}
		g.openQuestionLocked(0)
	case LiveQuestion:
		g.revealLocked() // vaqtidan oldin natijani ochish
	case LiveReveal:
		if g.index+1 < len(g.bank) {
			g.openQuestionLocked(g.index + 1)
		} else {
			g.finishLocked()
		}
	case LiveDone:
		return "Musobaqa tugagan"
	}
	return ""
}

// finishLocked: natijalarni rasmiy natijalarga yozadi va testni yakunlaydi (reyting, bot xabari)
func (g *liveGame) finishLocked() {
	if g.timer != nil {
		g.timer.Stop()
	}
	g.phase = LiveDone
	if !g.finalized {
		g.finalized = true
		g.writeResultsLocked()
	}
	g.broadcastLocked()
}

func (g *liveGame) rankedLocked() []*livePlayer {
	ps := make([]*livePlayer, 0, len(g.players))
	for _, id := range g.order {
		ps = append(ps, g.players[id])
	}
	sort.SliceStable(ps, func(i, j int) bool {
		if ps[i].Score != ps[j].Score {
			return ps[i].Score > ps[j].Score
		}
		_, mi := ps[i].correctCount()
		_, mj := ps[j].correctCount()
		return mi < mj
	})
	return ps
}

func (g *liveGame) writeResultsLocked() {
	st := g.hub.store
	ranked := g.rankedLocked()
	st.mu.Lock()
	defer st.mu.Unlock()
	names := map[string]Student{}
	for _, s := range st.Data.Students {
		names[s.ID] = s
	}
	rows := []ResultRow{}
	total := len(g.bank)
	for _, p := range ranked {
		answered := false
		bools := make([]bool, total)
		for i, a := range p.Answers {
			if a != nil {
				answered = true
				bools[i] = a.Correct
			}
		}
		if !answered { // faqat kirib qolgan, birorta javob bermagan
			continue
		}
		correct, ms := p.correctCount()
		student, ok := names[p.ID]
		if !ok {
			student = Student{ID: p.ID, Name: p.Name}
		}
		rows = append(rows, ResultRow{
			Student: student, Correct: correct, Total: total, Pct: pctOf(correct, total),
			Seconds: int(ms / 1000), Answers: bools,
		})
	}
	st.Data.Results[g.test.ID] = rows
	now := time.Now()
	for i, row := range rows {
		st.awardTestLocked(&g.test, row, i+1, false, now)
	}
	for i := range st.Data.Tests {
		t := &st.Data.Tests[i]
		if t.ID == g.test.ID && t.Status == StatusActive {
			t.Submitted = len(rows)
			finalizeTestLocked(st, t, g.hub.bot)
			g.test = *t
		}
	}
	_ = st.save()
}

// answerLocked: o'quvchi javobi. Bir marta, faqat joriy savolga, vaqt ichida.
func (g *liveGame) answerLocked(p *livePlayer, index int, a Answer) (int, string) {
	if g.phase != LiveQuestion || index != g.index {
		return http.StatusConflict, "Bu savolga javob qabul qilinmaydi"
	}
	now := time.Now().UnixMilli()
	if now > g.deadline+liveAnswerGrace {
		return http.StatusConflict, "Vaqt tugadi"
	}
	if p.Answers[index] != nil {
		return http.StatusConflict, "Javob allaqachon berilgan"
	}
	q := g.bank[index]
	clean, ok := SanitizeAnswer(q, a)
	if !ok {
		return http.StatusBadRequest, "Noto'g'ri javob"
	}
	ms := now - g.openedAt
	if ms > g.limitMs {
		ms = g.limitMs
	}
	la := &liveAnswer{A: clean, Ms: ms}
	if Grade(q, clean, true) == q.Points() && q.Points() > 0 {
		la.Correct = true
		la.Gain = liveGain(ms, g.limitMs)
		p.Score += la.Gain
	}
	p.Answers[index] = la
	g.dirty = true
	// Savol hamma javob bergan bo'lsa ham to'liq vaqtigacha ochiq qoladi: savol tugashi va keyingisi
	// hamma uchun bir xil vaqtda (deadline -> reveal -> nextAt). Vaqtidan oldin — faqat o'qituvchi "Keyingi" bilan.
	return http.StatusOK, ""
}

// correctOptions: savolning to'g'ri variantlari
func correctOptions(q Question) []int {
	if q.Kind() == QMulti {
		return append([]int(nil), q.Corrects...)
	}
	return []int{q.Correct}
}

// chosen: javobda tanlangan variantlar
func chosen(a Answer) []int {
	if a.C != nil {
		return []int{*a.C}
	}
	return a.M
}

func (g *liveGame) stateLocked(admin bool) LiveState {
	s := LiveState{
		TestID: g.test.ID, Title: g.test.Title, Phase: g.phase, Index: g.index,
		Total: len(g.bank), Sec: g.test.LiveSec, ServerNow: time.Now().UnixMilli(),
		Players: len(g.players), Auto: g.test.LiveAuto,
	}
	switch g.phase {
	case LiveLobby:
		s.StartsAt = g.startsAt
	case LiveReveal:
		s.NextAt = g.nextAt
	}
	if g.phase == LiveLobby {
		for _, id := range g.order {
			if len(s.Joined) >= 50 {
				break
			}
			s.Joined = append(s.Joined, g.players[id].Name)
		}
	}
	inQ := g.index >= 0 && g.index < len(g.bank) && (g.phase == LiveQuestion || g.phase == LiveReveal)
	if inQ {
		q := g.bank[g.index]
		sq := q.Safe()
		s.Question = &sq
		s.Deadline = g.deadline
		s.Answered = g.answeredLocked()
		// O'qituvchi taqsimotni savol davomida ham ko'radi, o'quvchi — faqat natija ochilganda
		if g.phase == LiveReveal || admin {
			s.Dist = make([]LiveOption, len(q.Options))
			for i := range s.Dist {
				s.Dist[i].Names = []string{}
			}
			for _, id := range g.order {
				p := g.players[id]
				a := p.Answers[g.index]
				if a == nil {
					continue
				}
				for _, c := range chosen(a.A) {
					if c >= 0 && c < len(s.Dist) {
						s.Dist[c].Count++
						if len(s.Dist[c].Names) < liveNamesPerOpt {
							s.Dist[c].Names = append(s.Dist[c].Names, p.Name)
						}
					}
				}
			}
		}
		if g.phase == LiveReveal {
			s.Correct = correctOptions(q)
		}
	}
	if g.phase == LiveReveal || g.phase == LiveDone || (admin && g.phase == LiveQuestion) {
		for i, p := range g.rankedLocked() {
			if i >= liveTopN {
				break
			}
			n, _ := p.correctCount()
			s.Top = append(s.Top, LiveTop{StudentID: p.ID, Name: p.Name, Score: p.Score, Correct: n})
		}
	}
	return s
}

func (g *liveGame) meLocked(id string, ranks map[string]int) *LiveMe {
	p := g.players[id]
	if p == nil {
		return &LiveMe{}
	}
	n, _ := p.correctCount()
	me := &LiveMe{Joined: true, Score: p.Score, Rank: ranks[id], CorrectN: n}
	if g.index >= 0 && g.index < len(p.Answers) {
		if a := p.Answers[g.index]; a != nil {
			ans := a.A
			me.Answer = &ans
			if g.phase == LiveReveal || g.test.LiveInstant {
				c := a.Correct
				me.Correct = &c
				me.Gain = a.Gain
			}
		} else if g.phase == LiveReveal {
			f := false
			me.Correct = &f
		}
	}
	return me
}

// broadcastLocked: hamma obunachiga joriy holat. Umumiy qism bir marta hisoblanadi.
func (g *liveGame) broadcastLocked() {
	g.dirty = false
	if len(g.subs) == 0 {
		return
	}
	var studentState, adminState json.RawMessage
	ranks := map[string]int{}
	for i, p := range g.rankedLocked() {
		ranks[p.ID] = i + 1
	}
	for sub := range g.subs {
		if sub.admin {
			if adminState == nil {
				adminState, _ = json.Marshal(g.stateLocked(true))
			}
			b, _ := json.Marshal(liveEnvelope{State: adminState})
			sub.push(b)
			continue
		}
		if studentState == nil {
			studentState, _ = json.Marshal(g.stateLocked(false))
		}
		b, _ := json.Marshal(liveEnvelope{State: studentState, Me: g.meLocked(sub.studentID, ranks)})
		sub.push(b)
	}
}

// ===== HTTP =====

func validateLive(t *Test, bank []Question) string {
	if !t.Live {
		t.LiveSec = 0
		t.LiveNext, t.LiveInstant, t.LiveRevealSec, t.LiveStartAt = false, false, 0, nil
		return ""
	}
	if t.LiveRevealSec < liveMinReveal || t.LiveRevealSec > liveMaxReveal {
		t.LiveRevealSec = 6
	}
	if t.LiveStartAt != nil {
		now := time.Now().UnixMilli()
		if t.Status == StatusActive && *t.LiveStartAt < now+30*1000 {
			return "Boshlanish vaqti kamida 1 daqiqa keyin bo'lishi kerak"
		}
		if *t.LiveStartAt > now+7*24*3600*1000 {
			return "Boshlanish vaqti ko'pi bilan 7 kun ichida bo'lishi kerak"
		}
	}
	if t.Mode != ModeQuestions {
		return "Jonli musobaqa faqat savollar bilan ishlaydi"
	}
	if t.LiveSec < liveMinSec || t.LiveSec > liveMaxSec {
		return fmt.Sprintf("Har savolga %d–%d soniya bo'lishi kerak", liveMinSec, liveMaxSec)
	}
	for i, q := range bank {
		if k := q.Kind(); k != QSingle && k != QMulti {
			return fmt.Sprintf("%d-savol: jonli musobaqada faqat bitta yoki bir nechta javobli savollar bo'ladi", i+1)
		}
	}
	t.AntiCheat = false // hamma bir xil tartibda ko'radi (A/B/C taqsimoti uchun)
	// Taxminiy davomiylik: har savol + natijani ko'rish
	t.DurationMin = int(math.Ceil(float64(len(bank)*(t.LiveSec+15)) / 60))
	if t.DurationMin < 1 {
		t.DurationMin = 1
	}
	return ""
}

func (s *Server) liveTest(w http.ResponseWriter, r *http.Request) (Test, MemberStatus, bool) {
	t, ok := s.snapshotTest(r.PathValue("id"))
	if !ok {
		writeErr(w, http.StatusNotFound, "Test topilmadi")
		return t, MemberNone, false
	}
	if !t.Live {
		writeErr(w, http.StatusBadRequest, "Bu jonli musobaqa emas")
		return t, MemberNone, false
	}
	role := s.roleIn(identityFrom(r), t.GroupIDs)
	if role == MemberNone {
		writeErr(w, http.StatusForbidden, "Bu musobaqa sizning guruhingiz uchun emas")
		return t, MemberNone, false
	}
	return t, role, true
}

// liveGameFor: faol test — o'yin (kerak bo'lsa yaratiladi); yakunlangan — faqat xotirada qolgan o'yin
func (s *Server) liveGameFor(t Test) *liveGame {
	if t.Status == StatusActive {
		return s.live.game(t)
	}
	return s.live.existing(t.ID)
}

func (s *Server) playerName(id Identity) string {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	if st, ok := s.store.studentByID(id.StudentID); ok {
		return st.Name
	}
	if id.Name != "" {
		return id.Name
	}
	return "O'quvchi"
}

// GET /api/tests/{id}/live/stream — SSE: holat har o'zgarganda
func (s *Server) handleLiveStream(w http.ResponseWriter, r *http.Request) {
	t, role, ok := s.liveTest(w, r)
	if !ok {
		return
	}
	g := s.liveGameFor(t)
	if g == nil {
		writeErr(w, http.StatusConflict, "Musobaqa faol emas")
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeErr(w, http.StatusInternalServerError, "Stream qo'llab-quvvatlanmaydi")
		return
	}
	me := identityFrom(r)
	admin := role == MemberAdmin
	name := ""
	if !admin {
		name = s.playerName(me)
	}

	sub := &liveSub{studentID: me.StudentID, admin: admin, ch: make(chan []byte, 1)}
	g.mu.Lock()
	if !admin && g.phase != LiveDone {
		g.addPlayerLocked(me.StudentID, name)
	}
	g.subs[sub] = true
	g.broadcastLocked() // yangi obunachi darhol holatni oladi
	g.mu.Unlock()
	defer func() {
		g.mu.Lock()
		delete(g.subs, sub)
		g.mu.Unlock()
	}()

	// ?once=1 — bir martalik holat (SSE o'tmaydigan tunnel/proksilar uchun polling)
	if r.URL.Query().Get("once") == "1" {
		select {
		case b := <-sub.ch:
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("Cache-Control", "no-store")
			w.Write(b)
		case <-time.After(3 * time.Second):
			writeErr(w, http.StatusGatewayTimeout, "Holat olinmadi")
		}
		return
	}

	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-cache")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	flusher.Flush()

	ping := time.NewTicker(20 * time.Second)
	defer ping.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case b := <-sub.ch:
			if _, err := fmt.Fprintf(w, "data: %s\n\n", b); err != nil {
				return
			}
			flusher.Flush()
		case <-ping.C:
			if _, err := fmt.Fprint(w, ": ping\n\n"); err != nil {
				return
			}
			flusher.Flush()
		}
	}
}

// POST /api/tests/{id}/live/answer {index, answer}
func (s *Server) handleLiveAnswer(w http.ResponseWriter, r *http.Request) {
	t, role, ok := s.liveTest(w, r)
	if !ok {
		return
	}
	if role != MemberMember {
		writeErr(w, http.StatusForbidden, "O'qituvchi musobaqada qatnashmaydi")
		return
	}
	var req struct {
		Index  int    `json:"index"`
		Answer Answer `json:"answer"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	g := s.liveGameFor(t)
	if g == nil {
		writeErr(w, http.StatusConflict, "Musobaqa faol emas")
		return
	}
	me := identityFrom(r)
	name := s.playerName(me)
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.phase == LiveDone {
		writeErr(w, http.StatusConflict, "Musobaqa tugagan")
		return
	}
	p := g.addPlayerLocked(me.StudentID, name)
	if code, msg := g.answerLocked(p, req.Index, req.Answer); msg != "" {
		writeErr(w, code, msg)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// POST /api/tests/{id}/live/next — o'qituvchi: boshlash / natijani ochish / keyingi savol / yakunlash
func (s *Server) handleLiveNext(w http.ResponseWriter, r *http.Request) {
	t, role, ok := s.liveTest(w, r)
	if !ok {
		return
	}
	if role != MemberAdmin {
		writeErr(w, http.StatusForbidden, "Musobaqani faqat guruh admini boshqaradi")
		return
	}
	if t.Status != StatusActive {
		writeErr(w, http.StatusConflict, "Musobaqa faol emas")
		return
	}
	var req struct {
		Finish bool `json:"finish"` // darhol yakunlash
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	g := s.live.game(t)
	g.mu.Lock()
	defer g.mu.Unlock()
	if req.Finish {
		if g.phase == LiveDone {
			writeErr(w, http.StatusConflict, "Musobaqa tugagan")
			return
		}
		g.finishLocked()
	} else if msg := g.nextLocked(); msg != "" {
		writeErr(w, http.StatusConflict, msg)
		return
	}
	writeJSON(w, http.StatusOK, g.stateLocked(true))
}
