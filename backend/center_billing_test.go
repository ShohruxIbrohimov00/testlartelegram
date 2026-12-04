package main

import (
	"net/http"
	"testing"
	"time"
)

func TestCenterBillingOrderAndCoverage(t *testing.T) {
	srv, h := newBillingServer(t)
	st := srv.store

	// Ikkinchi filial — o'sha egada
	st.mu.Lock()
	st.Data.Groups = append(st.Data.Groups, Group{ID: "g9", Name: "Filial xodimlari", Staff: true})
	st.Data.Centers["c2"] = &Center{ID: "c2", Name: "Bilim — Chilonzor", StaffGroupID: "g9", OwnerID: "dev-teacher",
		Subjects: map[string]string{}, Groups: []CenterGroup{{GroupID: "g3", TeacherID: "dev-teacher"}}}
	st.mu.Unlock()

	c, b := do(t, h, teacher, "GET", "/api/centers/c1/billing", nil)
	if c != http.StatusOK || b["canPay"] != true || b["sub"] != nil || len(b["centers"].([]any)) != 2 {
		t.Fatalf("ko'rinish: %d %v", c, b)
	}
	if c, _ := do(t, h, student("t1"), "GET", "/api/centers/c1/billing", nil); c != http.StatusForbidden {
		t.Fatalf("o'qituvchi tarifni ko'rdi: %d", c)
	}
	if c, _ := do(t, h, student("t1"), "POST", "/api/centers/c1/billing/order", map[string]any{"plan": "center", "centerIds": []string{"c1"}, "provider": "demo"}); c != http.StatusForbidden {
		t.Fatalf("o'qituvchi to'ladi: %d", c)
	}
	for _, bad := range []map[string]any{
		{"plan": "pro", "centerIds": []string{"c1"}, "provider": "demo"},          // o'qituvchi tarifi
		{"plan": "center", "centerIds": []string{"c1", "c2"}, "provider": "demo"}, // 1 filial
		{"plan": "center", "centerIds": []string{}, "provider": "demo"},           // bo'sh
		{"plan": "center", "centerIds": []string{"c1"}, "provider": "nope"},       // to'lov usuli
	} {
		if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/billing/order", bad); c != http.StatusBadRequest {
			t.Fatalf("%v: %d", bad, c)
		}
	}
	// Markaz tarifi o'qituvchi buyurtmasida ishlamaydi
	if c, _ := do(t, h, teacher, "POST", "/api/billing/order", map[string]any{"plan": "center", "groupIds": []string{"g1"}, "provider": "demo"}); c != http.StatusBadRequest {
		t.Fatalf("o'qituvchi buyurtmasida markaz tarifi: %d", c)
	}

	c, b = do(t, h, teacher, "POST", "/api/centers/c1/billing/order", map[string]any{"plan": "center_plus", "centerIds": []string{"c1", "c2"}, "provider": "demo"})
	if c != http.StatusOK {
		t.Fatalf("buyurtma: %d %v", c, b)
	}
	id := b["order"].(map[string]any)["id"].(string)
	if b["order"].(map[string]any)["amount"].(float64) != 1000000 {
		t.Fatalf("summa: %v", b["order"])
	}
	if c, _ := do(t, h, teacher, "POST", "/api/billing/orders/"+id+"/demo-pay", nil); c != http.StatusOK {
		t.Fatalf("to'lov: %d", c)
	}
	sub := st.Data.Subscriptions["c:dev-teacher"]
	if !sub.Active(time.Now().UnixMilli()) || !sub.Center || len(sub.CenterIDs) != 2 {
		t.Fatalf("markaz obunasi: %+v", sub)
	}
	personal := st.Data.Subscriptions["dev-teacher"]
	if personal == nil || personal.Center {
		t.Fatal("shaxsiy obuna buzildi")
	}

	// Test chiqarish: markaz guruhida limit markaz obunasidan yeyiladi, shaxsiysidan emas
	month := monthKey(time.Now().UnixMilli())
	before := personal.Usage[month]
	if c, b := do(t, h, teacher, "POST", "/api/tests", activeTestBody("g1")); c != http.StatusCreated {
		t.Fatalf("test: %d %v", c, b)
	}
	if sub.Usage[month] != 1 || personal.Usage[month] != before {
		t.Fatalf("limit: markaz %d, shaxsiy %d (oldin %d)", sub.Usage[month], personal.Usage[month], before)
	}
	// Markazda bo'lmagan guruh — shaxsiy obunadan
	if c, _ := do(t, h, teacher, "POST", "/api/tests", activeTestBody("g6")); c != http.StatusCreated || personal.Usage[month] != before+1 {
		t.Fatalf("shaxsiy: %d %d", c, personal.Usage[month])
	}

	// Markaz sahifasida tarif holati va qamralgan guruhlar
	c, b = do(t, h, teacher, "GET", "/api/centers/c1", nil)
	plan, _ := b["plan"].(map[string]any)
	if c != http.StatusOK || plan == nil || plan["name"] != "Markaz+" || plan["groups"].(float64) != 5 || plan["active"] != true {
		t.Fatalf("markaz tarifi: %d %v", c, b["plan"])
	}
	for _, g := range b["groups"].([]any) {
		if g.(map[string]any)["covered"] != true {
			t.Fatalf("qamralmagan: %v", g)
		}
	}
	// O'qituvchi obuna sahifasida guruh markaz tarifida ko'rinadi
	_, b = do(t, h, teacher, "GET", "/api/billing", nil)
	for _, g := range b["groups"].([]any) {
		gm := g.(map[string]any)
		if gm["id"] == "g4" && gm["byCenter"] != "Bilim markazi" {
			t.Fatalf("byCenter: %v", gm)
		}
	}
}

func TestCenterPlanGroupLimitAndScan(t *testing.T) {
	srv, _ := newBillingServer(t)
	st := srv.store
	old := CenterPlans[0].Groups
	CenterPlans[0].Groups = 2
	defer func() { CenterPlans[0].Groups = old }()

	now := time.Now().UnixMilli()
	st.mu.Lock()
	st.Data.Subscriptions["c:dev-teacher"] = &Subscription{OwnerID: "dev-teacher", Center: true, Plan: "center",
		Until: now + 86400000, CenterIDs: []string{"c1"}, Usage: map[string]int{}, AiUsage: map[string]int{}}
	sub := st.Data.Subscriptions["c:dev-teacher"]
	cov := st.centerCoveredLocked(sub)
	brief, _ := st.centerPlanBriefLocked(st.Data.Centers["c1"], now)
	// O'qituvchi t1 (shaxsiy obunasiz) AI skanerni markaz obunasidan oladi
	scan := st.scanSubLocked("t1", now)
	st.mu.Unlock()

	if len(cov) != 2 || !cov["g1"] || !cov["g2"] || cov["g4"] {
		t.Fatalf("qamrov (birinchi 2 ta): %v", cov)
	}
	if brief.OverGroups != 2 || brief.MaxGroups != 2 {
		t.Fatalf("tarifdan tashqari: %+v", brief)
	}
	if scan != sub {
		t.Fatalf("AI skaner obunasi: %+v", scan)
	}
	st.mu.Lock()
	sub.Until = now - 1
	scan = st.scanSubLocked("t1", now)
	st.mu.Unlock()
	if scan != nil {
		t.Fatal("tugagan markaz obunasi ishlatildi")
	}
}
