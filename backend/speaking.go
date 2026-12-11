package main

import (
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"
)

// IELTS / CEFR Speaking: o'quvchi javobini botga ovozli xabar qilib yuboradi.
//
// Ovoz serverga yuklanmaydi — faqat xabar raqami eslab qolinadi. O'qituvchi "Telegram'da tinglash"ni
// bosganda bot shu xabarlarni (copyMessage) o'qituvchining shaxsiy chatiga yuboradi: serverga yuk yo'q.
//
// Oqim: imtihon sahifasida "Speaking — botga yuborish" -> t.me/<bot>?start=speak_<testID> -> bot savollarni
// (Speaking bo'limi ko'rsatmasi) yuboradi va 3 soat ichida kelgan ovozli xabarlarni shu imtihonga yozadi.

const speakWindow = 3 * time.Hour

type SpeakClip struct {
	MsgID    int64 `json:"msgId"`
	Duration int   `json:"duration,omitempty"`
	At       int64 `json:"at"`
}

type SpeakingRec struct {
	TestID    string      `json:"testId"`
	StudentID string      `json:"studentId"`
	ChatID    int64       `json:"chatId"`
	Clips     []SpeakClip `json:"clips"`
}

type speakPending struct {
	testID, studentID string
	until             time.Time
}

var speakWait sync.Map // tgID -> speakPending

func speakKey(testID, sid string) string { return testID + ":" + sid }

func hasSpeaking(t *Test) (ExamSection, bool) {
	for _, s := range t.Sections {
		if s.Skill == SkSpeaking {
			return s, true
		}
	}
	return ExamSection{}, false
}

// onSpeakStart: "/start speak_<testID>" — o'quvchi Speaking javoblarini yuborishni boshlaydi
func (s *Server) onSpeakStart(chatID int64, from *TgUser, testID string) {
	if from == nil {
		return
	}
	say := func(text string) {
		if s.tg != nil {
			s.tg.Post(chatID, PrioHigh, text, "", "")
		}
	}
	t, ok := s.snapshotTest(testID)
	sec, has := hasSpeaking(&t)
	if !ok || !has {
		say("Bu imtihonda Speaking bo'limi topilmadi.")
		return
	}
	st := s.store.EnsureStudentByTg(from.ID, from.FullName())
	if s.testRole(Identity{StudentID: st.ID, TgID: from.ID}, t) != MemberMember {
		say("Speaking javobini faqat shu imtihon guruhi o'quvchilari yuboradi.")
		return
	}
	speakWait.Store(from.ID, speakPending{testID: t.ID, studentID: st.ID, until: time.Now().Add(speakWindow)})
	var b strings.Builder
	fmt.Fprintf(&b, "🎙 Speaking — «%s»\n\n", t.Title)
	if in := strings.TrimSpace(sec.Intro); in != "" {
		b.WriteString(in)
		b.WriteString("\n\n")
	}
	b.WriteString("Har savolga javobingizni shu yerga ovozli xabar qilib yuboring (bir nechta xabar bo'lishi mumkin). O'qituvchi tinglab, baho qo'yadi.\n⏱ 3 soat ichida yuboring.")
	say(b.String())
}

// onSpeakClip: kutilayotgan o'quvchidan ovozli xabar. true — qabul qilindi
func (s *Server) onSpeakClip(m *tgMsg) bool {
	if m.From == nil || m.Chat.Type != "private" {
		return false
	}
	f := m.Voice
	if f == nil {
		f = m.VideoNote
	}
	if f == nil {
		f = m.Audio
	}
	if f == nil {
		return false
	}
	v, ok := speakWait.Load(m.From.ID)
	if !ok {
		return false
	}
	p := v.(speakPending)
	if time.Now().After(p.until) {
		speakWait.Delete(m.From.ID)
		return false
	}
	s.store.mu.Lock()
	key := speakKey(p.testID, p.studentID)
	rec := s.store.Data.Speaking[key]
	if rec == nil {
		rec = &SpeakingRec{TestID: p.testID, StudentID: p.studentID}
		s.store.Data.Speaking[key] = rec
	}
	rec.ChatID = m.Chat.ID
	n := len(rec.Clips)
	if n < 30 {
		rec.Clips = append(rec.Clips, SpeakClip{MsgID: m.MessageID, Duration: f.Duration, At: time.Now().UnixMilli()})
		n++
		s.store.touch("speaking", key)
		s.store.awardLocked(p.studentID, GameEvent{Kind: "speaking"})
	}
	s.store.mu.Unlock()
	if s.tg != nil {
		s.tg.Post(m.Chat.ID, PrioHigh, fmt.Sprintf("✅ %d-javob qabul qilindi (%s). Keyingisini yuboring yoki imtihonga qayting.", n, fmtSec(f.Duration)), "", "")
	}
	return true
}

func fmtSec(sec int) string { return fmt.Sprintf("%d:%02d", sec/60, sec%60) }

// speakingInfoLocked: o'qituvchi uchun qisqa ma'lumot
func (st *Store) speakingInfoLocked(testID, sid string) map[string]int {
	rec := st.Data.Speaking[speakKey(testID, sid)]
	if rec == nil {
		return map[string]int{"count": 0, "seconds": 0}
	}
	sec := 0
	for _, c := range rec.Clips {
		sec += c.Duration
	}
	return map[string]int{"count": len(rec.Clips), "seconds": sec}
}

// POST /api/tests/{id}/speaking/{sid}/send — ovozli javoblarni o'qituvchining Telegram chatiga yuboradi
func (s *Server) handleSpeakingSend(w http.ResponseWriter, r *http.Request) {
	test, ok := s.manageTest(w, r)
	if !ok {
		return
	}
	me := identityFrom(r)
	sid := r.PathValue("sid")
	s.store.mu.RLock()
	rec := s.store.Data.Speaking[speakKey(test.ID, sid)]
	var clips []SpeakClip
	var from int64
	if rec != nil {
		clips, from = append(clips, rec.Clips...), rec.ChatID
	}
	name := ""
	if st, ok := s.store.studentLocked(sid); ok {
		name = st.Name
	}
	s.store.mu.RUnlock()
	if len(clips) == 0 {
		writeErr(w, http.StatusNotFound, "O'quvchi hali ovozli javob yubormagan")
		return
	}
	if s.tg == nil || me.TgID == 0 {
		writeErr(w, http.StatusServiceUnavailable, "Telegram orqali ochilganda ishlaydi")
		return
	}
	to := me.TgID
	s.tg.Post(to, PrioHigh, fmt.Sprintf("🎙 %s — «%s», Speaking: %d ta javob", name, test.Title, len(clips)), "", "")
	for _, c := range clips {
		msg := c.MsgID
		s.tg.Queue(to, PrioHigh, "copyMessage", func() error {
			return s.tg.callJSON("copyMessage", map[string]any{"chat_id": to, "from_chat_id": from, "message_id": msg}, nil)
		})
	}
	writeJSON(w, http.StatusOK, map[string]int{"sent": len(clips)})
}
