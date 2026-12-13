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

func TestSpeakingVoiceAnswers(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	bank := []map[string]any{letterQ("r1", 0)}
	secs := []map[string]any{
		{"title": "Reading", "skill": "reading", "count": 1, "passage": "Text"},
		{"title": "Speaking", "skill": "speaking", "intro": "Part 2: Describe your hometown."},
	}
	_, b := do(t, h, teacher, "POST", "/api/tests", examBody("ielts", secs, bank))
	id := b["id"].(string)
	sid := firstMemberOnlyOf(srv, "g1")
	srv.store.mu.Lock()
	for i := range srv.store.Data.Students {
		if srv.store.Data.Students[i].ID == sid && srv.store.Data.Students[i].TgID == 0 {
			srv.store.Data.Students[i].TgID = 424242
		}
	}
	st, _ := srv.store.studentLocked(sid)
	srv.store.mu.Unlock()
	from := &TgUser{ID: st.TgID, FirstName: st.Name}
	srv.onSpeakStart(st.TgID, from, id)
	voice := &tgMsg{MessageID: 501, Chat: tgChat{ID: st.TgID, Type: "private"}, From: from, Voice: &tgFile{Duration: 95}}
	if !srv.onSpeakClip(voice) {
		t.Fatal("ovoz qabul qilinmadi")
	}
	stranger := &tgMsg{MessageID: 9, Chat: tgChat{ID: 777, Type: "private"}, From: &TgUser{ID: 777}, Voice: &tgFile{Duration: 5}}
	if srv.onSpeakClip(stranger) {
		t.Fatal("kutilmagan ovoz qabul qilindi")
	}
	_, e := do(t, h, teacher, "GET", "/api/tests/"+id+"/essays/"+sid, nil)
	sp := e["speaking"].(map[string]any)
	if sp["count"].(float64) != 1 || sp["seconds"].(float64) != 95 {
		t.Fatalf("speaking: %v", sp)
	}
}

func TestMaterialPhotoAlbum(t *testing.T) {
	srv, _ := newTestServer(t)
	ch := srv.upsertGroup(-1001234567891, "Rasmli kanal")
	srv.setGroupKind(-1001234567891, "channel")
	post := func(key string, id int64, caption string) {
		postUpdate(t, srv, map[string]any{key: map[string]any{
			"message_id": id, "chat": map[string]any{"id": -1001234567891, "type": "channel"}, "media_group_id": "a1",
			"caption": caption, "photo": []any{map[string]any{"file_id": "x", "file_size": 10}},
		}})
	}
	get := func(ok func(Material) bool) Material {
		t.Helper()
		var last []Material
		for i := 0; i < 100; i++ {
			time.Sleep(10 * time.Millisecond)
			last = nil
			srv.store.mu.RLock()
			for _, m := range srv.store.Data.Materials {
				if m.GroupID == ch.ID {
					last = append(last, *m)
				}
			}
			srv.store.mu.RUnlock()
			if len(last) == 1 && ok(last[0]) {
				return last[0]
			}
		}
		t.Fatalf("albom: %+v", last)
		return Material{}
	}
	post("channel_post", 11, "")
	post("channel_post", 10, "Doska rasmlari\n5-mavzu formulalari")
	post("channel_post", 12, "")
	m := get(func(m Material) bool { return m.photoCount() == 3 && m.Text != "" })
	if m.Title != "Doska rasmlari" || m.Text != "Doska rasmlari\n5-mavzu formulalari" || m.Msgs[0] != 10 {
		t.Fatalf("%+v", m)
	}
	// Telegram xabarni qayta yuborsa — takrorlanmaydi; matn tahrirlansa — yangilanadi
	post("channel_post", 12, "")
	post("edited_channel_post", 10, "Yangi nom")
	if m = get(func(m Material) bool { return m.Title == "Yangi nom" }); m.photoCount() != 3 {
		t.Fatalf("%+v", m)
	}
}

func TestCourseOneGroupOneChannelAndRating(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	_, cr := do(t, h, teacher, "POST", "/api/groups/g1/courses", map[string]any{"title": "Kurs"})
	cid := cr["course"].(map[string]any)["id"].(string)
	if c, _ := do(t, h, teacher, "PUT", "/api/courses/"+cid, map[string]any{"linked": []string{"g2", "g4"}}); c != 400 {
		t.Fatalf("ikkitadan ortiq chat ulandi: %d", c)
	}
	if c, b := do(t, h, teacher, "GET", "/api/rating?period=all&courseId="+cid, nil); c != 200 || b["rows"] == nil {
		t.Fatalf("kurs reytingi: %d", c)
	}
	if c, _ := do(t, h, student(firstMemberOnlyOf(srv, "g1")), "GET", "/api/rating?courseId="+cid, nil); c != 403 {
		t.Fatalf("o'quvchi e'lon qilinmagan kurs reytingini ko'rdi: %d", c)
	}
	srv.store.mu.Lock()
	srv.store.Data.Courses[cid].Published = true
	srv.store.mu.Unlock()
	for sid, want := range map[string]int{firstMemberOnlyOf(srv, "g1"): 200, firstMemberOnlyOf(srv, "g4"): 403} {
		if c, _ := do(t, h, student(sid), "GET", "/api/rating?courseId="+cid, nil); c != want {
			t.Fatalf("kurs reytingi %s: %d, kutilgan %d", sid, c, want)
		}
	}
}
