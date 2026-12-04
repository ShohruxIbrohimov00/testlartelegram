package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// memberOf: o'quvchi a'zo bo'lgan markaz guruhlaridan birini topadi
func centerMember(srv *Server, gid string) string {
	srv.store.mu.RLock()
	defer srv.store.mu.RUnlock()
	for sid, m := range srv.store.Data.Memberships {
		if m[gid] == MemberMember && strings.HasPrefix(sid, "s") {
			return sid
		}
	}
	return ""
}

func TestCenterInviteDemo(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	sid := centerMember(srv, "g1")

	if c, _ := do(t, h, student("t1"), "POST", "/api/centers/c1/invite", map[string]any{"groupIds": []string{"g1"}}); c != http.StatusForbidden {
		t.Fatalf("o'qituvchi taklif yaratdi: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/invite", map[string]any{"groupIds": []string{"g6"}}); c != http.StatusBadRequest {
		t.Fatalf("markazdan tashqari guruhga taklif: %d", c)
	}
	// Yangi o'quvchi: ikkala guruhga havola
	c, b := do(t, h, teacher, "POST", "/api/centers/c1/invite", map[string]any{"groupIds": []string{"g1", "g4"}, "name": "Aziz"})
	links := b["links"].([]any)
	if c != http.StatusOK || len(links) != 2 || links[0].(map[string]any)["url"] == nil {
		t.Fatalf("taklif: %d %v", c, b)
	}
	if !strings.Contains(b["text"].(string), "Aziz") || !strings.Contains(b["text"].(string), "Bilim markazi") {
		t.Fatalf("matn: %v", b["text"])
	}
	// Tanilgan o'quvchi: allaqachon a'zo bo'lgan guruhga havola yaratilmaydi
	_, b = do(t, h, teacher, "POST", "/api/centers/c1/invite", map[string]any{"groupIds": []string{"g1", "g4"}, "studentId": sid})
	l0 := b["links"].([]any)[0].(map[string]any)
	if l0["url"] != nil || l0["error"] == nil {
		t.Fatalf("a'zo uchun havola yaratildi: %v", l0)
	}
}

func TestCenterRemoveDemo(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	sid := centerMember(srv, "g1")

	if c, _ := do(t, h, student("t1"), "POST", "/api/centers/c1/students/"+sid+"/remove", nil); c != http.StatusForbidden {
		t.Fatalf("o'qituvchi chiqardi: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/students/dev-teacher/remove", nil); c != http.StatusNotFound && c != http.StatusBadRequest {
		t.Fatalf("egani chiqarish: %d", c)
	}
	c, b := do(t, h, teacher, "POST", "/api/centers/c1/students/"+sid+"/remove", nil) // bo'sh — markazdagi barcha guruhlari
	if c != http.StatusOK {
		t.Fatalf("chiqarish: %d %v", c, b)
	}
	for _, r := range b["results"].([]any) {
		if r.(map[string]any)["ok"] != true {
			t.Fatalf("natija: %v", r)
		}
	}
	srv.store.mu.RLock()
	left := 0
	for gid, st := range srv.store.Data.Memberships[sid] {
		if st == MemberMember && srv.store.Data.Centers["c1"].hasGroup(gid) {
			left++
		}
	}
	srv.store.mu.RUnlock()
	if left != 0 {
		t.Fatalf("markaz guruhlarida qoldi: %d", left)
	}
	// Markazdan tashqaridagi guruh chiqarilmaydi
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/students/"+sid+"/remove", map[string]any{"groupIds": []string{"g6"}}); c != http.StatusBadRequest {
		t.Fatalf("markazdan tashqari guruh: %d", c)
	}
}

// Haqiqiy Telegram yo'li: taklif havolasi, ban+unban, shaxsiy xabar
func TestCenterTelegramCalls(t *testing.T) {
	var mu sync.Mutex
	calls := []string{}
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		method := r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
		mu.Lock()
		calls = append(calls, method+":"+r.Form.Get("chat_id")+":"+r.Form.Get("user_id"))
		mu.Unlock()
		switch {
		case method == "createChatInviteLink" && r.Form.Get("chat_id") == "-404":
			fmt.Fprint(w, `{"ok":false,"description":"Bad Request: not enough rights"}`)
		case method == "createChatInviteLink":
			if r.Form.Get("member_limit") != "1" {
				t.Errorf("member_limit: %q", r.Form.Get("member_limit"))
			}
			fmt.Fprint(w, `{"ok":true,"result":{"invite_link":"https://t.me/+abc"}}`)
		case method == "unbanChatMember" && r.Form.Get("only_if_banned") != "true":
			t.Error("unban only_if_banned yo'q")
			fmt.Fprint(w, `{"ok":true,"result":true}`)
		default:
			fmt.Fprint(w, `{"ok":true,"result":true}`)
		}
	}))
	defer ts.Close()

	srv, _ := newTestServer(t)
	srv.tg = NewTgClient("T")
	srv.tg.base = ts.URL
	h := srv.routes()
	sid := centerMember(srv, "g1")
	srv.store.mu.Lock()
	for i := range srv.store.Data.Groups {
		switch srv.store.Data.Groups[i].ID {
		case "g1":
			srv.store.Data.Groups[i].TgChatID = -101
		case "g4":
			srv.store.Data.Groups[i].TgChatID = -404
		}
	}
	for i := range srv.store.Data.Students {
		if srv.store.Data.Students[i].ID == sid {
			srv.store.Data.Students[i].TgID = 777
		}
	}
	srv.store.mu.Unlock()

	_, b := do(t, h, teacher, "POST", "/api/centers/c1/invite", map[string]any{"groupIds": []string{"g4"}, "studentId": sid})
	l := b["links"].([]any)[0].(map[string]any)
	if l["error"] == nil {
		t.Fatalf("huquqsiz guruhda xato ko'rsatilmadi: %v", l)
	}

	srv.store.mu.Lock()
	delete(srv.store.Data.Memberships[sid], "g4")
	srv.store.mu.Unlock()
	c, b := do(t, h, teacher, "POST", "/api/centers/c1/students/"+sid+"/remove", map[string]any{"groupIds": []string{"g1"}})
	if c != http.StatusOK || b["results"].([]any)[0].(map[string]any)["ok"] != true {
		t.Fatalf("chiqarish: %d %v", c, b)
	}
	mu.Lock()
	got := strings.Join(calls, " ")
	mu.Unlock()
	for _, want := range []string{"banChatMember:-101:777", "unbanChatMember:-101:777"} {
		if !strings.Contains(got, want) {
			t.Fatalf("%s chaqirilmadi: %s", want, got)
		}
	}
}
