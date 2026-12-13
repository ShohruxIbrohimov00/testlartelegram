package main

import (
	"encoding/json"
	"fmt"
	"log"
	"math"
	"net/http"
	"sort"
	"strings"
	"time"
)

// ===================== Bot xabarlari (guruhga) =====================

type BotNotifier struct {
	store       *Store
	tg          *TgClient // nil bo'lsa — faqat log (demo)
	miniAppLink string    // https://t.me/<bot>/<app>
	botURL      string    // https://t.me/<bot> — guruhga qo'shish havolasi uchun
}

func NewBotNotifier(store *Store, tg *TgClient, miniAppLink string) *BotNotifier {
	return &BotNotifier{store: store, tg: tg, miniAppLink: miniAppLink}
}

// testLink guruhdagi tugma uchun havola: Mini App start_param=test_<id> bilan ochiladi
func (b *BotNotifier) testLink(testID string) string {
	if b.miniAppLink == "" {
		return ""
	}
	return b.miniAppLink + "?startapp=test_" + testID
}

func (b *BotNotifier) groupNames(ids []string) string {
	var names []string
	for _, id := range ids {
		found := id
		for _, g := range b.store.Data.Groups {
			if g.ID == id {
				found = g.Name
				break
			}
		}
		names = append(names, found)
	}
	if len(names) == 0 {
		return "—"
	}
	return strings.Join(names, ", ")
}

// NotifyTestStarted — store.mu ushlab turilganda chaqiriladi
func (b *BotNotifier) NotifyTestStarted(test Test) {
	if test.Mode == ModeCards {
		text := fmt.Sprintf("🃏 Yangi flesh-kartalar: %s\n\n%d ta karta. Istalgan vaqtda takrorlang 👇", test.Title, test.Questions)
		b.recordAndSend(test.GroupIDs, "test_started", text, "🃏 Kartalarni ochish", b.testLink(test.ID))
		return
	}
	if test.LiveAuto {
		text := fmt.Sprintf(
			"⚡ Guruh tanlovi: %s\n\n❓ %d ta savol, har biriga %d soniya\nMusobaqa 1 daqiqadan keyin o'zi boshlanadi — hozir kirib turing. Tez va to'g'ri javob — ko'proq ball 👇",
			test.Title, test.Questions, test.LiveSec,
		)
		b.recordAndSend(test.GroupIDs, "test_started", text, "⚡ Musobaqaga kirish", b.testLink(test.ID))
		return
	}
	if test.Live {
		text := fmt.Sprintf(
			"⚡ Jonli musobaqa: %s\n\n❓ %d ta savol, har biriga %d soniya\nKirib turing — o'qituvchi boshlashi bilan savollar hammaga birdan chiqadi. Tez va to'g'ri javob — ko'proq ball 👇",
			test.Title, test.Questions, test.LiveSec,
		)
		b.recordAndSend(test.GroupIDs, "test_started", text, "⚡ Musobaqaga kirish", b.testLink(test.ID))
		return
	}
	if test.DeadlineAt != nil {
		text := fmt.Sprintf(
			"📝 Yangi test: %s\n\n📅 Muddat: %s gacha\n⏳ Boshlagach %d daqiqa vaqt beriladi\n❓ %d ta savol\n\nO'zingizga qulay paytda ishlang 👇",
			test.Title, DeadlineLabel(*test.DeadlineAt), test.DurationMin, test.Questions,
		)
		b.recordAndSend(test.GroupIDs, "test_started", text, "🏁 Testni boshlash", b.testLink(test.ID))
		return
	}
	text := fmt.Sprintf(
		"📝 Yangi test: %s\n\n⏳ %d daqiqa (%s da yopiladi)\n❓ %d ta savol\n\nIshlash uchun pastdagi tugmani bosing 👇",
		test.Title, test.DurationMin, test.ClosesAt, test.Questions,
	)
	b.recordAndSend(test.GroupIDs, "test_started", text, "🏁 Testni boshlash", b.testLink(test.ID))
}

// deadlineReminderMs: muddatgacha shuncha qolganda eslatma (test kamida 2 baravar uzoq ochiq bo'lsa)
const deadlineReminderMs = 3600_000

// NotifyDeadlineSoon — store.mu ushlab turilganda chaqiriladi
func (b *BotNotifier) NotifyDeadlineSoon(test Test) {
	left := test.Total - test.Submitted
	if left < 0 {
		left = 0
	}
	text := fmt.Sprintf(
		"⏰ \"%s\" testi %s da yopiladi — 1 soat qoldi.\n\n✅ Topshirdi: %d/%d\nHali ishlamaganlar ulgurib qoling 👇",
		test.Title, HHMM(time.UnixMilli(*test.DeadlineAt)), test.Submitted, test.Total,
	)
	if left == 0 {
		return
	}
	b.recordAndSend(test.GroupIDs, "deadline_soon", text, "🏁 Testni boshlash", b.testLink(test.ID))
}

// practiceLink: Mini App kutubxona mashqi bilan ochiladi (start_param=practice_<id>)
func (b *BotNotifier) leagueLink(groupID string) string {
	if b.miniAppLink == "" {
		return ""
	}
	return b.miniAppLink + "?startapp=league_" + groupID
}

func (b *BotNotifier) practiceLink(testID string) string {
	if b.miniAppLink == "" {
		return ""
	}
	return b.miniAppLink + "?startapp=practice_" + testID
}

// NotifyLibraryAdded — store.mu ushlab turilganda chaqiriladi
func (b *BotNotifier) NotifyLibraryAdded(test Test) {
	text := fmt.Sprintf(
		"📚 Guruh kutubxonasiga yangi test: %s\n\n❓ %d ta savol · %s\nIstalgan vaqtda mashq qiling — reytingga ta'sir qilmaydi 👇",
		test.Title, test.Questions, test.Subject,
	)
	b.recordAndSend(test.GroupIDs, "library_added", text, "📚 Mashq qilish", b.practiceLink(test.ID))
}

// NotifyTestFinished — store.mu ushlab turilganda chaqiriladi
func (b *BotNotifier) NotifyTestFinished(test Test, rows []ResultRow) {
	var sb strings.Builder
	sb.WriteString(fmt.Sprintf("🏆 \"%s\" testi yakunlandi!\n\n", test.Title))
	medals := []string{"🥇", "🥈", "🥉"}
	for i := 0; i < len(rows) && i < 3; i++ {
		r := rows[i]
		sb.WriteString(fmt.Sprintf("%s %s — %d/%d (%d%%) · %02d:%02d\n",
			medals[i], r.Student.Name, r.Correct, r.Total, r.Pct, r.Seconds/60, r.Seconds%60))
	}
	if len(rows) == 0 {
		sb.WriteString("Hech kim javob topshirmadi.\n")
	} else {
		sb.WriteString(fmt.Sprintf("\nJami topshirdi: %d/%d o'quvchi.", len(rows), test.Total))
	}
	if b.botURL != "" && len(test.GroupIDs) > 0 { // o'sish: o'quvchilar va ota-onalar orasida boshqa o'qituvchilar ham bor
		p := "add"
		if code := b.store.groupRefCodeLocked(test.GroupIDs[0], time.Now().UnixMilli()); code != "" {
			p = refPrefix + code
		}
		sb.WriteString("\n\n⚡ TestAI bilan o'tkazildi. O'z guruhingizda ham: " + b.botURL + "?startgroup=" + p)
	}
	b.recordAndSend(test.GroupIDs, "test_finished_rating", sb.String(), "📊 Natijam va xatolarim", b.testLink(test.ID))
	b.NotifyParentsTestFinished(test, rows)
}

func (b *BotNotifier) recordAndSend(groupIDs []string, msgType, text, btnText, btnURL string) {
	entry := TgLogMessage{
		ID:        fmt.Sprintf("msg_%d", time.Now().UnixNano()),
		Timestamp: time.Now().Format("02.01.2006 15:04:05"),
		GroupIDs:  groupIDs,
		Type:      msgType,
		Text:      text,
		ButtonURL: btnURL,
	}
	b.store.Data.TgLogs = append([]TgLogMessage{entry}, b.store.Data.TgLogs...)
	if len(b.store.Data.TgLogs) > 200 { // log cheksiz o'smasin
		b.store.Data.TgLogs = b.store.Data.TgLogs[:200]
	}
	log.Printf("[BOT -> %v] %s", groupIDs, strings.ReplaceAll(text, "\n", " | "))

	if b.tg == nil {
		return
	}
	for _, gid := range groupIDs {
		for _, g := range b.store.Data.Groups {
			if g.ID == gid && g.TgChatID != 0 && !g.Inactive {
				b.tg.Post(g.TgChatID, PrioNormal, text, btnText, btnURL)
			}
		}
	}
}

// SendPrivate: foydalanuvchiga shaxsiy xabar (bot bilan suhbat boshlagan bo'lsa yetadi). store.mu ushlab turilganda.
func (b *BotNotifier) SendPrivate(tgID int64, msgType, text, btnText, btnURL string) {
	b.store.Data.TgLogs = append([]TgLogMessage{{
		ID: fmt.Sprintf("msg_%d", time.Now().UnixNano()), Timestamp: time.Now().Format("02.01.2006 15:04:05"),
		GroupIDs: []string{}, Type: msgType, Text: text, ButtonURL: btnURL,
	}}, b.store.Data.TgLogs...)
	if len(b.store.Data.TgLogs) > 200 {
		b.store.Data.TgLogs = b.store.Data.TgLogs[:200]
	}
	if b.tg == nil || tgID == 0 {
		return
	}
	b.tg.Post(tgID, PrioNormal, text, btnText, btnURL)
}

// ===================== Scheduler =====================

// Rejalashtirilgan testlarni avtomat boshlash va vaqti tugagan testlarni avtomat yopish
func StartScheduler(store *Store, bot *BotNotifier) {
	ticker := time.NewTicker(5 * time.Second)
	go func() {
		for range ticker.C {
			nowMs := time.Now().UnixMilli()
			store.mu.Lock()
			changed := false
			for i := range store.Data.Tests {
				t := &store.Data.Tests[i]
				if t.Status == StatusScheduled && t.ScheduledAt != nil && *t.ScheduledAt <= nowMs {
					start := nowMs
					t.Status = StatusActive
					t.StartedAt = &start
					t.ScheduledAt = nil
					t.ClosesAt = HHMM(time.UnixMilli(t.EndsAt()))
					bot.NotifyTestStarted(*t)
					changed = true
				}
				if t.Status == StatusActive && t.DeadlineAt != nil && !t.Reminded && t.StartedAt != nil &&
					nowMs >= *t.DeadlineAt-deadlineReminderMs && *t.DeadlineAt-*t.StartedAt >= 2*deadlineReminderMs {
					t.Reminded = true
					bot.NotifyDeadlineSoon(*t)
					changed = true
				}
				// Muddatli test: shaxsiy vaqti tugab, ilovani yopib qo'ygan o'quvchilar saqlangan javoblari bilan topshiriladi
				if t.Status == StatusActive && store.autoSubmitExpiredLocked(t, nowMs, false) {
					changed = true
				}
				// Jonli musobaqani o'qituvchi boshqaradi — vaqt bo'yicha yopilmaydi
				if t.Status == StatusActive && t.Mode != ModeCards && !t.Live && t.StartedAt != nil && nowMs >= t.EndsAt() {
					finalizeTestLocked(store, t, bot)
					changed = true
				}
			}
			if checkSubscriptionsLocked(store, bot, nowMs) {
				changed = true
			}
			if store.checkLessonsLocked(bot, time.UnixMilli(nowMs)) {
				changed = true
			}
			if store.checkCourseLessonsLocked(bot, time.UnixMilli(nowMs)) {
				changed = true
			}
			if store.checkParentReportsLocked(bot, time.UnixMilli(nowMs)) {
				changed = true
			}
			if changed {
				_ = store.save()
			}
			store.mu.Unlock()
		}
	}()
}

func finalizeTestLocked(store *Store, t *Test, bot *BotNotifier) {
	now := time.Now().UnixMilli()
	store.autoSubmitExpiredLocked(t, now, true) // muddatli test: boshlab, topshirmay qolganlar
	t.Status = StatusFinished
	t.FinishedAt = &now
	store.recalibrateLocked(t) // sertifikat: yakuniy Rasch kalibrlash
	rows := store.Data.Results[t.ID]
	if len(rows) > 0 {
		sum := 0
		for _, r := range rows {
			sum += r.Pct
		}
		avg := int(math.Round(float64(sum) / float64(len(rows))))
		t.Avg = &avg
		t.Submitted = len(rows)
	}
	bot.NotifyTestFinished(*t, rows)
}

// ===================== Webhook: bot guruhga qo'shilishi =====================

type tgChat struct {
	ID       int64  `json:"id"`
	Type     string `json:"type"` // private | group | supergroup | channel
	Title    string `json:"title"`
	Username string `json:"username"`
}

// tgFile: video, hujjat, audio, ovozli xabar yoki rasm o'lchami
type tgFile struct {
	FileID   string `json:"file_id"`
	FileName string `json:"file_name"`
	MimeType string `json:"mime_type"`
	FileSize int64  `json:"file_size"`
	Duration int    `json:"duration"`
	Title    string `json:"title"`
	// Audio ijrochisi
	Performer string `json:"performer"`
	Width     int    `json:"width"`
}

type tgMsg struct {
	MessageID       int64    `json:"message_id"`
	Chat            tgChat   `json:"chat"`
	From            *TgUser  `json:"from"`
	Text            string   `json:"text"`
	Caption         string   `json:"caption"`
	MediaGroupID    string   `json:"media_group_id"` // albom: bir yo'la yuborilgan 10 tagacha rasm
	MigrateToChatID int64    `json:"migrate_to_chat_id"`
	NewChatTitle    string   `json:"new_chat_title"`
	Video           *tgFile  `json:"video"`
	Document        *tgFile  `json:"document"`
	Audio           *tgFile  `json:"audio"`
	Voice           *tgFile  `json:"voice"`
	VideoNote       *tgFile  `json:"video_note"`
	Photo           []tgFile `json:"photo"`
	ForwardOrigin   *struct {
		Type      string `json:"type"`
		Chat      tgChat `json:"chat"`
		MessageID int64  `json:"message_id"`
	} `json:"forward_origin"`
}

type tgUpdate struct {
	Message       *tgMsg      `json:"message"`
	CallbackQuery *tgCallback `json:"callback_query"`
	ChannelPost   *tgMsg      `json:"channel_post"`
	// Post matni keyin tahrirlansa, materialning nomi ham yangilanadi
	EditedChannelPost *tgMsg `json:"edited_channel_post"`
	EditedMessage     *tgMsg `json:"edited_message"`
	MyChatMember      *struct {
		Chat          tgChat       `json:"chat"`
		From          TgUser       `json:"from"`
		NewChatMember TgChatMember `json:"new_chat_member"`
	} `json:"my_chat_member"`
	// Boshqa a'zolar: kirdi / chiqdi / admin bo'ldi (bot admin bo'lsa keladi)
	ChatMember *struct {
		Chat          tgChat       `json:"chat"`
		OldChatMember TgChatMember `json:"old_chat_member"`
		NewChatMember TgChatMember `json:"new_chat_member"`
		InviteLink    *struct {
			Name string `json:"name"`
		} `json:"invite_link"`
	} `json:"chat_member"`
	// Qo'shilish so'rovi (sinf makoni havolasi orqali) — space.go
	ChatJoinRequest *tgJoinRequest `json:"chat_join_request"`
}

// POST /api/telegram/webhook
func (s *Server) handleTelegramWebhook(w http.ResponseWriter, r *http.Request) {
	var u tgUpdate
	if err := json.NewDecoder(r.Body).Decode(&u); err != nil {
		writeErr(w, http.StatusBadRequest, "bad update")
		return
	}
	// Ilovani hali ochmagan odamga bot Telegram'i tilida yozadi; ilovada tanlagani ustun
	if msg := u.Message; msg != nil && msg.From != nil && msg.Chat.Type == "private" && s.store.langs.Get(msg.Chat.ID) == "" && cleanLang(msg.From.Lang) == LangRu {
		s.setLang(msg.Chat.ID, LangRu)
	}
	if m := u.MyChatMember; m != nil && (m.Chat.Type == "group" || m.Chat.Type == "supergroup" || m.Chat.Type == "channel") && !s.isRatingChannel(m.Chat.ID) {
		switch m.NewChatMember.Status {
		case "member", "administrator":
			g := s.upsertGroup(m.Chat.ID, m.Chat.Title)
			if m.Chat.Type == "channel" {
				g = s.setGroupKind(m.Chat.ID, "channel")
			}
			s.members.Forget(m.Chat.ID)
			go s.onBotAdded(g, m.From)
		case "left", "kicked":
			s.setGroupInactive(m.Chat.ID)
		}
	}
	if m := u.ChatMember; m != nil && (m.Chat.Type == "group" || m.Chat.Type == "supergroup" || m.Chat.Type == "channel") {
		s.onChatMember(m.Chat.ID, m.NewChatMember)
		s.spaceOnMember(m.Chat.ID, m.NewChatMember)
		// Do'st havolasi bilan kirdi (growth.go)
		was := m.OldChatMember.Status
		if l := m.InviteLink; l != nil && strings.HasPrefix(l.Name, "ref:") && m.NewChatMember.Status == "member" && (was == "left" || was == "kicked" || was == "") {
			s.onFriendJoin(m.Chat.ID, m.NewChatMember.User, strings.TrimPrefix(l.Name, "ref:"))
		}
	}
	if jr := u.ChatJoinRequest; jr != nil {
		req := *jr
		go s.onJoinRequest(req)
	}
	if cb := u.CallbackQuery; cb != nil && (strings.HasPrefix(cb.Data, payCbOK) || strings.HasPrefix(cb.Data, payCbNo)) {
		go s.onCoursePayCallback(cb)
	}
	if cb := u.CallbackQuery; cb != nil && (strings.HasPrefix(cb.Data, spaceCbOK) || strings.HasPrefix(cb.Data, spaceCbNo)) {
		go s.onSpaceCallback(cb)
	}
	if p := u.ChannelPost; p != nil && !s.isRatingChannel(p.Chat.ID) && materialFrom(p) != nil {
		go s.onMediaPost(p, true)
	}
	if p := u.EditedChannelPost; p != nil && !s.isRatingChannel(p.Chat.ID) && materialFrom(p) != nil {
		go s.onMediaPost(p, true)
	}
	if p := u.EditedMessage; p != nil && (p.Chat.Type == "group" || p.Chat.Type == "supergroup") && materialFrom(p) != nil {
		go s.onMediaPost(p, false)
	}
	if cb := u.CallbackQuery; cb != nil && s.tg != nil && (strings.HasPrefix(cb.Data, webLoginCbPrefix) || strings.HasPrefix(cb.Data, webLoginCbNo)) {
		go s.onWebLoginCallback(cb)
	}
	if msg := u.Message; msg != nil {
		isGroup := msg.Chat.Type == "group" || msg.Chat.Type == "supergroup"
		switch {
		case msg.Chat.Type == "private" && s.tg != nil && strings.HasPrefix(msg.Text, "/start "+webLoginStartTag):
			go s.onWebLoginStart(msg.Chat.ID, strings.TrimPrefix(strings.TrimSpace(strings.TrimPrefix(msg.Text, "/start")), webLoginStartTag))
		case msg.Chat.Type == "private" && s.tg != nil && msg.ForwardOrigin == nil && isLoginCode(msg.Text):
			go s.onWebLoginStart(msg.Chat.ID, strings.TrimSpace(msg.Text))
		case isGroup && materialFrom(msg) != nil:
			go s.onMediaPost(msg, false)
		case msg.Chat.Type == "private" && msg.ForwardOrigin == nil && (msg.Voice != nil || msg.VideoNote != nil || msg.Audio != nil):
			go s.onSpeakClip(msg)
		case msg.Chat.Type == "private" && msg.From != nil && strings.HasPrefix(msg.Text, "/start speak_"):
			from := msg.From
			go s.onSpeakStart(msg.Chat.ID, from, strings.TrimSpace(strings.TrimPrefix(msg.Text, "/start speak_")))
		case msg.Chat.Type == "private" && msg.ForwardOrigin != nil && msg.ForwardOrigin.Chat.ID != 0:
			go s.onForwardedMaterial(msg)
		case isGroup && msg.From != nil && isCommand(msg.Text, "test_ishlaylik"):
			from := *msg.From
			go s.onAskCommand(msg.Chat.ID, from)
		case msg.MigrateToChatID != 0: // guruh supergroup'ga aylandi — chat ID o'zgaradi
			s.migrateGroup(msg.Chat.ID, msg.MigrateToChatID)
		case msg.NewChatTitle != "":
			s.upsertGroup(msg.Chat.ID, msg.NewChatTitle)
		case msg.From != nil && refStartCode(msg.Text) != "":
			from := msg.From
			go s.onRefStart(msg.Chat.ID, from, refStartCode(msg.Text), isGroup)
		case msg.Chat.Type == "private" && msg.From != nil && strings.HasPrefix(msg.Text, "/start "+courseInvitePrefix):
			from := *msg.From
			go s.onCourseInvite(msg.Chat.ID, from, strings.TrimSpace(strings.TrimPrefix(msg.Text, "/start "+courseInvitePrefix)))
		case msg.Chat.Type == "private" && strings.HasPrefix(msg.Text, "/start "+parentCodePrefix):
			code := strings.TrimPrefix(strings.TrimSpace(strings.TrimPrefix(msg.Text, "/start")), parentCodePrefix)
			from := msg.From
			go s.onParentStart(msg.Chat.ID, from, code)
		case msg.Chat.Type == "private" && isCommand(msg.Text, "stop"):
			go s.onParentStop(msg.Chat.ID)
		case msg.Chat.Type == "private" && strings.HasPrefix(msg.Text, "/start") && s.tg != nil && msg.From != nil && s.startConnected(msg.Chat.ID, msg.From.ID):
		case msg.Chat.Type == "private" && strings.HasPrefix(msg.Text, "/start") && s.tg != nil:
			s.sendWelcome(msg.Chat.ID)
		}
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) upsertGroup(chatID int64, title string) Group {
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	title = strings.TrimSpace(title)
	for i := range s.store.Data.Groups {
		g := &s.store.Data.Groups[i]
		if g.TgChatID == chatID {
			if title != "" {
				g.Name = title
			}
			g.Inactive = false
			_ = s.store.save()
			return *g
		}
	}
	// Fan bo'sh: guruh admini Mini App'da tanlaydi
	g := Group{ID: fmt.Sprintf("g%d", chatID), Name: title, TgChatID: chatID}
	s.store.Data.Groups = append(s.store.Data.Groups, g)
	_ = s.store.save()
	return g
}

func (s *Server) setGroupInactive(chatID int64) {
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	for i := range s.store.Data.Groups {
		if s.store.Data.Groups[i].TgChatID == chatID {
			s.store.Data.Groups[i].Inactive = true
		}
	}
	_ = s.store.save()
	s.members.Forget(chatID)
}

func (s *Server) migrateGroup(oldID, newID int64) {
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	for i := range s.store.Data.Groups {
		if s.store.Data.Groups[i].TgChatID == oldID {
			s.store.Data.Groups[i].TgChatID = newID
			s.store.langs.Set(newID, s.store.Data.Groups[i].Lang)
		}
	}
	_ = s.store.save()
	s.members.Forget(oldID)
}

// onBotAdded: guruh adminlarini o'qituvchi sifatida eslab qoladi va salom xabarini yuboradi
func (s *Server) onBotAdded(g Group, addedBy TgUser) {
	if s.tg == nil {
		return
	}
	admins, err := s.tg.GetChatAdministrators(g.TgChatID)
	if err != nil {
		log.Printf("[webhook] adminlar: %v", err)
	}
	for _, a := range admins {
		if a.User.ID == 0 {
			continue
		}
		st := s.store.EnsureStudentByTg(a.User.ID, a.User.FullName())
		s.store.RecordMembership(st.ID, g.ID, MemberAdmin)
	}
	if addedBy.ID != 0 { // qo'shgan odam: rolini keyin Telegram'dan tekshiramiz
		st := s.store.EnsureStudentByTg(addedBy.ID, addedBy.FullName())
		s.members.Status(g, Identity{StudentID: st.ID, TgID: addedBy.ID})
	}
	s.adoptGroupLang(g.TgChatID, addedBy.ID)
	if g.Kind == "channel" {
		s.tg.Post(g.TgChatID, PrioHigh, fmt.Sprintf("📚 %s — endi TestAI bilan onlayn kurs!\n\nKanal adminlari ilovada kurs tuzadi: darslar, testlar va flesh-kartalar bosqichma-bosqich. Har yangi kurs shu kanalga tugma bilan e'lon qilinadi.", g.Name), "📱 Ilovani ochish", s.auth.MiniAppLink)
		return
	}
	text := fmt.Sprintf("Salom, %s! 👋\n\nEndi bu guruhda test o'tkazish mumkin:\n• Adminlar — ilovani ochib, avval guruh fanini tanlaydi, keyin test yaratadi\n• A'zolar — test chiqqanda tugmani bosib ishlaydi\n• /test_ishlaylik — guruh kursi (bosqichlar, peshqadamlar) va jonli musobaqa\n\nNatijalar va TOP-3 shu guruhga yuboriladi.", g.Name)
	s.tg.Post(g.TgChatID, PrioHigh, text, "📱 Ilovani ochish", s.auth.MiniAppLink)
}

// refStartCode: "/start ref_KOD" yoki "/start@Bot ref_KOD" -> KOD
func refStartCode(text string) string {
	f := strings.Fields(text)
	if len(f) != 2 || !(f[0] == "/start" || strings.HasPrefix(f[0], "/start@")) || !strings.HasPrefix(f[1], refPrefix) {
		return ""
	}
	return strings.TrimPrefix(f[1], refPrefix)
}

// startConnected: /start yozgan odam guruhga allaqachon ulangan bo'lsa — "guruhga qo'shing" o'rniga ilovani ochish tugmasi
func (s *Server) startConnected(chatID, tgID int64) bool {
	s.store.mu.RLock()
	var admin, member []string
	for gid, role := range s.store.Data.Memberships[fmt.Sprintf("tg%d", tgID)] {
		for _, g := range s.store.Data.Groups {
			if g.ID != gid || g.Inactive || g.Staff {
				continue
			}
			if role == MemberAdmin {
				admin = append(admin, g.Name)
			} else if role == MemberMember {
				member = append(member, g.Name)
			}
		}
	}
	s.store.mu.RUnlock()
	if len(admin)+len(member) == 0 {
		return false
	}
	sort.Strings(admin)
	sort.Strings(member)
	var text string
	if len(admin) > 0 {
		text = "✅ Guruhingiz ulangan: " + strings.Join(admin, ", ") + "\n\nSiz shu guruh admini — o'qituvchisiz. Pastdagi tugma bilan ilovani oching: test yarating va guruhga yuboring.\n\nYana guruh ulash uchun botni boshqa guruhga admin qilib qo'shing."
	} else {
		text = "✅ Siz guruhdasiz: " + strings.Join(member, ", ") + "\n\nPastdagi tugma bilan ilovani oching — testlar, mashq va reyting shu yerda."
	}
	if s.auth.MiniAppLink != "" {
		s.tg.Post(chatID, PrioHigh, text, "📱 Ilovani ochish", s.auth.MiniAppLink)
	} else {
		s.tg.Post(chatID, PrioHigh, text, "", "")
	}
	return true
}
