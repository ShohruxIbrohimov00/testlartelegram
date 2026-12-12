package main

import (
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Platforma admini paneli (ADMIN_TG_IDS): umumiy statistika, o'qituvchilar, foydalanuvchilar,
// obunani qo'lda berish. Faqat o'qish + bitta yozish amali (obuna sovg'asi).

const adminDayMs = int64(24 * time.Hour / time.Millisecond)

type adminDay struct {
	Day      string `json:"day"` // YYYY-MM-DD (Toshkent)
	Tests    int    `json:"tests"`
	Attempts int    `json:"attempts"`
}

func dayKeyMs(ms int64) string { return dayKey(time.UnixMilli(ms)) }

// adminTeachersLocked: studentID -> admin bo'lgan guruhlar (xodimlar guruhisiz)
func (s *Server) adminTeachersLocked() map[string][]string {
	st := s.store
	staff := map[string]bool{}
	for _, g := range st.Data.Groups {
		if g.Staff {
			staff[g.ID] = true
		}
	}
	out := map[string][]string{}
	for sid, m := range st.Data.Memberships {
		for gid, role := range m {
			if role == MemberAdmin && !staff[gid] {
				out[sid] = append(out[sid], gid)
			}
		}
	}
	for _, gs := range out {
		sort.Strings(gs)
	}
	return out
}

// GET /api/admin/overview
func (s *Server) handleAdminOverview(w http.ResponseWriter, r *http.Request) {
	now := time.Now().UnixMilli()
	month := time.Now().In(uzTime).Format("2006-01")
	st := s.store
	st.mu.RLock()
	defer st.mu.RUnlock()

	teachers := s.adminTeachersLocked()
	users := map[string]int{"total": len(st.Data.Students), "teachers": len(teachers), "webSessions": len(st.Data.WebSessions)}
	withTg := 0
	for _, x := range st.Data.Students {
		if x.TgID != 0 {
			withTg++
		}
	}
	users["telegram"] = withTg
	users["parents"] = len(st.Data.Parents)

	groups := map[string]int{"total": 0, "active": 0, "channels": 0, "centers": len(st.Data.Centers)}
	for _, g := range st.Data.Groups {
		if g.Staff {
			continue
		}
		groups["total"]++
		if !g.Inactive {
			groups["active"]++
		}
		if g.Kind == "channel" {
			groups["channels"]++
		}
	}

	tests := map[string]int{"total": len(st.Data.Tests)}
	days := map[string]*adminDay{}
	var order []string
	for i := 13; i >= 0; i-- {
		k := dayKeyMs(now - int64(i)*adminDayMs)
		days[k] = &adminDay{Day: k}
		order = append(order, k)
	}
	for _, t := range st.Data.Tests {
		tests[string(t.Status)]++
		if t.Library {
			tests["library"]++
		}
		if t.Live {
			tests["live"]++
		}
		if t.StartedAt != nil {
			if d := days[dayKeyMs(*t.StartedAt)]; d != nil {
				d.Tests++
			}
		}
	}
	submissions := 0
	for _, rows := range st.Data.Results {
		submissions += len(rows)
	}
	for _, ses := range st.Data.Sessions {
		if d := days[dayKeyMs(ses.StartedAt)]; d != nil {
			d.Attempts++
		}
	}
	daily := make([]adminDay, 0, len(order))
	for _, k := range order {
		daily = append(daily, *days[k])
	}

	money := map[string]any{}
	byPlan := map[string]int{}
	activeSubs, scans := 0, 0
	for _, sub := range st.Data.Subscriptions {
		scans += sub.AiUsage[month] + trialScans(sub, month)
		if sub.Active(now) {
			activeSubs++
			byPlan[string(sub.Plan)]++
		}
	}
	rev30, revAll, paid, pending := 0, 0, 0, 0
	for _, o := range st.Data.Orders {
		switch {
		case o.Status == OrderPaid && o.Provider != "demo" && o.Provider != "gift":
			paid++
			revAll += o.Amount
			if now-o.PaidAt <= 30*adminDayMs {
				rev30 += o.Amount
			}
		case o.Status == OrderPending && o.Provider == "card" && o.ReceiptAt > 0:
			pending++
		}
	}
	money["activeSubs"], money["byPlan"], money["revenue30"], money["revenueAll"] = activeSubs, byPlan, rev30, revAll
	money["paidOrders"], money["pendingReceipts"] = paid, pending

	writeJSON(w, http.StatusOK, map[string]any{
		"users": users, "groups": groups, "tests": tests, "submissions": submissions,
		"money": money, "aiScansMonth": scans, "daily": daily, "now": now,
	})
}

type adminUserRow struct {
	ID          string       `json:"id"`
	Name        string       `json:"name"`
	TgID        int64        `json:"tgId,omitempty"`
	AdminGroups []string     `json:"adminGroups"` // nomlari
	MemberOf    int          `json:"memberOf"`
	Tests       int          `json:"tests"` // admin guruhlariga chiqarilgan testlar
	Results     int          `json:"results"`
	Sub         *adminSubRow `json:"sub,omitempty"`
	Paid        int          `json:"paid"` // jami to'lagan (so'm)
	Admin       bool         `json:"admin,omitempty"`
}

type adminSubRow struct {
	Plan   PlanID `json:"plan"`
	Name   string `json:"name"`
	Until  int64  `json:"until"`
	Active bool   `json:"active"`
	Center bool   `json:"center,omitempty"`
}

// GET /api/admin/users?role=teachers|all&q=...
func (s *Server) handleAdminUsers(w http.ResponseWriter, r *http.Request) {
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	onlyTeachers := r.URL.Query().Get("role") != "all"
	now := time.Now().UnixMilli()
	admins := adminTgIDs()
	st := s.store
	st.mu.RLock()
	defer st.mu.RUnlock()

	teachers := s.adminTeachersLocked()
	gname := map[string]string{}
	for _, g := range st.Data.Groups {
		gname[g.ID] = g.Name
	}
	testsByGroup := map[string]int{}
	for _, t := range st.Data.Tests {
		for _, gid := range t.GroupIDs {
			testsByGroup[gid]++
		}
	}
	results := map[string]int{}
	for _, rows := range st.Data.Results {
		for _, row := range rows {
			results[row.Student.ID]++
		}
	}
	paid := map[string]int{}
	for _, o := range st.Data.Orders {
		if o.Status == OrderPaid && o.Provider != "demo" && o.Provider != "gift" {
			paid[o.OwnerID] += o.Amount
		}
	}

	rows := []adminUserRow{}
	for _, x := range st.Data.Students {
		gs := teachers[x.ID]
		sub := st.Data.Subscriptions[subKey(x.ID, false)]
		if sub == nil {
			sub = st.Data.Subscriptions[subKey(x.ID, true)]
		}
		if onlyTeachers && len(gs) == 0 && sub == nil {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(x.Name), q) && !strings.Contains(strconv.FormatInt(x.TgID, 10), q) && x.ID != q {
			continue
		}
		row := adminUserRow{ID: x.ID, Name: x.Name, TgID: x.TgID, AdminGroups: []string{}, MemberOf: len(st.Data.Memberships[x.ID]),
			Results: results[x.ID], Paid: paid[x.ID], Admin: x.TgID != 0 && admins[x.TgID]}
		seen := map[string]bool{}
		for _, gid := range gs {
			row.AdminGroups = append(row.AdminGroups, gname[gid])
			if !seen[gid] {
				row.Tests += testsByGroup[gid]
				seen[gid] = true
			}
		}
		if sub != nil {
			p, _ := GetPlan(sub.Plan)
			row.Sub = &adminSubRow{Plan: sub.Plan, Name: p.Name, Until: sub.Until, Active: sub.Active(now), Center: sub.Center}
		}
		rows = append(rows, row)
	}
	sort.Slice(rows, func(i, j int) bool {
		a, b := rows[i], rows[j]
		if (a.Sub != nil && a.Sub.Active) != (b.Sub != nil && b.Sub.Active) {
			return a.Sub != nil && a.Sub.Active
		}
		if a.Tests != b.Tests {
			return a.Tests > b.Tests
		}
		if a.Results != b.Results {
			return a.Results > b.Results
		}
		return a.Name < b.Name
	})
	total := len(rows)
	if len(rows) > 200 {
		rows = rows[:200]
	}
	writeJSON(w, http.StatusOK, map[string]any{"users": rows, "total": total})
}

// trialScans: bepul hafta skanerlari oy bo'yicha ajratilmaydi — hafta shu oyda faol bo'lsa shu oyga yoziladi
func trialScans(sub *Subscription, month string) int {
	if sub.Plan == PlanTrial && monthKey(sub.Until) >= month {
		return sub.AiUsage["trial"]
	}
	return 0
}

// POST /api/admin/gift {ownerId, plan, days} — o'qituvchiga obunani qo'lda berish (bepul).
// Obuna davom etayotgan bo'lsa — davomiga qo'shiladi. Guruhlar: o'qituvchi admin bo'lgan guruhlar (tarif chegarasigacha).
func (s *Server) handleAdminGift(w http.ResponseWriter, r *http.Request) {
	var req struct {
		OwnerID string `json:"ownerId"`
		Plan    PlanID `json:"plan"`
		Days    int    `json:"days"`
	}
	if err := jsonDecodeLimited(w, r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "So'rov noto'g'ri")
		return
	}
	p, ok := GetPlan(req.Plan)
	if !ok || p.Center || req.Plan == PlanTrial {
		writeErr(w, http.StatusBadRequest, "Tarif noto'g'ri")
		return
	}
	if req.Days < 1 || req.Days > 366 {
		writeErr(w, http.StatusBadRequest, "Kunlar 1 dan 366 gacha bo'lishi kerak")
		return
	}
	now := time.Now().UnixMilli()
	st := s.store
	st.mu.Lock()
	var owner *Student
	for i := range st.Data.Students {
		if st.Data.Students[i].ID == req.OwnerID {
			owner = &st.Data.Students[i]
			break
		}
	}
	if owner == nil {
		st.mu.Unlock()
		writeErr(w, http.StatusNotFound, "Foydalanuvchi topilmadi")
		return
	}
	groups := s.adminTeachersLocked()[owner.ID]
	groups = st.courseGroupsLocked(groups)
	if len(groups) > p.Groups {
		groups = groups[:p.Groups]
	}
	key := subKey(owner.ID, false)
	sub := st.Data.Subscriptions[key]
	if sub == nil {
		sub = &Subscription{OwnerID: owner.ID, Usage: map[string]int{}, AiUsage: map[string]int{}}
		st.Data.Subscriptions[key] = sub
	}
	base := now
	if sub.Active(now) && sub.Plan != PlanTrial {
		base = sub.Until
	}
	if owner.TgID != 0 {
		sub.OwnerTg = owner.TgID
	}
	sub.Plan = req.Plan
	sub.Until = base + int64(req.Days)*adminDayMs
	if len(groups) > 0 || len(sub.GroupIDs) == 0 {
		sub.GroupIDs = append([]string(nil), groups...)
	}
	sub.Reminded = false
	st.touch("subscription", key)
	// Hisob uchun: 0 so'mlik "gift" buyurtma (daromadga qo'shilmaydi)
	o := &Order{ID: fmt.Sprintf("gift%d", now), OwnerID: owner.ID, OwnerTg: owner.TgID, Plan: req.Plan, GroupIDs: sub.GroupIDs,
		Status: OrderPaid, CreatedAt: now, PaidAt: now, Provider: "gift"}
	st.Data.Orders[o.ID] = o
	st.touch("order", o.ID)
	until, tg, nGroups := sub.Until, owner.TgID, len(sub.GroupIDs)
	st.mu.Unlock()

	if s.bot != nil && tg != 0 {
		s.bot.SendPrivate(tg, "gift", fmt.Sprintf("🎁 Sizga «%s» tarifi %d kunga sovg'a qilindi.\nAmal qilish muddati: %s gacha.",
			p.Name, req.Days, time.UnixMilli(until).In(uzTime).Format("02.01.2006")), "", "")
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "until": until, "groups": nGroups})
}
