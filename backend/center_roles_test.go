package main

import (
	"net/http"
	"testing"
)

// Qo'shimcha rollar: kassir — faqat moliya, davomatchi — barcha guruhlar davomati
func TestCenterExtraRoles(t *testing.T) {
	srv, _ := newTestServer(t)
	clearCRM(srv)
	h := srv.routes()
	date := lastLessonDate(1, 3, 5) // l1: g1 (t1 ning guruhi emas)
	att := "/api/centers/c1/attendance/l1/" + date

	// Oddiy o'qituvchi: moliya yo'q, begona guruh davomati yo'q
	if c, _ := do(t, h, student("t1"), "GET", "/api/centers/c1/crm", nil); c != http.StatusForbidden {
		t.Fatalf("o'qituvchi moliya: %d", c)
	}
	// Rolni faqat ega belgilaydi
	if c, _ := do(t, h, student("t1"), "POST", "/api/centers/c1/roles", map[string]any{"staffId": "t2", "role": "cashier"}); c != http.StatusForbidden {
		t.Fatalf("o'qituvchi rol berdi: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/roles", map[string]any{"staffId": "t1", "role": "boss"}); c != http.StatusBadRequest {
		t.Fatalf("noma'lum rol: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/roles", map[string]any{"staffId": "nope", "role": "cashier"}); c != http.StatusNotFound {
		t.Fatalf("xodim emas: %d", c)
	}

	// Kassir
	if c, b := do(t, h, teacher, "POST", "/api/centers/c1/roles", map[string]any{"staffId": "t1", "role": "cashier"}); c != http.StatusOK {
		t.Fatalf("kassir: %d %v", c, b)
	}
	if c, b := do(t, h, student("t1"), "GET", "/api/centers/c1", nil); c != http.StatusOK || b["role"] != "cashier" || b["students"] != nil {
		t.Fatalf("kassir ko'rinishi: %d %v", c, b["role"])
	}
	if c, _ := do(t, h, student("t1"), "GET", "/api/centers/c1/crm", nil); c != http.StatusOK {
		t.Fatalf("kassir moliyani ko'rmadi: %d", c)
	}
	if c, _ := do(t, h, student("t1"), "POST", att, map[string]any{"marks": map[string]string{}}); c != http.StatusForbidden {
		t.Fatalf("kassir begona davomat: %d", c)
	}

	// Davomatchi
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/roles", map[string]any{"staffId": "t1", "role": "registrar"}); c != http.StatusOK {
		t.Fatal("davomatchi")
	}
	if c, _ := do(t, h, student("t1"), "GET", "/api/centers/c1/crm", nil); c != http.StatusForbidden {
		t.Fatalf("davomatchi moliya: %d", c)
	}
	if c, b := do(t, h, student("t1"), "GET", att, nil); c != http.StatusOK || b["canEdit"] != true {
		t.Fatalf("davomatchi varaq: %d %v", c, b["canEdit"])
	}
	m := srv.store.groupMembersLocked("g1")[0]
	if c, b := do(t, h, student("t1"), "POST", att, map[string]any{"marks": map[string]string{m: "present"}}); c != http.StatusOK {
		t.Fatalf("davomatchi belgiladi: %d %v", c, b)
	}

	// Olib tashlash — yana oddiy o'qituvchi
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/roles", map[string]any{"staffId": "t1", "role": ""}); c != http.StatusOK {
		t.Fatal("olib tashlash")
	}
	if _, b := do(t, h, student("t1"), "GET", "/api/centers/c1", nil); b["role"] != "teacher" {
		t.Fatalf("rol qaytmadi: %v", b["role"])
	}
}
