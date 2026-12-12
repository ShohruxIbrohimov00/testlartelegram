package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// Sinf makoni: yaratish, qo'shilish so'rovi -> o'qituvchiga tugma -> qabul, ikkinchi chatga avtomatik,
// avtomatik rejim, chiqarish (barcha yopiq chatlardan), qayta so'rov — yana o'qituvchiga.
func TestSpaceFlow(t *testing.T) {
	var mu sync.Mutex
	sent := []string{}
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		method := r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
		mu.Lock()
		sent = append(sent, method+" "+string(b))
		mu.Unlock()
		switch method {
		case "createChatInviteLink":
			fmt.Fprint(w, `{"ok":true,"result":{"invite_link":"https://t.me/+L`+fmt.Sprint(len(sent))+`"}}`)
		default:
			fmt.Fprint(w, `{"ok":true,"result":true}`)
		}
	}))
	defer ts.Close()

	srv, _ := newTestServer(t)
	srv.auth.WebhookSecret = "S"
	srv.tg = NewTgClient("T")
	srv.tg.base = ts.URL
	h := srv.routes()

	// Yopiq kanal (-100) va muhokama guruhi (-200)
	srv.store.mu.Lock()
	srv.store.Data.Groups = append(srv.store.Data.Groups,
		Group{ID: "ch", Name: "Kurs kanali", Kind: "channel", TgChatID: -100},
		Group{ID: "gr", Name: "Kurs muhokamasi", TgChatID: -200})
	srv.store.mu.Unlock()

	do := func(method, path, body string) (int, map[string]any) {
		req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
		req.Header.Set("X-Role", "teacher")
		req.Header.Set("X-Telegram-Bot-Api-Secret-Token", "S")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		out := map[string]any{}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}
	sentCount := func(sub string) int {
		mu.Lock()
		defer mu.Unlock()
		n := 0
		for _, s := range sent {
			if strings.Contains(s, sub) {
				n++
			}
		}
		return n
	}
	waitSent := func(sub string, n int) {
		for i := 0; i < 300; i++ {
			if sentCount(sub) >= n {
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
		mu.Lock()
		defer mu.Unlock()
		t.Fatalf("yuborilmadi (%d): %s\n%s", n, sub, strings.Join(sent, "\n"))
	}
	member := func(spaceID, sid string) SpaceMember {
		srv.store.mu.RLock()
		defer srv.store.mu.RUnlock()
		sp := srv.store.Data.Spaces[spaceID]
		if sp == nil || sp.Members[sid] == nil {
			return SpaceMember{}
		}
		return *sp.Members[sid]
	}
	waitStatus := func(spaceID, sid, want string) {
		for i := 0; i < 300; i++ {
			if member(spaceID, sid).Status == want {
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatalf("%s holati %q, kutilgan %q", sid, member(spaceID, sid).Status, want)
	}

	// Kanal guruh o'rnida tanlansa — rad
	if code, _ := do("POST", "/api/spaces", `{"channelId":"gr","chatId":"ch"}`); code != 400 {
		t.Fatalf("noto'g'ri turlar: %d", code)
	}
	code, out := do("POST", "/api/spaces", `{"title":"Fizika kursi","channelId":"ch","chatId":"gr"}`)
	if code != 200 {
		t.Fatalf("yaratish %d %v", code, out)
	}
	sp := out["space"].(map[string]any)
	id := sp["id"].(string)
	if sp["policy"] != SpacePolicyManual || len(sp["chats"].([]any)) != 2 {
		t.Fatalf("makon: %v", sp)
	}
	for _, c := range sp["chats"].([]any) {
		if !strings.HasPrefix(c.(map[string]any)["link"].(string), "https://t.me/+L") {
			t.Fatalf("havola yo'q: %v", c)
		}
	}
	if sentCount(`"creates_join_request"`) != 0 && sentCount("creates_join_request=true") != 2 {
		t.Fatalf("havolalar so'rovi: %v", sent)
	}
	// Chat boshqa makonga qo'shilmaydi
	if code, _ := do("POST", "/api/spaces", `{"chatId":"gr"}`); code != 409 {
		t.Fatalf("takror: %d", code)
	}

	// Egasi — Telegram ID'li o'qituvchi (bot xabari unga boradi)
	owner := srv.store.EnsureStudentByTg(500, "Ustoz")
	srv.store.mu.Lock()
	srv.store.Data.Spaces[id].OwnerID = owner.ID
	srv.store.mu.Unlock()

	// 1) Yangi o'quvchi kanalga so'rov yubordi -> kutmoqda, o'qituvchiga tugmalar
	do("POST", "/api/telegram/webhook", `{"chat_join_request":{"chat":{"id":-100,"type":"channel","title":"Kurs kanali"},"from":{"id":901,"first_name":"Ali","username":"ali01"},"user_chat_id":901,"bio":"10-sinf","date":1}}`)
	waitStatus(id, "tg901", SpacePending)
	waitSent(`"callback_data":"spok:`+id+`:tg901"`, 1)
	if m := member(id, "tg901"); m.Bio != "10-sinf" || m.Username != "ali01" || len(m.Req) != 1 || m.Req[0] != "ch" {
		t.Fatalf("kutayotgan a'zo: %+v", m)
	}

	// Begona odam tugmani bosdi -> rad
	do("POST", "/api/telegram/webhook", `{"callback_query":{"id":"c0","from":{"id":777,"first_name":"Begona"},"data":"spok:`+id+`:tg901","message":{"message_id":3,"chat":{"id":777,"type":"private"}}}}`)
	waitSent("Faqat kurs o'qituvchisi", 1)
	if member(id, "tg901").Status != SpacePending {
		t.Fatal("begona qabul qildi")
	}

	// O'qituvchi "Qabul qilish" -> approveChatJoinRequest, o'quvchiga xabar va guruh havolasi
	do("POST", "/api/telegram/webhook", `{"callback_query":{"id":"c1","from":{"id":500,"first_name":"Ustoz"},"data":"spok:`+id+`:tg901","message":{"message_id":4,"chat":{"id":500,"type":"private"}}}}`)
	waitStatus(id, "tg901", SpaceActive)
	waitSent("approveChatJoinRequest chat_id=-100&user_id=901", 1)
	waitSent("qabul qildingiz", 1)

	// 2) Endi guruhga so'rov -> o'zi qabul qilinadi
	do("POST", "/api/telegram/webhook", `{"chat_join_request":{"chat":{"id":-200,"type":"supergroup","title":"Kurs muhokamasi"},"from":{"id":901,"first_name":"Ali"},"user_chat_id":901,"date":2}}`)
	waitSent("approveChatJoinRequest chat_id=-200&user_id=901", 1)

	// chat_member: kanal va guruhga kirdi
	for _, c := range []string{"-100", "-200"} {
		do("POST", "/api/telegram/webhook", `{"chat_member":{"chat":{"id":`+c+`,"type":"supergroup"},"old_chat_member":{"status":"left","user":{"id":901}},"new_chat_member":{"status":"member","user":{"id":901,"first_name":"Ali"}}}}`)
	}
	if m := member(id, "tg901"); len(m.In) != 2 {
		t.Fatalf("a'zolik: %+v", m)
	}

	// 3) Chiqarish -> ikkala chatdan ban + unban
	code, out = do("POST", "/api/spaces/"+id+"/members/tg901", `{"action":"remove"}`)
	if code != 200 {
		t.Fatalf("chiqarish %d %v", code, out)
	}
	waitSent("banChatMember chat_id=-100&user_id=901", 1)
	waitSent("banChatMember chat_id=-200&user_id=901", 1)
	waitSent("unbanChatMember chat_id=-200", 1)
	if m := member(id, "tg901"); m.Status != SpaceRemoved || len(m.In) != 0 {
		t.Fatalf("chiqarilgan: %+v", m)
	}

	// 4) Avtomatik rejim: yangi odam darhol qabul; chiqarilgan odam esa baribir o'qituvchiga
	if code, _ := do("POST", "/api/spaces/"+id+"/settings", `{"policy":"auto"}`); code != 200 {
		t.Fatal("sozlama")
	}
	do("POST", "/api/telegram/webhook", `{"chat_join_request":{"chat":{"id":-100,"type":"channel"},"from":{"id":902,"first_name":"Vali"},"user_chat_id":902,"date":3}}`)
	waitStatus(id, "tg902", SpaceActive)
	waitSent("approveChatJoinRequest chat_id=-100&user_id=902", 1)

	do("POST", "/api/telegram/webhook", `{"chat_join_request":{"chat":{"id":-100,"type":"channel"},"from":{"id":901,"first_name":"Ali"},"user_chat_id":901,"date":4}}`)
	waitStatus(id, "tg901", SpacePending)

	// Rad etish (ilovadan)
	if code, out := do("POST", "/api/spaces/"+id+"/members/tg901", `{"action":"decline"}`); code != 200 {
		t.Fatalf("rad %d %v", code, out)
	}
	waitSent("declineChatJoinRequest chat_id=-100&user_id=901", 1)

	// Chatdan o'zi chiqdi -> barcha chatlardan chiqqach "left"
	do("POST", "/api/telegram/webhook", `{"chat_member":{"chat":{"id":-100,"type":"channel"},"old_chat_member":{"status":"member","user":{"id":902}},"new_chat_member":{"status":"left","user":{"id":902,"first_name":"Vali"}}}}`)
	waitStatus(id, "tg902", SpaceLeft)

	// Ro'yxat va hisob
	code, out = do("GET", "/api/spaces/"+id, "")
	if code != 200 {
		t.Fatalf("makon %d", code)
	}
	counts := out["space"].(map[string]any)["counts"].(map[string]any)
	if counts["declined"].(float64) != 1 || counts["left"].(float64) != 1 {
		t.Fatalf("hisob: %v", counts)
	}
	code, out = do("GET", "/api/spaces", "")
	if code != 200 || len(out["spaces"].([]any)) < 2 {
		t.Fatalf("ro'yxat %d %v", code, out)
	}
	for _, o := range out["options"].([]any) {
		gid := o.(map[string]any)["group"].(map[string]any)["id"]
		if gid == "ch" || gid == "gr" || gid == "g9" || gid == "g1" {
			t.Fatalf("makondagi chat bo'sh ro'yxatda: %v", gid)
		}
	}
}

// Makon bazaga yoziladi va qayta yuklanadi
func TestSpacePersist(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sp.db")
	s, err := NewStore(path, true, "")
	if err != nil {
		t.Fatal(err)
	}
	s.mu.Lock()
	s.Data.Spaces["sp1"].Members["sq1"].Status = SpaceActive
	s.touch("space", "sp1")
	s.mu.Unlock()
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	s.Close()
	s2, err := NewStore(path, false, "")
	if err != nil {
		t.Fatal(err)
	}
	defer s2.Close()
	sp := s2.Data.Spaces["sp1"]
	if sp == nil || sp.ChannelID != "g9" || sp.Members["sq1"].Status != SpaceActive || sp.Links["g1"] == "" {
		t.Fatalf("qayta yuklangan makon: %+v", sp)
	}
}
