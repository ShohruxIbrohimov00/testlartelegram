package main

import (
	"net/http"
	"testing"
	"time"
)

// Yangi o'qituvchi: obunasi yo'q, barcha kurslari o'chirilgan
func newcomer(srv *Server) {
	srv.store.mu.Lock()
	defer srv.store.mu.Unlock()
	delete(srv.store.Data.Subscriptions, "dev-teacher")
	delete(srv.store.Data.Subscriptions, "c:dev-teacher")
	clear(srv.store.Data.Courses)
	clear(srv.store.Data.Spaces)
	for i := range srv.store.Data.Groups {
		srv.store.Data.Groups[i].Subject = "Matematika"
	}
}

func TestPlansDouble(t *testing.T) {
	a, b := Plans[0], Plans[1]
	if len(Plans) != 2 || a.Price != 100000 || b.Price != 2*a.Price || b.Groups != 2*a.Groups || b.Tests != 2*a.Tests || b.Scans != 2*a.Scans {
		t.Fatalf("tariflar: %+v", Plans)
	}
}

// Guruh va unga ulangan kanal — bitta kurs: bitta joy egallaydi va ikkalasi ham qamraladi
func TestCourseCoversGroupAndChannel(t *testing.T) {
	srv, h := newBillingServer(t)
	newcomer(srv)
	c, b := do(t, h, teacher, "POST", "/api/groups/g1/courses", map[string]any{"title": "Algebra", "linked": []string{"g2"}})
	if c != http.StatusCreated {
		t.Fatalf("kurs: %d %v", c, b)
	}
	if srv.store.Data.Subscriptions["dev-teacher"] != nil {
		t.Fatal("kurs ochishning o'zi bepul haftani boshlab yubordi")
	}
	c, b = do(t, h, teacher, "POST", "/api/billing/order", map[string]any{"plan": "course", "groupIds": []string{"g2", "g1"}, "provider": "demo"})
	if c != http.StatusOK {
		t.Fatalf("buyurtma: %d %v", c, b)
	}
	id := b["order"].(map[string]any)["id"].(string)
	do(t, h, teacher, "POST", "/api/billing/orders/"+id+"/demo-pay", nil)
	now := time.Now().UnixMilli()
	srv.store.mu.Lock()
	for _, g := range []string{"g1", "g2"} {
		if len(srv.store.coveringLocked(g, now)) != 1 {
			t.Errorf("%s qamralmadi", g)
		}
	}
	if len(srv.store.coveringLocked("g3", now)) != 0 {
		t.Error("begona guruh qamraldi")
	}
	srv.store.mu.Unlock()
	// Ikkinchi kurs bitta kurslik tarifga sig'maydi
	if c, _ := do(t, h, teacher, "POST", "/api/groups/g3/courses", map[string]any{"title": "Fizika"}); c != http.StatusPaymentRequired {
		t.Fatalf("ikkinchi kurs ochildi: %d", c)
	}
}

func TestTrialWeek(t *testing.T) {
	srv, h := newBillingServer(t)
	newcomer(srv)
	_, b := do(t, h, teacher, "GET", "/api/billing", nil)
	if b["scanMax"].(float64) != float64(TrialPlan.Scans) {
		t.Fatalf("yangi o'qituvchiga skaner ochiq emas: %v", b["scanMax"])
	}
	// AI skanerdan boshlangan hafta: guruh keyin, birinchi darsda biriktiriladi
	me := Identity{StudentID: "dev-teacher"}
	now := time.Now().UnixMilli()
	srv.store.mu.Lock()
	sub := srv.store.startTrialLocked(me, "", now)
	until := sub.Until
	srv.store.mu.Unlock()
	if got := (until - now) / 86400000; got != trialDays {
		t.Fatalf("bepul hafta %d kun", got)
	}
	_, cr := do(t, h, teacher, "POST", "/api/groups/g3/courses", map[string]any{"title": "Fizika"})
	id := cr["course"].(map[string]any)["id"].(string)
	step := map[string]any{"steps": []map[string]any{{"kind": "lesson", "title": "1-dars", "body": "Matn"}}}
	if c, b := do(t, h, teacher, "PUT", "/api/courses/"+id, step); c != http.StatusOK {
		t.Fatalf("dars: %d %v", c, b)
	}
	if len(sub.GroupIDs) != 1 || sub.GroupIDs[0] != "g3" || sub.Until != until {
		t.Fatalf("biriktirilmadi yoki uzaydi: %+v", sub)
	}
	// Hafta tugadi: yangi dars qo'shilmaydi, nomini o'zgartirish ochiq
	srv.store.mu.Lock()
	sub.Until = now - 1
	steps := srv.store.Data.Courses[id].Steps
	srv.store.mu.Unlock()
	more := []any{steps[0], map[string]any{"kind": "lesson", "title": "2-dars", "body": "Matn"}}
	if c, _ := do(t, h, teacher, "PUT", "/api/courses/"+id, map[string]any{"steps": more}); c != http.StatusPaymentRequired {
		t.Fatalf("obunasiz dars qo'shildi: %d", c)
	}
	if c, _ := do(t, h, teacher, "PUT", "/api/courses/"+id, map[string]any{"title": "Fizika 2"}); c != http.StatusOK {
		t.Fatalf("tahrirlash yopilib qoldi: %d", c)
	}
}
