package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// fakeTelegram: user_id bo'yicha getChatMember statusini qaytaradi
func fakeTelegram(t *testing.T, statuses map[string]string, calls *int32) *TgClient {
	t.Helper()
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(calls, 1)
		_ = r.ParseForm()
		st, ok := statuses[r.Form.Get("user_id")]
		if !ok {
			fmt.Fprint(w, `{"ok":false,"description":"Bad Request: user not found"}`)
			return
		}
		isMember := st != "restricted-left"
		if st == "restricted-left" {
			st = "restricted"
		}
		fmt.Fprintf(w, `{"ok":true,"result":{"status":%q,"is_member":%v,"user":{"id":1}}}`, st, isMember)
	}))
	t.Cleanup(ts.Close)
	c := NewTgClient("TEST")
	c.base = ts.URL
	return c
}

func TestTgMembershipMapsTelegramStatuses(t *testing.T) {
	var calls int32
	tg := fakeTelegram(t, map[string]string{
		"1": "creator", "2": "administrator", "3": "member",
		"4": "restricted", "5": "restricted-left", "6": "left", "7": "kicked",
	}, &calls)
	store := mustStore(t, false)
	m := NewTgMembership(tg, store)
	g := Group{ID: "g-100", TgChatID: -100}

	want := map[int64]MemberStatus{
		1: MemberAdmin, 2: MemberAdmin, 3: MemberMember, 4: MemberMember,
		5: MemberNone, 6: MemberNone, 7: MemberNone, 99: MemberNone,
	}
	for uid, w := range want {
		id := Identity{StudentID: fmt.Sprintf("tg%d", uid), TgID: uid}
		if got := m.Status(g, id); got != w {
			t.Errorf("user %d: kutilgan %s, chiqdi %s", uid, w, got)
		}
	}
	if store.Data.Memberships["tg3"]["g-100"] != MemberMember || store.Data.Memberships["tg1"]["g-100"] != MemberAdmin {
		t.Error("tekshirilgan rol saqlanmadi")
	}

	before := atomic.LoadInt32(&calls)
	m.Status(g, Identity{StudentID: "tg3", TgID: 3})
	if atomic.LoadInt32(&calls) != before {
		t.Error("kesh ishlamadi: Telegram qayta so'raldi")
	}
	m.Forget(-100)
	m.Status(g, Identity{StudentID: "tg3", TgID: 3})
	if atomic.LoadInt32(&calls) != before+1 {
		t.Error("Forget keshni tozalamadi")
	}

	if m.Status(Group{ID: "x", TgChatID: -100, Inactive: true}, Identity{TgID: 1}) != MemberNone {
		t.Error("bot chiqarilgan guruhda rol berildi")
	}
}

func TestWebhookTracksBotGroups(t *testing.T) {
	store := mustStore(t, false)
	srv := &Server{store: store, bot: NewBotNotifier(store, nil, ""), members: DevMembership{store: store},
		auth: AuthConfig{WebhookSecret: "s"}}
	h := srv.webhookAuth(srv.handleTelegramWebhook)
	send := func(body, secret string) int {
		req := httptest.NewRequest("POST", "/api/telegram/webhook", strings.NewReader(body))
		req.Header.Set("X-Telegram-Bot-Api-Secret-Token", secret)
		rec := httptest.NewRecorder()
		h(rec, req)
		return rec.Code
	}
	added := `{"my_chat_member":{"chat":{"id":-500,"type":"supergroup","title":"Ingliz tili A1"},"from":{"id":7},"new_chat_member":{"status":"administrator"}}}`
	if send(added, "notogri") != http.StatusForbidden {
		t.Fatal("secret'siz webhook qabul qilindi")
	}
	send(added, "s")
	send(added, "s") // ikki marta kelsa ham bitta guruh
	if len(store.Data.Groups) != 1 || store.Data.Groups[0].Name != "Ingliz tili A1" || store.Data.Groups[0].Inactive {
		t.Fatalf("guruh noto'g'ri yaratildi: %+v", store.Data.Groups)
	}
	send(`{"message":{"chat":{"id":-500,"type":"supergroup"},"new_chat_title":"Ingliz tili A2"}}`, "s")
	send(`{"message":{"chat":{"id":-500,"type":"group"},"migrate_to_chat_id":-100500}}`, "s")
	if g := store.Data.Groups[0]; g.Name != "Ingliz tili A2" || g.TgChatID != -100500 {
		t.Fatalf("nom/migratsiya yangilanmadi: %+v", g)
	}
	send(`{"my_chat_member":{"chat":{"id":-100500,"type":"supergroup","title":"x"},"new_chat_member":{"status":"kicked"}}}`, "s")
	if !store.Data.Groups[0].Inactive {
		t.Fatal("bot chiqarilganda guruh faolsizlanmadi")
	}
}

// Tarmoq xatosi logiga bot tokeni tushmasin
func TestTgErrorHidesToken(t *testing.T) {
	c := NewTgClient("123456:SECRET-token")
	c.base = "http://127.0.0.1:1" // ulanib bo'lmaydi
	err := c.call("getMe", nil, nil)
	if err == nil || strings.Contains(err.Error(), "SECRET") {
		t.Fatalf("token yashirilmadi: %v", err)
	}
}

// Kesh muddati o'tgach eski rol darhol qaytariladi, Telegram fonda so'raladi
func TestMembershipServesStaleAndRefreshes(t *testing.T) {
	var calls int32
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&calls, 1)
		time.Sleep(300 * time.Millisecond) // sekin Telegram
		_, _ = w.Write([]byte(`{"ok":true,"result":{"status":"member","user":{"id":5}}}`))
	}))
	defer ts.Close()
	store := mustStore(t, false)
	tg := NewTgClient("T")
	tg.base = ts.URL
	m := NewTgMembership(tg, store)
	g := Group{ID: "g", TgChatID: -100}
	id := Identity{StudentID: "s", TgID: 5}
	key := "-100:5"
	m.status[key] = cachedStatus{MemberAdmin, time.Now().Add(-time.Minute)} // eskirgan
	start := time.Now()
	if st := m.Status(g, id); st != MemberAdmin {
		t.Fatalf("eski qiymat kutilgan, %v", st)
	}
	if d := time.Since(start); d > 100*time.Millisecond {
		t.Fatalf("eski qiymat kutib qaytdi: %v", d)
	}
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		m.mu.Lock()
		c := m.status[key]
		m.mu.Unlock()
		if c.s == MemberMember {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("fonda yangilanmadi (so'rovlar: %d)", atomic.LoadInt32(&calls))
}
