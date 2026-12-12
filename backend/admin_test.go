package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"testing"
	"time"
)

func TestAdminPanel(t *testing.T) {
	srv, _ := newTestServer(t)
	srv.auth.DevAuth = false
	srv.auth.BotToken = ""
	h := srv.routes()
	t.Setenv("ADMIN_TG_IDS", "2119898471")

	// Ikki web sessiya: admin va oddiy foydalanuvchi
	now := time.Now().UnixMilli()
	srv.store.mu.Lock()
	srv.store.Data.WebSessions[tokenHash("adm")] = &WebSession{TgID: 2119898471, Name: "Admin", Created: now, LastSeen: now}
	srv.store.Data.WebSessions[tokenHash("usr")] = &WebSession{TgID: 555, Name: "Oddiy", Created: now, LastSeen: now}
	srv.store.mu.Unlock()

	call := func(tok, method, path, body string) (int, map[string]any) {
		req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
		req.Header.Set("X-Session", tok)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		out := map[string]any{}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}

	for _, p := range []string{"/api/admin/overview", "/api/admin/users"} {
		if c, _ := call("usr", "GET", p, ""); c != 403 {
			t.Fatalf("oddiy foydalanuvchi %s: %d", p, c)
		}
	}
	if c, _ := call("usr", "POST", "/api/admin/gift", `{"ownerId":"s1","plan":"pro","days":30}`); c != 403 {
		t.Fatalf("oddiy foydalanuvchi gift: %d", c)
	}

	c, ov := call("adm", "GET", "/api/admin/overview", "")
	if c != 200 || len(ov["daily"].([]any)) != 14 {
		t.Fatalf("overview: %d %v", c, ov)
	}
	if ov["users"].(map[string]any)["total"].(float64) < 1 {
		t.Fatalf("users: %v", ov["users"])
	}

	c, us := call("adm", "GET", "/api/admin/users?role=all", "")
	if c != 200 || us["total"].(float64) < 1 {
		t.Fatalf("users: %d %v", c, us)
	}
	first := us["users"].([]any)[0].(map[string]any)["id"].(string)

	// Noto'g'ri so'rovlar
	if c, _ := call("adm", "POST", "/api/admin/gift", `{"ownerId":"`+first+`","plan":"trial","days":30}`); c != 400 {
		t.Fatalf("trial gift: %d", c)
	}
	if c, _ := call("adm", "POST", "/api/admin/gift", `{"ownerId":"`+first+`","plan":"pro","days":0}`); c != 400 {
		t.Fatalf("0 kun: %d", c)
	}
	if c, _ := call("adm", "POST", "/api/admin/gift", `{"ownerId":"yoq","plan":"pro","days":5}`); c != 404 {
		t.Fatalf("yo'q foydalanuvchi: %d", c)
	}

	// Sovg'a: 10 kun, keyin yana 5 kun — davomiga qo'shiladi
	c, g := call("adm", "POST", "/api/admin/gift", `{"ownerId":"`+first+`","plan":"teacher","days":10}`)
	if c != 200 {
		t.Fatalf("gift: %d %v", c, g)
	}
	u1 := int64(g["until"].(float64))
	_, g2 := call("adm", "POST", "/api/admin/gift", `{"ownerId":"`+first+`","plan":"teacher","days":5}`)
	u2 := int64(g2["until"].(float64))
	if u2-u1 != 5*adminDayMs {
		t.Fatalf("davomiga qo'shilmadi: %d", u2-u1)
	}
	srv.store.mu.RLock()
	sub := srv.store.Data.Subscriptions[subKey(first, false)]
	srv.store.mu.RUnlock()
	if sub == nil || sub.Plan != PlanTeacher || !sub.Active(time.Now().UnixMilli()) {
		t.Fatalf("obuna: %+v", sub)
	}
	// Sovg'a daromadga qo'shilmaydi
	_, ov2 := call("adm", "GET", "/api/admin/overview", "")
	if ov2["money"].(map[string]any)["revenueAll"] != ov["money"].(map[string]any)["revenueAll"] {
		t.Fatal("sovg'a daromadga qo'shildi")
	}
}
