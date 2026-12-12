package main

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
)

// CRM davomi: yangi mijozlar (lidlar), xarajatlar va o'qituvchi oyligi. Faqat markaz egasi va adminlari.
//
// Oylik qoidasi (SalaryRule): percent — o'qituvchi guruhlariga tushgan pulning foizi; lesson — o'tilgan
// (davomati yopilgan) har dars uchun; fixed — oyiga qat'iy.
// Foiz bazasi: to'lov guruhga emas, o'quvchiga yoziladi. Shuning uchun o'quvchining shu oydagi to'lovi
// uning shu oy hisoblari nisbatida guruhlarga bo'linadi. Shu oyda hisobi yo'q to'lov bazaga kirmaydi.
// Berilgan oylik (avans ham) — "salary" turidagi xarajat, TeacherID va Month bilan.

const (
	maxLeads    = 3000
	maxExpenses = 10000
)

var leadStatuses = map[string]bool{"new": true, "contacted": true, "trial": true, "joined": true, "lost": true}

var expenseCats = map[string]string{"salary": "Oylik", "rent": "Ijara", "ads": "Reklama", "utilities": "Kommunal",
	"supplies": "Jihoz va qog'oz", "tax": "Soliq", "other": "Boshqa"}

type Lead struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Phone     string `json:"phone"`
	Subject   string `json:"subject,omitempty"`
	Source    string `json:"source,omitempty"` // Instagram, tanish, banner...
	Status    string `json:"status"`
	Note      string `json:"note,omitempty"`
	NextAt    string `json:"nextAt,omitempty"` // keyingi aloqa sanasi YYYY-MM-DD
	CreatedAt int64  `json:"createdAt"`
	UpdatedAt int64  `json:"updatedAt"`
	By        string `json:"by"`
}

type Expense struct {
	ID        string `json:"id"`
	Cat       string `json:"cat"`
	Amount    int    `json:"amount"`
	Month     string `json:"month"` // qaysi oy hisobidan
	Note      string `json:"note,omitempty"`
	TeacherID string `json:"teacherId,omitempty"`
	At        int64  `json:"at"`
	By        string `json:"by"`
	Cancelled bool   `json:"cancelled,omitempty"`
}

type SalaryRule struct {
	Mode  string `json:"mode"` // percent | lesson | fixed
	Value int    `json:"value"`
}

func tooLong(max int, xs ...string) bool {
	for _, x := range xs {
		if utf8.RuneCountInString(x) > max {
			return true
		}
	}
	return false
}

// ===================== Lidlar =====================

// GET /api/centers/{id}/crm/leads
func (s *Server) handleLeads(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadManager(w, r)
	if !ok {
		return
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	leads := []*Lead{}
	if crm := s.store.Data.Crm[c.ID]; crm != nil {
		leads = append(leads, crm.Leads...)
	}
	today := dateKey(time.Now())
	open := func(l *Lead) bool { return l.Status != "joined" && l.Status != "lost" }
	due := func(l *Lead) bool { return open(l) && l.NextAt != "" && l.NextAt <= today }
	// Bugun bog'lanish kerak bo'lganlar tepada, keyin ochiqlar, har birida yangisi oldinda
	sort.SliceStable(leads, func(i, j int) bool {
		a, b := leads[i], leads[j]
		if due(a) != due(b) {
			return due(a)
		}
		if open(a) != open(b) {
			return open(a)
		}
		return a.CreatedAt > b.CreatedAt
	})
	counts := map[string]int{}
	dueN := 0
	for _, l := range leads {
		counts[l.Status]++
		if due(l) {
			dueN++
		}
	}
	conv := 0
	if n := counts["joined"] + counts["lost"]; n > 0 {
		conv = int(math.Round(float64(counts["joined"]) / float64(n) * 100))
	}
	writeJSON(w, http.StatusOK, map[string]any{"leads": leads, "counts": counts, "due": dueN, "conversion": conv, "today": today})
}

// POST /api/centers/{id}/crm/leads {id?, name, phone, subject, source, status, note, nextAt} — qo'shish yoki yangilash
func (s *Server) handleSaveLead(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadManager(w, r)
	if !ok {
		return
	}
	var in Lead
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri so'rov")
		return
	}
	for _, f := range []*string{&in.Name, &in.Phone, &in.Subject, &in.Source, &in.Note} {
		*f = strings.TrimSpace(*f)
	}
	if in.Status == "" {
		in.Status = "new"
	}
	switch {
	case in.Name == "":
		writeErr(w, http.StatusBadRequest, "Ismini yozing")
		return
	case tooLong(60, in.Name, in.Subject, in.Source) || tooLong(30, in.Phone) || tooLong(500, in.Note):
		writeErr(w, http.StatusBadRequest, "Matn juda uzun")
		return
	case !leadStatuses[in.Status]:
		writeErr(w, http.StatusBadRequest, "Holat noto'g'ri")
		return
	}
	if in.NextAt != "" {
		if _, err := time.Parse("2006-01-02", in.NextAt); err != nil {
			writeErr(w, http.StatusBadRequest, "Sana noto'g'ri")
			return
		}
	}
	me := identityFrom(r)
	now := time.Now().UnixMilli()
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	crm := s.store.crmLocked(c.ID)
	var l *Lead
	if in.ID != "" {
		for _, x := range crm.Leads {
			if x.ID == in.ID {
				l = x
			}
		}
		if l == nil {
			writeErr(w, http.StatusNotFound, "Mijoz topilmadi")
			return
		}
		in.CreatedAt, in.By = l.CreatedAt, l.By
	} else {
		if len(crm.Leads) >= maxLeads {
			writeErr(w, http.StatusConflict, "Mijozlar ro'yxati to'lgan — eskilarini o'chiring")
			return
		}
		crm.NextOp++
		in.ID, in.CreatedAt, in.By = fmt.Sprintf("l%d", crm.NextOp), now, me.StudentID
		l = &Lead{}
		crm.Leads = append(crm.Leads, l)
	}
	in.UpdatedAt = now
	*l = in
	s.store.touch("crm", c.ID)
	writeJSON(w, http.StatusOK, l)
}

// DELETE /api/centers/{id}/crm/leads/{lid}
func (s *Server) handleDeleteLead(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadManager(w, r)
	if !ok {
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	crm := s.store.crmLocked(c.ID)
	for i, l := range crm.Leads {
		if l.ID == r.PathValue("lid") {
			crm.Leads = append(crm.Leads[:i:i], crm.Leads[i+1:]...)
			s.store.touch("crm", c.ID)
			writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
			return
		}
	}
	writeErr(w, http.StatusNotFound, "Mijoz topilmadi")
}

// ===================== Xarajat va oylik =====================

type SalaryRow struct {
	TeacherID string      `json:"teacherId"`
	Name      string      `json:"name"`
	Groups    int         `json:"groups"`
	Rule      *SalaryRule `json:"rule,omitempty"`
	Base      int         `json:"base"`    // guruhlariga tushgan pul
	Lessons   int         `json:"lessons"` // davomati yopilgan darslar
	Earned    int         `json:"earned"`
	Paid      int         `json:"paid"`
	Due       int         `json:"due"`
}

// groupIncome: oydagi to'lovlar guruhlar bo'yicha (o'quvchining shu oy hisoblari nisbatida)
func (c *CenterCRM) groupIncome(month string) map[string]float64 {
	type share struct {
		total int
		by    map[string]int
	}
	st := map[string]*share{}
	for k, v := range c.Charges[month] {
		sid, gid, _ := strings.Cut(k, "|")
		if v <= 0 {
			continue
		}
		x := st[sid]
		if x == nil {
			x = &share{by: map[string]int{}}
			st[sid] = x
		}
		x.total += v
		x.by[gid] += v
	}
	out := map[string]float64{}
	for _, p := range c.Payments {
		if p.Cancelled || monthOf(time.UnixMilli(p.At)) != month {
			continue
		}
		if x := st[p.StudentID]; x != nil {
			for gid, v := range x.by {
				out[gid] += float64(p.Amount) * float64(v) / float64(x.total)
			}
		}
	}
	return out
}

func (s *Server) salariesLocked(c *Center, crm *CenterCRM, month string) []SalaryRow {
	income := crm.groupIncome(month)
	lessons := map[string]int{}
	for _, a := range s.store.Data.Att {
		if a.CenterID == c.ID && a.Closed && strings.HasPrefix(a.Date, month) {
			lessons[a.GroupID]++
		}
	}
	rows := map[string]*SalaryRow{}
	base := map[string]float64{}
	row := func(id string) *SalaryRow {
		if rows[id] == nil {
			rows[id] = &SalaryRow{TeacherID: id, Name: s.nameLocked(id), Rule: crm.Salaries[id]}
		}
		return rows[id]
	}
	for _, g := range c.Groups {
		if g.TeacherID == "" {
			continue
		}
		x := row(g.TeacherID)
		x.Groups++
		x.Lessons += lessons[g.GroupID]
		base[g.TeacherID] += income[g.GroupID]
	}
	for id := range crm.Salaries {
		row(id)
	}
	for _, e := range crm.Expenses {
		if !e.Cancelled && e.Cat == "salary" && e.TeacherID != "" && e.Month == month {
			row(e.TeacherID).Paid += e.Amount
		}
	}
	out := []SalaryRow{}
	for id, x := range rows {
		x.Base = int(math.Round(base[id]))
		if x.Rule != nil {
			switch x.Rule.Mode {
			case "percent":
				x.Earned = int(math.Round(base[id] * float64(x.Rule.Value) / 100))
			case "lesson":
				x.Earned = x.Lessons * x.Rule.Value
			case "fixed":
				x.Earned = x.Rule.Value
			}
		}
		x.Due = x.Earned - x.Paid
		out = append(out, *x)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

func validMonth(m string) bool {
	_, err := time.Parse("2006-01", m)
	return err == nil
}

// GET /api/centers/{id}/crm/expenses?month=YYYY-MM — foyda, xarajatlar va oyliklar
func (s *Server) handleExpenses(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadManager(w, r)
	if !ok {
		return
	}
	month := r.URL.Query().Get("month")
	if month == "" {
		month = monthOf(time.Now())
	}
	if !validMonth(month) {
		writeErr(w, http.StatusBadRequest, "Oy noto'g'ri")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	crm := s.store.crmLocked(c.ID)
	// Foiz bazasi shu oy hisoblariga tayanadi: ular hali yozilmagan bo'lsa — avval yoziladi
	if month == monthOf(time.Now()) && s.store.ensureChargesLocked(cur, crm, month) {
		s.store.touch("crm", c.ID)
	}
	type view struct {
		Expense
		ByName  string `json:"byName"`
		Teacher string `json:"teacher,omitempty"`
	}
	list := []view{}
	total, income := 0, 0
	byCat := map[string]int{}
	for i := len(crm.Expenses) - 1; i >= 0; i-- {
		e := crm.Expenses[i]
		if e.Month != month {
			continue
		}
		v := view{Expense: *e, ByName: s.nameLocked(e.By)}
		if e.TeacherID != "" {
			v.Teacher = s.nameLocked(e.TeacherID)
		}
		list = append(list, v)
		if !e.Cancelled {
			total += e.Amount
			byCat[e.Cat] += e.Amount
		}
	}
	for _, p := range crm.Payments {
		if !p.Cancelled && monthOf(time.UnixMilli(p.At)) == month {
			income += p.Amount
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"month": month, "income": income, "total": total, "profit": income - total, "byCat": byCat,
		"expenses": list, "salaries": s.salariesLocked(cur, crm, month), "cats": expenseCats,
	})
}

// centerStaffLocked: shu markazda guruhi bor yoki xodimlar guruhi a'zosi
func (s *Server) centerStaffLocked(c *Center, id string) bool {
	if id == c.OwnerID {
		return true
	}
	for _, g := range c.Groups {
		if g.TeacherID == id {
			return true
		}
	}
	_, ok := s.store.Data.Memberships[id][c.StaffGroupID]
	return ok
}

// POST /api/centers/{id}/crm/expenses {cat, amount, month?, note, teacherId?}
func (s *Server) handleAddExpense(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadManager(w, r)
	if !ok {
		return
	}
	var in Expense
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&in); err != nil || in.Amount <= 0 || in.Amount > 1_000_000_000 {
		writeErr(w, http.StatusBadRequest, "Summa 1 – 1 000 000 000 so'm")
		return
	}
	now := time.Now()
	in.Note = strings.TrimSpace(in.Note)
	if in.Month == "" {
		in.Month = monthOf(now)
	}
	switch {
	case expenseCats[in.Cat] == "":
		writeErr(w, http.StatusBadRequest, "Xarajat turini tanlang")
		return
	case !validMonth(in.Month) || in.Month > monthOf(now):
		writeErr(w, http.StatusBadRequest, "Oy noto'g'ri")
		return
	case tooLong(300, in.Note):
		writeErr(w, http.StatusBadRequest, "Izoh 300 belgidan oshmasin")
		return
	case in.Cat == "salary" && in.TeacherID == "":
		writeErr(w, http.StatusBadRequest, "Kimga berilganini tanlang")
		return
	}
	if in.Cat != "salary" {
		in.TeacherID = ""
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil || (in.TeacherID != "" && !s.centerStaffLocked(cur, in.TeacherID)) {
		writeErr(w, http.StatusNotFound, "Xodim topilmadi")
		return
	}
	crm := s.store.crmLocked(c.ID)
	if len(crm.Expenses) >= maxExpenses {
		writeErr(w, http.StatusConflict, "Xarajatlar ro'yxati to'lgan")
		return
	}
	crm.NextOp++
	e := &Expense{ID: fmt.Sprintf("e%d", crm.NextOp), Cat: in.Cat, Amount: in.Amount, Month: in.Month, Note: in.Note,
		TeacherID: in.TeacherID, At: now.UnixMilli(), By: identityFrom(r).StudentID}
	crm.Expenses = append(crm.Expenses, e)
	s.store.touch("crm", c.ID)
	writeJSON(w, http.StatusOK, e)
}

// POST /api/centers/{id}/crm/expenses/{eid}/cancel — xato yozuv (o'chmaydi, belgilanadi)
func (s *Server) handleCancelExpense(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadManager(w, r)
	if !ok {
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	for _, e := range s.store.crmLocked(c.ID).Expenses {
		if e.ID == r.PathValue("eid") {
			e.Cancelled = true
			s.store.touch("crm", c.ID)
			writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
			return
		}
	}
	writeErr(w, http.StatusNotFound, "Xarajat topilmadi")
}

// POST /api/centers/{id}/crm/salary {teacherId, mode, value} — mode "" — qoidani olib tashlash
func (s *Server) handleSalaryRule(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadManager(w, r)
	if !ok {
		return
	}
	var in struct {
		TeacherID string `json:"teacherId"`
		SalaryRule
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri so'rov")
		return
	}
	max := 100_000_000
	switch in.Mode {
	case "percent":
		max = 100
	case "lesson", "fixed", "":
	default:
		writeErr(w, http.StatusBadRequest, "Oylik turini tanlang")
		return
	}
	if in.Mode != "" && (in.Value <= 0 || in.Value > max) {
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("Qiymat 1 – %d", max))
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil || !s.centerStaffLocked(cur, in.TeacherID) {
		writeErr(w, http.StatusNotFound, "Xodim topilmadi")
		return
	}
	crm := s.store.crmLocked(c.ID)
	if crm.Salaries == nil {
		crm.Salaries = map[string]*SalaryRule{}
	}
	if in.Mode == "" {
		delete(crm.Salaries, in.TeacherID)
	} else {
		crm.Salaries[in.TeacherID] = &SalaryRule{Mode: in.Mode, Value: in.Value}
	}
	s.store.touch("crm", c.ID)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
