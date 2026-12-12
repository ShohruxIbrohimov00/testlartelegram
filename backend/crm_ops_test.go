package main

import (
	"net/http"
	"testing"
	"time"
)

func TestLeads(t *testing.T) {
	srv, _ := newTestServer(t)
	clearCRM(srv)
	h := srv.routes()
	p := "/api/centers/c1/crm/leads"
	if c, _ := do(t, h, student("t1"), "GET", p, nil); c != http.StatusForbidden {
		t.Fatalf("o'qituvchi lidlarni ko'rdi: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", p, map[string]any{"name": " "}); c != http.StatusBadRequest {
		t.Fatalf("ismsiz: %d", c)
	}
	_, b := do(t, h, teacher, "POST", p, map[string]any{"name": "Aziz", "phone": "+998901112233", "nextAt": dateKey(time.Now())})
	id := b["id"].(string)
	do(t, h, teacher, "POST", p, map[string]any{"name": "Olim"})
	_, b = do(t, h, teacher, "GET", p, nil)
	if b["due"].(float64) != 1 || b["leads"].([]any)[0].(map[string]any)["id"] != id {
		t.Fatalf("bugungi aloqa tepada bo'lsin: %v", b)
	}
	if c, b := do(t, h, teacher, "POST", p, map[string]any{"id": id, "name": "Aziz", "status": "joined"}); c != http.StatusOK || b["createdAt"].(float64) == 0 {
		t.Fatalf("yangilash: %d %v", c, b)
	}
	_, b = do(t, h, teacher, "GET", p, nil)
	if b["conversion"].(float64) != 100 || b["due"].(float64) != 0 {
		t.Fatalf("konversiya: %v", b)
	}
	if c, _ := do(t, h, teacher, "DELETE", p+"/"+id, nil); c != http.StatusOK {
		t.Fatal("o'chirish")
	}
}

func TestSalaryAndExpenses(t *testing.T) {
	srv, _ := newTestServer(t)
	clearCRM(srv)
	h := srv.routes()
	now := time.Now()
	month := monthOf(now)
	srv.store.mu.Lock()
	c := srv.store.Data.Centers["c1"]
	tid := ""
	for _, g := range c.Groups {
		if g.GroupID == "g1" {
			tid = g.TeacherID
		}
	}
	other := ""
	for _, g := range c.Groups { // boshqa o'qituvchining guruhi
		if g.TeacherID != tid {
			other = g.GroupID
		}
	}
	crm := srv.store.crmLocked("c1")
	crm.Charges[month] = map[string]int{"x|g1": 300, "x|" + other: 100}
	crm.Payments = []Payment{{ID: "p1", StudentID: "x", Amount: 2000, At: now.UnixMilli()},
		{ID: "p2", StudentID: "x", Amount: 9999, At: now.UnixMilli(), Cancelled: true}}
	srv.store.mu.Unlock()
	if tid == "" || other == "" {
		t.Fatal("demo markaz kutilganidek emas")
	}
	p := "/api/centers/c1/crm/"
	if c, _ := do(t, h, teacher, "POST", p+"salary", map[string]any{"teacherId": tid, "mode": "percent", "value": 101}); c != http.StatusBadRequest {
		t.Fatalf("101%%: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", p+"salary", map[string]any{"teacherId": "begona", "mode": "fixed", "value": 1}); c != http.StatusNotFound {
		t.Fatalf("begona xodim: %d", c)
	}
	do(t, h, teacher, "POST", p+"salary", map[string]any{"teacherId": tid, "mode": "percent", "value": 40})
	do(t, h, teacher, "POST", p+"expenses", map[string]any{"cat": "salary", "amount": 100, "teacherId": tid})
	_, e := do(t, h, teacher, "POST", p+"expenses", map[string]any{"cat": "rent", "amount": 500})
	view := func() (map[string]any, map[string]any) {
		_, b := do(t, h, teacher, "GET", p+"expenses", nil)
		for _, x := range b["salaries"].([]any) {
			if r := x.(map[string]any); r["teacherId"] == tid {
				return b, r
			}
		}
		t.Fatal("o'qituvchi yo'q")
		return nil, nil
	}
	b, r := view()
	// 2000 ning 3/4 qismi g1 ga: 1500; 40% = 600; 100 berilgan
	if r["base"].(float64) != 1500 || r["earned"].(float64) != 600 || r["due"].(float64) != 500 {
		t.Fatalf("oylik: %v", r)
	}
	if b["income"].(float64) != 2000 || b["profit"].(float64) != 1400 {
		t.Fatalf("foyda: %v", b)
	}
	do(t, h, teacher, "POST", p+"expenses/"+e["id"].(string)+"/cancel", nil)
	if b, _ := view(); b["profit"].(float64) != 1900 {
		t.Fatalf("bekor qilingan xarajat hisobda qoldi: %v", b["profit"])
	}
	if c, _ := do(t, h, student("t1"), "GET", p+"expenses", nil); c != http.StatusForbidden {
		t.Fatalf("o'qituvchi xarajatlarni ko'rdi: %d", c)
	}
}

// Oy boshida "To'lovlar" hali ochilmagan bo'lsa ham oylik bazasi to'liq hisoblanadi
func TestExpensesEnsuresCharges(t *testing.T) {
	srv, _ := newTestServer(t)
	clearCRM(srv)
	month := monthOf(time.Now())
	sid := firstMemberOnlyOf(srv, "g1")
	srv.store.mu.Lock()
	crm := srv.store.crmLocked("c1")
	crm.Fees = map[string]int{"g1": 400}
	delete(crm.Charges, month)
	crm.Payments = []Payment{{ID: "p1", StudentID: sid, Amount: 400, At: time.Now().UnixMilli()}}
	srv.store.mu.Unlock()
	_, b := do(t, srv.routes(), teacher, "GET", "/api/centers/c1/crm/expenses", nil)
	sum := 0.0
	for _, x := range b["salaries"].([]any) {
		sum += x.(map[string]any)["base"].(float64)
	}
	if sum != 400 {
		t.Fatalf("baza: %v", sum)
	}
}
