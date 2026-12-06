package main

import (
	"bytes"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"
)

func miniPNG() []byte {
	return []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89")
}

func TestCardPaymentFlow(t *testing.T) {
	t.Setenv("DB_PATH", filepath.Join(t.TempDir(), "x.db"))
	t.Setenv("PAY_CARD_NUMBER", "5614681402777621")
	srv, _ := newTestServer(t)
	mux := http.NewServeMux()
	a := srv.requireAuth
	mux.HandleFunc("POST /api/billing/orders/{id}/receipt", a(srv.handleOrderReceipt))
	mux.HandleFunc("GET /api/admin/payments", srv.platformAdmin(srv.handleAdminPayments))
	mux.HandleFunc("POST /api/admin/payments/{id}/approve", srv.platformAdmin(srv.handleAdminDecide(true)))

	admin := srv.adminGroupsOf(Identity{StudentID: "dev-teacher", DevTeacher: true})
	if len(admin) == 0 {
		t.Skip("demo guruh yo'q")
	}
	srv.store.mu.Lock()
	srv.store.Data.Orders["9001"] = &Order{ID: "9001", OwnerID: "dev-teacher", Plan: Plans[0].ID, GroupIDs: []string{admin[0].ID},
		Amount: Plans[0].Price, Status: OrderPending, CreatedAt: time.Now().UnixMilli(), Provider: "card"}
	srv.store.mu.Unlock()

	// Oddiy o'quvchi admin ro'yxatini ko'rolmaydi
	if code, _ := do(t, mux, student("s1"), "GET", "/api/admin/payments", nil); code != http.StatusForbidden {
		t.Fatalf("o'quvchi admin sahifasiga kirdi: %d", code)
	}
	// Chek yuklash
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, _ := mw.CreateFormFile("file", "chek.png")
	_, _ = fw.Write(miniPNG())
	_ = mw.Close()
	req := httptest.NewRequest("POST", "/api/billing/orders/9001/receipt", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set("X-Role", "teacher")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("chek yuklanmadi: %d %s", rec.Code, rec.Body.String())
	}
	// Tasdiqlash
	if code, _ := do(t, mux, teacher, "POST", "/api/admin/payments/9001/approve", nil); code != 200 {
		t.Fatalf("tasdiqlanmadi: %d", code)
	}
	srv.store.mu.RLock()
	defer srv.store.mu.RUnlock()
	if srv.store.Data.Orders["9001"].Status != OrderPaid {
		t.Fatal("buyurtma to'langan bo'lmadi")
	}
	if sub := srv.store.Data.Subscriptions["dev-teacher"]; sub == nil || !sub.Active(time.Now().UnixMilli()) {
		t.Fatal("obuna yoqilmadi")
	}
}

func TestCardsProgressStats(t *testing.T) {
	srv, _ := newTestServer(t)
	mux := http.NewServeMux()
	a := srv.requireAuth
	mux.HandleFunc("POST /api/tests/{id}/cards/progress", a(srv.handleCardsProgress))
	mux.HandleFunc("GET /api/tests/{id}/cards/stats", a(srv.handleCardsStats))

	var test Test
	for _, x := range srv.store.Data.Tests {
		if x.Mode == ModeCards && len(srv.store.GetBank(x.ID, x.Questions)) > 0 {
			test = x
			break
		}
	}
	if test.ID == "" {
		t.Skip("demo flesh-kartalar yo'q")
	}
	sid := firstMemberOnlyOf(srv, test.GroupIDs[0])
	if sid == "" {
		t.Skip("a'zo topilmadi")
	}
	bank := srv.store.GetBank(test.ID, test.Questions)
	body := map[string]any{"known": []string{bank[0].ID, "yo'q-karta"}, "hard": map[string]int{bank[1%len(bank)].ID: 3}, "open": true}
	if code, _ := do(t, mux, student(sid), "POST", "/api/tests/"+test.ID+"/cards/progress", body); code != 200 {
		t.Fatalf("progress: %d", code)
	}
	code, out := do(t, mux, teacher, "GET", "/api/tests/"+test.ID+"/cards/stats", nil)
	if code != 200 {
		t.Fatalf("stats: %d", code)
	}
	studs, _ := out["students"].([]any)
	if len(studs) != 1 {
		t.Fatalf("1 o'quvchi kutilgan, %d bor", len(studs))
	}
	if k := studs[0].(map[string]any)["known"].(float64); k != 1 {
		t.Fatalf("faqat haqiqiy karta hisoblanishi kerak, known=%v", k)
	}
	// O'quvchi tahlilni ko'rolmaydi
	if code, _ := do(t, mux, student(sid), "GET", "/api/tests/"+test.ID+"/cards/stats", nil); code != http.StatusForbidden {
		t.Fatalf("o'quvchi tahlilni ko'rdi: %d", code)
	}
}
