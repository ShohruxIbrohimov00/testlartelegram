//go:build billing

package main

import (
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"
)

// Payme (Paycom) Merchant API: Payme serveri bizning /api/pay/payme manzilimizga JSON-RPC yuboradi.
// Hujjat: https://developer.help.paycom.uz — usullar: CheckPerformTransaction, CreateTransaction,
// PerformTransaction, CancelTransaction, CheckTransaction, GetStatement.
// Hisob maydoni: account.order_id. Summa tiyinda (so'm × 100).
// Kassa sozlamasida endpoint: https://<domen>/api/pay/payme

const paymeTimeout = 12 * time.Hour // yaratilgan, lekin bajarilmagan tranzaksiya shu vaqtdan keyin bekor

// Payme xato kodlari
const (
	paymeErrAuth       = -32504
	paymeErrMethod     = -32601
	paymeErrParse      = -32700
	paymeErrAmount     = -31001
	paymeErrNotFound   = -31003
	paymeErrCantCancel = -31007
	paymeErrCantDo     = -31008
	paymeErrOrder      = -31050 // -31050..-31099: hisob (buyurtma) xatolari
	paymeErrOrderBusy  = -31051
)

func paymeCheckoutURL(c PayConfig, o *Order) string {
	params := fmt.Sprintf("m=%s;ac.order_id=%s;a=%d", c.PaymeMerchant, o.ID, o.Amount*100)
	if c.ReturnURL != "" {
		params += ";c=" + c.ReturnURL
	}
	host := "https://checkout.paycom.uz/"
	if c.PaymeTest {
		host = "https://checkout.test.paycom.uz/"
	}
	return host + base64.StdEncoding.EncodeToString([]byte(params))
}

type paymeReq struct {
	ID     json.RawMessage `json:"id"`
	Method string          `json:"method"`
	Params struct {
		ID      string `json:"id"`
		Time    int64  `json:"time"`
		Amount  int64  `json:"amount"`
		Reason  *int   `json:"reason"`
		From    int64  `json:"from"`
		To      int64  `json:"to"`
		Account struct {
			OrderID string `json:"order_id"`
		} `json:"account"`
	} `json:"params"`
}

type paymeError struct {
	Code    int               `json:"code"`
	Message map[string]string `json:"message"`
	Data    string            `json:"data,omitempty"`
}

func perr(code int, uz, data string) *paymeError {
	return &paymeError{Code: code, Message: map[string]string{"uz": uz, "ru": uz, "en": uz}, Data: data}
}

// POST /api/pay/payme
func (s *Server) handlePayme(w http.ResponseWriter, r *http.Request) {
	var req paymeReq
	reply := func(result any, e *paymeError) {
		out := map[string]any{"jsonrpc": "2.0", "id": req.ID}
		if e != nil {
			out["error"] = e
		} else {
			out["result"] = result
		}
		writeJSON(w, http.StatusOK, out) // Payme har doim 200 kutadi
	}
	if !s.paymeAuthorized(r) {
		reply(nil, perr(paymeErrAuth, "Ruxsat yo'q", ""))
		return
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		reply(nil, perr(paymeErrParse, "JSON xato", ""))
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	result, e := s.paymeDispatchLocked(&req, time.Now().UnixMilli())
	if e != nil && e.Code != paymeErrNotFound && e.Code != paymeErrOrder {
		log.Printf("[payme] %s: %d %s", req.Method, e.Code, e.Message["uz"])
	}
	reply(result, e)
}

func (s *Server) paymeAuthorized(r *http.Request) bool {
	if !s.pay.Payme() {
		return false
	}
	h := r.Header.Get("Authorization")
	raw, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(h, "Basic "))
	if err != nil || !strings.HasPrefix(h, "Basic ") {
		return false
	}
	_, key, _ := strings.Cut(string(raw), ":")
	return subtle.ConstantTimeCompare([]byte(key), []byte(s.pay.PaymeKey)) == 1
}

// paymeOrderLocked: buyurtma va summani tekshiradi
func (s *Server) paymeOrderLocked(orderID string, amount int64) (*Order, *paymeError) {
	o := s.store.Data.Orders[orderID]
	if o == nil || o.Provider != "payme" {
		return nil, perr(paymeErrOrder, "Buyurtma topilmadi", "order_id")
	}
	if int64(o.Amount)*100 != amount {
		return nil, perr(paymeErrAmount, "Summa noto'g'ri", "amount")
	}
	if o.Status != OrderPending {
		return nil, perr(paymeErrOrder, "Buyurtma to'langan yoki bekor qilingan", "order_id")
	}
	return o, nil
}

func (s *Server) paymeTxLocked(txID string) *Order {
	for _, o := range s.store.Data.Orders {
		if o.PaymeTx == txID && txID != "" {
			return o
		}
	}
	return nil
}

func paymeTxView(o *Order) map[string]any {
	return map[string]any{
		"create_time": o.PaymeCreate, "perform_time": o.PaymePerform, "cancel_time": o.PaymeCancel,
		"transaction": o.ID, "state": o.PaymeState, "reason": o.PaymeReason,
	}
}

func (s *Server) paymeCancelLocked(o *Order, reason int, now int64) {
	if o.PaymeState == 2 {
		o.PaymeState = -2
	} else {
		o.PaymeState = -1
	}
	o.PaymeCancel = now
	o.PaymeReason = &reason
	if o.Status == OrderPending {
		o.Status = OrderCancelled
	}
	s.store.touch("order", o.ID)
}

func (s *Server) paymeDispatchLocked(req *paymeReq, now int64) (any, *paymeError) {
	p := req.Params
	switch req.Method {
	case "CheckPerformTransaction":
		o, e := s.paymeOrderLocked(p.Account.OrderID, p.Amount)
		if e != nil {
			return nil, e
		}
		if o.PaymeTx != "" && o.PaymeState == 1 {
			return nil, perr(paymeErrOrderBusy, "Buyurtma bo'yicha to'lov kutilmoqda", "order_id")
		}
		return map[string]any{"allow": true}, nil

	case "CreateTransaction":
		if o := s.paymeTxLocked(p.ID); o != nil {
			if o.PaymeState != 1 {
				return nil, perr(paymeErrCantDo, "Tranzaksiyani bajarib bo'lmaydi", "")
			}
			if now-o.PaymeCreate > paymeTimeout.Milliseconds() {
				s.paymeCancelLocked(o, 4, now)
				return nil, perr(paymeErrCantDo, "Tranzaksiya muddati o'tgan", "")
			}
			return map[string]any{"create_time": o.PaymeCreate, "transaction": o.ID, "state": o.PaymeState}, nil
		}
		o, e := s.paymeOrderLocked(p.Account.OrderID, p.Amount)
		if e != nil {
			return nil, e
		}
		if o.PaymeTx != "" && o.PaymeState == 1 { // boshqa tranzaksiya kutilmoqda
			return nil, perr(paymeErrOrderBusy, "Buyurtma bo'yicha to'lov kutilmoqda", "order_id")
		}
		o.PaymeTx, o.PaymeState, o.PaymeCreate = p.ID, 1, now
		o.PaymePerform, o.PaymeCancel, o.PaymeReason = 0, 0, nil
		s.store.touch("order", o.ID)
		return map[string]any{"create_time": o.PaymeCreate, "transaction": o.ID, "state": 1}, nil

	case "PerformTransaction":
		o := s.paymeTxLocked(p.ID)
		if o == nil {
			return nil, perr(paymeErrNotFound, "Tranzaksiya topilmadi", "")
		}
		switch o.PaymeState {
		case 2:
			return map[string]any{"transaction": o.ID, "perform_time": o.PaymePerform, "state": 2}, nil
		case 1:
			if now-o.PaymeCreate > paymeTimeout.Milliseconds() {
				s.paymeCancelLocked(o, 4, now)
				return nil, perr(paymeErrCantDo, "Tranzaksiya muddati o'tgan", "")
			}
			o.PaymeState, o.PaymePerform = 2, now
			sub := s.store.activateOrderLocked(o, now)
			s.bot.NotifyPaid(*o, *sub)
			return map[string]any{"transaction": o.ID, "perform_time": o.PaymePerform, "state": 2}, nil
		}
		return nil, perr(paymeErrCantDo, "Tranzaksiya bekor qilingan", "")

	case "CancelTransaction":
		o := s.paymeTxLocked(p.ID)
		if o == nil {
			return nil, perr(paymeErrNotFound, "Tranzaksiya topilmadi", "")
		}
		switch o.PaymeState {
		case 1:
			reason := 0
			if p.Reason != nil {
				reason = *p.Reason
			}
			s.paymeCancelLocked(o, reason, now)
		case 2:
			// Obuna allaqachon berilgan — bajarilgan to'lov bekor qilinmaydi
			return nil, perr(paymeErrCantCancel, "Xizmat ko'rsatilgan, to'lovni bekor qilib bo'lmaydi", "")
		}
		return map[string]any{"transaction": o.ID, "cancel_time": o.PaymeCancel, "state": o.PaymeState}, nil

	case "CheckTransaction":
		o := s.paymeTxLocked(p.ID)
		if o == nil {
			return nil, perr(paymeErrNotFound, "Tranzaksiya topilmadi", "")
		}
		return paymeTxView(o), nil

	case "GetStatement":
		list := []map[string]any{}
		for _, o := range s.store.Data.Orders {
			if o.PaymeTx == "" || o.PaymeCreate < p.From || o.PaymeCreate > p.To {
				continue
			}
			v := paymeTxView(o)
			v["id"], v["time"], v["amount"] = o.PaymeTx, o.PaymeCreate, int64(o.Amount)*100
			v["account"] = map[string]string{"order_id": o.ID}
			list = append(list, v)
		}
		return map[string]any{"transactions": list}, nil
	}
	return nil, perr(paymeErrMethod, "Usul topilmadi", req.Method)
}
