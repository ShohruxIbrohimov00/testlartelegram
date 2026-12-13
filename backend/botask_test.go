package main

import (
	"context"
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

// Ilovada tasdiqlangan chek botdagi xabarda ham yangilanadi; eski tugma hozirgi holatni ko'rsatadi; ota-ona to'lay oladi
func TestPayAsksAndParents(t *testing.T) {
	t.Setenv("DB_PATH", filepath.Join(t.TempDir(), "x.db"))
	var mu sync.Mutex
	sent := []string{}
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		method := r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
		mu.Lock()
		defer mu.Unlock()
		if method == "sendPhoto" {
			b = nil
		}
		sent = append(sent, method+" "+string(b))
		fmt.Fprintf(w, `{"ok":true,"result":{"message_id":%d}}`, 100+len(sent))
	}))
	defer ts.Close()
	wait := func(parts ...string) {
		t.Helper()
		for i := 0; i < 500; i++ {
			mu.Lock()
			for _, x := range sent {
				ok := true
				for _, p := range parts {
					ok = ok && strings.Contains(x, p)
				}
				if ok {
					mu.Unlock()
					return
				}
			}
			mu.Unlock()
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatalf("%v yuborilmadi:\n%s", parts, strings.Join(sent, "\n"))
	}
	srv, _ := newTestServer(t)
	h := srv.routes()
	st := srv.store
	sid := firstMemberOnlyOf(srv, "g1")
	st.mu.Lock()
	for i := range st.Data.Students {
		if st.Data.Students[i].ID == sid {
			st.Data.Students[i].TgID = 501
		}
	}
	st.Data.Students = append(st.Data.Students, Student{ID: "ustoz", Name: "Ustoz", TgID: 777}, Student{ID: "tg900", Name: "Ona", TgID: 900})
	st.Data.Parents[parentKey(900, sid)] = &ParentLink{ParentTg: 900, StudentID: sid, ParentName: "Ona"}
	st.Data.Courses["kp"] = &Course{ID: "kp", GroupID: "g1", Title: "Algebra", Published: true, CreatedBy: "ustoz",
		Pay: &CoursePay{Price: 100000, Monthly: true, Cards: []PayCard{{"8600123456789012", "A"}}}}
	st.mu.Unlock()
	srv.tg = NewTgClient("T")
	srv.tg.base = ts.URL
	srv.bot.tg = srv.tg
	srv.bot.miniAppLink = "https://t.me/b/app"

	// Ota-onaga to'lov xabari: havolasi farzandi uchun
	c, v := do(t, h, teacher, "POST", "/api/courses/kp/pay/remind", map[string]any{"students": []string{sid}, "to": "parent"})
	if c != 200 || v["parents"].(float64) != 1 || v["sent"].(float64) != 0 {
		t.Fatalf("ota-onaga xabar: %d %v", c, v)
	}
	wait("sendMessage", "900", "pay_kp_"+sid)

	// Ruxsat: ota-ona faqat o'z farzandi uchun
	access := func(me Identity, q string) (string, bool) {
		req := httptest.NewRequest("GET", "/api/courses/kp/pay"+q, nil)
		req.SetPathValue("id", "kp")
		req = req.WithContext(context.WithValue(req.Context(), ctxKey{}, me))
		_, who, ok := srv.coursePayAccess(httptest.NewRecorder(), req)
		return who, ok
	}
	if who, ok := access(Identity{StudentID: "tg900", TgID: 900}, "?student="+sid); !ok || who != sid {
		t.Fatalf("ota-ona kira olmadi: %q %v", who, ok)
	}
	if _, ok := access(Identity{StudentID: "tg901", TgID: 901}, "?student="+sid); ok {
		t.Fatal("begona odam birovning to'lovini ko'rdi")
	}
	if _, ok := access(Identity{StudentID: "tg900", TgID: 900}, ""); ok {
		t.Fatal("ota-ona o'quvchi sifatida kirdi")
	}

	// Chek -> botda tugma -> ilovada tasdiq -> bot xabari yangilanadi
	_, v = sendReceipt(h, student(sid), "kp", []byte("\x89PNG\r\n\x1a\nx"))
	pid := v["state"].(map[string]any)["wait"].(string)
	wait("sendMessage", "777", payCbOK+pid)
	asked := false
	for i := 0; i < 300 && !asked; i++ {
		time.Sleep(10 * time.Millisecond)
		st.mu.RLock()
		asked = len(st.Data.CoursePays[pid].Asks) == 1
		st.mu.RUnlock()
	}
	if !asked {
		t.Fatal("bot xabari eslab qolinmadi")
	}
	if c, _ := do(t, h, teacher, "POST", "/api/courses/kp/payments/"+pid, map[string]any{"action": "approve"}); c != 200 {
		t.Fatalf("tasdiq: %d", c)
	}
	wait("editMessageText", "To'lov tasdiqlangan", `"chat_id":777`)

	// Eski tugma: "allaqachon" emas, aniq holat
	res, err := srv.decideCoursePay("kp", pid, "reject", "", "Ustoz")
	if err == nil || !strings.Contains(res, "To'lov tasdiqlangan") {
		t.Fatalf("eski tugma: %q %v", res, err)
	}

	// Birinchi oy bekor qilinsa, keyingi to'lov muddati qisqaradi
	do(t, h, teacher, "POST", "/api/courses/kp/payments", map[string]any{"studentId": sid, "amount": 100000, "months": 1})
	do(t, h, teacher, "POST", "/api/courses/kp/payments/"+pid, map[string]any{"action": "void"})
	st.mu.RLock()
	until := payStateOf(st.Data.Courses["kp"], st.coursePaysLocked("kp", sid), time.Now().UnixMilli()).Until
	st.mu.RUnlock()
	if d := time.Until(time.UnixMilli(until)); d > 32*24*time.Hour || d < 27*24*time.Hour {
		t.Fatalf("bekor qilingach muddat %v", d)
	}
}

// Qo'shilish so'rovi ilovada qabul qilinsa, botdagi tugmalar ham yopiladi
func TestJoinAskClosed(t *testing.T) {
	var mu sync.Mutex
	edits := []string{}
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		if strings.HasSuffix(r.URL.Path, "editMessageText") {
			mu.Lock()
			edits = append(edits, string(b))
			mu.Unlock()
		}
		fmt.Fprint(w, `{"ok":true,"result":true}`)
	}))
	defer ts.Close()
	srv, _ := newTestServer(t)
	srv.tg = NewTgClient("T")
	srv.tg.base = ts.URL
	srv.store.mu.Lock()
	srv.store.Data.Spaces["spx"] = &Space{ID: "spx", Title: "Fizika", Links: map[string]string{}, Members: map[string]*SpaceMember{
		"tg55": {StudentID: "tg55", Name: "Vali", Status: SpacePending, Asks: []BotMsg{{777, 9}, {777, 10}}}}}
	srv.store.mu.Unlock()
	if _, _, err := srv.spaceDecide("spx", "tg55", "approve", "Ustoz"); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 500; i++ {
		mu.Lock()
		n, all := len(edits), strings.Join(edits, "")
		mu.Unlock()
		if n == 2 && strings.Contains(all, "qabul qilindi") {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("xabarlar yangilanmadi: %v", edits)
}
