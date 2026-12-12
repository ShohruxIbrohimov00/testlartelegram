package main

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// newBillingServer: demo server, to'lov kalitlari bilan, barcha yo'llar (routes)
func newBillingServer(t *testing.T) (*Server, http.Handler) {
	t.Helper()
	srv, _ := newTestServer(t)
	srv.pay = PayConfig{
		PaymeMerchant: "m1", PaymeKey: "secret-payme",
		ClickService: "11", ClickMerchant: "22", ClickSecret: "secret-click",
	}
	return srv, srv.routes()
}

func activeTestBody(groups ...string) map[string]any {
	return map[string]any{
		"test": map[string]any{"title": "Obuna testi", "groupIds": groups, "durationMin": 10, "status": "active", "mode": "questions"},
		"bank": []map[string]any{{"id": "x1", "text": "2+2?", "options": []string{"3", "4"}, "correct": 1}},
	}
}

func TestTrialAndMonthlyLimit(t *testing.T) {
	srv, h := newBillingServer(t)
	srv.store.mu.Lock()
	delete(srv.store.Data.Subscriptions, "dev-teacher") // yangi o'qituvchi
	for i := range srv.store.Data.Groups {
		if srv.store.Data.Groups[i].ID == "g7" {
			srv.store.Data.Groups[i].Subject = "Matematika"
		}
	}
	srv.store.mu.Unlock()

	// Qoralama — bepul, sinov boshlanmaydi
	draft := activeTestBody("g1")
	draft["test"].(map[string]any)["status"] = "draft"
	if c, b := do(t, h, teacher, "POST", "/api/tests", draft); c != http.StatusCreated {
		t.Fatalf("qoralama: %d %v", c, b)
	}
	if srv.store.Data.Subscriptions["dev-teacher"] != nil {
		t.Fatal("qoralama sinovni boshlab yubordi")
	}

	// Birinchi chiqarilgan test — sinov avtomatik boshlanadi (1 guruh)
	if c, b := do(t, h, teacher, "POST", "/api/tests", activeTestBody("g7")); c != http.StatusCreated {
		t.Fatalf("sinovdagi test: %d %v", c, b)
	}
	sub := srv.store.Data.Subscriptions["dev-teacher"]
	if sub == nil || sub.Plan != PlanTrial || !sub.TrialUsed || len(sub.GroupIDs) != 1 || sub.GroupIDs[0] != "g7" {
		t.Fatalf("sinov: %+v", sub)
	}
	if sub.Usage["trial"] != 1 {
		t.Fatalf("limit hisoblanmadi: %v", sub.Usage)
	}
	// Ikkinchi guruh sinovga kirmaydi
	if c, _ := do(t, h, teacher, "POST", "/api/tests", activeTestBody("g1")); c != http.StatusPaymentRequired {
		t.Fatalf("qamralmagan guruhga test chiqdi: %d", c)
	}
	// Oylik limit
	srv.store.mu.Lock()
	sub.Usage["trial"] = TrialPlan.Tests
	srv.store.mu.Unlock()
	c, b := do(t, h, teacher, "POST", "/api/tests", activeTestBody("g7"))
	if c != http.StatusPaymentRequired || !strings.Contains(fmt.Sprint(b["error"]), "tugadi") {
		t.Fatalf("limit ishlamadi: %d %v", c, b)
	}
	// Sinov tugagach — yana bepul sinov berilmaydi
	srv.store.mu.Lock()
	sub.Until = time.Now().UnixMilli() - 1
	sub.Usage = map[string]int{}
	srv.store.mu.Unlock()
	if c, _ := do(t, h, teacher, "POST", "/api/tests", activeTestBody("g7")); c != http.StatusPaymentRequired {
		t.Fatalf("tugagan sinovda test chiqdi: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/billing/trial", map[string]any{"groupId": "g1"}); c != http.StatusConflict {
		t.Fatalf("sinov ikkinchi marta berildi: %d", c)
	}
}

func TestDraftChargedOnceWhenStarted(t *testing.T) {
	srv, h := newBillingServer(t)
	month := monthKey(time.Now().UnixMilli())
	used := func() int { return srv.store.Data.Subscriptions["dev-teacher"].Usage[month] }
	start := used()
	draft := activeTestBody("g1")
	draft["test"].(map[string]any)["status"] = "draft"
	_, b := do(t, h, teacher, "POST", "/api/tests", draft)
	id := b["id"].(string)
	if used() != start {
		t.Fatal("qoralama limitdan yedi")
	}
	if c, b := do(t, h, teacher, "POST", "/api/tests/"+id+"/library", map[string]any{"on": true}); c != http.StatusOK {
		t.Fatalf("kutubxona: %d %v", c, b)
	}
	if used() != start+1 {
		t.Fatalf("kutubxonaga chiqqan qoralama hisoblanmadi: %d", used())
	}
	if c, b := do(t, h, teacher, "POST", "/api/tests/"+id+"/start", nil); c != http.StatusOK {
		t.Fatalf("boshlash: %d %v", c, b)
	}
	if used() != start+1 {
		t.Fatalf("bitta test ikki marta hisoblandi: %d", used())
	}
}

func TestOrderAndDemoPay(t *testing.T) {
	srv, h := newBillingServer(t)
	if c, _ := do(t, h, teacher, "POST", "/api/billing/order", map[string]any{"plan": "course", "groupIds": []string{"g1", "g2"}, "provider": "payme"}); c != http.StatusBadRequest {
		t.Fatalf("tarif limitidan ko'p guruh: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/billing/order", map[string]any{"plan": "trial", "groupIds": []string{"g1"}, "provider": "payme"}); c != http.StatusBadRequest {
		t.Fatalf("sinovni sotib olish: %d", c)
	}
	c, b := do(t, h, teacher, "POST", "/api/billing/order", map[string]any{"plan": "course2", "groupIds": []string{"g7", "g1"}, "provider": "demo"})
	if c != http.StatusOK {
		t.Fatalf("buyurtma: %d %v", c, b)
	}
	id := b["order"].(map[string]any)["id"].(string)
	before := srv.store.Data.Subscriptions["dev-teacher"].Until
	if c, b := do(t, h, teacher, "POST", "/api/billing/orders/"+id+"/demo-pay", nil); c != http.StatusOK || b["active"] != true {
		t.Fatalf("demo to'lov: %d %v", c, b)
	}
	sub := srv.store.Data.Subscriptions["dev-teacher"]
	// Pro (100 ming) qolgan 18 kuni «Ikki kurs» (200 ming) tarifida 9 kun bo'ladi, ustiga 30 kun
	now := time.Now().UnixMilli()
	if left := (sub.Until - now) / 3600000; sub.Plan != PlanCourse2 || len(sub.GroupIDs) != 2 || left < 39*24-2 || left > 39*24 {
		t.Fatalf("obuna: %+v (oldin %d, qoldi %d soat)", sub, before, left)
	}
	// Eski tarif endi sotilmaydi
	if c, _ := do(t, h, teacher, "POST", "/api/billing/order", map[string]any{"plan": "pro", "groupIds": []string{"g1"}, "provider": "demo"}); c != http.StatusBadRequest {
		t.Fatalf("eski tarif sotildi: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/billing/orders/"+id+"/demo-pay", nil); c != http.StatusNotFound {
		t.Fatalf("ikki marta to'landi: %d", c)
	}
}

// ===================== Payme =====================

func payme(t *testing.T, h http.Handler, key, method string, params map[string]any) map[string]any {
	t.Helper()
	body, _ := json.Marshal(map[string]any{"id": 7, "method": method, "params": params})
	req := httptest.NewRequest("POST", "/api/pay/payme", strings.NewReader(string(body)))
	req.Header.Set("Authorization", "Basic "+base64.StdEncoding.EncodeToString([]byte("Paycom:"+key)))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("payme http %d", rec.Code)
	}
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return out
}

func errCode(out map[string]any) int {
	if e, ok := out["error"].(map[string]any); ok {
		return int(e["code"].(float64))
	}
	return 0
}

func newOrder(t *testing.T, h http.Handler, provider string) (string, int) {
	t.Helper()
	c, b := do(t, h, teacher, "POST", "/api/billing/order", map[string]any{"plan": "course", "groupIds": []string{"g7"}, "provider": provider})
	if c != http.StatusOK {
		t.Fatalf("buyurtma: %d %v", c, b)
	}
	o := b["order"].(map[string]any)
	if b["payUrl"] == "" {
		t.Fatal("payUrl bo'sh")
	}
	return o["id"].(string), int(o["amount"].(float64))
}

func TestPaymeFlow(t *testing.T) {
	srv, h := newBillingServer(t)
	id, amount := newOrder(t, h, "payme")
	tiyin := amount * 100
	acc := map[string]any{"order_id": id}

	if out := payme(t, h, "wrong", "CheckPerformTransaction", map[string]any{"amount": tiyin, "account": acc}); errCode(out) != paymeErrAuth {
		t.Fatalf("noto'g'ri kalit: %v", out)
	}
	if out := payme(t, h, "secret-payme", "CheckPerformTransaction", map[string]any{"amount": tiyin + 100, "account": acc}); errCode(out) != paymeErrAmount {
		t.Fatalf("noto'g'ri summa: %v", out)
	}
	if out := payme(t, h, "secret-payme", "CheckPerformTransaction", map[string]any{"amount": tiyin, "account": map[string]any{"order_id": "nope"}}); errCode(out) != paymeErrOrder {
		t.Fatalf("yo'q buyurtma: %v", out)
	}
	if out := payme(t, h, "secret-payme", "CheckPerformTransaction", map[string]any{"amount": tiyin, "account": acc}); errCode(out) != 0 {
		t.Fatalf("check: %v", out)
	}
	now := time.Now().UnixMilli()
	create := map[string]any{"id": "tx1", "time": now, "amount": tiyin, "account": acc}
	if out := payme(t, h, "secret-payme", "CreateTransaction", create); errCode(out) != 0 {
		t.Fatalf("create: %v", out)
	}
	if out := payme(t, h, "secret-payme", "CreateTransaction", create); errCode(out) != 0 { // takror — o'sha javob
		t.Fatalf("create takror: %v", out)
	}
	other := map[string]any{"id": "tx2", "time": now, "amount": tiyin, "account": acc}
	if out := payme(t, h, "secret-payme", "CreateTransaction", other); errCode(out) != paymeErrOrderBusy {
		t.Fatalf("ikkinchi tranzaksiya: %v", out)
	}
	out := payme(t, h, "secret-payme", "PerformTransaction", map[string]any{"id": "tx1"})
	if errCode(out) != 0 || out["result"].(map[string]any)["state"].(float64) != 2 {
		t.Fatalf("perform: %v", out)
	}
	srv.store.mu.RLock()
	o := srv.store.Data.Orders[id]
	sub := srv.store.Data.Subscriptions["dev-teacher"]
	srv.store.mu.RUnlock()
	if o.Status != OrderPaid || sub.Plan != PlanCourse || sub.GroupIDs[0] != "g7" {
		t.Fatalf("to'lovdan keyin: %+v %+v", o, sub)
	}
	if out := payme(t, h, "secret-payme", "PerformTransaction", map[string]any{"id": "tx1"}); errCode(out) != 0 {
		t.Fatalf("perform takror: %v", out)
	}
	if out := payme(t, h, "secret-payme", "CancelTransaction", map[string]any{"id": "tx1", "reason": 5}); errCode(out) != paymeErrCantCancel {
		t.Fatalf("bajarilganni bekor qilish: %v", out)
	}
	out = payme(t, h, "secret-payme", "CheckTransaction", map[string]any{"id": "tx1"})
	if out["result"].(map[string]any)["state"].(float64) != 2 {
		t.Fatalf("check tx: %v", out)
	}
	out = payme(t, h, "secret-payme", "GetStatement", map[string]any{"from": now - 1000, "to": now + 60000})
	if n := len(out["result"].(map[string]any)["transactions"].([]any)); n != 1 {
		t.Fatalf("statement: %d", n)
	}

	// Bekor qilingan buyurtma
	id2, _ := newOrder(t, h, "payme")
	payme(t, h, "secret-payme", "CreateTransaction", map[string]any{"id": "tx3", "time": now, "amount": tiyin, "account": map[string]any{"order_id": id2}})
	out = payme(t, h, "secret-payme", "CancelTransaction", map[string]any{"id": "tx3", "reason": 3})
	if out["result"].(map[string]any)["state"].(float64) != -1 {
		t.Fatalf("cancel: %v", out)
	}
	if out := payme(t, h, "secret-payme", "PerformTransaction", map[string]any{"id": "tx3"}); errCode(out) != paymeErrCantDo {
		t.Fatalf("bekor qilinganni bajarish: %v", out)
	}
}

// ===================== Click =====================

func click(t *testing.T, h http.Handler, complete bool, form url.Values) map[string]any {
	t.Helper()
	path := "/api/pay/click/prepare"
	if complete {
		path = "/api/pay/click/complete"
	}
	req := httptest.NewRequest("POST", path, strings.NewReader(form.Encode()))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return out
}

func clickForm(orderID, amount, action, prepareID, secret string) url.Values {
	f := url.Values{
		"click_trans_id": {"555"}, "service_id": {"11"}, "click_paydoc_id": {"9"},
		"merchant_trans_id": {orderID}, "amount": {amount}, "action": {action},
		"error": {"0"}, "error_note": {"Success"}, "sign_time": {"2026-12-04 12:00:00"},
	}
	src := "555" + "11" + secret + orderID
	if action == "1" {
		f.Set("merchant_prepare_id", prepareID)
		src += prepareID
	}
	src += amount + action + "2026-12-04 12:00:00"
	f.Set("sign_string", md5hex(src))
	return f
}

func TestClickFlow(t *testing.T) {
	srv, h := newBillingServer(t)
	id, amount := newOrder(t, h, "click")
	amt := fmt.Sprintf("%d.00", amount)

	if out := click(t, h, false, clickForm(id, amt, "0", "", "bad")); out["error"].(float64) != clickErrSign {
		t.Fatalf("imzo: %v", out)
	}
	if out := click(t, h, false, clickForm(id, "1.00", "0", "", "secret-click")); out["error"].(float64) != clickErrAmount {
		t.Fatalf("summa: %v", out)
	}
	out := click(t, h, false, clickForm(id, amt, "0", "", "secret-click"))
	if out["error"].(float64) != clickOK || out["merchant_prepare_id"] != id {
		t.Fatalf("prepare: %v", out)
	}
	if out := click(t, h, true, clickForm(id, amt, "1", "wrong", "secret-click")); out["error"].(float64) != clickErrTx {
		t.Fatalf("noto'g'ri prepare_id: %v", out)
	}
	if out := click(t, h, true, clickForm(id, amt, "1", id, "secret-click")); out["error"].(float64) != clickOK {
		t.Fatalf("complete: %v", out)
	}
	srv.store.mu.RLock()
	paid := srv.store.Data.Orders[id].Status == OrderPaid && srv.store.Data.Subscriptions["dev-teacher"].Plan == PlanCourse
	srv.store.mu.RUnlock()
	if !paid {
		t.Fatal("to'lovdan keyin obuna yangilanmadi")
	}
	if out := click(t, h, true, clickForm(id, amt, "1", id, "secret-click")); out["error"].(float64) != clickErrPaid {
		t.Fatalf("takror complete: %v", out)
	}
}

// ===================== Saqlash va eslatma =====================

func TestSubscriptionPersistsAndReminds(t *testing.T) {
	path := filepath.Join(t.TempDir(), "b.db")
	s, err := NewStore(path, false, "")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UnixMilli()
	s.mu.Lock()
	s.Data.Subscriptions["u1"] = &Subscription{OwnerID: "u1", Plan: PlanPro, Until: now + 2*24*3600*1000,
		GroupIDs: []string{"g1"}, Usage: map[string]int{}, AiUsage: map[string]int{}}
	s.Data.Orders["1001"] = &Order{ID: "1001", OwnerID: "u1", Plan: PlanPro, Amount: 100000, Status: OrderPending}
	_ = s.save()
	bot := NewBotNotifier(s, nil, "")
	if !checkSubscriptionsLocked(s, bot, now) {
		t.Fatal("eslatma yuborilmadi")
	}
	if checkSubscriptionsLocked(s, bot, now) {
		t.Fatal("eslatma ikki marta")
	}
	s.Data.Subscriptions["u1"].Usage["2026-12"] = 5
	s.touch("subscription", "u1")
	s.mu.Unlock()
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}

	s2, err := NewStore(path, false, "")
	if err != nil {
		t.Fatal(err)
	}
	defer s2.Close()
	sub := s2.Data.Subscriptions["u1"]
	if sub == nil || !sub.Reminded || sub.Usage["2026-12"] != 5 || s2.Data.Orders["1001"] == nil {
		t.Fatalf("qayta ochilgandan keyin: %+v %v", sub, s2.Data.Orders)
	}
}
