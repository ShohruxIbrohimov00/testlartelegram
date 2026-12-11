package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func postUpdate(t *testing.T, srv *Server, u any) {
	t.Helper()
	b, _ := json.Marshal(u)
	rec := httptest.NewRecorder()
	srv.handleTelegramWebhook(rec, httptest.NewRequest("POST", "/api/telegram/webhook", bytes.NewReader(b)))
	if rec.Code != 200 {
		t.Fatalf("webhook: %d", rec.Code)
	}
}

func TestMaterialsFromChannel(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	ch := srv.upsertGroup(-1001234567890, "Kurs kanali")
	srv.setGroupKind(-1001234567890, "channel")

	postUpdate(t, srv, map[string]any{"channel_post": map[string]any{
		"message_id": 42, "chat": map[string]any{"id": -1001234567890, "type": "channel", "title": "Kurs kanali"},
		"caption": "1-dars: Kasrlar\nbatafsil", "video": map[string]any{"file_id": "x", "duration": 600, "file_size": 1000},
	}})
	postUpdate(t, srv, map[string]any{"channel_post": map[string]any{ // matnli post — material emas
		"message_id": 43, "chat": map[string]any{"id": -1001234567890, "type": "channel"}, "text": "salom",
	}})
	var mt *Material
	for i := 0; i < 50 && mt == nil; i++ {
		time.Sleep(10 * time.Millisecond)
		srv.store.mu.RLock()
		mt = srv.store.Data.Materials[materialKey(ch.ID, 42)]
		n := len(srv.store.Data.Materials)
		srv.store.mu.RUnlock()
		if n > 1 {
			t.Fatal("matnli post material bo'lmasligi kerak")
		}
	}
	if mt == nil || mt.Kind != "video" || mt.Title != "1-dars: Kasrlar" || mt.Duration != 600 {
		t.Fatalf("material: %+v", mt)
	}
	if postLink(-1001234567890, 42, "") != "https://t.me/c/1234567890/42" {
		t.Fatal(postLink(-1001234567890, 42, ""))
	}

	// Kursga ulangan kanal posti dars materiali bo'ladi; begona chat posti — yo'q
	_, cr := do(t, h, teacher, "POST", "/api/groups/g1/courses", map[string]any{"title": "Video kurs"})
	cid := cr["course"].(map[string]any)["id"].(string)
	lesson := map[string]any{"kind": "lesson", "title": "1-dars", "media": map[string]any{"groupId": ch.ID, "msgId": 42}}
	if c, _ := do(t, h, teacher, "PUT", "/api/courses/"+cid, map[string]any{"steps": []any{lesson}}); c != 400 {
		t.Fatalf("ulanmagan kanal posti qabul qilindi: %d", c)
	}
	if c, b := do(t, h, teacher, "PUT", "/api/courses/"+cid, map[string]any{"linked": []string{ch.ID}, "steps": []any{
		lesson,
		map[string]any{"kind": "lesson", "title": "2-dars", "link": "https://t.me/c/1234567890/77"},
	}}); c != 200 {
		t.Fatalf("saqlash: %d %v", c, b)
	}
	srv.store.mu.RLock()
	steps := srv.store.Data.Courses[cid].Steps
	srv.store.mu.RUnlock()
	if steps[0].Media.Kind != "video" || steps[0].Media.Title != "1-dars: Kasrlar" || steps[1].Media == nil || steps[1].Media.MsgID != 77 || steps[1].Link != "" {
		t.Fatalf("media: %+v %+v", steps[0].Media, steps[1])
	}
	do(t, h, teacher, "POST", "/api/courses/"+cid+"/publish", map[string]bool{"on": true})
	g1 := firstMemberOnlyOf(srv, "g1")
	_, v := do(t, h, student(g1), "GET", "/api/courses/"+cid, nil)
	if u := v["steps"].([]any)[0].(map[string]any)["mediaUrl"]; u != "https://t.me/c/1234567890/42" {
		t.Fatalf("mediaUrl: %v", u)
	}
	if c, b := do(t, h, teacher, "GET", "/api/groups/"+ch.ID+"/materials", nil); c != http.StatusOK || len(b["materials"].([]any)) != 1 {
		t.Fatalf("materials: %d %v", c, b)
	}
}
