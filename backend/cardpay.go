package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Kartaga qo'lda to'lov: foydalanuvchi kartaga o'tkazadi, chek rasmini yuklaydi,
// platforma admini (ADMIN_TG_IDS) tekshirib tasdiqlaydi — shundan keyin obuna yoqiladi.
// .env: PAY_CARD_NUMBER, PAY_CARD_HOLDER, ADMIN_TG_IDS (vergul bilan)

type CardInfo struct {
	Number string `json:"number"`
	Holder string `json:"holder"`
}

func cardInfo() *CardInfo {
	n := strings.ReplaceAll(os.Getenv("PAY_CARD_NUMBER"), " ", "")
	if n == "" {
		return nil
	}
	return &CardInfo{Number: n, Holder: os.Getenv("PAY_CARD_HOLDER")}
}

func cardEnabled() bool { return cardInfo() != nil }

func adminTgIDs() map[int64]bool {
	m := map[int64]bool{}
	for _, p := range strings.Split(os.Getenv("ADMIN_TG_IDS"), ",") {
		if id, err := strconv.ParseInt(strings.TrimSpace(p), 10, 64); err == nil && id != 0 {
			m[id] = true
		}
	}
	return m
}

func isPlatformAdmin(id Identity, devAuth bool) bool {
	if devAuth && id.DevTeacher {
		return true
	}
	return id.TgID != 0 && adminTgIDs()[id.TgID]
}

func receiptsDir() string {
	p := os.Getenv("DB_PATH")
	if p == "" {
		p = "data/testmarkaz.db"
	}
	return filepath.Join(filepath.Dir(p), "receipts")
}

func receiptPath(o *Order) string {
	return filepath.Join(receiptsDir(), o.ID+o.ReceiptExt)
}

func (s *Server) platformAdmin(h http.HandlerFunc) http.HandlerFunc {
	return s.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		if !isPlatformAdmin(identityFrom(r), s.auth.DevAuth) {
			writeErr(w, http.StatusForbidden, "Faqat platforma admini uchun")
			return
		}
		h(w, r)
	})
}

// POST /api/billing/orders/{id}/receipt — multipart "file": chek rasmi (JPG/PNG/WEBP, ≤ 8 MB)
func (s *Server) handleOrderReceipt(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	r.Body = http.MaxBytesReader(w, r.Body, 9<<20)
	if err := r.ParseMultipartForm(9 << 20); err != nil {
		writeErr(w, http.StatusBadRequest, "Rasm juda katta (8 MB gacha)")
		return
	}
	f, _, err := r.FormFile("file")
	if err != nil {
		writeErr(w, http.StatusBadRequest, "Chek rasmini tanlang")
		return
	}
	defer f.Close()
	data, _ := io.ReadAll(io.LimitReader(f, 8<<20))
	ext := ""
	switch ct := http.DetectContentType(data); ct {
	case "image/jpeg":
		ext = ".jpg"
	case "image/png":
		ext = ".png"
	case "image/webp":
		ext = ".webp"
	default:
		writeErr(w, http.StatusBadRequest, "Faqat rasm (JPG, PNG) yuklang")
		return
	}

	s.store.mu.Lock()
	o := s.store.Data.Orders[r.PathValue("id")]
	if o == nil || o.OwnerID != me.StudentID || o.Provider != "card" || o.Status != OrderPending {
		s.store.mu.Unlock()
		writeErr(w, http.StatusNotFound, "Buyurtma topilmadi")
		return
	}
	sum := sha256.Sum256(data)
	hash := hex.EncodeToString(sum[:])
	for _, x := range s.store.Data.Orders {
		if x.ID != o.ID && x.ReceiptHash == hash && x.Status != OrderCancelled {
			s.store.mu.Unlock()
			writeErr(w, http.StatusConflict, "Bu chek avval boshqa buyurtma uchun yuborilgan. Yangi to'lov chekini yuklang")
			return
		}
	}
	o.ReceiptHash = hash
	if err := os.MkdirAll(receiptsDir(), 0o755); err != nil {
		s.store.mu.Unlock()
		writeErr(w, http.StatusInternalServerError, "Saqlab bo'lmadi")
		return
	}
	if o.ReceiptExt != "" && o.ReceiptExt != ext {
		_ = os.Remove(receiptPath(o))
	}
	o.ReceiptExt = ext
	if err := os.WriteFile(receiptPath(o), data, 0o644); err != nil {
		s.store.mu.Unlock()
		writeErr(w, http.StatusInternalServerError, "Saqlab bo'lmadi")
		return
	}
	o.ReceiptAt = time.Now().UnixMilli()
	o.RejectNote = ""
	s.store.touch("order", o.ID)
	oc := *o
	owner := s.store.Data.Students
	name := oc.OwnerID
	for _, st := range owner {
		if st.ID == oc.OwnerID {
			name = st.Name
			break
		}
	}
	s.store.mu.Unlock()

	// Adminlarga xabar (chek rasmi bilan)
	if s.tg != nil {
		p, _ := GetPlan(oc.Plan)
		caption := fmt.Sprintf("💳 Yangi to'lov cheki №%s\n%s · %s tarifi · %s", oc.ID, name, p.Name, fmtSum(oc.Amount))
		link := ""
		if s.bot != nil && s.bot.miniAppLink != "" {
			link = s.bot.miniAppLink + "?startapp=admin"
		}
		for id := range adminTgIDs() {
			id := id
			s.tg.Queue(id, PrioHigh, "sendPhoto", func() error { return s.tg.SendPhoto(id, "chek"+ext, data, caption) })
			s.tg.Post(id, PrioHigh, "Tekshirib tasdiqlang 👇", "✅ To'lovlarni ochish", link)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"order": oc})
}

type payRow struct {
	Order     Order  `json:"order"`
	OwnerName string `json:"ownerName"`
	PlanName  string `json:"planName"`
}

// GET /api/admin/payments — chek yuklangan kartali buyurtmalar
func (s *Server) handleAdminPayments(w http.ResponseWriter, r *http.Request) {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	names := map[string]string{}
	for _, st := range s.store.Data.Students {
		names[st.ID] = st.Name
	}
	rows := []payRow{}
	for _, o := range s.store.Data.Orders {
		if o.Provider != "card" || o.ReceiptAt == 0 {
			continue
		}
		p, _ := GetPlan(o.Plan)
		rows = append(rows, payRow{Order: *o, OwnerName: names[o.OwnerID], PlanName: p.Name})
	}
	sort.Slice(rows, func(i, j int) bool {
		a, b := rows[i].Order, rows[j].Order
		if (a.Status == OrderPending) != (b.Status == OrderPending) {
			return a.Status == OrderPending
		}
		return a.ReceiptAt > b.ReceiptAt
	})
	if len(rows) > 60 {
		rows = rows[:60]
	}
	writeJSON(w, http.StatusOK, rows)
}

// GET /api/billing/orders/{id}/receipt — chek rasmi (egasi yoki admin)
func (s *Server) handleReceiptImage(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	s.store.mu.RLock()
	o := s.store.Data.Orders[r.PathValue("id")]
	var oc Order
	if o != nil {
		oc = *o
	}
	s.store.mu.RUnlock()
	if o == nil || oc.ReceiptExt == "" || (oc.OwnerID != me.StudentID && !isPlatformAdmin(me, s.auth.DevAuth)) {
		writeErr(w, http.StatusNotFound, "Chek topilmadi")
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=300")
	http.ServeFile(w, r, receiptPath(&oc))
}

// POST /api/admin/payments/{id}/approve | reject {note}
func (s *Server) handleAdminDecide(approve bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Note string `json:"note"`
		}
		_ = jsonDecodeLimited(w, r, &req)
		s.store.mu.Lock()
		o := s.store.Data.Orders[r.PathValue("id")]
		if o == nil || o.Provider != "card" || o.ReceiptAt == 0 || o.Status != OrderPending {
			s.store.mu.Unlock()
			writeErr(w, http.StatusConflict, "Bu buyurtma allaqachon ko'rib chiqilgan yoki topilmadi")
			return
		}
		if approve {
			sub := s.store.activateOrderLocked(o, time.Now().UnixMilli())
			s.bot.NotifyPaid(*o, *sub)
		} else {
			o.Status = OrderCancelled
			o.RejectNote = strings.TrimSpace(req.Note)
			text := "❌ To'lov cheki qabul qilinmadi."
			if o.RejectNote != "" {
				text += "\nSabab: " + o.RejectNote
			}
			text += "\nTo'g'ri chekni qayta yuboring yoki admin bilan bog'laning."
			s.bot.NotifyOwner(o.OwnerTg, "pay_rejected", text)
			s.store.touch("order", o.ID)
		}
		s.store.mu.Unlock()
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	}
}

func jsonDecodeLimited(w http.ResponseWriter, r *http.Request, v any) error {
	return json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(v)
}
