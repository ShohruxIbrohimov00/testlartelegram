package main

import (
	"net/http"
	"testing"
)

func newQTest(title string, groups []string, status string, library bool) map[string]any {
	return map[string]any{
		"test": map[string]any{
			"title": title, "groupIds": groups, "durationMin": 10,
			"status": status, "mode": "questions", "library": library,
		},
		"bank": []map[string]any{
			{"id": "a", "text": "2+2?", "options": []string{"3", "4"}, "correct": 1},
			{"id": "b", "text": "3+3?", "options": []string{"6", "7"}, "correct": 0},
		},
	}
}

func TestGroupSubject(t *testing.T) {
	srv, h := newTestServer(t)
	g1 := firstMemberOnlyOf(srv, "g1")

	// Fani tanlanmagan guruhga test yaratib bo'lmaydi
	if c, b := do(t, h, teacher, "POST", "/api/tests", newQTest("A", []string{"g7"}, "draft", false)); c != http.StatusBadRequest {
		t.Fatalf("fansiz guruhga test yaratildi: %d %v", c, b)
	}
	// Faqat admin tanlaydi, faqat ro'yxatdagi fan
	if c, _ := do(t, h, student(g1), "POST", "/api/groups/g1/subject", map[string]string{"subject": "Fizika"}); c != http.StatusForbidden {
		t.Fatalf("a'zo guruh fanini o'zgartirdi: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/groups/g7/subject", map[string]string{"subject": "Astrologiya"}); c != http.StatusBadRequest {
		t.Fatalf("ro'yxatda yo'q fan qabul qilindi: %d", c)
	}
	if c, b := do(t, h, teacher, "POST", "/api/groups/g7/subject", map[string]string{"subject": "Fizika"}); c != http.StatusOK || b["subject"] != "Fizika" {
		t.Fatalf("fan saqlanmadi: %d %v", c, b)
	}
	// Test fani guruhdan olinadi, klient yuborgani e'tiborsiz
	req := newQTest("A", []string{"g7"}, "draft", false)
	req["test"].(map[string]any)["subject"] = "Tarix"
	if c, b := do(t, h, teacher, "POST", "/api/tests", req); c != http.StatusCreated || b["subject"] != "Fizika" {
		t.Fatalf("test fani guruhdan olinmadi: %d %v", c, b)
	}
	// Turli fandagi guruhlar bitta testda bo'lmaydi (g1 — Matematika, g7 — Fizika)
	if c, _ := do(t, h, teacher, "POST", "/api/tests", newQTest("A", []string{"g1", "g7"}, "draft", false)); c != http.StatusBadRequest {
		t.Fatalf("turli fanli guruhlarga bitta test yaratildi: %d", c)
	}
}

func TestLibraryPractice(t *testing.T) {
	srv, h := newTestServer(t)
	g1 := firstMemberOnlyOf(srv, "g1")
	g4 := firstMemberOnlyOf(srv, "g4")

	// Faqat kutubxona uchun test (qoralama + library): o'quvchiga ko'rinadi va mashq qilinadi
	c, b := do(t, h, teacher, "POST", "/api/tests", newQTest("Mashq", []string{"g1"}, "draft", true))
	if c != http.StatusCreated {
		t.Fatalf("kutubxona testi yaratilmadi: %d %v", c, b)
	}
	id := b["id"].(string)

	_, boot := do(t, h, student(g1), "GET", "/api/bootstrap", nil)
	seen := false
	for _, x := range boot["tests"].([]any) {
		if x.(map[string]any)["id"] == id {
			seen = true
		}
	}
	if !seen {
		t.Fatal("kutubxona testi o'quvchi ro'yxatida yo'q")
	}

	_, p := do(t, h, student(g1), "GET", "/api/tests/"+id+"/practice", nil)
	if p["state"] != "ok" || p["bank"] != nil || len(p["safeBank"].([]any)) != 2 {
		t.Fatalf("mashq ochilmadi yoki javoblar oshkor: %v", p)
	}
	if _, p := do(t, h, student(g4), "GET", "/api/tests/"+id+"/practice", nil); p["state"] != "notmember" {
		t.Fatalf("boshqa guruh a'zosi mashqni ochdi: %v", p["state"])
	}

	// Ikki urinish: eng yaxshi natija saqlanadi, javoblar darhol ko'rsatiladi
	c, r := do(t, h, student(g1), "POST", "/api/tests/"+id+"/practice", map[string]any{"answers": map[string]any{"a": 1, "b": 0}, "seconds": 30})
	if c != http.StatusOK || r["pct"].(float64) != 100 || r["bank"] == nil {
		t.Fatalf("mashq tekshirilmadi: %d %v", c, r)
	}
	_, r = do(t, h, student(g1), "POST", "/api/tests/"+id+"/practice", map[string]any{"answers": map[string]any{"a": 0}})
	st := r["stat"].(map[string]any)
	if r["pct"].(float64) != 0 || st["best"].(float64) != 100 || st["attempts"].(float64) != 2 || st["last"].(float64) != 0 {
		t.Fatalf("mashq statistikasi noto'g'ri: %v", st)
	}
	// Reytingga ta'sir qilmaydi
	if len(srv.store.Data.Results[id]) != 0 {
		t.Fatal("mashq natijasi rasmiy natijalarga yozildi")
	}

	// O'qituvchi guruh sahifasida statistikani ko'radi
	_, gd := do(t, h, teacher, "GET", "/api/groups/g1", nil)
	found := false
	for _, x := range gd["library"].([]any) {
		it := x.(map[string]any)
		if it["test"].(map[string]any)["id"] == id {
			found = true
			if it["students"].(float64) != 1 || it["attempts"].(float64) != 2 || it["avgBest"].(float64) != 100 {
				t.Fatalf("kutubxona statistikasi noto'g'ri: %v", it)
			}
		}
	}
	if !found {
		t.Fatal("guruh kutubxonasida test yo'q")
	}

	// Kutubxonadan olingach mashq yopiladi
	if c, _ := do(t, h, teacher, "POST", "/api/tests/"+id+"/library", map[string]bool{"on": false}); c != http.StatusOK {
		t.Fatalf("kutubxonadan olinmadi: %d", c)
	}
	if _, p := do(t, h, student(g1), "GET", "/api/tests/"+id+"/practice", nil); p["state"] != "nopractice" {
		t.Fatalf("kutubxonadan olingan test mashqqa ochiq: %v", p["state"])
	}
}

func TestLibraryClosedWhileActive(t *testing.T) {
	srv, h := newTestServer(t)
	g1 := firstMemberOnlyOf(srv, "g1")
	// Test 12 — faol. Kutubxonaga qo'shilsa ham, yopilmaguncha mashq ochilmaydi
	if c, _ := do(t, h, teacher, "POST", "/api/tests/12/library", map[string]bool{"on": true}); c != http.StatusOK {
		t.Fatalf("kutubxonaga qo'shilmadi: %d", c)
	}
	if _, p := do(t, h, student(g1), "GET", "/api/tests/12/practice", nil); p["state"] != "nopractice" {
		t.Fatalf("faol test mashqqa ochildi: %v", p["state"])
	}
	if c, _ := do(t, h, student(g1), "POST", "/api/tests/12/practice", map[string]any{"answers": map[string]any{}}); c != http.StatusConflict {
		t.Fatalf("faol testni mashq orqali tekshirib bo'ldi: %d", c)
	}
	do(t, h, teacher, "POST", "/api/tests/12/finish", nil)
	if _, p := do(t, h, student(g1), "GET", "/api/tests/12/practice", nil); p["state"] != "ok" {
		t.Fatalf("yakunlangan kutubxona testi mashqqa ochilmadi: %v", p["state"])
	}
	// Javoblar varag'i kutubxonaga qo'shilmaydi
	if c, _ := do(t, h, teacher, "POST", "/api/tests/13/library", map[string]bool{"on": true}); c != http.StatusBadRequest {
		t.Fatalf("varaq testi kutubxonaga qo'shildi: %d", c)
	}
	_ = srv
}
