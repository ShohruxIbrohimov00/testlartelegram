package main

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

// lastLessonDate: oxirgi 7 kun ichida shu hafta kunlaridan biri (bugun ham bo'lishi mumkin)
func lastLessonDate(days ...int) string {
	now := time.Now().In(uzTime)
	for i := 0; i < 7; i++ {
		d := now.AddDate(0, 0, -i)
		for _, x := range days {
			if isoDay(d) == x {
				return dateKey(d)
			}
		}
	}
	return ""
}

// clearCRM: demo CRM ma'lumotlarisiz toza holat
func clearCRM(srv *Server) {
	srv.store.mu.Lock()
	srv.store.Data.Crm, srv.store.Data.Att = map[string]*CenterCRM{}, map[string]*AttSheet{}
	srv.store.mu.Unlock()
}

func TestCRMFeesPaymentsAndDebt(t *testing.T) {
	srv, _ := newTestServer(t)
	clearCRM(srv)
	h := srv.routes()
	// O'qituvchi moliyani ko'rmaydi
	if c, _ := do(t, h, student("t1"), "GET", "/api/centers/c1/crm", nil); c != http.StatusForbidden {
		t.Fatalf("o'qituvchi moliyani ko'rdi: %d", c)
	}
	// g1 narxi 500 000 — joriy oy hisoblari darhol yoziladi
	if c, b := do(t, h, teacher, "POST", "/api/centers/c1/crm/fees", map[string]any{"groupId": "g1", "fee": 500000}); c != http.StatusOK {
		t.Fatalf("narx: %d %v", c, b)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/crm/fees", map[string]any{"groupId": "g3", "fee": 1}); c != http.StatusNotFound {
		t.Fatalf("markazdan tashqari guruh: %d", c)
	}
	c, b := do(t, h, teacher, "GET", "/api/centers/c1/crm", nil)
	if c != http.StatusOK {
		t.Fatalf("crm: %d %v", c, b)
	}
	sum := b["summary"].(map[string]any)
	members := len(srv.store.groupMembersLocked("g1"))
	if int(sum["expected"].(float64)) != members*500000 || int(sum["debtors"].(float64)) != members {
		// faqat g1 narxi bor
		t.Fatalf("hisob: %v, a'zolar %d", sum, members)
	}
	sid := firstMemberOnlyOf(srv, "g1")

	// Chegirma 20% — keyingi oy uchun; joriy oy hisobi o'zgarmaydi
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/crm/students/"+sid, map[string]any{"discount": 20, "phone": "+998901234567"}); c != http.StatusOK {
		t.Fatalf("chegirma: %d", c)
	}
	// To'lov: 300 000 — qarz 200 000
	c, b = do(t, h, teacher, "POST", "/api/centers/c1/crm/payments", map[string]any{"studentId": sid, "amount": 300000, "method": "cash"})
	if c != http.StatusOK || int(b["money"].(map[string]any)["balance"].(float64)) != -200000 {
		t.Fatalf("to'lov: %d %v", c, b)
	}
	pid := b["payment"].(map[string]any)["id"].(string)
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/crm/payments", map[string]any{"studentId": sid, "amount": 1, "method": "bitcoin"}); c != http.StatusBadRequest {
		t.Fatalf("noma'lum usul: %d", c)
	}
	// Eslatma: faqat qarzdorlar, bir kunda bir marta
	c, b = do(t, h, teacher, "POST", "/api/centers/c1/crm/remind", map[string]any{"studentIds": []string{sid}})
	if c != http.StatusOK || b["students"].(float64) != 1 {
		t.Fatalf("eslatma: %d %v", c, b)
	}
	if _, b := do(t, h, teacher, "POST", "/api/centers/c1/crm/remind", map[string]any{"studentIds": []string{sid}}); b["skipped"].(float64) != 1 {
		t.Fatalf("ikkinchi eslatma: %v", b)
	}
	// Bekor qilish — qarz qaytadi
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/crm/payments/"+pid+"/cancel", map[string]any{"reason": "xato summa"}); c != http.StatusOK {
		t.Fatalf("bekor: %d", c)
	}
	c, b = do(t, h, teacher, "GET", "/api/centers/c1/crm/students/"+sid, nil)
	if c != http.StatusOK || int(b["money"].(map[string]any)["balance"].(float64)) != -500000 || len(b["ledger"].([]any)) != 2 {
		t.Fatalf("hisob varag'i: %d %v", c, b)
	}
	// Shu oyni to'xtatish — hisob o'chadi, qarz 0
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/crm/students/"+sid, map[string]any{"pause": true}); c != http.StatusOK {
		t.Fatalf("to'xtatish: %d", c)
	}
	_, b = do(t, h, teacher, "GET", "/api/centers/c1/crm/students/"+sid, nil)
	if int(b["money"].(map[string]any)["balance"].(float64)) != 0 {
		t.Fatalf("to'xtatilgan oy: %v", b["money"])
	}
	// Hisobni qo'lda o'zgartirish
	if c, b := do(t, h, teacher, "POST", "/api/centers/c1/crm/charges", map[string]any{"studentId": sid, "groupId": "g1", "month": monthOf(time.Now()), "amount": 100000}); c != http.StatusOK || int(b["money"].(map[string]any)["balance"].(float64)) != -100000 {
		t.Fatalf("qo'lda hisob: %d %v", c, b)
	}
}

func TestFmtSumAndMonth(t *testing.T) {
	if fmtSum(1250000) != "1 250 000 so'm" || fmtSum(500) != "500 so'm" {
		t.Fatal(fmtSum(1250000))
	}
	if monthLabel("2026-12") != "Dekabr 2026" {
		t.Fatal(monthLabel("2026-12"))
	}
}

func TestAttendanceSheetAndCheckin(t *testing.T) {
	srv, _ := newTestServer(t)
	clearCRM(srv)
	h := srv.routes()
	date := lastLessonDate(1, 3, 5) // l1: g1, Du/Cho/Ju
	base := "/api/centers/c1/attendance/l1/" + date
	// Kun ro'yxati
	c, b := do(t, h, teacher, "GET", "/api/centers/c1/attendance?date="+date, nil)
	if c != http.StatusOK || len(b["lessons"].([]any)) == 0 {
		t.Fatalf("kun: %d %v", c, b)
	}
	// Boshqa guruh o'qituvchisi (t1 — g4) g1 davomatini belgilay olmaydi
	if c, _ := do(t, h, student("t1"), "POST", base, map[string]any{"marks": map[string]string{}}); c != http.StatusForbidden {
		t.Fatalf("begona o'qituvchi: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/centers/c1/attendance/l3/"+lastLessonDate(1, 3, 5), map[string]any{}); c != http.StatusNotFound && c != http.StatusOK {
		t.Fatalf("noto'g'ri kun: %d", c)
	}
	members := srv.store.groupMembersLocked("g1")
	a, bb := members[0], members[1]
	// Kod ochish
	c, b = do(t, h, teacher, "POST", base, map[string]any{"code": true, "marks": map[string]string{a: "present"}})
	if c != http.StatusOK {
		t.Fatalf("kod: %d %v", c, b)
	}
	code := b["sheet"].(map[string]any)["code"].(string)
	if len(code) != 4 {
		t.Fatalf("kod: %q", code)
	}
	// O'quvchi ochiq davomatni ko'radi va kod bilan belgilaydi
	if c, _ := do(t, h, student(bb), "GET", "/api/me/checkin", nil); c != http.StatusOK {
		t.Fatalf("checkin ro'yxati: %d", c)
	}
	if c, _ := do(t, h, student(bb), "POST", "/api/checkin", map[string]any{"code": "0000"}); c != http.StatusBadRequest {
		t.Fatalf("noto'g'ri kod: %d", c)
	}
	if c, b := do(t, h, student(bb), "POST", "/api/checkin", map[string]any{"code": code}); c != http.StatusOK || (b["status"] != "present" && b["status"] != "late") {
		t.Fatalf("checkin: %d %v", c, b)
	}
	// Yopish: belgilanmaganlar — kelmadi; ota-onaga xabar (ota-onasi borlarga)
	c, b = do(t, h, teacher, "POST", base, map[string]any{"close": true})
	if c != http.StatusOK {
		t.Fatalf("yopish: %d %v", c, b)
	}
	sh := srv.store.Data.Att[attKey("c1", "l1", date)]
	if !sh.Closed || sh.Marks[a] != "present" || len(sh.Marks) != len(members) {
		t.Fatalf("varaq: closed=%v marks=%d/%d", sh.Closed, len(sh.Marks), len(members))
	}
	absent := 0
	for _, m := range sh.Marks {
		if m == AttAbsent {
			absent++
		}
	}
	if absent != len(members)-2 || sh.Code != "" {
		t.Fatalf("kelmaganlar: %d", absent)
	}
	// Statistika
	st := srv.store.attStatsLocked("c1", "2000-01-01")
	if st[a].Pct == nil || *st[a].Pct != 100 || st[members[2]].Streak != 1 {
		t.Fatalf("statistika: %+v %+v", st[a], st[members[2]])
	}
	// Kelajakdagi sana — rad
	future := dateKey(time.Now().AddDate(0, 0, 7))
	if c, _ := do(t, h, teacher, "GET", "/api/centers/c1/attendance?date="+future, nil); c != http.StatusBadRequest {
		t.Fatalf("kelajak: %d", c)
	}
	// Panelda davomat foizi
	_, ov := do(t, h, teacher, "GET", "/api/centers/c1/overview", nil)
	if ov["att"] == nil {
		t.Fatalf("panelda davomat yo'q: %v", ov["att"])
	}
	_ = strings.Contains
}

func TestCRMTickChargesAndReminders(t *testing.T) {
	srv, _ := newTestServer(t)
	clearCRM(srv)
	srv.store.mu.Lock()
	crm := srv.store.crmLocked("c1")
	crm.Fees["g2"] = 400000
	crm.RemindDay = 1
	srv.store.mu.Unlock()
	now := time.Date(2026, 12, 10, 11, 0, 0, 0, uzTime)
	before := len(srv.store.Data.TgLogs)
	srv.crmTick(now)
	srv.store.mu.RLock()
	n := len(crm.Charges[monthOf(now)])
	srv.store.mu.RUnlock()
	if n != len(srv.store.groupMembersLocked("g2")) {
		t.Fatalf("hisoblar: %d", n)
	}
	sent := len(srv.store.Data.TgLogs) - before
	srv.crmTick(now.Add(time.Hour)) // shu kuni qayta yuborilmaydi
	if len(srv.store.Data.TgLogs)-before != sent {
		t.Fatal("eslatma ikki marta")
	}
	// Kechasi eslatma yo'q
	srv.crmTick(time.Date(2026, 12, 20, 23, 0, 0, 0, uzTime))
	if len(srv.store.Data.TgLogs)-before != sent {
		t.Fatal("tunda eslatma")
	}
}

func TestDemoCRM(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	c, b := do(t, h, teacher, "GET", "/api/centers/c1/crm", nil)
	if c != http.StatusOK || b["summary"].(map[string]any)["debtors"].(float64) == 0 {
		t.Fatalf("demo crm: %d %v", c, b["summary"])
	}
	_, ov := do(t, h, teacher, "GET", "/api/centers/c1/overview", nil)
	if ov["money"] == nil || ov["att"] == nil {
		t.Fatalf("panel: %v %v", ov["money"], ov["att"])
	}
}
