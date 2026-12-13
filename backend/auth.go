package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"
)

// initData qancha vaqt amal qiladi (Telegram uni sessiya davomida yangilamaydi)
const initDataMaxAge = 24 * time.Hour

// Identity — so'rov yuborgan foydalanuvchi (faqat server aniqlaydi).
// Global rol yo'q: kim o'qituvchi (guruh admini) va kim o'quvchi (a'zo) — har bir guruh uchun alohida.
type Identity struct {
	StudentID  string `json:"studentId"` // foydalanuvchi yozuvi ID'si
	TgID       int64  `json:"tgId,omitempty"`
	Name       string `json:"name"`
	DevTeacher bool   `json:"-"` // faqat DEV_AUTH: hamma guruhda admin
}

type ctxKey struct{}

func identityFrom(r *http.Request) Identity {
	id, _ := r.Context().Value(ctxKey{}).(Identity)
	return id
}

type AuthConfig struct {
	BotToken      string
	DevAuth       bool // faqat lokal ishlab chiqish uchun: X-Role / X-Student-Id sarlavhalariga ishonadi
	WebhookSecret string
	// Mini App havolasi, masalan https://t.me/MyBot/app — guruhdagi tugma shu orqali ochadi
	MiniAppLink string
	// Bot @username (getMe'dan) — "botni guruhga qo'shing" yo'riqnomasi uchun
	BotUsername string
}

func LoadAuthConfig() AuthConfig {
	cfg := AuthConfig{
		BotToken:      os.Getenv("BOT_TOKEN"),
		DevAuth:       os.Getenv("DEV_AUTH") == "1",
		WebhookSecret: os.Getenv("WEBHOOK_SECRET"),
		MiniAppLink:   strings.TrimRight(os.Getenv("MINIAPP_LINK"), "/"),
	}
	if cfg.BotToken == "" && !cfg.DevAuth {
		log.Fatal("BOT_TOKEN berilmagan. Lokal ishlab chiqish uchun DEV_AUTH=1 bilan ishga tushiring.")
	}
	if cfg.DevAuth {
		log.Println("⚠️  DEV_AUTH=1: autentifikatsiya O'CHIRILGAN, X-Role/X-Student-Id sarlavhalariga ishoniladi. Productionda ishlatmang!")
	}
	if cfg.BotToken != "" && cfg.MiniAppLink == "" {
		log.Println("⚠️  MINIAPP_LINK berilmagan: guruhdagi xabarlarda \"Testga kirish\" tugmasi bo'lmaydi.")
	}
	return cfg
}

type TgUser struct {
	ID        int64  `json:"id"`
	FirstName string `json:"first_name"`
	LastName  string `json:"last_name"`
	Username  string `json:"username"`
	IsBot     bool   `json:"is_bot,omitempty"`
	Lang      string `json:"language_code,omitempty"`
}

func (u TgUser) FullName() string {
	return strings.TrimSpace(u.FirstName + " " + u.LastName)
}

// ValidateInitData Telegram WebApp initData imzosini tekshiradi:
// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
func ValidateInitData(initData, botToken string, now time.Time) (*TgUser, error) {
	vals, err := url.ParseQuery(initData)
	if err != nil {
		return nil, errors.New("initData o'qib bo'lmadi")
	}
	hash := vals.Get("hash")
	if hash == "" {
		return nil, errors.New("initData'da hash yo'q")
	}
	vals.Del("hash")

	keys := make([]string, 0, len(vals))
	for k := range vals {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	lines := make([]string, 0, len(keys))
	for _, k := range keys {
		lines = append(lines, k+"="+vals.Get(k))
	}
	dataCheck := strings.Join(lines, "\n")

	secret := hmacSHA256([]byte("WebAppData"), []byte(botToken))
	expected := hex.EncodeToString(hmacSHA256(secret, []byte(dataCheck)))
	if subtle.ConstantTimeCompare([]byte(expected), []byte(hash)) != 1 {
		return nil, errors.New("initData imzosi noto'g'ri")
	}

	authDate, err := strconv.ParseInt(vals.Get("auth_date"), 10, 64)
	if err != nil {
		return nil, errors.New("auth_date noto'g'ri")
	}
	if now.Sub(time.Unix(authDate, 0)) > initDataMaxAge {
		return nil, errors.New("initData eskirgan, ilovani qayta oching")
	}

	var user TgUser
	if err := json.Unmarshal([]byte(vals.Get("user")), &user); err != nil || user.ID == 0 {
		return nil, errors.New("initData'da user yo'q")
	}
	return &user, nil
}

func hmacSHA256(key, msg []byte) []byte {
	m := hmac.New(sha256.New, key)
	m.Write(msg)
	return m.Sum(nil)
}

// resolveIdentity so'rovdan foydalanuvchini aniqlaydi
func (s *Server) resolveIdentity(r *http.Request) (Identity, error) {
	if initData := r.Header.Get("X-Telegram-Init-Data"); initData != "" && s.auth.BotToken != "" {
		user, err := ValidateInitData(initData, s.auth.BotToken, time.Now())
		if err != nil {
			return Identity{}, err
		}
		st := s.store.EnsureStudentByTg(user.ID, user.FullName())
		return Identity{StudentID: st.ID, TgID: user.ID, Name: st.Name}, nil
	}
	// Brauzerdan bot orqali kirgan (weblogin.go)
	if tok := r.Header.Get("X-Session"); tok != "" {
		return s.webSessionIdentity(tok)
	}

	if s.auth.DevAuth {
		if Role(r.Header.Get("X-Role")) == RoleTeacher {
			return Identity{StudentID: "dev-teacher", Name: "Dev O'qituvchi", DevTeacher: true}, nil
		}
		sid := r.Header.Get("X-Student-Id")
		if sid == "" {
			sid = "s5"
		}
		name := ""
		s.store.mu.RLock()
		if st, ok := s.store.studentByID(sid); ok {
			name = st.Name
		}
		s.store.mu.RUnlock()
		return Identity{StudentID: sid, Name: name}, nil
	}

	return Identity{}, errors.New("autentifikatsiya talab qilinadi")
}

// requireAuth: tizimga kirgan foydalanuvchi. Guruh bo'yicha ruxsatni handler o'zi tekshiradi (access.go).
func (s *Server) requireAuth(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := s.resolveIdentity(r)
		if err != nil {
			writeErr(w, http.StatusUnauthorized, err.Error())
			return
		}
		s.rememberLang(id.TgID, cleanLang(r.Header.Get("X-Lang")))
		h(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, id)))
	}
}

// devOnly: faqat DEV_AUTH=1 rejimida mavjud endpointlar
func (s *Server) devOnly(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.auth.DevAuth {
			http.NotFound(w, r)
			return
		}
		h(w, r)
	}
}

// Telegram webhook'ini X-Telegram-Bot-Api-Secret-Token orqali tekshiradi
func (s *Server) webhookAuth(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if s.auth.WebhookSecret == "" {
			if !s.auth.DevAuth {
				writeErr(w, http.StatusForbidden, "WEBHOOK_SECRET sozlanmagan")
				return
			}
		} else if subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Telegram-Bot-Api-Secret-Token")), []byte(s.auth.WebhookSecret)) != 1 {
			writeErr(w, http.StatusForbidden, "secret noto'g'ri")
			return
		}
		h(w, r)
	}
}

// EnsureStudentByTg Telegram ID bo'yicha o'quvchini topadi yoki yangisini yaratadi
func (st *Store) EnsureStudentByTg(tgID int64, name string) Student {
	// Tez yo'l (deyarli har so'rov): faqat o'qish lock'i, indeks bo'yicha
	st.mu.RLock()
	if i := st.studentPos("", tgID); i >= 0 {
		s := st.Data.Students[i]
		st.mu.RUnlock()
		return s
	}
	st.mu.RUnlock()

	st.mu.Lock()
	defer st.mu.Unlock()
	if i := st.studentPos("", tgID); i >= 0 {
		return st.Data.Students[i]
	}
	if name == "" {
		name = fmt.Sprintf("O'quvchi %d", tgID)
	}
	s := Student{ID: fmt.Sprintf("tg%d", tgID), Name: name, TgID: tgID}
	st.Data.Students = append(st.Data.Students, s)
	st.touch("student", s.ID)
	return s
}
