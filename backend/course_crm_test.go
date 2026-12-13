package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func sendReceipt(h http.Handler, u who, cid string, img []byte) (int, map[string]any) {
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	f, _ := mw.CreateFormFile("file", "chek.png")
	_, _ = f.Write(img)
	mw.Close()
	req := httptest.NewRequest("POST", "/api/courses/"+cid+"/pay/receipt", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set("X-Role", u.role)
	req.Header.Set("X-Student-Id", u.student)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	out := map[string]any{}
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out
}

func TestCoursePayments(t *testing.T) {
	t.Setenv("DB_PATH", filepath.Join(t.TempDir(), "x.db"))
	srv, _ := newTestServer(t)
	h := srv.routes()
	sid := firstMemberOnlyOf(srv, "g1")
	_, cr := do(t, h, teacher, "POST", "/api/groups/g1/courses", map[string]any{"title": "Algebra"})
	cid := cr["course"].(map[string]any)["id"].(string)
	base := "/api/courses/" + cid
	png := func(x string) []byte { return append([]byte("\x89PNG\r\n\x1a\n"), x...) }

	if c, _ := sendReceipt(h, student(sid), cid, png("0")); c != 409 {
		t.Fatalf("narxsiz kursga chek o'tdi: %d", c)
	}
	card := map[string]any{"number": "8600 1234 5678 9012", "holder": "Ali Valiyev"}
	for _, bad := range []map[string]any{
		{"price": 300000},
		{"price": 300000, "cards": []any{map[string]any{"number": "123", "holder": "A"}}},
		{"price": -1, "cards": []any{card}},
	} {
		if c, _ := do(t, h, teacher, "PUT", base+"/pay", bad); c != 400 {
			t.Fatalf("noto'g'ri sozlama o'tdi: %d %v", c, bad)
		}
	}
	good := map[string]any{"price": 300000, "monthly": true, "cards": []any{card}}
	if c, _ := do(t, h, student(sid), "PUT", base+"/pay", good); c != 403 {
		t.Fatalf("o'quvchi narxni o'zgartirdi: %d", c)
	}
	if c, v := do(t, h, teacher, "PUT", base+"/pay", good); c != 200 {
		t.Fatalf("sozlama: %d %v", c, v)
	}

	// Chek: yuklash, almashtirish, ruxsatlar
	c, v := sendReceipt(h, student(sid), cid, png("1"))
	if c != 200 || v["state"].(map[string]any)["wait"] == nil {
		t.Fatalf("chek: %d %v", c, v)
	}
	if c, v = sendReceipt(h, student(sid), cid, png("2")); c != 200 || len(v["payments"].([]any)) != 1 {
		t.Fatalf("qayta yuklash yangi yozuv ochdi: %d %v", c, v)
	}
	if c, _ := sendReceipt(h, student(sid), cid, []byte("matn")); c != 400 {
		t.Fatalf("rasm emas o'tdi: %d", c)
	}
	pid := v["state"].(map[string]any)["wait"].(string)
	other, stranger := "", firstMemberOnlyOf(srv, "g4")
	for _, m := range srv.store.GetGroupMembers("g1") {
		if m.ID != sid {
			other = m.ID
		}
	}
	for who, want := range map[who]int{student(sid): 200, teacher: 200, student(other): 404} {
		if c, _ := do(t, h, who, "GET", base+"/payments/"+pid+"/receipt", nil); c != want {
			t.Fatalf("chek rasmi %v: %d, kutilgan %d", who, c, want)
		}
	}
	if c, _ := do(t, h, student(stranger), "GET", base+"/pay", nil); c != 403 {
		t.Fatalf("begona to'lov sahifasini ochdi: %d", c)
	}
	if c, _ := sendReceipt(h, student(other), cid, png("2")); c != 409 {
		t.Fatalf("birovning cheki o'tdi: %d", c)
	}
	if c, _ := do(t, h, student(sid), "POST", base+"/payments/"+pid, map[string]any{"action": "approve"}); c != 403 {
		t.Fatalf("o'quvchi o'zi tasdiqladi: %d", c)
	}

	// Tasdiqlash -> bir oy; yana qo'lda 2 oy -> oxiridan davom etadi; bekor qilish
	state := func() PayState {
		srv.store.mu.RLock()
		defer srv.store.mu.RUnlock()
		return payStateOf(srv.store.Data.Courses[cid], srv.store.coursePaysLocked(cid, sid), time.Now().UnixMilli())
	}
	if c, v := do(t, h, teacher, "POST", base+"/payments/"+pid, map[string]any{"action": "approve"}); c != 200 || v["month"].(float64) != 300000 {
		t.Fatalf("tasdiq: %d %v", c, v)
	}
	if c, _ := do(t, h, teacher, "POST", base+"/payments/"+pid, map[string]any{"action": "approve"}); c != 409 {
		t.Fatalf("ikki marta tasdiqlandi: %d", c)
	}
	one := state()
	if one.State != "paid" || one.Wait != "" {
		t.Fatalf("holat: %+v", one)
	}
	if c, _ := do(t, h, teacher, "POST", base+"/payments", map[string]any{"studentId": sid, "amount": 600000, "months": 2}); c != 200 {
		t.Fatalf("qo'lda: %d", c)
	}
	if got, want := state().Until, time.UnixMilli(one.Until).In(uzTime).AddDate(0, 2, 0).UnixMilli(); got != want {
		t.Fatalf("muddat %d, kutilgan %d", got, want)
	}
	do(t, h, teacher, "POST", base+"/payments/"+pid, map[string]any{"action": "void"})
	if s := state(); s.State != "paid" || s.Total != 600000 {
		t.Fatalf("bekor qilgach: %+v", s)
	}
	// To'lamaganlarga xabar: to'lagan odam kirmaydi
	c, v = do(t, h, teacher, "POST", base+"/pay/remind", map[string]any{})
	if n := len(srv.store.GetGroupMembers("g1")); c != 200 || int(v["sent"].(float64)) != n-1 {
		t.Fatalf("xabar: %d %v (a'zo %d)", c, v, n)
	}
}

// Havola -> bot tugmalari; chiqarish: huquq bo'lmasa ro'yxatda qoladi, bo'lsa ikkala chatdan chiqadi
func TestCourseInviteAndRemove(t *testing.T) {
	var mu sync.Mutex
	sent, denyBan := []string{}, true
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		method := r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
		mu.Lock()
		defer mu.Unlock()
		sent = append(sent, method+" "+string(b))
		switch {
		case method == "createChatInviteLink":
			fmt.Fprintf(w, `{"ok":true,"result":{"invite_link":"https://t.me/+L%d"}}`, len(sent))
		case method == "banChatMember" && denyBan:
			fmt.Fprint(w, `{"ok":false,"error_code":400,"description":"Bad Request: not enough rights"}`)
		default:
			fmt.Fprint(w, `{"ok":true,"result":true}`)
		}
	}))
	defer ts.Close()
	srv, _ := newTestServer(t)
	srv.auth.BotUsername = "@sinov_bot"
	srv.tg = NewTgClient("T")
	srv.tg.base = ts.URL
	h := srv.routes()
	st := srv.store
	st.mu.Lock()
	st.Data.Groups = append(st.Data.Groups, Group{ID: "ch", Name: "Kanal", Kind: "channel", TgChatID: -100}, Group{ID: "gr", Name: "Guruh", TgChatID: -200})
	st.Data.Students = append(st.Data.Students, Student{ID: "tg55", Name: "Vali", TgID: 55})
	st.Data.Memberships["tg55"] = map[string]MemberStatus{"ch": MemberMember, "gr": MemberMember}
	st.Data.Courses["kz"] = &Course{ID: "kz", GroupID: "gr", Linked: []string{"ch"}, Title: "Fizika", Published: true, CreatedBy: "dev-teacher"}
	st.mu.Unlock()

	if c, _ := do(t, h, student("s1"), "POST", "/api/courses/kz/invite", nil); c != 403 {
		t.Fatalf("o'quvchi havola oldi: %d", c)
	}
	c, v := do(t, h, teacher, "POST", "/api/courses/kz/invite", map[string]any{})
	link, _ := v["link"].(string)
	if c != 200 || !strings.HasPrefix(link, "https://t.me/sinov_bot?start=kurs_") || v["policy"] != "auto" {
		t.Fatalf("havola: %d %v", c, v)
	}
	srv.onCourseInvite(77, TgUser{ID: 77, FirstName: "Yangi"}, strings.SplitN(link, "kurs_", 2)[1])
	ok := false
	for i := 0; i < 300 && !ok; i++ {
		time.Sleep(10 * time.Millisecond)
		mu.Lock()
		for _, x := range sent {
			ok = ok || strings.HasPrefix(x, "sendMessage") && strings.Contains(x, "Kanalga") && strings.Contains(x, "Guruhga")
		}
		mu.Unlock()
	}
	if !ok {
		t.Fatalf("ikki tugma yuborilmadi: %v", sent)
	}
	_, v2 := do(t, h, teacher, "POST", "/api/courses/kz/invite", map[string]any{"rotate": true})
	if v2["link"] == link {
		t.Fatal("havola yangilanmadi")
	}

	if c, v := do(t, h, teacher, "POST", "/api/courses/kz/students/tg55/remove", nil); c != 409 {
		t.Fatalf("huquqsiz chiqarildi: %d %v", c, v)
	}
	if _, v := do(t, h, teacher, "GET", "/api/courses/kz/crm", nil); len(v["rows"].([]any)) != 1 {
		t.Fatalf("chiqmagan o'quvchi yo'qoldi: %v", v["rows"])
	}
	mu.Lock()
	denyBan, sent = false, nil
	mu.Unlock()
	c, v = do(t, h, teacher, "POST", "/api/courses/kz/students/tg55/remove", nil)
	if c != 200 || len(v["rows"].([]any)) != 0 {
		t.Fatalf("chiqarish: %d %v", c, v)
	}
	mu.Lock()
	defer mu.Unlock()
	if n := strings.Count(strings.Join(sent, "\n"), "\nbanChatMember") + strings.Count(sent[0], "banChatMember"); n != 2 {
		t.Fatalf("ikkala chatdan chiqmadi: %v", sent)
	}
}
