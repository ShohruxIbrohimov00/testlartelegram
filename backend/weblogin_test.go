package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// Brauzerdan kirish: so'rov -> botda tasdiq -> sessiya -> /api/me -> chiqish
func TestWebLoginFlow(t *testing.T) {
	var mu sync.Mutex
	sent := []string{}
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		mu.Lock()
		sent = append(sent, r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]+" "+string(b))
		mu.Unlock()
		fmt.Fprint(w, `{"ok":true,"result":true}`)
	}))
	defer ts.Close()

	srv, _ := newTestServer(t)
	srv.auth.DevAuth = false
	srv.auth.BotToken = "T"
	srv.auth.BotUsername = "@TestBot"
	srv.auth.WebhookSecret = "S"
	srv.tg = NewTgClient("T")
	srv.tg.base = ts.URL
	h := srv.routes()

	do := func(method, path, body string, hdr map[string]string) (int, map[string]any) {
		req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
		req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0) Chrome/140")
		for k, v := range hdr {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		out := map[string]any{}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}
	webhook := func(update string) {
		code, _ := do("POST", "/api/telegram/webhook", update, map[string]string{"X-Telegram-Bot-Api-Secret-Token": "S"})
		if code != 200 {
			t.Fatalf("webhook %d", code)
		}
	}
	waitSent := func(sub string) string {
		for i := 0; i < 200; i++ {
			mu.Lock()
			for _, s := range sent {
				if strings.Contains(s, sub) {
					mu.Unlock()
					return s
				}
			}
			mu.Unlock()
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatalf("yuborilmadi: %s\n%v", sub, sent)
		return ""
	}

	// sessiyasiz — 401
	if code, _ := do("GET", "/api/me", "", nil); code != 401 {
		t.Fatalf("sessiyasiz /api/me: %d", code)
	}

	code, st := do("POST", "/api/weblogin/start", "", nil)
	if code != 200 {
		t.Fatalf("start %d %v", code, st)
	}
	id, link, pin := st["id"].(string), st["link"].(string), st["code"].(string)
	if !strings.HasPrefix(link, "https://t.me/TestBot?start=wl_") || len(pin) != 6 {
		t.Fatalf("havola/kod: %s %s", link, pin)
	}
	tok := strings.TrimPrefix(link, "https://t.me/TestBot?start=wl_")

	if _, p := do("POST", "/api/weblogin/poll", `{"id":"`+id+`"}`, nil); p["status"] != "pending" {
		t.Fatalf("poll: %v", p)
	}

	// Kodni qo'lda yozdi -> tasdiq tugmasi
	webhook(`{"message":{"message_id":1,"chat":{"id":777,"type":"private"},"from":{"id":777,"first_name":"Ali"},"text":"` + pin + `"}}`)
	msg := waitSent("Ha, kiraman")
	if !strings.Contains(msg, "wl:"+tok) || !strings.Contains(msg, "Chrome · Windows") {
		t.Fatalf("tasdiq xabari: %s", msg)
	}

	// Begona foydalanuvchi "Ha" bosdi -> o'sha foydalanuvchi sifatida kiradi (tasdiqlovchi = akkaunt egasi)
	webhook(`{"callback_query":{"id":"cb1","from":{"id":777,"first_name":"Ali","last_name":"Valiyev"},"data":"wl:` + tok + `","message":{"message_id":5,"chat":{"id":777,"type":"private"}}}}`)
	waitSent("editMessageText")

	var token string
	for i := 0; i < 100 && token == ""; i++ {
		_, p := do("POST", "/api/weblogin/poll", `{"id":"`+id+`"}`, nil)
		if p["status"] == "ok" {
			token = p["token"].(string)
		}
		time.Sleep(10 * time.Millisecond)
	}
	if token == "" {
		t.Fatal("token berilmadi")
	}
	// Token bir marta beriladi
	if _, p := do("POST", "/api/weblogin/poll", `{"id":"`+id+`"}`, nil); p["status"] != "expired" {
		t.Fatalf("qayta poll: %v", p)
	}
	// Bazada token emas, xesh saqlanadi
	srv.store.mu.RLock()
	_, rawStored := srv.store.Data.WebSessions[token]
	_, hashStored := srv.store.Data.WebSessions[tokenHash(token)]
	srv.store.mu.RUnlock()
	if rawStored || !hashStored {
		t.Fatalf("saqlash: raw=%v hash=%v", rawStored, hashStored)
	}

	code, me := do("GET", "/api/me", "", map[string]string{"X-Session": token})
	if code != 200 || me["studentId"] != "tg777" {
		t.Fatalf("/api/me: %d %v", code, me)
	}
	if code, _ := do("GET", "/api/me", "", map[string]string{"X-Session": "notreal"}); code != 401 {
		t.Fatalf("noto'g'ri token: %d", code)
	}

	// Ishlatilgan havola qayta ishlamaydi
	webhook(`{"callback_query":{"id":"cb2","from":{"id":999,"first_name":"X"},"data":"wl:` + tok + `","message":{"message_id":6,"chat":{"id":999,"type":"private"}}}}`)
	waitSent("eskirgan")

	do("POST", "/api/weblogin/logout", "", map[string]string{"X-Session": token})
	if code, _ := do("GET", "/api/me", "", map[string]string{"X-Session": token}); code != 401 {
		t.Fatalf("chiqqandan keyin: %d", code)
	}

	// Rad etish
	_, st2 := do("POST", "/api/weblogin/start", "", nil)
	tok2 := strings.TrimPrefix(st2["link"].(string), "https://t.me/TestBot?start=wl_")
	webhook(`{"message":{"message_id":2,"chat":{"id":777,"type":"private"},"from":{"id":777,"first_name":"Ali"},"text":"/start wl_` + tok2 + `"}}`)
	webhook(`{"callback_query":{"id":"cb3","from":{"id":777,"first_name":"Ali"},"data":"wlno:` + tok2 + `","message":{"message_id":7,"chat":{"id":777,"type":"private"}}}}`)
	var status any
	for i := 0; i < 100 && status != "declined"; i++ {
		_, p := do("POST", "/api/weblogin/poll", `{"id":"`+st2["id"].(string)+`"}`, nil)
		status = p["status"]
		time.Sleep(10 * time.Millisecond)
	}
	if status != "declined" {
		t.Fatalf("rad: %v", status)
	}
}

func TestWebSessionExpiry(t *testing.T) {
	srv, _ := newTestServer(t)
	old := time.Now().Add(-webSessionTTL - time.Hour).UnixMilli()
	srv.store.mu.Lock()
	srv.store.Data.WebSessions[tokenHash("abc")] = &WebSession{TgID: 5, Name: "A", Created: old, LastSeen: old}
	srv.store.mu.Unlock()
	if _, err := srv.webSessionIdentity("abc"); err == nil {
		t.Fatal("eskirgan sessiya qabul qilindi")
	}
	srv.store.mu.RLock()
	n := len(srv.store.Data.WebSessions)
	srv.store.mu.RUnlock()
	if n != 0 {
		t.Fatal("eskirgan sessiya o'chirilmadi")
	}
}

func TestAgentLabel(t *testing.T) {
	cases := map[string]string{
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36":        "Chrome · Windows",
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15": "Safari · macOS",
		"Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537.36 Edg/140":                                 "Edge · Windows",
		"": "Brauzer",
	}
	for ua, want := range cases {
		if got := agentLabel(ua); got != want {
			t.Errorf("%q: %q, kutilgan %q", ua, got, want)
		}
	}
}
