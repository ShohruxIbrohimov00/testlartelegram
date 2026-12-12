package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func testPageImage(t *testing.T, w, h int, asPNG bool) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.RGBA{255, 255, 255, 255})
		}
	}
	var buf bytes.Buffer
	var err error
	if asPNG {
		err = png.Encode(&buf, img)
	} else {
		err = jpeg.Encode(&buf, img, nil)
	}
	if err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// Kitob: yaratish -> sahifalarni yuklash -> ochish -> o'quvchi sahifani o'zgarishsiz oladi,
// izoh, vazifa, o'qish holati, begona o'quvchi va tez varaqlash cheklovi.
func TestBookFlow(t *testing.T) {
	t.Setenv("DB_PATH", filepath.Join(t.TempDir(), "x.db"))
	srv, _ := newTestServer(t)
	h := srv.routes()

	srv.store.mu.RLock()
	stu := srv.store.GetGroupMembers("g1")[0].ID
	stranger := ""
	for _, s := range srv.store.GetGroupMembers("g4") {
		if !containsStr(srv.store.GroupIDsOf(s.ID, MemberMember), "g1") {
			stranger = s.ID
			break
		}
	}
	srv.store.mu.RUnlock()
	if stranger == "" {
		t.Fatal("begona o'quvchi topilmadi")
	}

	type who struct{ role, sid string }
	teacher := who{"teacher", ""}
	do := func(u who, method, path string, body any) (int, []byte) {
		var rd *bytes.Reader
		ct := "application/json"
		switch v := body.(type) {
		case nil:
			rd = bytes.NewReader(nil)
		case []byte: // multipart sahifa
			var buf bytes.Buffer
			mw := multipart.NewWriter(&buf)
			fw, _ := mw.CreateFormFile("file", "p.jpg")
			_, _ = fw.Write(v)
			_ = mw.Close()
			rd, ct = bytes.NewReader(buf.Bytes()), mw.FormDataContentType()
		default:
			b, _ := json.Marshal(v)
			rd = bytes.NewReader(b)
		}
		req := httptest.NewRequest(method, path, rd)
		req.Header.Set("Content-Type", ct)
		req.Header.Set("X-Role", u.role)
		if u.sid != "" {
			req.Header.Set("X-Student-Id", u.sid)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec.Code, rec.Body.Bytes()
	}
	view := func(b []byte) BookView {
		var v BookView
		if err := json.Unmarshal(b, &v); err != nil {
			t.Fatalf("%v: %s", err, b)
		}
		return v
	}

	// Huquq tasdiqlanmasa — rad
	if code, _ := do(teacher, "POST", "/api/books", map[string]any{"title": "Fizika", "groups": []string{"g1"}, "total": 2}); code != 400 {
		t.Fatalf("huquqsiz: %d", code)
	}
	code, body := do(teacher, "POST", "/api/books", map[string]any{"title": " Fizika 7 ", "author": "Muallif", "groups": []string{"g1"}, "total": 2, "rights": true})
	if code != 200 {
		t.Fatalf("yaratish %d %s", code, body)
	}
	bk := view(body)
	if bk.Title != "Fizika 7" || bk.Total != 2 || bk.Ready || bk.Role != BookOwner {
		t.Fatalf("kitob: %+v", bk)
	}
	base := "/api/books/" + bk.ID

	// Tayyor bo'lmagan kitob o'quvchiga ko'rinmaydi
	if code, _ := do(who{"student", stu}, "GET", base, nil); code != 403 {
		t.Fatalf("tayyor emas, o'quvchi: %d", code)
	}
	if code, _ := do(teacher, "POST", base+"/pages/3", testPageImage(t, 300, 400, false)); code != 400 {
		t.Fatalf("ortiqcha sahifa: %d", code)
	}
	if code, _ := do(teacher, "POST", base+"/pages/1", []byte("bu rasm emas")); code != 400 {
		t.Fatalf("rasm emas: %d", code)
	}
	if code, b := do(teacher, "POST", base+"/pages/1", testPageImage(t, 600, 800, false)); code != 200 {
		t.Fatalf("1-sahifa %d %s", code, b)
	}
	if code, _ := do(teacher, "POST", base+"/finish", nil); code != 409 {
		t.Fatalf("to'liq emas, finish: %d", code)
	}
	if code, b := do(teacher, "POST", base+"/pages/2", testPageImage(t, 600, 820, true)); code != 200 { // png -> jpeg
		t.Fatalf("2-sahifa %d %s", code, b)
	}
	code, body = do(teacher, "POST", base+"/finish", map[string]bool{"notify": true})
	if code != 200 || !view(body).Ready {
		t.Fatalf("finish %d %s", code, body)
	}
	srv.store.mu.RLock()
	logged := len(srv.store.Data.TgLogs) > 0 && srv.store.Data.TgLogs[0].Type == "book_published"
	srv.store.mu.RUnlock()
	if !logged {
		t.Fatal("guruhga e'lon yuborilmadi")
	}

	// O'quvchi: kitob ro'yxatda, sahifa — jpeg
	code, body = do(who{"student", stu}, "GET", "/api/books", nil)
	if code != 200 || !strings.Contains(string(body), bk.ID) {
		t.Fatalf("o'quvchi ro'yxati %d %s", code, body)
	}
	code, page := do(who{"student", stu}, "GET", base+"/pages/2", nil)
	if code != 200 {
		t.Fatalf("sahifa %d %s", code, page)
	}
	img, err := jpeg.Decode(bytes.NewReader(page))
	if err != nil || img.Bounds().Dx() != 600 || img.Bounds().Dy() != 820 {
		t.Fatalf("sahifa rasmi: %v %v", err, img)
	}
	// Sahifa ustiga hech narsa yozilmaydi: diskdagi fayl bilan bir xil
	if raw, err := os.ReadFile(bookPagePath(bk.ID, 2)); err != nil || !bytes.Equal(raw, page) {
		t.Fatal("sahifa o'zgartirilgan")
	}

	// Begona o'quvchi — ruxsat yo'q
	if code, _ := do(who{"student", stranger}, "GET", base+"/pages/1", nil); code != 403 {
		t.Fatalf("begona: %d", code)
	}

	// Izoh: o'qituvchi qo'shadi, o'quvchi qo'sha olmaydi
	if code, _ := do(who{"student", stu}, "POST", base+"/marks", map[string]any{"page": 1, "kind": "note", "text": "x", "x": 0.5, "y": 0.5}); code != 403 {
		t.Fatalf("o'quvchi izohi: %d", code)
	}
	if code, _ := do(teacher, "POST", base+"/marks", map[string]any{"page": 1, "kind": "pen", "pts": []float64{0.1}}); code != 400 {
		t.Fatalf("noto'g'ri chiziq: %d", code)
	}
	code, body = do(teacher, "POST", base+"/marks", map[string]any{"page": 1, "kind": "hl", "color": "green", "x": -1, "y": 0.2, "w": 0.5, "h": 0.04})
	if code != 200 {
		t.Fatalf("marker %d %s", code, body)
	}
	var mk BookMark
	_ = json.Unmarshal(body, &mk)
	if mk.X != 0 || mk.Color != "green" || mk.ID == "" {
		t.Fatalf("marker: %+v", mk)
	}
	// Belgini surish: turi o'zgarmaydi, o'quvchiga ruxsat yo'q
	if code, _ := do(who{"student", stu}, "PUT", base+"/marks/"+mk.ID, mk); code != 403 {
		t.Fatalf("o'quvchi belgini surdi: %d", code)
	}
	code, body = do(teacher, "PUT", base+"/marks/"+mk.ID, map[string]any{"kind": "pen", "page": 2, "color": "red", "x": 0.3, "y": 0.4, "w": 0.2, "h": 0.1})
	var moved BookMark
	_ = json.Unmarshal(body, &moved)
	if code != 200 || moved.Kind != "hl" || moved.Page != 1 || moved.X != 0.3 || moved.ID != mk.ID {
		t.Fatalf("surish %d %+v", code, moved)
	}

	// Vazifa: sahifa oralig'i tekshiriladi; o'quvchi bajardi -> o'qituvchi soni ko'radi
	if code, _ := do(teacher, "POST", base+"/tasks", map[string]any{"title": "O'qing", "from": 2, "to": 5}); code != 400 {
		t.Fatalf("oraliq: %d", code)
	}
	code, body = do(teacher, "POST", base+"/tasks", map[string]any{"title": "1–2-betlarni o'qing", "from": 1, "to": 2, "notify": true})
	if code != 200 || len(view(body).Tasks) != 1 {
		t.Fatalf("vazifa %d %s", code, body)
	}
	tid := view(body).Tasks[0].ID
	if code, _ := do(who{"student", stu}, "POST", base+"/tasks/"+tid+"/done", map[string]bool{"done": true}); code != 200 {
		t.Fatalf("bajardim: %d", code)
	}
	do(who{"student", stu}, "POST", base+"/progress", map[string]int{"page": 2})
	do(who{"student", stu}, "POST", base+"/progress", map[string]int{"page": 1})
	code, body = do(teacher, "GET", base, nil)
	if v := view(body); code != 200 || v.Tasks[0].DoneCount != 1 || v.Readers != 1 || len(v.Marks) != 1 {
		t.Fatalf("o'qituvchi ko'rinishi %d %+v", code, v)
	}
	code, body = do(who{"student", stu}, "GET", base, nil)
	if v := view(body); code != 200 || !v.Tasks[0].Done || v.Seen != 2 || v.Last != 1 || v.Role != BookStudent {
		t.Fatalf("o'quvchi ko'rinishi %d %+v", code, v)
	}
	code, body = do(teacher, "GET", base+"/readers", nil)
	var rd struct{ Readers []BookReader }
	_ = json.Unmarshal(body, &rd)
	if code != 200 || len(rd.Readers) == 0 || rd.Readers[0].StudentID != stu || rd.Readers[0].Seen != 2 || rd.Readers[0].Done[tid] == 0 {
		t.Fatalf("o'quvchilar %d %s", code, body)
	}

	// Tez varaqlash: daqiqasiga bookRatePerMin dan ko'pi — 429 va o'qituvchiga belgi
	blocked := 0
	for i := 0; i < bookRatePerMin+5; i++ {
		if code, _ := do(who{"student", stu}, "GET", base+fmt.Sprintf("/pages/%d", 1+i%2), nil); code == 429 {
			blocked++
		}
	}
	if blocked == 0 {
		t.Fatal("cheklov ishlamadi")
	}
	srv.store.mu.RLock()
	bl := srv.store.Data.BookProg[bookProgKey(bk.ID, stu)].Blocked
	srv.store.mu.RUnlock()
	if bl == 0 {
		t.Fatal("bloklar sanalmadi")
	}

	// O'chirish: faqat egasi
	if code, _ := do(who{"student", stu}, "DELETE", base, nil); code != 403 {
		t.Fatalf("o'quvchi o'chirdi: %d", code)
	}
	if code, _ := do(teacher, "DELETE", base, nil); code != 200 {
		t.Fatalf("o'chirish: %d", code)
	}
	if code, _ := do(teacher, "GET", base, nil); code != 404 {
		t.Fatalf("o'chirilgan: %d", code)
	}
}

func TestBookDemoAndPersist(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("DB_PATH", filepath.Join(dir, "x.db"))
	srv, _ := newTestServer(t)
	h := srv.routes()
	req := httptest.NewRequest("GET", "/api/books/"+demoBookID+"/pages/6", nil)
	req.Header.Set("X-Role", "teacher")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "image/jpeg" {
		t.Fatalf("demo sahifa %d", rec.Code)
	}

	path := filepath.Join(t.TempDir(), "p.db")
	s1 := mustStoreAt(t, path)
	s1.mu.Lock()
	s1.Data.Books["b1"] = &Book{ID: "b1", Title: "K", Total: 1, Pages: []BookPage{{W: 10, H: 20}}, Marks: []BookMark{{ID: "m", Kind: "pen", Pts: []float64{0.1, 0.2, 0.3, 0.4}}}}
	s1.Data.BookProg["b1:s"] = &BookProgress{BookID: "b1", StudentID: "s", Seen: map[int]int64{3: 7}, Done: map[string]int64{"t": 1}}
	s1.touch("book", "b1")
	s1.touch("bookprog", "b1:s")
	s1.mu.Unlock()
	s1.Close()
	s2 := mustStoreAt(t, path)
	t.Cleanup(func() { s2.Close() })
	b := s2.Data.Books["b1"]
	p := s2.Data.BookProg["b1:s"]
	if b == nil || b.Pages[0].H != 20 || len(b.Marks[0].Pts) != 4 || p == nil || p.Seen[3] != 7 || p.Done["t"] != 1 {
		t.Fatalf("saqlanmadi: %+v %+v", b, p)
	}
}

func mustStoreAt(t *testing.T, path string) *Store {
	t.Helper()
	s, err := NewStore(path, false, "")
	if err != nil {
		t.Fatal(err)
	}
	return s
}
