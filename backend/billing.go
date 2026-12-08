package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"
)

// 4-etap: obuna va to'lov.
//
// Obuna o'qituvchiga (to'lovchi — Telegram ID) tegishli va u tanlagan guruhlarni qamraydi
// (tarifga qarab 1 / 3 / 10 ta). Har o'qituvchida bitta obuna; to'lov 30 kunga uzaytiradi.
// Yangi o'qituvchi: 1 oy bepul sinov, 1 guruh uchun, bir marta (guruh ham sinovni bir marta oladi).
//
// Cheklov: guruhga test chiqarish (faol, rejalashtirilgan yoki kutubxonaga) uchun guruh faol
// obuna bilan qamralgan bo'lishi va obunaning shu oylik test limiti tugamagan bo'lishi kerak.
// Qoralama bepul. Guruh o'zi tanlagan (/test_ishlaylik) musobaqa limitni yemaydi, lekin obuna shart.

type PlanID string

const (
	PlanTrial   PlanID = "trial"
	PlanStarter PlanID = "starter"
	PlanTeacher PlanID = "teacher"
	PlanPro     PlanID = "pro"
)

type Plan struct {
	ID       PlanID   `json:"id"`
	Name     string   `json:"name"`
	Price    int      `json:"price"`  // so'm, 30 kun uchun
	Groups   int      `json:"groups"` // nechta guruh
	Tests    int      `json:"tests"`  // oyiga nechta test
	Scans    int      `json:"scans"`  // oyiga AI skaner
	Features []string `json:"features"`
	// 5-etap: markaz tarifi — egasining tanlangan markazlari (filiallar) guruhlarini qamraydi
	Center  bool `json:"center,omitempty"`
	Centers int  `json:"centers,omitempty"` // nechta filial
}

var Plans = []Plan{
	{ID: PlanStarter, Name: "Boshlang'ich", Price: 20000, Groups: 1, Tests: 10, Scans: 10,
		Features: []string{"1 ta guruh", "Oyiga 10 ta test", "Jonli musobaqa va kutubxona", "Oyiga 10 ta AI skaner"}},
	{ID: PlanTeacher, Name: "O'qituvchi", Price: 50000, Groups: 3, Tests: 40, Scans: 50,
		Features: []string{"3 tagacha guruh", "Oyiga 40 ta test", "Jonli musobaqa va kutubxona", "Oyiga 50 ta AI skaner"}},
	{ID: PlanPro, Name: "Pro", Price: 100000, Groups: 10, Tests: 150, Scans: 200,
		Features: []string{"10 tagacha guruh", "Oyiga 150 ta test", "Jonli musobaqa va kutubxona", "Oyiga 200 ta AI skaner"}},
}

// Sinov: 1 guruh, O'qituvchi tarifi limitlari — imkoniyatlarni to'liq ko'rib chiqish uchun
var TrialPlan = Plan{ID: PlanTrial, Name: "Bepul sinov", Groups: 1, Tests: 40, Scans: 20,
	Features: []string{"1 ta guruh", "30 kun", "Oyiga 40 ta test"}}

const (
	subPeriod      = 30 * 24 * time.Hour
	remindBeforeMs = 3 * 24 * 3600 * 1000
)

func GetPlan(id PlanID) (Plan, bool) {
	if id == PlanTrial {
		return TrialPlan, true
	}
	for _, p := range Plans {
		if p.ID == id {
			return p, true
		}
	}
	for _, p := range CenterPlans {
		if p.ID == id {
			return p, true
		}
	}
	return Plan{}, false
}

type Subscription struct {
	OwnerID   string         `json:"ownerId"`
	OwnerTg   int64          `json:"ownerTg,omitempty"`
	Plan      PlanID         `json:"plan"`
	Until     int64          `json:"until"` // ms; o'tgan bo'lsa — obuna tugagan
	GroupIDs  []string       `json:"groupIds"`
	Usage     map[string]int `json:"usage"`   // "2026-12" -> chiqarilgan testlar
	AiUsage   map[string]int `json:"aiUsage"` // "2026-12" -> AI skaner
	TrialUsed bool           `json:"trialUsed"`
	Reminded  bool           `json:"reminded,omitempty"` // tugashidan oldingi eslatma yuborilgan
	// Markaz obunasi (center_billing.go): GroupIDs ishlatilmaydi, qamrov — CenterIDs markazlari guruhlari
	Center    bool     `json:"center,omitempty"`
	CenterIDs []string `json:"centerIds,omitempty"`
}

func (s *Subscription) Active(now int64) bool { return s != nil && s.Until > now }

// Key: Subscriptions xaritasidagi kalit (o'qituvchi obunasi — egasi ID, markaz obunasi — "c:"+egasi)
func (s *Subscription) Key() string { return subKey(s.OwnerID, s.Center) }

func subKey(ownerID string, center bool) string {
	if center {
		return "c:" + ownerID
	}
	return ownerID
}

// clone: diskka yozish uchun nusxa (Usage xaritalari joyida o'zgaradi)
func (s *Subscription) clone() *Subscription {
	c := *s
	c.GroupIDs = append([]string(nil), s.GroupIDs...)
	c.CenterIDs = append([]string(nil), s.CenterIDs...)
	c.Usage = make(map[string]int, len(s.Usage))
	for k, v := range s.Usage {
		c.Usage[k] = v
	}
	c.AiUsage = make(map[string]int, len(s.AiUsage))
	for k, v := range s.AiUsage {
		c.AiUsage[k] = v
	}
	return &c
}

// SubSummary: bootstrap'dagi qisqa holat (o'qituvchi bosh sahifasidagi ogohlantirish uchun)
type SubSummary struct {
	Plan      PlanID `json:"plan"`
	Name      string `json:"name"`
	Until     int64  `json:"until"`
	Active    bool   `json:"active"`
	UsedTests int    `json:"usedTests"`
	Tests     int    `json:"tests"`
	Groups    int    `json:"groups"`
}

func (st *Store) subSummaryLocked(ownerID string, now int64) *SubSummary {
	sub := st.Data.Subscriptions[ownerID]
	if sub == nil {
		return nil
	}
	p, _ := GetPlan(sub.Plan)
	return &SubSummary{Plan: sub.Plan, Name: p.Name, Until: sub.Until, Active: sub.Active(now),
		UsedTests: sub.Usage[monthKey(now)], Tests: p.Tests, Groups: len(sub.GroupIDs)}
}

type OrderStatus string

const (
	OrderPending   OrderStatus = "pending"
	OrderPaid      OrderStatus = "paid"
	OrderCancelled OrderStatus = "cancelled"
)

type Order struct {
	ID        string      `json:"id"`
	OwnerID   string      `json:"ownerId"`
	OwnerTg   int64       `json:"ownerTg,omitempty"`
	Plan      PlanID      `json:"plan"`
	GroupIDs  []string    `json:"groupIds"`
	CenterIDs []string    `json:"centerIds,omitempty"` // markaz tarifi
	Amount    int         `json:"amount"`              // so'm
	Status    OrderStatus `json:"status"`
	CreatedAt int64       `json:"createdAt"`
	PaidAt    int64       `json:"paidAt,omitempty"`
	Provider  string      `json:"provider"` // payme | click | demo
	// Payme tranzaksiyasi (bitta buyurtma — bitta faol tranzaksiya)
	PaymeTx      string `json:"paymeTx,omitempty"`
	PaymeState   int    `json:"paymeState,omitempty"` // 1 yaratilgan, 2 bajarilgan, -1/-2 bekor
	PaymeCreate  int64  `json:"paymeCreate,omitempty"`
	PaymePerform int64  `json:"paymePerform,omitempty"`
	PaymeCancel  int64  `json:"paymeCancel,omitempty"`
	PaymeReason  *int   `json:"paymeReason,omitempty"`
	// Click
	ClickTrans int64 `json:"clickTrans,omitempty"`
	// Kartaga qo'lda to'lov (provider "card"): chek rasmi yuklangan vaqt, fayl kengaytmasi, rad sababi
	ReceiptAt   int64  `json:"receiptAt,omitempty"`
	ReceiptExt  string `json:"receiptExt,omitempty"`
	ReceiptHash string `json:"receiptHash,omitempty"` // bir chek ikki marta ishlatilmasin
	RejectNote  string `json:"rejectNote,omitempty"`
}

// monthKey: Uzbekiston vaqti bo'yicha oy
func monthKey(ms int64) string {
	return time.UnixMilli(ms).In(uzTime).Format("2006-01")
}

// PayConfig: to'lov tizimlari kalitlari (.env). Bo'sh bo'lsa — o'sha tizim o'chiq.
type PayConfig struct {
	PaymeMerchant string
	PaymeKey      string
	PaymeTest     bool
	ClickService  string
	ClickMerchant string
	ClickSecret   string
	ReturnURL     string
}

func LoadPayConfig(miniApp string) PayConfig {
	c := PayConfig{
		PaymeMerchant: os.Getenv("PAYME_MERCHANT_ID"),
		PaymeKey:      os.Getenv("PAYME_KEY"),
		PaymeTest:     os.Getenv("PAYME_TEST") == "1",
		ClickService:  os.Getenv("CLICK_SERVICE_ID"),
		ClickMerchant: os.Getenv("CLICK_MERCHANT_ID"),
		ClickSecret:   os.Getenv("CLICK_SECRET_KEY"),
		ReturnURL:     os.Getenv("PAY_RETURN_URL"),
	}
	if c.ReturnURL == "" && miniApp != "" {
		c.ReturnURL = miniApp + "?startapp=billing"
	}
	return c
}

func (c PayConfig) Payme() bool { return c.PaymeMerchant != "" && c.PaymeKey != "" }
func (c PayConfig) Click() bool {
	return c.ClickService != "" && c.ClickMerchant != "" && c.ClickSecret != ""
}

// ===================== Qamrov va limitlar (store.mu ushlab turilganda) =====================

// coveringLocked: guruhni qamragan faol obunalar
func (st *Store) coveringLocked(groupID string, now int64) []*Subscription {
	var out []*Subscription
	for _, sub := range st.Data.Subscriptions {
		if !sub.Active(now) {
			continue
		}
		if sub.Center {
			if st.centerCoversLocked(sub, groupID) {
				out = append(out, sub)
			}
		} else if containsStr(sub.GroupIDs, groupID) {
			out = append(out, sub)
		}
	}
	// markaz obunasi birinchi (markaz guruhida o'qituvchi o'z limitini yemaydi)
	sort.Slice(out, func(i, j int) bool {
		if out[i].Center != out[j].Center {
			return out[i].Center
		}
		return out[i].OwnerID < out[j].OwnerID
	})
	return out
}

func (st *Store) groupNameLocked(id string) string {
	for _, g := range st.Data.Groups {
		if g.ID == id {
			return g.Name
		}
	}
	return id
}

// trialAvailableLocked: o'qituvchi sinovni olmaganmi va guruh sinovda bo'lmaganmi
func (st *Store) trialAvailableLocked(ownerID, groupID string) bool {
	if sub := st.Data.Subscriptions[ownerID]; sub != nil && sub.TrialUsed {
		return false
	}
	for _, g := range st.Data.Groups {
		if g.ID == groupID {
			return !g.TrialUsed
		}
	}
	return false
}

// startTrialLocked: 30 kunlik bepul sinov
func (st *Store) startTrialLocked(me Identity, groupID string, now int64) *Subscription {
	sub := st.Data.Subscriptions[me.StudentID]
	if sub == nil {
		sub = &Subscription{OwnerID: me.StudentID, Usage: map[string]int{}, AiUsage: map[string]int{}}
		st.Data.Subscriptions[me.StudentID] = sub
	}
	sub.OwnerTg = me.TgID
	sub.Plan = PlanTrial
	sub.Until = now + subPeriod.Milliseconds()
	sub.GroupIDs = []string{groupID}
	sub.TrialUsed = true
	sub.Reminded = false
	st.trialBonusLocked(me.StudentID, sub) // taklif bilan kelgan: +15 kun, bankdagi bonus kunlar
	for i := range st.Data.Groups {
		if st.Data.Groups[i].ID == groupID {
			st.Data.Groups[i].TrialUsed = true
		}
	}
	_ = st.save()
	return sub
}

// chargeTestLocked: guruhlarga test chiqarishga ruxsat va oylik limitdan bittani yeydi.
// Qamralmagan guruh uchun — o'qituvchi sinovni olmagan bo'lsa, sinov avtomatik boshlanadi.
// charge=false — faqat obuna borligini tekshiradi. Xato matni o'qituvchiga ko'rsatiladi.
func (st *Store) chargeTestLocked(me Identity, groupIDs []string, now int64, charge bool) string {
	month := monthKey(now)
	picked := map[*Subscription]bool{}
	for _, gid := range groupIDs {
		subs := st.coveringLocked(gid, now)
		if len(subs) == 0 && me.StudentID != "" && st.trialAvailableLocked(me.StudentID, gid) {
			if cur := st.Data.Subscriptions[me.StudentID]; !cur.Active(now) {
				subs = []*Subscription{st.startTrialLocked(me, gid, now)}
			}
		}
		if len(subs) == 0 {
			return fmt.Sprintf("«%s» guruhining obunasi yo'q yoki tugagan. Obuna bo'limida to'lang.", st.groupNameLocked(gid))
		}
		var ok *Subscription
		for _, sub := range subs { // markaz obunasidan keyin — o'zining obunasi
			if sub.OwnerID == me.StudentID && !sub.Center {
				rest := []*Subscription{}
				for _, x := range subs {
					if x.Center {
						rest = append(rest, x)
					}
				}
				subs = append(append(rest, sub), subs...)
				break
			}
		}
		for _, sub := range subs {
			if picked[sub] {
				ok = sub
				break
			}
			if p, _ := GetPlan(sub.Plan); sub.Usage[month] < p.Tests {
				ok = sub
				break
			}
		}
		if ok == nil {
			p, _ := GetPlan(subs[0].Plan)
			return fmt.Sprintf("Bu oy uchun %d ta test limiti tugadi (%s tarifi). Tarifni oshiring yoki keyingi oyni kuting.", p.Tests, p.Name)
		}
		picked[ok] = true
	}
	if charge {
		for sub := range picked {
			if sub.Usage == nil {
				sub.Usage = map[string]int{}
			}
			sub.Usage[month]++
			st.touch("subscription", sub.Key())
		}
	}
	return ""
}

// needsCharge: test guruhga chiqarilganmi (faol, rejalashtirilgan, yakunlangan yoki kutubxonada).
// Kutubxonasiz qoralama — bepul.
func needsCharge(t Test) bool { return t.Status != StatusDraft || t.Library }

// activateOrderLocked: to'langan buyurtma obunani 30 kunga uzaytiradi
func (st *Store) activateOrderLocked(o *Order, now int64) *Subscription {
	o.Status = OrderPaid
	o.PaidAt = now
	p, _ := GetPlan(o.Plan)
	key := subKey(o.OwnerID, p.Center)
	sub := st.Data.Subscriptions[key]
	if sub == nil {
		sub = &Subscription{OwnerID: o.OwnerID, Center: p.Center, Usage: map[string]int{}, AiUsage: map[string]int{}}
		st.Data.Subscriptions[key] = sub
	}
	base := now
	if sub.Active(now) && sub.Plan != PlanTrial { // to'lov muddatdan oldin — davomiga qo'shiladi
		base = sub.Until
	}
	if o.OwnerTg != 0 {
		sub.OwnerTg = o.OwnerTg
	}
	sub.Plan = o.Plan
	sub.Until = base + subPeriod.Milliseconds()
	sub.GroupIDs = append([]string(nil), o.GroupIDs...)
	sub.CenterIDs = append([]string(nil), o.CenterIDs...)
	sub.Reminded = false
	st.onPaidGrowthLocked(o, sub, now)
	st.touch("subscription", key)
	st.touch("order", o.ID)
	return sub
}

// ===================== API (o'qituvchi) =====================

type BillingGroup struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Mine      bool   `json:"mine"`               // mening obunamda
	ByOther   bool   `json:"byOther"`            // boshqa admin obunasi qamragan
	ByCenter  string `json:"byCenter,omitempty"` // markaz tarifi qamragan (markaz nomi)
	TrialOpen bool   `json:"trialOpen"`          // shu guruh uchun sinov olish mumkin
}

type BillingView struct {
	Plans     []Plan          `json:"plans"`
	Trial     Plan            `json:"trial"`
	Sub       *Subscription   `json:"sub"`
	Active    bool            `json:"active"`
	UsedTests int             `json:"usedTests"` // shu oy
	UsedScans int             `json:"usedScans"`
	Groups    []BillingGroup  `json:"groups"`
	Orders    []Order         `json:"orders"`
	Providers map[string]bool `json:"providers"`
	Card      *CardInfo       `json:"card,omitempty"` // kartaga qo'lda to'lov rekvizitlari
	DemoPay   bool            `json:"demoPay"`
	ServerNow int64           `json:"serverNow"`
	// AI skaner qaysi obunadan: shaxsiy, bo'lmasa markaz tarifi (center_billing.go)
	ScanMax    int  `json:"scanMax"`
	ScanCenter bool `json:"scanCenter,omitempty"`
}

func (s *Server) billingView(me Identity, adminGroups []Group) BillingView {
	now := time.Now().UnixMilli()
	month := monthKey(now)
	st := s.store
	v := BillingView{
		Plans: Plans, Trial: TrialPlan, ServerNow: now, DemoPay: s.auth.DevAuth,
		Providers: map[string]bool{"payme": s.pay.Payme(), "click": s.pay.Click(), "card": cardEnabled()},
		Card:      cardInfo(),
		Groups:    []BillingGroup{}, Orders: []Order{},
	}
	if sub := st.Data.Subscriptions[me.StudentID]; sub != nil {
		c := *sub
		v.Sub = &c
		v.Active = sub.Active(now)
		v.UsedTests = sub.Usage[month]
		v.UsedScans = sub.AiUsage[month]
	}
	if sub := st.scanSubLocked(me.StudentID, now); sub != nil {
		p, _ := GetPlan(sub.Plan)
		v.ScanMax, v.ScanCenter, v.UsedScans = p.Scans, sub.Center, sub.AiUsage[month]
	}
	for _, g := range adminGroups {
		bg := BillingGroup{ID: g.ID, Name: g.Name}
		for _, sub := range st.coveringLocked(g.ID, now) {
			switch {
			case sub.Center:
				bg.ByOther = true
				if c := st.centerOfGroupLocked(g.ID); c != nil {
					bg.ByCenter = c.Name
				}
			case sub.OwnerID == me.StudentID:
				bg.Mine = true
			default:
				bg.ByOther = true
			}
		}
		bg.TrialOpen = !bg.Mine && !bg.ByOther && st.trialAvailableLocked(me.StudentID, g.ID)
		v.Groups = append(v.Groups, bg)
	}
	for _, o := range st.Data.Orders {
		if o.OwnerID == me.StudentID && o.Status != OrderPending && len(o.CenterIDs) == 0 {
			v.Orders = append(v.Orders, *o)
		}
	}
	sort.Slice(v.Orders, func(i, j int) bool { return v.Orders[i].CreatedAt > v.Orders[j].CreatedAt })
	if len(v.Orders) > 20 {
		v.Orders = v.Orders[:20]
	}
	return v
}

// GET /api/billing
func (s *Server) handleGetBilling(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	groups := s.adminGroupsOf(me)
	s.store.mu.RLock()
	v := s.billingView(me, groups)
	s.store.mu.RUnlock()
	writeJSON(w, http.StatusOK, v)
}

// adminGroupsOf: foydalanuvchi admin bo'lgan faol guruhlar (Telegram so'rovlari lock'siz)
func (s *Server) adminGroupsOf(me Identity) []Group {
	s.store.mu.RLock()
	all := append([]Group(nil), s.store.Data.Groups...)
	s.store.mu.RUnlock()
	out := []Group{}
	for _, g := range all {
		if !g.Inactive && !g.Staff && s.members.Status(g, me) == MemberAdmin {
			out = append(out, g)
		}
	}
	return out
}

// POST /api/billing/trial {groupId}
func (s *Server) handleStartTrial(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	var req struct {
		GroupID string `json:"groupId"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	groups := s.adminGroupsOf(me)
	allowed := false
	for _, g := range groups {
		allowed = allowed || g.ID == req.GroupID
	}
	if !allowed {
		writeErr(w, http.StatusForbidden, "Siz bu guruhda admin emassiz")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	now := time.Now().UnixMilli()
	if cur := s.store.Data.Subscriptions[me.StudentID]; cur.Active(now) {
		writeErr(w, http.StatusConflict, "Sizda faol obuna bor")
		return
	}
	if !s.store.trialAvailableLocked(me.StudentID, req.GroupID) {
		writeErr(w, http.StatusConflict, "Bepul sinov bir marta beriladi — siz yoki bu guruh uni allaqachon olgan")
		return
	}
	s.store.startTrialLocked(me, req.GroupID, now)
	_ = s.store.save()
	writeJSON(w, http.StatusOK, s.billingView(me, groups))
}

// POST /api/billing/order {plan, groupIds, provider} -> {order, payUrl}
func (s *Server) handleCreateOrder(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	var req struct {
		Plan     PlanID   `json:"plan"`
		GroupIDs []string `json:"groupIds"`
		Provider string   `json:"provider"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	p, ok := GetPlan(req.Plan)
	if !ok || p.ID == PlanTrial || p.Center {
		writeErr(w, http.StatusBadRequest, "Tarif topilmadi")
		return
	}
	switch req.Provider {
	case "payme":
		ok = s.pay.Payme()
	case "click":
		ok = s.pay.Click()
	case "demo":
		ok = s.auth.DevAuth
	case "card":
		ok = cardEnabled()
	default:
		ok = false
	}
	if !ok {
		writeErr(w, http.StatusBadRequest, "Bu to'lov usuli hozircha ulanmagan")
		return
	}
	adm := map[string]bool{}
	for _, g := range s.adminGroupsOf(me) {
		adm[g.ID] = true
	}
	ids := []string{}
	for _, id := range req.GroupIDs {
		if !adm[id] {
			writeErr(w, http.StatusForbidden, "Faqat o'zingiz admin bo'lgan guruhlarni tanlang")
			return
		}
		if !containsStr(ids, id) {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 || len(ids) > p.Groups {
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("%s tarifida 1–%d ta guruh tanlanadi", p.Name, p.Groups))
		return
	}

	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	now := time.Now().UnixMilli()
	o := &Order{
		ID: s.store.nextOrderIDLocked(), OwnerID: me.StudentID, OwnerTg: me.TgID, Plan: p.ID,
		GroupIDs: ids, Amount: p.Price, Status: OrderPending, CreatedAt: now, Provider: req.Provider,
	}
	s.store.Data.Orders[o.ID] = o
	s.store.touch("order", o.ID)
	writeJSON(w, http.StatusOK, map[string]any{"order": o, "payUrl": s.payURL(o)})
}

func (st *Store) nextOrderIDLocked() string {
	max := 1000
	for id := range st.Data.Orders {
		if n, err := strconv.Atoi(id); err == nil && n > max {
			max = n
		}
	}
	return strconv.Itoa(max + 1)
}

// providerOK: to'lov usuli yoqilganmi
func (s *Server) providerOK(p string) bool {
	switch p {
	case "payme":
		return s.pay.Payme()
	case "click":
		return s.pay.Click()
	case "demo":
		return s.auth.DevAuth
	case "card":
		return cardEnabled()
	}
	return false
}

func (s *Server) payURL(o *Order) string {
	switch o.Provider {
	case "payme":
		return paymeCheckoutURL(s.pay, o)
	case "click":
		return clickPayURL(s.pay, o)
	}
	return ""
}

// POST /api/billing/orders/{id}/demo-pay — faqat DEV_AUTH: to'lov tizimisiz to'langan deb belgilaydi
func (s *Server) handleDemoPay(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	s.store.mu.Lock()
	o := s.store.Data.Orders[r.PathValue("id")]
	if o == nil || o.OwnerID != me.StudentID || o.Status != OrderPending {
		s.store.mu.Unlock()
		writeErr(w, http.StatusNotFound, "Buyurtma topilmadi")
		return
	}
	sub := s.store.activateOrderLocked(o, time.Now().UnixMilli())
	s.bot.NotifyPaid(*o, *sub)
	s.store.mu.Unlock()
	groups := s.adminGroupsOf(me)
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	writeJSON(w, http.StatusOK, s.billingView(me, groups))
}

// ===================== Bot xabarlari (o'qituvchiga shaxsiy) =====================

func fmtSum(n int) string {
	s := strconv.Itoa(n)
	var b strings.Builder
	for i, c := range s {
		if i > 0 && (len(s)-i)%3 == 0 {
			b.WriteByte(' ')
		}
		b.WriteRune(c)
	}
	return b.String() + " so'm"
}

func dateLabel(ms int64) string {
	return time.UnixMilli(ms).In(uzTime).Format("02.01.2006")
}

// billingLink: Mini App obuna sahifasi bilan ochiladi
func (b *BotNotifier) billingLink() string {
	if b.miniAppLink == "" {
		return ""
	}
	return b.miniAppLink + "?startapp=billing"
}

// NotifyOwner: o'qituvchiga shaxsiy xabar (bot bilan suhbat boshlagan bo'lsa yetadi). store.mu ushlab turilganda.
func (b *BotNotifier) NotifyOwner(tgID int64, msgType, text string) {
	b.store.Data.TgLogs = append([]TgLogMessage{{
		ID: fmt.Sprintf("msg_%d", time.Now().UnixNano()), Timestamp: time.Now().Format("02.01.2006 15:04:05"),
		GroupIDs: []string{}, Type: msgType, Text: text, ButtonURL: b.billingLink(),
	}}, b.store.Data.TgLogs...)
	if len(b.store.Data.TgLogs) > 200 {
		b.store.Data.TgLogs = b.store.Data.TgLogs[:200]
	}
	if b.tg == nil || tgID == 0 {
		return
	}
	b.tg.Post(tgID, PrioNormal, text, "💳 Obuna", b.billingLink())
}

func (b *BotNotifier) NotifyPaid(o Order, sub Subscription) {
	p, _ := GetPlan(o.Plan)
	if p.Center {
		b.NotifyOwner(o.OwnerTg, "paid", fmt.Sprintf(
			"✅ To'lov qabul qilindi: %s\n\n%s tarifi · %d ta filial\nMarkaz obunasi %s gacha faol. O'qituvchilar markaz guruhlariga alohida to'lovsiz test chiqaradi.",
			fmtSum(o.Amount), p.Name, len(o.CenterIDs), dateLabel(sub.Until)))
		return
	}
	b.NotifyOwner(o.OwnerTg, "paid", fmt.Sprintf(
		"✅ To'lov qabul qilindi: %s\n\n%s tarifi · %d ta guruh\nObuna %s gacha faol.",
		fmtSum(o.Amount), p.Name, len(o.GroupIDs), dateLabel(sub.Until)))
}

// checkSubscriptionsLocked: tugashiga 3 kun qolganda eslatma (scheduler'dan). Nimadir o'zgarsa true.
func checkSubscriptionsLocked(store *Store, bot *BotNotifier, now int64) bool {
	changed := false
	for _, sub := range store.Data.Subscriptions {
		if sub.Reminded || !sub.Active(now) || sub.Until-now > remindBeforeMs {
			continue
		}
		sub.Reminded = true
		changed = true
		p, _ := GetPlan(sub.Plan)
		text := fmt.Sprintf("⏰ Obunangiz %s kuni tugaydi (%s).\nGuruhlarga test chiqarishda uzilish bo'lmasligi uchun oldindan uzaytiring 👇", dateLabel(sub.Until), p.Name)
		if sub.Center {
			text = fmt.Sprintf("⏰ Markaz obunasi %s kuni tugaydi (%s).\nO'qituvchilar markaz guruhlariga test chiqara olishi uchun oldindan uzaytiring 👇", dateLabel(sub.Until), p.Name)
		}
		if sub.Plan == PlanTrial {
			text = fmt.Sprintf("⏰ Bepul sinov %s kuni tugaydi.\nDavom ettirish uchun tarif tanlang — eng arzoni %s/oy 👇", dateLabel(sub.Until), fmtSum(Plans[0].Price))
		}
		bot.NotifyOwner(sub.OwnerTg, "sub_reminder", text)
		store.touch("subscription", sub.Key())
	}
	return changed
}
