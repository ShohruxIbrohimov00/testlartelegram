package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"mime/multipart"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ===================== Telegram Bot API mijozi =====================

type TgClient struct {
	token  string
	base   string // testlarda almashtiriladi
	http   *http.Client
	out    *Outbox                 // yuboriladigan xabarlar navbati (outbox.go)
	langOf func(chat int64) string // chat tili (i18n.go)
}

func NewTgClient(token string) *TgClient {
	c := &TgClient{token: token, base: "https://api.telegram.org", http: &http.Client{Timeout: 8 * time.Second}}
	c.out = NewOutbox(DefaultOutboxLimits())
	return c
}

type tgResp struct {
	OK          bool            `json:"ok"`
	Result      json.RawMessage `json:"result"`
	Description string          `json:"description"`
	ErrorCode   int             `json:"error_code"`
	Parameters  struct {
		RetryAfter int `json:"retry_after"`
	} `json:"parameters"`
}

// TgError — Telegram rad etgan so'rov (navbat qayta urinish yoki tashlashni shu bo'yicha hal qiladi)
type TgError struct {
	Method     string
	Code       int // 400, 403, 429, 5xx
	Desc       string
	RetryAfter int // soniya (429 da)
}

func (e *TgError) Error() string { return fmt.Sprintf("telegram %s: %s", e.Method, e.Desc) }

// decodeResp: Telegram javobini o'qiydi, xato bo'lsa — *TgError
func decodeResp(method string, resp *http.Response, out any) error {
	defer resp.Body.Close()
	var r tgResp
	if err := json.NewDecoder(resp.Body).Decode(&r); err != nil {
		if resp.StatusCode >= 500 || resp.StatusCode == http.StatusTooManyRequests {
			return &TgError{Method: method, Code: resp.StatusCode, Desc: resp.Status}
		}
		return err
	}
	if !r.OK {
		code := r.ErrorCode
		if code == 0 {
			code = resp.StatusCode
		}
		return &TgError{Method: method, Code: code, Desc: r.Description, RetryAfter: r.Parameters.RetryAfter}
	}
	if out != nil {
		return json.Unmarshal(r.Result, out)
	}
	return nil
}

// hideToken: tarmoq xatosi matnida so'rov manzili (bot tokeni bilan) bo'ladi — logga token tushmasin
func (c *TgClient) hideToken(err error) error {
	if err == nil || c.token == "" || !strings.Contains(err.Error(), c.token) {
		return err
	}
	return errors.New(strings.ReplaceAll(err.Error(), c.token, "<TOKEN>"))
}

func (c *TgClient) call(method string, params url.Values, out any) error {
	if c == nil || c.token == "" {
		return errors.New("BOT_TOKEN yo'q")
	}
	if chat, _ := strconv.ParseInt(params.Get("chat_id"), 10, 64); c.ru(chat) {
		for _, k := range trKeys {
			if v := params.Get(k); v != "" {
				params.Set(k, trRu(v))
			}
		}
	}
	resp, err := c.http.PostForm(fmt.Sprintf("%s/bot%s/%s", c.base, c.token, method), params)
	if err != nil {
		return c.hideToken(err)
	}
	return decodeResp(method, resp, out)
}

type TgChatMember struct {
	Status   string `json:"status"` // creator | administrator | member | restricted | left | kicked
	IsMember bool   `json:"is_member"`
	User     TgUser `json:"user"`
}

func (c *TgClient) GetChatMember(chatID, userID int64) (TgChatMember, error) {
	var m TgChatMember
	err := c.call("getChatMember", url.Values{
		"chat_id": {strconv.FormatInt(chatID, 10)},
		"user_id": {strconv.FormatInt(userID, 10)},
	}, &m)
	return m, err
}

func (c *TgClient) GetMe() (TgUser, error) {
	var u TgUser
	err := c.call("getMe", url.Values{}, &u)
	return u, err
}

func (c *TgClient) GetChatAdministrators(chatID int64) ([]TgChatMember, error) {
	var ms []TgChatMember
	err := c.call("getChatAdministrators", url.Values{"chat_id": {strconv.FormatInt(chatID, 10)}}, &ms)
	return ms, err
}

func (c *TgClient) GetChatMemberCount(chatID int64) (int, error) {
	var n int
	err := c.call("getChatMemberCount", url.Values{"chat_id": {strconv.FormatInt(chatID, 10)}}, &n)
	return n, err
}

// SendMessage xabarni darhol yuboradi (navbatsiz). Odatda Post (navbat orqali) yoki
// Do(chat, PrioHigh, ...) ishlatiladi — tezlik chegarasi va qayta urinish shunda bo'ladi.
// Guruhlarda web_app tugmasi ishlamaydi, shuning uchun Mini App'ni t.me/<bot>/<app>?startapp=... havolasi (url tugma) ochadi.
func (c *TgClient) SendMessage(chatID int64, text, buttonText, buttonURL string) error {
	payload := map[string]any{"chat_id": chatID, "text": text}
	if buttonURL != "" {
		payload["reply_markup"] = map[string]any{
			"inline_keyboard": [][]map[string]string{{{"text": buttonText, "url": buttonURL}}},
		}
	}
	return c.callJSON("sendMessage", payload, nil)
}

// Post: xabar navbatga qo'yiladi (javob kutilmaydi). Xato bo'lsa — logga yoziladi.
func (c *TgClient) Post(chatID int64, prio Prio, text, buttonText, buttonURL string) {
	if c == nil || chatID == 0 {
		return
	}
	c.Queue(chatID, prio, "sendMessage", func() error { return c.SendMessage(chatID, text, buttonText, buttonURL) })
}

// Queue: ixtiyoriy amal (sendPhoto va h.k.) navbatga qo'yiladi, javob kutilmaydi.
// Bitta chatga qo'yilgan amallar qo'yilgan tartibda bajariladi.
func (c *TgClient) Queue(chatID int64, prio Prio, what string, fn func() error) {
	if c == nil || chatID == 0 {
		return
	}
	c.out.Enqueue(chatID, prio, what, fn)
}

// Do: amal navbat orqali (tezlik chegarasi, qayta urinish) bajariladi va natijasi kutiladi
func (c *TgClient) Do(chatID int64, prio Prio, what string, fn func() error) error {
	if c == nil {
		return errors.New("BOT_TOKEN yo'q")
	}
	return c.out.Do(chatID, prio, what, fn)
}

// Close: navbatdagi xabarlar yuborilishini timeout gacha kutadi (server to'xtaganda)
func (c *TgClient) Close(timeout time.Duration) {
	if c != nil && c.out != nil {
		c.out.Close(timeout)
	}
}

// ===================== A'zolik (kim admin, kim o'quvchi) =====================

type MemberStatus string

const (
	MemberNone   MemberStatus = "none"
	MemberAdmin  MemberStatus = "admin"  // guruh egasi yoki admini = o'qituvchi
	MemberMember MemberStatus = "member" // oddiy a'zo = o'quvchi
)

// Membership — foydalanuvchining guruhdagi roli. Hech qachon store.mu ushlab turilgan holda chaqirilmasin.
type Membership interface {
	Status(g Group, id Identity) MemberStatus
	// StudentCount guruhdagi o'quvchilar soni (adminlar va botlarsiz, taxminiy)
	StudentCount(g Group) int
	// Forget guruh bo'yicha keshni tozalaydi
	Forget(chatID int64)
}

// TgMembership haqiqiy Telegram ma'lumotlari, qisqa kesh bilan
type TgMembership struct {
	tg    *TgClient
	store *Store

	mu       sync.Mutex
	status   map[string]cachedStatus
	counts   map[int64]cachedCount
	inflight map[string]bool // fonda yangilanayotgan kalitlar
}

type cachedStatus struct {
	s   MemberStatus
	exp time.Time
}
type cachedCount struct {
	n   int
	exp time.Time
}

const membershipTTL = 2 * time.Minute

// membershipStale: kesh muddati o'tgach ham shuncha vaqt eski qiymat darhol qaytariladi va fonda
// yangilanadi (Telegram sekin javob berganda sahifa kutib qolmasin). Kimdir guruhdan chiqsa yoki
// roli o'zgarsa, webhook (chat_member) keshni darhol tozalaydi (Forget) — keyingi so'rov sinxron.
const membershipStale = 30 * time.Minute

func NewTgMembership(tg *TgClient, store *Store) *TgMembership {
	return &TgMembership{tg: tg, store: store, status: map[string]cachedStatus{}, counts: map[int64]cachedCount{}, inflight: map[string]bool{}}
}

func (m *TgMembership) Status(g Group, id Identity) MemberStatus {
	if g.TgChatID == 0 || id.TgID == 0 || g.Inactive {
		return MemberNone
	}
	key := fmt.Sprintf("%d:%d", g.TgChatID, id.TgID)
	now := time.Now()
	m.mu.Lock()
	if c, ok := m.status[key]; ok && now.Before(c.exp) {
		m.mu.Unlock()
		return c.s
	} else if ok && now.Before(c.exp.Add(membershipStale)) {
		if !m.inflight[key] {
			m.inflight[key] = true
			go func() {
				m.check(g, id, key)
				m.mu.Lock()
				delete(m.inflight, key)
				m.mu.Unlock()
			}()
		}
		m.mu.Unlock()
		return c.s
	}
	m.mu.Unlock()
	return m.check(g, id, key)
}

// check: Telegram'dan rolni so'raydi va keshga yozadi
func (m *TgMembership) check(g Group, id Identity, key string) MemberStatus {
	cm, err := m.tg.GetChatMember(g.TgChatID, id.TgID)
	if err != nil {
		log.Printf("[membership] %v", err)
		// Telegram vaqtincha javob bermadi: o'quvchiga "guruhda emassiz" demaymiz — oxirgi tekshirilgan
		// rol ishlatiladi. Xato keshlanmaydi, keyingi so'rovda qayta tekshiriladi.
		return m.store.KnownStatus(id.StudentID, g.ID)
	}
	st := MemberNone
	switch cm.Status {
	case "creator", "administrator":
		st = MemberAdmin
	case "member":
		st = MemberMember
	case "restricted":
		if cm.IsMember {
			st = MemberMember
		}
	}
	m.mu.Lock()
	m.status[key] = cachedStatus{st, time.Now().Add(membershipTTL)}
	m.mu.Unlock()
	m.store.RecordMembership(id.StudentID, g.ID, st)
	return st
}

func (m *TgMembership) StudentCount(g Group) int {
	m.mu.Lock()
	if c, ok := m.counts[g.TgChatID]; ok && time.Now().Before(c.exp) {
		m.mu.Unlock()
		return c.n
	}
	m.mu.Unlock()
	total, err := m.tg.GetChatMemberCount(g.TgChatID)
	if err != nil {
		return len(m.store.GroupMemberIDs(g.ID))
	}
	admins, err := m.tg.GetChatAdministrators(g.TgChatID)
	botIsAdmin := false
	if err == nil {
		total -= len(admins)
		for _, a := range admins {
			if a.User.IsBot {
				botIsAdmin = true
			}
		}
	}
	if !botIsAdmin {
		total-- // botning o'zi (u admin bo'lmasa)
	}
	if known := len(m.store.GroupMemberIDs(g.ID)); total < known {
		total = known // ro'yxatda ko'ringan o'quvchilar sonidan kam bo'lmasin
	}
	if total < 0 {
		total = 0
	}
	m.mu.Lock()
	m.counts[g.TgChatID] = cachedCount{total, time.Now().Add(10 * time.Minute)}
	m.mu.Unlock()
	return total
}

// Forget guruh keshini tozalaydi (bot qayta qo'shilganda, admin o'zgarganda)
func (m *TgMembership) Forget(chatID int64) {
	m.mu.Lock()
	defer m.mu.Unlock()
	prefix := fmt.Sprintf("%d:", chatID)
	for k := range m.status {
		if len(k) >= len(prefix) && k[:len(prefix)] == prefix {
			delete(m.status, k)
		}
	}
	delete(m.counts, chatID)
}

// DevMembership — DEV_AUTH=1 uchun: dev o'qituvchi hamma guruhda admin,
// o'quvchilar esa demo ma'lumotlardagi guruhlarining a'zosi.
type DevMembership struct{ store *Store }

func (m DevMembership) Status(g Group, id Identity) MemberStatus {
	if g.Inactive {
		return MemberNone
	}
	if id.DevTeacher {
		return MemberAdmin
	}
	for _, gid := range m.store.GroupIDsOf(id.StudentID, MemberMember) {
		if gid == g.ID {
			return MemberMember
		}
	}
	return MemberNone
}

func (m DevMembership) Forget(int64) {}

func (m DevMembership) StudentCount(g Group) int {
	return len(m.store.GroupMemberIDs(g.ID))
}

// SendPoll guruhga anonim so'rovnoma yuboradi va xabar ID'sini qaytaradi.
// Taymer (open_period) qo'yilmaydi: ovozni StopPoll bilan o'zimiz yopib, sonlarini olamiz.
func (c *TgClient) SendPoll(chatID int64, question string, options []string) (int64, error) {
	opts := make([]map[string]string, len(options))
	for i, o := range options {
		opts[i] = map[string]string{"text": o}
	}
	var msg struct {
		MessageID int64 `json:"message_id"`
	}
	err := c.callJSON("sendPoll", map[string]any{
		"chat_id": chatID, "question": question, "options": opts, "is_anonymous": true,
	}, &msg)
	return msg.MessageID, err
}

// StopPoll so'rovnomani yopadi va har variant ovozlari sonini qaytaradi
func (c *TgClient) StopPoll(chatID, messageID int64) ([]int, error) {
	var poll struct {
		Options []struct {
			VoterCount int `json:"voter_count"`
		} `json:"options"`
	}
	if err := c.callJSON("stopPoll", map[string]any{"chat_id": chatID, "message_id": messageID}, &poll); err != nil {
		return nil, err
	}
	out := make([]int, len(poll.Options))
	for i, o := range poll.Options {
		out[i] = o.VoterCount
	}
	return out, nil
}

func (c *TgClient) callJSON(method string, payload any, out any) error {
	if c == nil || c.token == "" {
		return errors.New("BOT_TOKEN yo'q")
	}
	body, _ := json.Marshal(payload)
	body = c.ruPayload(body)
	resp, err := c.http.Post(fmt.Sprintf("%s/bot%s/%s", c.base, c.token, method), "application/json", bytes.NewReader(body))
	if err != nil {
		return c.hideToken(err)
	}
	return decodeResp(method, resp, out)
}

// ===================== 5-etap: markaz o'quvchilarini boshqarish =====================

// CreateChatInviteLink: bir martalik taklif havolasi (member_limit=1, expire — unix soniya).
// Bot guruhda "foydalanuvchilarni taklif qilish" huquqli admin bo'lishi kerak.
func (c *TgClient) CreateChatInviteLink(chatID int64, name string, expire int64) (string, error) {
	var out struct {
		InviteLink string `json:"invite_link"`
	}
	err := c.call("createChatInviteLink", url.Values{
		"chat_id":      {strconv.FormatInt(chatID, 10)},
		"name":         {name},
		"expire_date":  {strconv.FormatInt(expire, 10)},
		"member_limit": {"1"},
	}, &out)
	return out.InviteLink, err
}

// CreateNamedInviteLink: ko'p martalik nomli havola (do'stni taklif — kim kelganini chat_member.invite_link.name aytadi)
func (c *TgClient) CreateNamedInviteLink(chatID int64, name string, expire int64) (string, error) {
	var out struct {
		InviteLink string `json:"invite_link"`
	}
	err := c.call("createChatInviteLink", url.Values{
		"chat_id":     {strconv.FormatInt(chatID, 10)},
		"name":        {name},
		"expire_date": {strconv.FormatInt(expire, 10)},
	}, &out)
	return out.InviteLink, err
}

// BanChatMember + UnbanChatMember(only_if_banned) = guruhdan chiqarish, qayta kirish yopilmaydi.
// Bot "a'zolarni cheklash" huquqli admin bo'lishi kerak.
func (c *TgClient) BanChatMember(chatID, userID int64) error {
	return c.call("banChatMember", url.Values{
		"chat_id": {strconv.FormatInt(chatID, 10)},
		"user_id": {strconv.FormatInt(userID, 10)},
	}, nil)
}

func (c *TgClient) UnbanChatMember(chatID, userID int64) error {
	return c.call("unbanChatMember", url.Values{
		"chat_id":        {strconv.FormatInt(chatID, 10)},
		"user_id":        {strconv.FormatInt(userID, 10)},
		"only_if_banned": {"true"},
	}, nil)
}

func (c *TgClient) SendDocument(chatID int64, filename string, data []byte, caption string) error {
	return c.sendFile("sendDocument", "document", chatID, filename, data, caption)
}

func (c *TgClient) SendPhoto(chatID int64, filename string, data []byte, caption string) error {
	return c.sendFile("sendPhoto", "photo", chatID, filename, data, caption)
}

// sendFile chatga fayl yuboradi (multipart)
func (c *TgClient) sendFile(method, field string, chatID int64, filename string, data []byte, caption string) error {
	if c == nil || c.token == "" {
		return errors.New("BOT_TOKEN yo'q")
	}
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	_ = mw.WriteField("chat_id", strconv.FormatInt(chatID, 10))
	caption = c.tr(chatID, caption)
	if caption != "" {
		_ = mw.WriteField("caption", caption)
	}
	fw, err := mw.CreateFormFile(field, filename)
	if err != nil {
		return err
	}
	_, _ = fw.Write(data)
	_ = mw.Close()
	hc := &http.Client{Timeout: 30 * time.Second}
	resp, err := hc.Post(fmt.Sprintf("%s/bot%s/%s", c.base, c.token, method), mw.FormDataContentType(), &body)
	if err != nil {
		return c.hideToken(err)
	}
	return decodeResp(method, resp, nil)
}
