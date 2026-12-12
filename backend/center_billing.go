package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"time"
)

// 5-etap, 4-qadam: markaz tariflari.
//
// Markaz obunasi markaz egasiga tegishli (Subscriptions["c:"+egasi], Subscription.Center) va u
// tanlagan markazlarni — filiallarni — qamraydi (bitta egada bir nechta markaz bo'lishi mumkin).
// Qamrov: tanlangan markazlarning sinf guruhlari, markazlar tartibida va ulanish tartibida birinchi
// Plan.Groups tasi. Qamralgan guruhga test chiqarilganda limit markaz obunasidan yeyiladi
// (o'qituvchi o'z obunasini ishlatmaydi). Markaz xodimlari AI skanerni ham shu obunadan oladi
// (shaxsiy obunasi bo'lmasa). Faqat ega to'laydi; ega va adminlar holatni ko'radi.

var CenterPlans = []Plan{
	{ID: "center", Name: "Markaz", Price: 500000, Groups: 20, Tests: 300, Scans: 200, Center: true, Centers: 1,
		Features: []string{"1 ta filial", "20 tagacha guruh", "Oyiga 300 ta test", "Oyiga 200 ta AI skaner", "O'qituvchilar alohida to'lamaydi"}},
	{ID: "center_plus", Name: "Markaz+", Price: 1000000, Groups: 80, Tests: 1000, Scans: 600, Center: true, Centers: 3,
		Features: []string{"3 tagacha filial", "80 tagacha guruh", "Oyiga 1 000 ta test", "Oyiga 600 ta AI skaner", "O'qituvchilar alohida to'lamaydi"}},
	{ID: "network", Name: "Tarmoq", Price: 1700000, Groups: 200, Tests: 2000, Scans: 1200, Center: true, Centers: 5,
		Features: []string{"5 tagacha filial", "200 tagacha guruh", "Oyiga 2 000 ta test", "Oyiga 1 200 ta AI skaner", "O'qituvchilar alohida to'lamaydi"}},
}

// centerCoveredLocked: markaz obunasi qamragan guruhlar (tarif limiti ichidagilar)
func (st *Store) centerCoveredLocked(sub *Subscription) map[string]bool {
	p, _ := GetPlan(sub.Plan)
	out := map[string]bool{}
	for _, cid := range sub.CenterIDs {
		c := st.Data.Centers[cid]
		if c == nil || c.OwnerID != sub.OwnerID {
			continue
		}
		for _, g := range c.Groups {
			if len(out) >= p.Groups {
				return out
			}
			out[g.GroupID] = true
		}
	}
	return out
}

// centerGroupCountLocked: tanlangan markazlardagi jami sinf guruhlari
func (st *Store) centerGroupCountLocked(ownerID string, ids []string) int {
	n := 0
	for _, cid := range ids {
		if c := st.Data.Centers[cid]; c != nil && c.OwnerID == ownerID {
			n += len(c.Groups)
		}
	}
	return n
}

func (st *Store) centerCoversLocked(sub *Subscription, groupID string) bool {
	c := st.centerOfGroupLocked(groupID)
	if c == nil || !containsStr(sub.CenterIDs, c.ID) {
		return false
	}
	return st.centerCoveredLocked(sub)[groupID]
}

// centerSubLocked: markazni qamragan faol markaz obunasi (yo'q — nil)
func (st *Store) centerSubLocked(c *Center, now int64) *Subscription {
	sub := st.Data.Subscriptions[subKey(c.OwnerID, true)]
	if sub.Active(now) && containsStr(sub.CenterIDs, c.ID) {
		return sub
	}
	return nil
}

// scanSubLocked: AI skaner uchun obuna — shaxsiy, bo'lmasa xodim bo'lgan markazning obunasi
func (st *Store) scanSubLocked(studentID string, now int64) *Subscription {
	if sub := st.Data.Subscriptions[studentID]; sub.Active(now) {
		return sub
	}
	ids := make([]string, 0, len(st.Data.Centers))
	for id := range st.Data.Centers {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		c := st.Data.Centers[id]
		_, staff := st.Data.Memberships[studentID][c.StaffGroupID]
		if c.OwnerID != studentID && !staff {
			continue
		}
		if sub := st.centerSubLocked(c, now); sub != nil {
			return sub
		}
	}
	return nil
}

// ===================== Markaz sahifasidagi qisqa holat =====================

type CenterPlanBrief struct {
	Plan       PlanID `json:"plan"`
	Name       string `json:"name"`
	Until      int64  `json:"until"`
	Active     bool   `json:"active"`
	Groups     int    `json:"groups"` // qamralgan
	MaxGroups  int    `json:"maxGroups"`
	UsedTests  int    `json:"usedTests"`
	Tests      int    `json:"tests"`
	DaysLeft   int    `json:"daysLeft"`
	OverGroups int    `json:"overGroups"` // tarifdan tashqari qolgan guruhlar (shu markazda)
}

// centerPlanBriefLocked: markazning tarif holati (tarif hech qachon olinmagan — nil)
func (st *Store) centerPlanBriefLocked(c *Center, now int64) (*CenterPlanBrief, map[string]bool) {
	sub := st.Data.Subscriptions[subKey(c.OwnerID, true)]
	if sub == nil || !containsStr(sub.CenterIDs, c.ID) {
		return nil, nil
	}
	p, _ := GetPlan(sub.Plan)
	b := &CenterPlanBrief{Plan: sub.Plan, Name: p.Name, Until: sub.Until, Active: sub.Active(now),
		MaxGroups: p.Groups, UsedTests: sub.Usage[sub.usageKey(now)], Tests: p.Tests}
	covered := st.centerCoveredLocked(sub)
	b.Groups = len(covered)
	if b.Active {
		b.DaysLeft = int((sub.Until - now + 86400000 - 1) / 86400000)
	}
	for _, g := range c.Groups {
		if !covered[g.GroupID] {
			b.OverGroups++
		}
	}
	if !b.Active {
		covered = nil
	}
	return b, covered
}

// ===================== API =====================

type CenterBillingCenter struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Groups int    `json:"groups"`
	Mine   bool   `json:"mine"` // obunada
}

type CenterBillingView struct {
	Plans       []Plan                `json:"plans"`
	Sub         *Subscription         `json:"sub"`
	Active      bool                  `json:"active"`
	UsedTests   int                   `json:"usedTests"`
	UsedScans   int                   `json:"usedScans"`
	Covered     int                   `json:"covered"` // qamralgan guruhlar
	Centers     []CenterBillingCenter `json:"centers"` // egasining markazlari (filiallar)
	CanPay      bool                  `json:"canPay"`  // faqat ega
	Owner       string                `json:"owner"`
	Orders      []Order               `json:"orders"`
	Providers   map[string]bool       `json:"providers"`
	Card        *CardInfo             `json:"card,omitempty"`
	DemoPay     bool                  `json:"demoPay"`
	ServerNow   int64                 `json:"serverNow"`
	CurrentID   string                `json:"currentId"` // sahifa ochilgan markaz
	TeacherSubs int                   `json:"teacherSubs"`
}

func (s *Server) centerBillingViewLocked(c *Center, role CenterRole) CenterBillingView {
	st := s.store
	now := time.Now().UnixMilli()
	month := monthKey(now)
	v := CenterBillingView{Plans: CenterPlans, Centers: []CenterBillingCenter{}, Orders: []Order{},
		CanPay: role == CenterOwner, Owner: s.nameLocked(c.OwnerID), CurrentID: c.ID, ServerNow: now,
		DemoPay:   s.auth.DevAuth && role == CenterOwner,
		Providers: map[string]bool{"payme": s.pay.Payme(), "click": s.pay.Click(), "card": cardEnabled()},
		Card:      cardInfo()}
	sub := st.Data.Subscriptions[subKey(c.OwnerID, true)]
	if sub != nil {
		v.Sub = sub.clone()
		v.Active = sub.Active(now)
		v.UsedTests, v.UsedScans = sub.Usage[month], sub.AiUsage[month]
		v.Covered = len(st.centerCoveredLocked(sub))
	}
	for _, x := range st.Data.Centers {
		if x.OwnerID != c.OwnerID {
			continue
		}
		v.Centers = append(v.Centers, CenterBillingCenter{ID: x.ID, Name: x.Name, Groups: len(x.Groups),
			Mine: sub != nil && containsStr(sub.CenterIDs, x.ID)})
	}
	sort.Slice(v.Centers, func(i, j int) bool { return v.Centers[i].ID < v.Centers[j].ID })
	if role == CenterOwner {
		for _, o := range st.Data.Orders {
			if o.OwnerID == c.OwnerID && o.Status == OrderPaid && len(o.CenterIDs) > 0 {
				v.Orders = append(v.Orders, *o)
			}
		}
		sort.Slice(v.Orders, func(i, j int) bool { return v.Orders[i].CreatedAt > v.Orders[j].CreatedAt })
		if len(v.Orders) > 20 {
			v.Orders = v.Orders[:20]
		}
	}
	// markaz guruhlarini hozir shaxsiy obuna bilan qamrab turgan o'qituvchilar (ma'lumot uchun)
	seen := map[string]bool{}
	for _, g := range c.Groups {
		for _, x := range st.coveringLocked(g.GroupID, now) {
			if !x.Center && !seen[x.OwnerID] {
				seen[x.OwnerID] = true
			}
		}
	}
	v.TeacherSubs = len(seen)
	return v
}

// GET /api/centers/{id}/billing — ega va adminlar
func (s *Server) handleCenterBilling(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	if !role.manager() {
		writeErr(w, http.StatusForbidden, "Markaz tarifini ega va adminlar ko'radi")
		return
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	writeJSON(w, http.StatusOK, s.centerBillingViewLocked(cur, role))
}

// POST /api/centers/{id}/billing/order {plan, centerIds, provider} -> {order, payUrl} — faqat ega
func (s *Server) handleCenterOrder(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	if role != CenterOwner {
		writeErr(w, http.StatusForbidden, "Markaz tarifini faqat ega to'laydi")
		return
	}
	me := identityFrom(r)
	var req struct {
		Plan      PlanID   `json:"plan"`
		CenterIDs []string `json:"centerIds"`
		Provider  string   `json:"provider"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	p, found := GetPlan(req.Plan)
	if !found || !p.Center {
		writeErr(w, http.StatusBadRequest, "Tarif topilmadi")
		return
	}
	if !s.providerOK(req.Provider) {
		writeErr(w, http.StatusBadRequest, "Bu to'lov usuli hozircha ulanmagan")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	ids := []string{}
	for _, id := range req.CenterIDs {
		x := s.store.Data.Centers[id]
		if x == nil || x.OwnerID != c.OwnerID {
			writeErr(w, http.StatusForbidden, "Faqat o'zingizga tegishli markazlarni tanlang")
			return
		}
		if !containsStr(ids, id) {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 || len(ids) > p.Centers {
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("%s tarifida 1–%d ta filial tanlanadi", p.Name, p.Centers))
		return
	}
	o := &Order{
		ID: s.store.nextOrderIDLocked(), OwnerID: c.OwnerID, OwnerTg: me.TgID, Plan: p.ID, GroupIDs: []string{},
		CenterIDs: ids, Amount: p.Price, Status: OrderPending, CreatedAt: time.Now().UnixMilli(), Provider: req.Provider,
	}
	s.store.Data.Orders[o.ID] = o
	s.store.touch("order", o.ID)
	writeJSON(w, http.StatusOK, map[string]any{"order": o, "payUrl": s.payURL(o)})
}
