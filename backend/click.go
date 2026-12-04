//go:build billing

package main

import (
	"crypto/md5"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
	"log"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"time"
)

// Click SHOP API: Click serveri ikki bosqichda form so'rov yuboradi.
//   Prepare  (action=0): /api/pay/click/prepare  — buyurtma va summa tekshiriladi
//   Complete (action=1): /api/pay/click/complete — to'lov yakunlandi (yoki xato bilan bekor)
// Imzo: md5(click_trans_id + service_id + SECRET_KEY + merchant_trans_id [+ merchant_prepare_id] + amount + action + sign_time)
// merchant_trans_id — bizning buyurtma ID.

const (
	clickOK          = 0
	clickErrSign     = -1
	clickErrAmount   = -2
	clickErrAction   = -3
	clickErrPaid     = -4
	clickErrNotFound = -5
	clickErrTx       = -6
	clickErrRequest  = -8
	clickErrCanceled = -9
)

func clickPayURL(c PayConfig, o *Order) string {
	q := url.Values{
		"service_id": {c.ClickService}, "merchant_id": {c.ClickMerchant},
		"amount": {strconv.Itoa(o.Amount)}, "transaction_param": {o.ID},
	}
	if c.ReturnURL != "" {
		q.Set("return_url", c.ReturnURL)
	}
	return "https://my.click.uz/services/pay?" + q.Encode()
}

func md5hex(s string) string {
	h := md5.Sum([]byte(s))
	return hex.EncodeToString(h[:])
}

// POST /api/pay/click/prepare va /api/pay/click/complete
func (s *Server) handleClick(complete bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		f := r.Form.Get
		resp := map[string]any{
			"click_trans_id": f("click_trans_id"), "merchant_trans_id": f("merchant_trans_id"),
		}
		reply := func(code int, note string) {
			resp["error"], resp["error_note"] = code, note
			if code != clickOK && code != clickErrNotFound {
				log.Printf("[click] complete=%v %s: %d %s", complete, f("merchant_trans_id"), code, note)
			}
			writeJSON(w, http.StatusOK, resp)
		}
		if !s.pay.Click() {
			reply(clickErrRequest, "Click ulanmagan")
			return
		}
		action := "0"
		if complete {
			action = "1"
		}
		if f("action") != action || f("click_trans_id") == "" || f("merchant_trans_id") == "" {
			reply(clickErrAction, "Action not found")
			return
		}
		signSrc := f("click_trans_id") + f("service_id") + s.pay.ClickSecret + f("merchant_trans_id")
		if complete {
			signSrc += f("merchant_prepare_id")
		}
		signSrc += f("amount") + f("action") + f("sign_time")
		if f("service_id") != s.pay.ClickService || subtle.ConstantTimeCompare([]byte(md5hex(signSrc)), []byte(f("sign_string"))) != 1 {
			reply(clickErrSign, "SIGN CHECK FAILED!")
			return
		}
		trans, _ := strconv.ParseInt(f("click_trans_id"), 10, 64)
		amount, err := strconv.ParseFloat(f("amount"), 64)
		if err != nil {
			reply(clickErrRequest, "Error in request from click")
			return
		}

		s.store.mu.Lock()
		defer s.store.mu.Unlock()
		o := s.store.Data.Orders[f("merchant_trans_id")]
		if o == nil || o.Provider != "click" {
			reply(clickErrNotFound, "Order does not exist")
			return
		}
		if math.Abs(amount-float64(o.Amount)) > 0.01 {
			reply(clickErrAmount, "Incorrect parameter amount")
			return
		}
		if o.Status == OrderPaid {
			reply(clickErrPaid, "Already paid")
			return
		}
		if o.Status == OrderCancelled {
			reply(clickErrCanceled, "Transaction cancelled")
			return
		}

		if !complete {
			o.ClickTrans = trans
			s.store.touch("order", o.ID)
			resp["merchant_prepare_id"] = o.ID
			reply(clickOK, "Success")
			return
		}
		if f("merchant_prepare_id") != o.ID || o.ClickTrans != trans {
			reply(clickErrTx, "Transaction does not exist")
			return
		}
		resp["merchant_confirm_id"] = o.ID
		if code, _ := strconv.Atoi(f("error")); code < 0 { // Click to'lovni amalga oshira olmadi
			o.Status = OrderCancelled
			s.store.touch("order", o.ID)
			reply(clickErrCanceled, fmt.Sprintf("Transaction cancelled (%d)", code))
			return
		}
		sub := s.store.activateOrderLocked(o, time.Now().UnixMilli())
		s.bot.NotifyPaid(*o, *sub)
		reply(clickOK, "Success")
	}
}
