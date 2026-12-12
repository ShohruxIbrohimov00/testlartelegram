package main

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"math/big"
	"net/http"
	"strings"
	"sync"
	"time"
)

// Brauzerdan kirish (Telegram ilovasisiz): bot orqali tasdiqlash.
//  1. Sayt POST /api/weblogin/start — kirish so'rovi: maxfiy id (faqat brauzerda), 6 xonali kod
//     va t.me/<bot>?start=wl_<tok> havolasi.
//  2. Foydalanuvchi havolani bosadi (yoki kodni botga yozadi). Bot "Ha, kiraman" tugmasini
//     yuboradi — begona havola orqali kimdir akkauntga kirib olmasligi uchun tasdiq shart.
//  3. Sayt POST /api/weblogin/poll {id} — tasdiqlangach uzoq muddatli sessiya tokeni qaytadi.
//     Keyingi so'rovlar X-Session sarlavhasi bilan. Bazada faqat tokenning sha256 xeshi saqlanadi.

const (
	webLoginTTL      = 5 * time.Minute
	webLoginMaxOpen  = 5000
	webSessionTTL    = 60 * 24 * time.Hour
	webSessionTouch  = time.Hour // LastSeen shundan tez-tez yangilanmaydi
	webLoginStartTag = "wl_"
	webLoginCbPrefix = "wl:"
	webLoginCbNo     = "wlno:"
)

// WebSession — brauzerdagi kirish (bazada, kalit — token xeshi)
type WebSession struct {
	TgID     int64  `json:"tgId"`
	Name     string `json:"name"`
	Agent    string `json:"agent,omitempty"`
	Created  int64  `json:"created"`
	LastSeen int64  `json:"lastSeen"`
}

type webLogin struct {
	id       string // brauzer biladi (poll uchun)
	tok      string // havoladagi
	code     string // 6 raqam (qo'lda yozish uchun)
	agent    string
	expires  time.Time
	tgID     int64 // tasdiqlagan foydalanuvchi
	name     string
	declined bool
	token    string // tasdiqlangach berilgan sessiya tokeni (bir marta olinadi)
}

type webLoginHub struct {
	mu     sync.Mutex
	byID   map[string]*webLogin
	byTok  map[string]*webLogin
	byCode map[string]*webLogin
}

var webLogins = &webLoginHub{byID: map[string]*webLogin{}, byTok: map[string]*webLogin{}, byCode: map[string]*webLogin{}}

func randHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func tokenHash(tok string) string {
	h := sha256.Sum256([]byte(tok))
	return hex.EncodeToString(h[:])
}

// gcLocked: muddati o'tgan so'rovlarni o'chiradi
func (h *webLoginHub) gcLocked(now time.Time) {
	for id, l := range h.byID {
		if now.After(l.expires) {
			delete(h.byID, id)
			delete(h.byTok, l.tok)
			delete(h.byCode, l.code)
		}
	}
}

func (h *webLoginHub) start(agent string, now time.Time) (*webLogin, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.gcLocked(now)
	if len(h.byID) >= webLoginMaxOpen {
		return nil, fmt.Errorf("Hozir kirish so'rovlari juda ko'p, birozdan keyin urinib ko'ring")
	}
	var code string
	for i := 0; i < 20; i++ {
		n, _ := rand.Int(rand.Reader, big.NewInt(1_000_000))
		c := fmt.Sprintf("%06d", n.Int64())
		if h.byCode[c] == nil {
			code = c
			break
		}
	}
	if code == "" {
		return nil, fmt.Errorf("Kod yaratib bo'lmadi, qayta urinib ko'ring")
	}
	l := &webLogin{id: randHex(24), tok: randHex(12), code: code, agent: agent, expires: now.Add(webLoginTTL)}
	h.byID[l.id], h.byTok[l.tok], h.byCode[l.code] = l, l, l
	return l, nil
}

// find: havola tokeni yoki 6 xonali kod bo'yicha (faqat hali tasdiqlanmagan)
func (h *webLoginHub) find(tokOrCode string, now time.Time) *webLogin {
	h.mu.Lock()
	defer h.mu.Unlock()
	l := h.byTok[tokOrCode]
	if l == nil {
		l = h.byCode[tokOrCode]
	}
	if l == nil || now.After(l.expires) || l.tgID != 0 || l.declined {
		return nil
	}
	return l
}

// agentLabel: "Chrome · Windows" kabi qisqa nom (bot xabarida — qaysi qurilma kirayotgani)
func agentLabel(ua string) string {
	ua = strings.ToLower(ua)
	browser := "Brauzer"
	for _, b := range []struct{ key, name string }{
		{"edg/", "Edge"}, {"opr/", "Opera"}, {"yabrowser", "Yandex"}, {"firefox", "Firefox"},
		{"chrome", "Chrome"}, {"safari", "Safari"},
	} {
		if strings.Contains(ua, b.key) {
			browser = b.name
			break
		}
	}
	osName := ""
	for _, o := range []struct{ key, name string }{
		{"windows", "Windows"}, {"android", "Android"}, {"iphone", "iPhone"}, {"ipad", "iPad"},
		{"mac os", "macOS"}, {"linux", "Linux"},
	} {
		if strings.Contains(ua, o.key) {
			osName = o.name
			break
		}
	}
	if osName == "" {
		return browser
	}
	return browser + " · " + osName
}

// POST /api/weblogin/start
func (s *Server) handleWebLoginStart(w http.ResponseWriter, r *http.Request) {
	if s.tg == nil || s.auth.BotUsername == "" {
		writeErr(w, http.StatusServiceUnavailable, "Bot sozlanmagan")
		return
	}
	l, err := webLogins.start(agentLabel(r.UserAgent()), time.Now())
	if err != nil {
		writeErr(w, http.StatusTooManyRequests, err.Error())
		return
	}
	bot := strings.TrimPrefix(s.auth.BotUsername, "@")
	writeJSON(w, http.StatusOK, map[string]any{
		"id":        l.id,
		"code":      l.code,
		"link":      fmt.Sprintf("https://t.me/%s?start=%s%s", bot, webLoginStartTag, l.tok),
		"bot":       "@" + bot,
		"expiresIn": int(webLoginTTL / time.Second),
	})
}

// POST /api/weblogin/poll {id} -> {status: pending|declined|expired|ok, token?}
func (s *Server) handleWebLoginPoll(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ID string `json:"id"`
	}
	if err := jsonDecodeLimited(w, r, &req); err != nil || req.ID == "" {
		writeErr(w, http.StatusBadRequest, "id kerak")
		return
	}
	now := time.Now()
	webLogins.mu.Lock()
	l := webLogins.byID[req.ID]
	status, token := "pending", ""
	switch {
	case l == nil || now.After(l.expires):
		status = "expired"
	case l.declined:
		status = "declined"
	case l.token != "":
		status, token = "ok", l.token
		// bir marta olinadi
		delete(webLogins.byID, l.id)
		delete(webLogins.byTok, l.tok)
		delete(webLogins.byCode, l.code)
	}
	webLogins.mu.Unlock()
	resp := map[string]any{"status": status}
	if token != "" {
		resp["token"] = token
	}
	writeJSON(w, http.StatusOK, resp)
}

// POST /api/weblogin/logout — joriy brauzer sessiyasini bekor qiladi
func (s *Server) handleWebLogout(w http.ResponseWriter, r *http.Request) {
	if tok := r.Header.Get("X-Session"); tok != "" {
		key := tokenHash(tok)
		s.store.mu.Lock()
		if _, ok := s.store.Data.WebSessions[key]; ok {
			delete(s.store.Data.WebSessions, key)
			s.store.touch("websess", key)
		}
		s.store.mu.Unlock()
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// webSessionIdentity: X-Session tokeni bo'yicha foydalanuvchi
func (s *Server) webSessionIdentity(tok string) (Identity, error) {
	key := tokenHash(tok)
	now := time.Now()
	s.store.mu.RLock()
	ws := s.store.Data.WebSessions[key]
	var tgID int64
	var name string
	stale, expired := false, false
	if ws != nil {
		tgID, name = ws.TgID, ws.Name
		last := time.UnixMilli(ws.LastSeen)
		expired = now.Sub(last) > webSessionTTL
		stale = now.Sub(last) > webSessionTouch
	}
	s.store.mu.RUnlock()
	if ws == nil || expired {
		if expired {
			s.store.mu.Lock()
			delete(s.store.Data.WebSessions, key)
			s.store.touch("websess", key)
			s.store.mu.Unlock()
		}
		return Identity{}, errWebSession
	}
	if stale {
		s.store.mu.Lock()
		if ws := s.store.Data.WebSessions[key]; ws != nil {
			ws.LastSeen = now.UnixMilli()
			s.store.touch("websess", key)
		}
		s.store.mu.Unlock()
	}
	st := s.store.EnsureStudentByTg(tgID, name)
	return Identity{StudentID: st.ID, TgID: tgID, Name: st.Name}, nil
}

var errWebSession = fmt.Errorf("Sessiya tugagan, qayta kiring")

// onWebLoginStart: botda /start wl_<tok> yoki 6 xonali kod — tasdiqlash tugmasi yuboriladi
func (s *Server) onWebLoginStart(chatID int64, tokOrCode string) {
	l := webLogins.find(tokOrCode, time.Now())
	if l == nil {
		s.tg.Post(chatID, PrioHigh, "Bu kirish kodi eskirgan yoki noto'g'ri. Saytda \"Telegram orqali kirish\" tugmasini qayta bosing.", "", "")
		return
	}
	text := fmt.Sprintf("🔐 Saytga kirish so'rovi\n\nQurilma: %s\n\nAgar hozir o'zingiz saytda kirmoqchi bo'lsangiz — \"Ha, kiraman\" ni bosing.\n⚠️ Bu havola yoki kodni sizga boshqa birov yuborgan bo'lsa, BOSMANG: u akkauntingizga kirib oladi.", l.agent)
	s.tg.Queue(chatID, PrioHigh, "sendMessage", func() error {
		return s.tg.callJSON("sendMessage", map[string]any{
			"chat_id": chatID, "text": text,
			"reply_markup": map[string]any{"inline_keyboard": [][]map[string]string{{
				{"text": "✅ Ha, kiraman", "callback_data": webLoginCbPrefix + l.tok},
				{"text": "❌ Yo'q", "callback_data": webLoginCbNo + l.tok},
			}}},
		}, nil)
	})
}

// onWebLoginCallback: "Ha, kiraman" / "Yo'q" tugmasi bosildi
func (s *Server) onWebLoginCallback(cb *tgCallback) {
	data := cb.Data
	yes := strings.HasPrefix(data, webLoginCbPrefix)
	tok := strings.TrimPrefix(strings.TrimPrefix(data, webLoginCbPrefix), webLoginCbNo)
	now := time.Now()
	reply := ""
	webLogins.mu.Lock()
	l := webLogins.byTok[tok]
	switch {
	case l == nil || now.After(l.expires):
		reply = "Bu so'rov eskirgan. Saytda qayta urinib ko'ring."
	case l.tgID != 0 || l.declined:
		reply = "Bu so'rov allaqachon ko'rib chiqilgan."
	case !yes:
		l.declined = true
		reply = "❌ Kirish rad etildi."
	default:
		l.tgID, l.name = cb.From.ID, cb.From.FullName()
		token := randHex(32)
		l.token = token
		agent := l.agent
		webLogins.mu.Unlock()
		s.store.mu.Lock()
		s.store.Data.WebSessions[tokenHash(token)] = &WebSession{TgID: cb.From.ID, Name: cb.From.FullName(), Agent: agent,
			Created: now.UnixMilli(), LastSeen: now.UnixMilli()}
		s.store.touch("websess", tokenHash(token))
		s.store.mu.Unlock()
		webLogins.mu.Lock()
		reply = "✅ Kirish tasdiqlandi. Brauzerga qayting — sayt o'zi ochiladi."
	}
	webLogins.mu.Unlock()
	chatID := cb.From.ID
	if cb.Message != nil {
		chatID = cb.Message.Chat.ID
	}
	s.tg.Queue(chatID, PrioHigh, "answerCallbackQuery", func() error {
		_ = s.tg.callJSON("answerCallbackQuery", map[string]any{"callback_query_id": cb.ID}, nil)
		if cb.Message != nil {
			return s.tg.callJSON("editMessageText", map[string]any{
				"chat_id": cb.Message.Chat.ID, "message_id": cb.Message.MessageID, "text": reply}, nil)
		}
		return s.tg.SendMessage(chatID, reply, "", "")
	})
}

type tgCallback struct {
	ID      string `json:"id"`
	From    TgUser `json:"from"`
	Data    string `json:"data"`
	Message *struct {
		MessageID int64  `json:"message_id"`
		Chat      tgChat `json:"chat"`
	} `json:"message"`
}

// isLoginCode: botga yozilgan oddiy 6 xonali kod
func isLoginCode(text string) bool {
	text = strings.TrimSpace(text)
	if len(text) != 6 {
		return false
	}
	for _, c := range text {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}
