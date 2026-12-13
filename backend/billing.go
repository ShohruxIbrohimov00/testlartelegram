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
// Obuna o'qituvchiga (to'lovchi — Telegram ID) tegishli va kurslarni qamraydi: bitta kurs — bitta guruh va
// unga ulangan kanal. Ikki tarif bor: bitta kurs va ikki kurs (hamma limiti 2 barobar). Har o'qituvchida
// bitta obuna; to'lov 30 kunga uzaytiradi.
// Yangi o'qituvchi: 7 kun bepul, 1 kurs, bir marta. Hech narsa bosilmaydi: birinchi test, dars yoki AI skaner
// bilan o'zi boshlanadi (skaner guruhni bilmaydi — guruh birinchi test yoki darsda biriktiriladi).
// Eski tariflar (LegacyPlans) sotilmaydi, lekin to'langanlari muddati tugaguncha o'z limitida ishlaydi.
//
// Cheklov: guruhga test chiqarish (faol, rejalashtirilgan yoki kutubxonaga) uchun guruh faol
// obuna bilan qamralgan bo'lishi va obunaning shu oylik test limiti tugamagan bo'lishi kerak.
// Qoralama bepul. Guruh o'zi tanlagan (/test_ishlaylik) musobaqa limitni yemaydi, lekin obuna shart.

type PlanID string

const (
	PlanTrial   PlanID = "trial"
	PlanCourse  PlanID = "course"
	PlanCourse2 PlanID = "course2"
	// eski tariflar (2026-yil dekabrgacha)
	PlanStarter PlanID = "starter"
	PlanTeacher PlanID = "teacher"
	PlanPro     PlanID = "pro"
)

type Plan struct {
	ID       PlanID   `json:"id"`
	Name     string   `json:"name"`
	Price    int      `json:"price"`  // so'm, 30 kun uchun
	Groups   int      `json:"groups"` // nechta kurs (guruh + ulangan kanal)
	Tests    int      `json:"tests"`  // oyiga nechta test
	Scans    int      `json:"scans"`  // oyiga AI skaner
	Features []string `json:"features"`
	// 5-etap: markaz tarifi — egasining tanlangan markazlari (filiallar) guruhlarini qamraydi
	Center  bool `json:"center,omitempty"`
	Centers int  `json:"centers,omitempty"` // nechta filial
}

// Limitlar hisobi: haftasiga 3 dars — oyiga 12–13 dars testi, 4 ta haftalik takrorlash, 1–2 imtihon: ~18.
// AI skaner: har testga bittadan. Ikkinchi tarif — hammasi aniq 2 barobar.
var Plans = []Plan{
	{ID: PlanCourse, Name: "Bitta kurs", Price: 100000, Groups: 1, Tests: 20, Scans: 20,
		Features: []string{"1 ta kurs: bitta guruh va bitta kanal", "Oyiga 20 ta test, flashcard yoki imtihon", "Oyiga 20 ta AI skaner", "O'quvchi va darslar soni cheklanmagan"}},
	{ID: PlanCourse2, Name: "Ikki kurs", Price: 200000, Groups: 2, Tests: 40, Scans: 40,
		Features: []string{"2 ta kurs: har biriga guruh va kanal", "Oyiga 40 ta test, flashcard yoki imtihon", "Oyiga 40 ta AI skaner", "O'quvchi va darslar soni cheklanmagan"}},
}

// LegacyPlans: yangi buyurtma qabul qilinmaydi
var LegacyPlans = []Plan{
	{ID: PlanStarter, Name: "Boshlang'ich", Price: 20000, Groups: 1, Tests: 10, Scans: 10,
		Features: []string{"1 ta guruh", "Oyiga 10 ta test", "Jonli musobaqa va kutubxona", "Oyiga 10 ta AI skaner"}},
	{ID: PlanTeacher, Name: "O'qituvchi", Price: 50000, Groups: 3, Tests: 40, Scans: 50,
		Features: []string{"3 tagacha guruh", "Oyiga 40 ta test", "Jonli musobaqa va kutubxona", "Oyiga 50 ta AI skaner"}},
	{ID: PlanPro, Name: "Pro", Price: 100000, Groups: 10, Tests: 150, Scans: 200,
		Features: []string{"10 tagacha guruh", "Oyiga 150 ta test", "Jonli musobaqa va kutubxona", "Oyiga 200 ta AI skaner"}},
}

// Bepul hafta: limitlar butun hafta uchun (oyga bo'linmaydi)
var TrialPlan = Plan{ID: PlanTrial, Name: "Bepul hafta", Groups: 1, Tests: 10, Scans: 5,
	Features: []string{"1 ta kurs: bitta guruh va bitta kanal", "7 kun", "10 ta test", "5 ta AI skaner"}}

const (
	subPeriod      = 30 * 24 * time.Hour
	trialDays      = 7
	remindBeforeMs = 3 * 24 * 3600 * 1000
	remindTrialMs  = 24 * 3600 * 1000 // bepul hafta tugashidan bir kun oldin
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
	for _, p := range LegacyPlans {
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

// usageKey: limit hisobi davri. Bepul haftaniki alohida: oy almashsa ham ikki marta berilmaydi
// va to'lov qilinganda birinchi oy limitini yemaydi.
func (s *Subscription) usageKey(now int64) string {
	if s.Plan == PlanTrial {
		return "trial"
	}
	return monthKey(now)
}

// trialUnbound: bepul hafta AI skanerdan boshlangan, kurs guruhi hali biriktirilmagan
func (s *Subscription) trialUnbound(now int64) bool {
	return s.Active(now) && s.Plan == PlanTrial && len(s.GroupIDs) == 0
}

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
		UsedTests: sub.Usage[sub.usageKey(now)], Tests: p.Tests, Groups: len(sub.GroupIDs)}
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

// courseChatsLocked: shu chat bilan bitta kursda turgan chatlar (kursning asosiy guruhi birinchi).
// Kursi yo'q chat — yolg'iz o'zi.
func (st *Store) courseChatsLocked(groupID string) []string {
	for _, c := range st.Data.Courses {
		if chats := c.chats(); containsStr(chats, groupID) {
			return chats
		}
	}
	return []string{groupID}
}

// courseGroupsLocked: tanlangan chatlar — kurslar ro'yxati (guruh va uning kanali bitta joy egallaydi)
func (st *Store) courseGroupsLocked(ids []string) []string {
	out := []string{}
	for _, id := range ids {
		if main := st.courseChatsLocked(id)[0]; !containsStr(out, main) {
			out = append(out, main)
		}
	}
	return out
}

func anyOf(list, ids []string) bool {
	for _, id := range ids {
		if containsStr(list, id) {
			return true
		}
	}
	return false
}

// coveringLocked: guruhni qamragan faol obunalar. O'qituvchi obunasi kursning guruhini ham, kanalini ham qamraydi.
func (st *Store) coveringLocked(groupID string, now int64) []*Subscription {
	var out []*Subscription
	chats := st.courseChatsLocked(groupID)
	for _, sub := range st.Data.Subscriptions {
		if !sub.Active(now) {
			continue
		}
		if sub.Center {
			if st.centerCoversLocked(sub, groupID) {
				out = append(out, sub)
			}
		} else if anyOf(sub.GroupIDs, chats) {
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
	if sub := st.Data.Subscriptions[ownerID]; sub != nil && sub.TrialUsed && !sub.trialUnbound(time.Now().UnixMilli()) {
		return false
	}
	found := false
	chats := st.courseChatsLocked(groupID)
	for _, g := range st.Data.Groups {
		if containsStr(chats, g.ID) && g.TrialUsed {
			return false
		}
		found = found || g.ID == groupID
	}
	return found
}

// trialForScanLocked: o'qituvchi AI skanerdan boshlasa ham bepul hafta ochiladimi (guruhlaridan biri loyiq bo'lsa)
func (st *Store) trialForScanLocked(ownerID string, admin []Group, now int64) bool {
	if st.Data.Subscriptions[ownerID].Active(now) {
		return false
	}
	for _, g := range admin {
		if st.trialAvailableLocked(ownerID, g.ID) {
			return true
		}
	}
	return false
}

// coverOrTrialLocked: kurs obuna ichidami (bo'lmasa va mumkin bo'lsa — bepul hafta boshlanadi). Limitni yemaydi.
func (st *Store) coverOrTrialLocked(me Identity, groupID string, now int64) bool {
	if len(st.coveringLocked(groupID, now)) > 0 {
		return true
	}
	if st.canTrialLocked(me.StudentID, groupID, now) {
		st.startTrialLocked(me, groupID, now)
		return true
	}
	return st.bindCourseLocked(me.StudentID, groupID, now)
}

// courseSlotLocked: o'qituvchining o'z obunasida yangi kurs uchun joy bormi. Joyni kursi bor guruhlar egallaydi:
// tarifda N ta kurs bo'lsa, istalgan guruhlarda N tagacha kurs ochiladi. keep — joyi saqlanadigan guruhlar.
func (st *Store) courseSlotLocked(ownerID string, now int64) (used, max int, keep []string) {
	sub := st.Data.Subscriptions[ownerID]
	if !sub.Active(now) || sub.Center {
		return 0, 0, nil
	}
	p, _ := GetPlan(sub.Plan)
	for _, gid := range st.courseGroupsLocked(sub.GroupIDs) {
		for _, c := range st.Data.Courses {
			if containsStr(c.chats(), gid) {
				keep = append(keep, gid)
				break
			}
		}
	}
	return len(keep), p.Groups, keep
}

// canCourseLocked: shu guruhda kurs ochsa bo'ladimi (hech narsani o'zgartirmaydi)
func (st *Store) canCourseLocked(ownerID, groupID string, now int64) bool {
	if len(st.coveringLocked(groupID, now)) > 0 || st.canTrialLocked(ownerID, groupID, now) {
		return true
	}
	used, max, _ := st.courseSlotLocked(ownerID, now)
	return used < max
}

// bindCourseLocked: guruh obunaga hali kirmagan, lekin tarifda bo'sh kurs o'rni bor — o'sha o'ringa yoziladi.
// O'rinni faqat kursi yo'q guruh bo'shatadi.
func (st *Store) bindCourseLocked(ownerID, groupID string, now int64) bool {
	if len(st.coveringLocked(groupID, now)) > 0 {
		return true
	}
	used, max, keep := st.courseSlotLocked(ownerID, now)
	if used >= max {
		return false
	}
	sub := st.Data.Subscriptions[ownerID]
	ids := append(append([]string{}, keep...), st.courseChatsLocked(groupID)[0])
	for _, gid := range st.courseGroupsLocked(sub.GroupIDs) { // joy yetsa, kurssiz guruhlar ham qoladi
		if len(ids) < max && !containsStr(ids, gid) {
			ids = append(ids, gid)
		}
	}
	sub.GroupIDs = ids
	st.touch("subscription", sub.Key())
	return true
}

// noCourseMsg: nega kurs ochib bo'lmaydi
func (st *Store) noCourseMsg(ownerID string, now int64) string {
	used, max, _ := st.courseSlotLocked(ownerID, now)
	if max == 0 {
		return courseNoSub
	}
	return fmt.Sprintf("Obunangiz %d ta kurs uchun, %d tasi ochilgan. Yana kurs ochish uchun Obuna bo'limida kattaroq tarif tanlang.", max, used)
}

func (st *Store) canTrialLocked(ownerID, groupID string, now int64) bool {
	cur := st.Data.Subscriptions[ownerID]
	return ownerID != "" && (!cur.Active(now) || cur.trialUnbound(now)) && st.trialAvailableLocked(ownerID, groupID)
}

// startTrialLocked: 7 kunlik bepul hafta. groupID bo'sh — AI skanerdan boshlandi, kurs keyin biriktiriladi.
func (st *Store) startTrialLocked(me Identity, groupID string, now int64) *Subscription {
	sub := st.Data.Subscriptions[me.StudentID]
	if sub == nil {
		sub = &Subscription{OwnerID: me.StudentID, Usage: map[string]int{}, AiUsage: map[string]int{}}
		st.Data.Subscriptions[me.StudentID] = sub
	}
	if !sub.trialUnbound(now) {
		sub.OwnerTg = me.TgID
		sub.Plan = PlanTrial
		sub.Until = now + trialDays*86400000
		sub.TrialUsed = true
		sub.Reminded = false
		sub.GroupIDs = nil
		st.applyBankLocked(me.StudentID, sub) // bankdagi bonus kunlar
	}
	if groupID != "" {
		chats := st.courseChatsLocked(groupID)
		sub.GroupIDs = []string{chats[0]}
		for i := range st.Data.Groups {
			if containsStr(chats, st.Data.Groups[i].ID) {
				st.Data.Groups[i].TrialUsed = true
			}
		}
	}
	st.touch("subscription", sub.Key())
	_ = st.save()
	return sub
}

// chargeTestLocked: guruhlarga test chiqarishga ruxsat va oylik limitdan bittani yeydi.
// Qamralmagan guruh uchun — o'qituvchi sinovni olmagan bo'lsa, sinov avtomatik boshlanadi.
// charge=false — faqat obuna borligini tekshiradi. Xato matni o'qituvchiga ko'rsatiladi.
func (st *Store) chargeTestLocked(me Identity, groupIDs []string, now int64, charge bool) string {
	picked := map[*Subscription]bool{}
	for _, gid := range groupIDs {
		subs := st.coveringLocked(gid, now)
		if len(subs) == 0 && st.canTrialLocked(me.StudentID, gid, now) {
			subs = []*Subscription{st.startTrialLocked(me, gid, now)}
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
			if p, _ := GetPlan(sub.Plan); sub.Usage[sub.usageKey(now)] < p.Tests {
				ok = sub
				break
			}
		}
		if ok == nil {
			p, _ := GetPlan(subs[0].Plan)
			if p.ID == PlanTrial {
				return fmt.Sprintf("Bepul haftadagi %d ta test tugadi. Davom etish uchun Obuna bo'limida tarif tanlang.", p.Tests)
			}
			return fmt.Sprintf("Bu oy uchun %d ta test limiti tugadi (%s tarifi). Tarifni oshiring yoki keyingi oyni kuting.", p.Tests, p.Name)
		}
		picked[ok] = true
	}
	if charge {
		for sub := range picked {
			if sub.Usage == nil {
				sub.Usage = map[string]int{}
			}
			sub.Usage[sub.usageKey(now)]++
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
		if old, _ := GetPlan(sub.Plan); old.ID != p.ID && p.Price > 0 {
			// tarif almashdi: qolgan kunlar puliga qarab yangi tarif kunlariga o'tadi (100 → 200 minglikda yarmi)
			base = now + (sub.Until-now)*int64(old.Price)/int64(p.Price)
		}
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
	CanCourse bool   `json:"canCourse"`          // shu guruhda kurs ochsa bo'ladi (obuna, bepul hafta yoki bo'sh o'rin)
	Main      string `json:"main"`               // kursning asosiy guruhi (kursi yo'q — o'zi)
	Course    string `json:"course,omitempty"`   // kurs nomi
}

type BillingView struct {
	Plans     []Plan          `json:"plans"`
	Legacy    []Plan          `json:"legacy"` // sotilmaydigan eski tariflar (nomi va limitini ko'rsatish uchun)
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
	// Shaxsiy obunadagi kurs o'rinlari
	CourseUsed int `json:"courseUsed"`
	CourseMax  int `json:"courseMax"`
}

func (s *Server) billingView(me Identity, adminGroups []Group) BillingView {
	now := time.Now().UnixMilli()
	st := s.store
	v := BillingView{
		Plans: Plans, Legacy: LegacyPlans, Trial: TrialPlan, ServerNow: now, DemoPay: s.auth.DevAuth,
		Providers: map[string]bool{"payme": s.pay.Payme(), "click": s.pay.Click(), "card": cardEnabled()},
		Card:      cardInfo(),
		Groups:    []BillingGroup{}, Orders: []Order{},
	}
	if sub := st.Data.Subscriptions[me.StudentID]; sub != nil {
		c := *sub
		v.Sub = &c
		v.Active = sub.Active(now)
		v.UsedTests = sub.Usage[sub.usageKey(now)]
		v.UsedScans = sub.AiUsage[sub.usageKey(now)]
	}
	if sub := st.scanSubLocked(me.StudentID, now); sub != nil {
		p, _ := GetPlan(sub.Plan)
		v.ScanMax, v.ScanCenter, v.UsedScans = p.Scans, sub.Center, sub.AiUsage[sub.usageKey(now)]
	} else if st.trialForScanLocked(me.StudentID, adminGroups, now) {
		v.ScanMax, v.UsedScans = TrialPlan.Scans, 0 // birinchi skaner bepul haftani boshlaydi
	}
	v.CourseUsed, v.CourseMax, _ = st.courseSlotLocked(me.StudentID, now)
	for _, g := range adminGroups {
		bg := BillingGroup{ID: g.ID, Name: g.Name, Main: st.courseChatsLocked(g.ID)[0]}
		for _, c := range st.Data.Courses {
			if containsStr(c.chats(), g.ID) {
				bg.Course = c.Title
				break
			}
		}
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
		bg.CanCourse = st.canCourseLocked(me.StudentID, g.ID, now)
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
	if cur := s.store.Data.Subscriptions[me.StudentID]; cur.Active(now) && !cur.trialUnbound(now) {
		writeErr(w, http.StatusConflict, "Sizda faol obuna bor")
		return
	}
	if !s.store.trialAvailableLocked(me.StudentID, req.GroupID) {
		writeErr(w, http.StatusConflict, "Bepul hafta bir marta beriladi: siz yoki bu guruh undan foydalanib bo'lgan")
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
	var p Plan
	ok := false
	for _, x := range Plans { // faqat sotuvdagi tariflar
		if x.ID == req.Plan {
			p, ok = x, true
		}
	}
	if !ok {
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
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	ids = s.store.courseGroupsLocked(ids)
	if len(ids) == 0 || len(ids) > p.Groups {
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("«%s» tarifi %d ta kurs uchun", p.Name, p.Groups))
		return
	}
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
		"✅ To'lov qabul qilindi: %s\n\n«%s» tarifi, %d ta kurs\nObuna %s gacha faol.",
		fmtSum(o.Amount), p.Name, len(o.GroupIDs), dateLabel(sub.Until)))
}

// checkSubscriptionsLocked: tugashiga 3 kun qolganda eslatma (scheduler'dan). Nimadir o'zgarsa true.
func checkSubscriptionsLocked(store *Store, bot *BotNotifier, now int64) bool {
	changed := false
	for _, sub := range store.Data.Subscriptions {
		before := int64(remindBeforeMs)
		if sub.Plan == PlanTrial {
			before = remindTrialMs
		}
		if sub.Reminded || !sub.Active(now) || sub.Until-now > before {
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
			text = fmt.Sprintf("⏰ Bepul haftangiz %s kuni tugaydi.\n\nKurs va natijalar joyida qoladi, o'quvchilar ochilgan darslarni ko'raveradi. Yangi test va dars qo'shish uchun tarif tanlang: bitta kurs oyiga %s 👇", dateLabel(sub.Until), fmtSum(Plans[0].Price))
		}
		bot.NotifyOwner(sub.OwnerTg, "sub_reminder", text)
		store.touch("subscription", sub.Key())
	}
	return changed
}
