package main

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"math/big"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// 3-qadam (katta yangilanish): o'quv markaz CRM'i — to'lovlar, qarzdorlik, davomat.
//
// To'lovlar (faqat ega/admin):
//   - Guruhning oylik narxi (Fees). Har oy boshida (va narx qo'yilganda joriy oy uchun) guruh
//     a'zolariga hisob (Charges[oy]["o'quvchi|guruh"]) yoziladi: narx − chegirma % yoki shaxsiy narx.
//     Oy uchun "to'xtatilgan" o'quvchiga hisob yozilmaydi. Yozilgan hisobni qo'lda o'zgartirish mumkin.
//   - To'lov qo'lda kiritiladi (naqd, karta, o'tkazma...). Balans = to'lovlar − hisoblar.
//     To'lov kiritilganda o'quvchi va ota-onasiga bot orqali chek boradi.
//   - Eslatma: oyning RemindDay-kunidan boshlab qarzdorga (o'quvchi va ota-onaga) har RemindEvery kunda,
//     oyiga ko'pi bilan 3 marta. Qo'lda ham yuborish mumkin.
// Davomat (o'qituvchi — o'z guruhlari, ega/admin — hammasi):
//   - Dars (jadvaldagi Lesson) + sana = varaq (AttSheet): keldi / kechikdi / kelmadi / sababli.
//   - "Kod bilan": o'qituvchi 4 xonali kod ochadi (15 daqiqa), o'quvchilar ilovada kodni kiritib
//     o'zini belgilaydi. Varaq yopilganda kelmaganlarning ota-onasiga xabar (sozlamada o'chirsa bo'ladi).

const (
	AttPresent = "present"
	AttLate    = "late"
	AttAbsent  = "absent"
	AttExcused = "excused"
)

var attStatuses = map[string]bool{AttPresent: true, AttLate: true, AttAbsent: true, AttExcused: true}

var payMethods = map[string]string{"cash": "naqd", "card": "karta", "transfer": "o'tkazma", "click": "Click", "payme": "Payme", "other": "boshqa"}

type CrmStudent struct {
	StudentID   string          `json:"studentId"`
	Discount    int             `json:"discount,omitempty"` // %
	Custom      map[string]int  `json:"custom,omitempty"`   // guruh -> shaxsiy oylik narx
	Paused      map[string]bool `json:"paused,omitempty"`   // oy (YYYY-MM) -> hisob yozilmaydi
	Phone       string          `json:"phone,omitempty"`
	ParentPhone string          `json:"parentPhone,omitempty"`
	Note        string          `json:"note,omitempty"`
	Since       string          `json:"since"` // birinchi hisob oyi
}

type Payment struct {
	ID           string `json:"id"`
	StudentID    string `json:"studentId"`
	Amount       int    `json:"amount"`
	Method       string `json:"method"`
	At           int64  `json:"at"`
	Note         string `json:"note,omitempty"`
	By           string `json:"by"`
	Cancelled    bool   `json:"cancelled,omitempty"`
	CancelReason string `json:"cancelReason,omitempty"`
}

type CenterCRM struct {
	CenterID     string                    `json:"centerId"`
	Fees         map[string]int            `json:"fees"`     // guruh -> oylik narx (so'm)
	Students     map[string]*CrmStudent    `json:"students"` // o'quvchi -> hisob kartasi
	Charges      map[string]map[string]int `json:"charges"`  // oy -> "o'quvchi|guruh" -> summa
	Payments     []Payment                 `json:"payments"`
	RemindDay    int                       `json:"remindDay"`   // 1..28
	RemindEvery  int                       `json:"remindEvery"` // kun
	NotifyAbsent bool                      `json:"notifyAbsent"`
	PayInfo      string                    `json:"payInfo,omitempty"`     // to'lov rekvizitlari (eslatmada)
	Reminded     map[string]string         `json:"reminded,omitempty"`    // o'quvchi -> oxirgi eslatma sanasi
	RemindCount  map[string]int            `json:"remindCount,omitempty"` // "oy|o'quvchi" -> soni
	NextPay      int                       `json:"nextPay"`
	// Lidlar, xarajatlar va o'qituvchi oyligi (crm_ops.go)
	Leads    []*Lead                `json:"leads,omitempty"`
	Expenses []*Expense             `json:"expenses,omitempty"`
	Salaries map[string]*SalaryRule `json:"salaries,omitempty"` // xodim ID -> qoida
	NextOp   int                    `json:"nextOp,omitempty"`
}

func newCRM(centerID string) *CenterCRM {
	return &CenterCRM{CenterID: centerID, Fees: map[string]int{}, Students: map[string]*CrmStudent{},
		Charges: map[string]map[string]int{}, Payments: []Payment{}, RemindDay: 5, RemindEvery: 7,
		NotifyAbsent: true, Reminded: map[string]string{}, RemindCount: map[string]int{}}
}

func (c *CenterCRM) clone() *CenterCRM {
	b, _ := json.Marshal(c)
	var out CenterCRM
	_ = json.Unmarshal(b, &out)
	return &out
}

func (c *CenterCRM) ensure() {
	if c.Fees == nil {
		c.Fees = map[string]int{}
	}
	if c.Students == nil {
		c.Students = map[string]*CrmStudent{}
	}
	if c.Charges == nil {
		c.Charges = map[string]map[string]int{}
	}
	if c.Reminded == nil {
		c.Reminded = map[string]string{}
	}
	if c.RemindCount == nil {
		c.RemindCount = map[string]int{}
	}
}

func (c *CenterCRM) student(sid, month string) *CrmStudent {
	cs := c.Students[sid]
	if cs == nil {
		cs = &CrmStudent{StudentID: sid, Since: month}
		c.Students[sid] = cs
	}
	return cs
}

type AttSheet struct {
	CenterID  string            `json:"centerId"`
	LessonID  string            `json:"lessonId"`
	GroupID   string            `json:"groupId"`
	Date      string            `json:"date"`
	Start     string            `json:"start"`
	Marks     map[string]string `json:"marks"`
	Code      string            `json:"code,omitempty"`
	CodeUntil int64             `json:"codeUntil,omitempty"`
	Closed    bool              `json:"closed,omitempty"`
	By        string            `json:"by,omitempty"`
	At        int64             `json:"at,omitempty"`
	Notified  map[string]bool   `json:"notified,omitempty"`
}

func attKey(centerID, lessonID, date string) string { return centerID + "|" + lessonID + "|" + date }

func (a *AttSheet) clone() *AttSheet {
	c := *a
	c.Marks = map[string]string{}
	for k, v := range a.Marks {
		c.Marks[k] = v
	}
	c.Notified = map[string]bool{}
	for k, v := range a.Notified {
		c.Notified[k] = v
	}
	return &c
}

func monthOf(t time.Time) string { return t.In(uzTime).Format("2006-01") }

var uzMonths = [...]string{"", "yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"}

func monthLabel(m string) string {
	t, err := time.Parse("2006-01", m)
	if err != nil {
		return m
	}
	name := uzMonths[t.Month()]
	return fmt.Sprintf("%s%s %d", strings.ToUpper(name[:1]), name[1:], t.Year())
}

// ===================== Store (store.mu ushlab turilganda) =====================

func (st *Store) crmLocked(centerID string) *CenterCRM {
	c := st.Data.Crm[centerID]
	if c == nil {
		c = newCRM(centerID)
		st.Data.Crm[centerID] = c
	}
	c.ensure()
	return c
}

// groupMembersLocked: guruhning oddiy a'zolari (o'quvchilar)
func (st *Store) groupMembersLocked(gid string) []string {
	out := []string{}
	for sid, m := range st.Data.Memberships {
		if m[gid] == MemberMember {
			out = append(out, sid)
		}
	}
	sort.Strings(out)
	return out
}

func (cs *CrmStudent) feeFor(gid string, base int) int {
	if v, ok := cs.Custom[gid]; ok {
		return v
	}
	if cs.Discount > 0 {
		return base * (100 - cs.Discount) / 100
	}
	return base
}

// ensureChargesLocked: oy uchun hisoblarni yozadi (mavjudlariga tegmaydi). O'zgargan bo'lsa true.
func (st *Store) ensureChargesLocked(c *Center, crm *CenterCRM, month string) bool {
	changed := false
	for _, cg := range c.Groups {
		fee := crm.Fees[cg.GroupID]
		for _, sid := range st.groupMembersLocked(cg.GroupID) {
			cs := crm.Students[sid]
			custom := cs != nil && cs.Custom != nil && cs.Custom[cg.GroupID] > 0
			if fee <= 0 && !custom {
				continue
			}
			cs = crm.student(sid, month)
			if cs.Since > month || cs.Paused[month] {
				continue
			}
			key := sid + "|" + cg.GroupID
			if crm.Charges[month] == nil {
				crm.Charges[month] = map[string]int{}
			}
			if _, ok := crm.Charges[month][key]; ok {
				continue
			}
			crm.Charges[month][key] = cs.feeFor(cg.GroupID, fee)
			changed = true
		}
	}
	return changed
}

type StudentMoney struct {
	Charged  int   `json:"charged"`
	Paid     int   `json:"paid"`
	Balance  int   `json:"balance"` // + oldindan, − qarz
	LastPaid int64 `json:"lastPaid,omitempty"`
	MonthDue int   `json:"monthDue"` // joriy oy hisobi
}

func (crm *CenterCRM) moneyOf(sid, month string) StudentMoney {
	var m StudentMoney
	for mo, ch := range crm.Charges {
		for k, v := range ch {
			if s, _, _ := strings.Cut(k, "|"); s == sid {
				m.Charged += v
				if mo == month {
					m.MonthDue += v
				}
			}
		}
	}
	for _, p := range crm.Payments {
		if p.StudentID == sid && !p.Cancelled {
			m.Paid += p.Amount
			if p.At > m.LastPaid {
				m.LastPaid = p.At
			}
		}
	}
	m.Balance = m.Paid - m.Charged
	return m
}

// ===================== Davomat statistikasi =====================

type AttStat struct {
	Present  int    `json:"present"`
	Late     int    `json:"late"`
	Absent   int    `json:"absent"`
	Excused  int    `json:"excused"`
	Pct      *int   `json:"pct,omitempty"` // (keldi+kechikdi) / (keldi+kechikdi+kelmadi)
	Streak   int    `json:"streak"`        // ketma-ket kelmagan (oxirgi darslar)
	LastDate string `json:"lastDate,omitempty"`
}

// attStatsLocked: markaz bo'yicha o'quvchilar davomati (since sanasidan, YYYY-MM-DD)
func (st *Store) attStatsLocked(centerID, since string) map[string]*AttStat {
	type mark struct {
		date, start, status string
	}
	per := map[string][]mark{}
	for _, a := range st.Data.Att {
		if a.CenterID != centerID || a.Date < since {
			continue
		}
		for sid, m := range a.Marks {
			per[sid] = append(per[sid], mark{a.Date, a.Start, m})
		}
	}
	out := map[string]*AttStat{}
	for sid, ms := range per {
		sort.Slice(ms, func(i, j int) bool {
			if ms[i].date != ms[j].date {
				return ms[i].date < ms[j].date
			}
			return ms[i].start < ms[j].start
		})
		s := &AttStat{}
		for _, m := range ms {
			switch m.status {
			case AttPresent:
				s.Present++
				s.Streak = 0
			case AttLate:
				s.Late++
				s.Streak = 0
			case AttAbsent:
				s.Absent++
				s.Streak++
			case AttExcused:
				s.Excused++
			}
			s.LastDate = m.date
		}
		if n := s.Present + s.Late + s.Absent; n > 0 {
			p := (s.Present + s.Late) * 100 / n
			s.Pct = &p
		}
		out[sid] = s
	}
	return out
}

// ===================== Xabarlar =====================

// notifyStudentAndParentsLocked: o'quvchiga (botni ochgan bo'lsa) va ota-onalariga shaxsan
func (s *Server) notifyStudentAndParentsLocked(sid, msgType, text string, toStudent bool) int {
	n := 0
	if toStudent {
		if st, ok := s.store.studentLocked(sid); ok && st.TgID != 0 {
			s.bot.SendPrivate(st.TgID, msgType, text, "", "")
			n++
		}
	}
	for _, p := range s.store.parentsOfLocked(sid) {
		if s.bot.tg != nil {
			s.bot.tg.Post(p.ParentTg, PrioNormal, text, "", "")
		}
		n++
	}
	return n
}

func (s *Server) debtTextLocked(c *Center, crm *CenterCRM, sid string, m StudentMoney, month string) string {
	st, _ := s.store.studentLocked(sid)
	var b strings.Builder
	fmt.Fprintf(&b, "💳 «%s»\n\n%s uchun to'lov eslatmasi.\n", c.Name, st.Name)
	if m.MonthDue > 0 {
		fmt.Fprintf(&b, "%s: %s\n", monthLabel(month), fmtSum(m.MonthDue))
	}
	fmt.Fprintf(&b, "Umumiy qarz: %s\n", fmtSum(-m.Balance))
	if crm.PayInfo != "" {
		fmt.Fprintf(&b, "\n%s\n", crm.PayInfo)
	}
	b.WriteString("\nTo'lov qilgan bo'lsangiz, bu xabarga e'tibor bermang.")
	return b.String()
}

// crmTick: oy boshida hisoblar, kunduzi qarz eslatmalari. Har daqiqada.
func (s *Server) crmTick(now time.Time) {
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	month := monthOf(now)
	local := now.In(uzTime)
	today := dateKey(now)
	for id, c := range s.store.Data.Centers {
		crm := s.store.Data.Crm[id]
		if crm == nil {
			continue
		}
		crm.ensure()
		if s.store.ensureChargesLocked(c, crm, month) {
			s.store.touch("crm", id)
		}
		// Eslatmalar: 10:00–19:59, RemindDay'dan keyin
		if h := local.Hour(); h < 10 || h >= 20 || local.Day() < crm.RemindDay {
			continue
		}
		sent := false
		for sid := range crm.Students {
			m := crm.moneyOf(sid, month)
			if m.Balance >= 0 {
				continue
			}
			if last := crm.Reminded[sid]; last != "" && daysBetween(last, today) < max(1, crm.RemindEvery) {
				continue
			}
			if crm.RemindCount[month+"|"+sid] >= 3 {
				continue
			}
			s.notifyStudentAndParentsLocked(sid, "crm_debt", s.debtTextLocked(c, crm, sid, m, month), true)
			crm.Reminded[sid] = today
			crm.RemindCount[month+"|"+sid]++
			sent = true
		}
		if sent {
			s.store.touch("crm", id)
		}
	}
}

// ===================== API: moliya =====================

type CrmStudentRow struct {
	Student  Student      `json:"student"`
	Groups   []string     `json:"groups"`
	Money    StudentMoney `json:"money"`
	Att      *AttStat     `json:"att,omitempty"`
	Card     *CrmStudent  `json:"card,omitempty"`
	Reminded string       `json:"reminded,omitempty"`
	Parents  int          `json:"parents"`
	Flags    []string     `json:"flags"` // debt | absent3 | noParent
}

type CrmGroupFee struct {
	Group    Group `json:"group"`
	Fee      int   `json:"fee"`
	Students int   `json:"students"`
	Expected int   `json:"expected"` // joriy oy hisoblari
	Paid     int   `json:"paid"`     // shu guruh o'quvchilari joriy oyda to'lagani (taxminan)
}

type CrmView struct {
	Month    string `json:"month"`
	Settings struct {
		RemindDay    int    `json:"remindDay"`
		RemindEvery  int    `json:"remindEvery"`
		NotifyAbsent bool   `json:"notifyAbsent"`
		PayInfo      string `json:"payInfo"`
	} `json:"settings"`
	Summary struct {
		Expected      int `json:"expected"`  // joriy oy hisoblari
		Collected     int `json:"collected"` // joriy oyda kelib tushgan
		Debt          int `json:"debt"`      // umumiy qarz
		Debtors       int `json:"debtors"`
		Prepaid       int `json:"prepaid"` // oldindan to'langan
		PrevCollected int `json:"prevCollected"`
	} `json:"summary"`
	Groups   []CrmGroupFee     `json:"groups"`
	Students []CrmStudentRow   `json:"students"`
	Recent   []PaymentView     `json:"recent"`
	Methods  map[string]string `json:"methods"`
}

type PaymentView struct {
	Payment
	Student string `json:"student"`
	ByName  string `json:"byName"`
}

func (s *Server) crmViewLocked(c *Center, crm *CenterCRM, now time.Time) CrmView {
	month := monthOf(now)
	prevMonth := monthOf(time.Date(now.In(uzTime).Year(), now.In(uzTime).Month(), 1, 12, 0, 0, 0, uzTime).AddDate(0, -1, 0))
	v := CrmView{Month: month, Groups: []CrmGroupFee{}, Students: []CrmStudentRow{}, Recent: []PaymentView{}, Methods: payMethods}
	v.Settings.RemindDay, v.Settings.RemindEvery, v.Settings.NotifyAbsent, v.Settings.PayInfo = crm.RemindDay, crm.RemindEvery, crm.NotifyAbsent, crm.PayInfo

	att := s.store.attStatsLocked(c.ID, dateKey(now.AddDate(0, 0, -30)))
	groupsOf := map[string][]string{}
	for _, cg := range c.Groups {
		g, ok := s.store.groupLocked(cg.GroupID)
		if !ok {
			continue
		}
		mem := s.store.groupMembersLocked(cg.GroupID)
		gf := CrmGroupFee{Group: g, Fee: crm.Fees[cg.GroupID], Students: len(mem)}
		for _, sid := range mem {
			groupsOf[sid] = append(groupsOf[sid], g.Name)
			gf.Expected += crm.Charges[month][sid+"|"+cg.GroupID]
		}
		v.Groups = append(v.Groups, gf)
	}
	// O'quvchilar: hozirgi a'zolar + hisobi bor (chiqib ketgan qarzdorlar ham)
	ids := map[string]bool{}
	for sid := range groupsOf {
		ids[sid] = true
	}
	for sid := range crm.Students {
		ids[sid] = true
	}
	for sid := range ids {
		st, ok := s.store.studentLocked(sid)
		if !ok {
			continue
		}
		m := crm.moneyOf(sid, month)
		row := CrmStudentRow{Student: st, Groups: groupsOf[sid], Money: m, Att: att[sid], Card: crm.Students[sid],
			Reminded: crm.Reminded[sid], Parents: len(s.store.parentsOfLocked(sid)), Flags: []string{}}
		if row.Groups == nil {
			row.Groups = []string{}
		}
		if m.Balance < 0 {
			row.Flags = append(row.Flags, "debt")
			v.Summary.Debt -= m.Balance
			v.Summary.Debtors++
		} else {
			v.Summary.Prepaid += m.Balance
		}
		if a := att[sid]; a != nil && a.Streak >= 3 {
			row.Flags = append(row.Flags, "absent3")
		}
		if row.Parents == 0 {
			row.Flags = append(row.Flags, "noParent")
		}
		v.Students = append(v.Students, row)
	}
	sort.Slice(v.Students, func(i, j int) bool {
		a, b := v.Students[i], v.Students[j]
		if a.Money.Balance != b.Money.Balance {
			return a.Money.Balance < b.Money.Balance
		}
		return a.Student.Name < b.Student.Name
	})
	for k, ch := range crm.Charges {
		if k == month {
			for _, x := range ch {
				v.Summary.Expected += x
			}
		}
	}
	for i := len(crm.Payments) - 1; i >= 0; i-- {
		p := crm.Payments[i]
		if p.Cancelled {
			continue
		}
		switch monthOf(time.UnixMilli(p.At)) {
		case month:
			v.Summary.Collected += p.Amount
		case prevMonth:
			v.Summary.PrevCollected += p.Amount
		}
	}
	for i := len(crm.Payments) - 1; i >= 0 && len(v.Recent) < 30; i-- {
		v.Recent = append(v.Recent, s.paymentViewLocked(crm.Payments[i]))
	}
	return v
}

func (s *Server) paymentViewLocked(p Payment) PaymentView {
	return PaymentView{Payment: p, Student: s.nameLocked(p.StudentID), ByName: s.nameLocked(p.By)}
}

// loadCRM: markaz, rol va CRM (faqat ega/admin; manager=false bo'lsa — 403)
func (s *Server) loadManager(w http.ResponseWriter, r *http.Request) (Center, bool) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return c, false
	}
	if !role.canFinance() {
		writeErr(w, http.StatusForbidden, "Moliya bo'limini markaz egasi, adminlari va kassir ko'radi")
		return c, false
	}
	return c, true
}

// GET /api/centers/{id}/crm
func (s *Server) handleGetCRM(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadManager(w, r)
	if !ok {
		return
	}
	now := time.Now()
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	crm := s.store.crmLocked(c.ID)
	if s.store.ensureChargesLocked(cur, crm, monthOf(now)) {
		s.store.touch("crm", c.ID)
	}
	writeJSON(w, http.StatusOK, s.crmViewLocked(cur, crm, now))
}

// POST /api/centers/{id}/crm/settings {remindDay, remindEvery, notifyAbsent, payInfo}
func (s *Server) handleCRMSettings(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadManager(w, r)
	if !ok {
		return
	}
	var req struct {
		RemindDay    *int    `json:"remindDay"`
		RemindEvery  *int    `json:"remindEvery"`
		NotifyAbsent *bool   `json:"notifyAbsent"`
		PayInfo      *string `json:"payInfo"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri so'rov")
		return
	}
	if req.RemindDay != nil && (*req.RemindDay < 1 || *req.RemindDay > 28) {
		writeErr(w, http.StatusBadRequest, "Eslatma kuni 1–28")
		return
	}
	if req.RemindEvery != nil && (*req.RemindEvery < 1 || *req.RemindEvery > 30) {
		writeErr(w, http.StatusBadRequest, "Eslatma oralig'i 1–30 kun")
		return
	}
	if req.PayInfo != nil && utf8.RuneCountInString(*req.PayInfo) > 300 {
		writeErr(w, http.StatusBadRequest, "Rekvizitlar 300 belgidan oshmasin")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	crm := s.store.crmLocked(c.ID)
	if req.RemindDay != nil {
		crm.RemindDay = *req.RemindDay
	}
	if req.RemindEvery != nil {
		crm.RemindEvery = *req.RemindEvery
	}
	if req.NotifyAbsent != nil {
		crm.NotifyAbsent = *req.NotifyAbsent
	}
	if req.PayInfo != nil {
		crm.PayInfo = strings.TrimSpace(*req.PayInfo)
	}
	s.store.touch("crm", c.ID)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// POST /api/centers/{id}/crm/fees {groupId, fee} — guruh oylik narxi; joriy oy hisoblari darhol yoziladi
func (s *Server) handleCRMFee(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadManager(w, r)
	if !ok {
		return
	}
	var req struct {
		GroupID string `json:"groupId"`
		Fee     int    `json:"fee"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Fee < 0 || req.Fee > 100_000_000 {
		writeErr(w, http.StatusBadRequest, "Narx 0 – 100 000 000 so'm")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil || !cur.hasGroup(req.GroupID) {
		writeErr(w, http.StatusNotFound, "Guruh bu markazda emas")
		return
	}
	crm := s.store.crmLocked(c.ID)
	crm.Fees[req.GroupID] = req.Fee
	s.store.ensureChargesLocked(cur, crm, monthOf(time.Now()))
	s.store.touch("crm", c.ID)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// POST /api/centers/{id}/crm/students/{sid} — hisob kartasi: chegirma, shaxsiy narx, to'xtatish, telefon, izoh
func (s *Server) handleCRMStudent(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadManager(w, r)
	if !ok {
		return
	}
	sid := r.PathValue("sid")
	var req struct {
		Discount    *int            `json:"discount"`
		Custom      map[string]*int `json:"custom"` // guruh -> narx (null — olib tashlash)
		PauseMonth  string          `json:"pauseMonth"`
		Pause       *bool           `json:"pause"`
		Phone       *string         `json:"phone"`
		ParentPhone *string         `json:"parentPhone"`
		Note        *string         `json:"note"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri so'rov")
		return
	}
	if req.Discount != nil && (*req.Discount < 0 || *req.Discount > 100) {
		writeErr(w, http.StatusBadRequest, "Chegirma 0–100%")
		return
	}
	for _, f := range []*string{req.Phone, req.ParentPhone} {
		if f != nil && utf8.RuneCountInString(*f) > 30 {
			writeErr(w, http.StatusBadRequest, "Telefon raqami juda uzun")
			return
		}
	}
	if req.Note != nil && utf8.RuneCountInString(*req.Note) > 500 {
		writeErr(w, http.StatusBadRequest, "Izoh 500 belgidan oshmasin")
		return
	}
	now := time.Now()
	month := monthOf(now)
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	if _, ok := s.store.studentLocked(sid); !ok {
		writeErr(w, http.StatusNotFound, "O'quvchi topilmadi")
		return
	}
	crm := s.store.crmLocked(c.ID)
	cs := crm.student(sid, month)
	if req.Discount != nil {
		cs.Discount = *req.Discount
	}
	for gid, v := range req.Custom {
		if !cur.hasGroup(gid) {
			writeErr(w, http.StatusBadRequest, "Guruh bu markazda emas")
			return
		}
		if cs.Custom == nil {
			cs.Custom = map[string]int{}
		}
		if v == nil || *v < 0 {
			delete(cs.Custom, gid)
		} else {
			cs.Custom[gid] = *v
		}
	}
	if req.Pause != nil {
		pm := req.PauseMonth
		if pm == "" {
			pm = month
		}
		if _, err := time.Parse("2006-01", pm); err != nil || pm < month {
			writeErr(w, http.StatusBadRequest, "Faqat joriy yoki keyingi oylarni to'xtatish mumkin")
			return
		}
		if cs.Paused == nil {
			cs.Paused = map[string]bool{}
		}
		if *req.Pause {
			cs.Paused[pm] = true
			// Shu oy hisobi hali to'lanmagan bo'lsa ham — olib tashlanadi
			for k := range crm.Charges[pm] {
				if strings.HasPrefix(k, sid+"|") {
					delete(crm.Charges[pm], k)
				}
			}
		} else {
			delete(cs.Paused, pm)
		}
	}
	if req.Phone != nil {
		cs.Phone = strings.TrimSpace(*req.Phone)
	}
	if req.ParentPhone != nil {
		cs.ParentPhone = strings.TrimSpace(*req.ParentPhone)
	}
	if req.Note != nil {
		cs.Note = strings.TrimSpace(*req.Note)
	}
	s.store.ensureChargesLocked(cur, crm, month)
	s.store.touch("crm", c.ID)
	writeJSON(w, http.StatusOK, cs)
}

type LedgerItem struct {
	Kind    string       `json:"kind"` // charge | payment
	Month   string       `json:"month,omitempty"`
	Group   string       `json:"group,omitempty"`
	GroupID string       `json:"groupId,omitempty"`
	Amount  int          `json:"amount"`
	At      int64        `json:"at"`
	Payment *PaymentView `json:"payment,omitempty"`
}

// GET /api/centers/{id}/crm/students/{sid} — hisob varag'i va davomat
func (s *Server) handleCRMStudentLedger(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadManager(w, r)
	if !ok {
		return
	}
	sid := r.PathValue("sid")
	now := time.Now()
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	crm := s.store.Data.Crm[c.ID]
	if crm == nil {
		crm = newCRM(c.ID)
	}
	items := []LedgerItem{}
	for month, ch := range crm.Charges {
		t, _ := time.ParseInLocation("2006-01", month, uzTime)
		for k, v := range ch {
			ss, gid, _ := strings.Cut(k, "|")
			if ss != sid {
				continue
			}
			g, _ := s.store.groupLocked(gid)
			items = append(items, LedgerItem{Kind: "charge", Month: month, Group: g.Name, GroupID: gid, Amount: v, At: t.UnixMilli()})
		}
	}
	for _, p := range crm.Payments {
		if p.StudentID == sid {
			pv := s.paymentViewLocked(p)
			items = append(items, LedgerItem{Kind: "payment", Amount: p.Amount, At: p.At, Payment: &pv})
		}
	}
	sort.Slice(items, func(i, j int) bool { return items[i].At > items[j].At })
	att := s.store.attStatsLocked(c.ID, dateKey(now.AddDate(0, 0, -90)))[sid]
	type attRow struct {
		Date   string `json:"date"`
		Start  string `json:"start"`
		Group  string `json:"group"`
		Status string `json:"status"`
	}
	rows := []attRow{}
	for _, a := range s.store.Data.Att {
		if a.CenterID != c.ID {
			continue
		}
		if m, ok := a.Marks[sid]; ok {
			g, _ := s.store.groupLocked(a.GroupID)
			rows = append(rows, attRow{a.Date, a.Start, g.Name, m})
		}
	}
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].Date != rows[j].Date {
			return rows[i].Date > rows[j].Date
		}
		return rows[i].Start > rows[j].Start
	})
	if len(rows) > 60 {
		rows = rows[:60]
	}
	var card *CrmStudent
	if cs := crm.Students[sid]; cs != nil {
		cc := *cs
		card = &cc
	}
	cur := s.store.Data.Centers[c.ID]
	groups := []CrmGroupFee{}
	if cur != nil {
		for _, cg := range cur.Groups {
			if s.store.Data.Memberships[sid][cg.GroupID] == MemberMember {
				g, _ := s.store.groupLocked(cg.GroupID)
				groups = append(groups, CrmGroupFee{Group: g, Fee: crm.Fees[cg.GroupID]})
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"money": crm.moneyOf(sid, monthOf(now)), "ledger": items, "card": card, "att": att, "attendance": rows,
		"groups": groups, "month": monthOf(now), "methods": payMethods, "reminded": crm.Reminded[sid],
		"parents": len(s.store.parentsOfLocked(sid)),
	})
}

// POST /api/centers/{id}/crm/payments {studentId, amount, method, note} — to'lov qabul qilish
func (s *Server) handleCRMPayment(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadManager(w, r)
	if !ok {
		return
	}
	var req struct {
		StudentID string `json:"studentId"`
		Amount    int    `json:"amount"`
		Method    string `json:"method"`
		Note      string `json:"note"`
		Notify    *bool  `json:"notify"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Amount <= 0 || req.Amount > 100_000_000 {
		writeErr(w, http.StatusBadRequest, "Summa 1 – 100 000 000 so'm")
		return
	}
	if _, ok := payMethods[req.Method]; !ok {
		writeErr(w, http.StatusBadRequest, "To'lov usulini tanlang")
		return
	}
	if utf8.RuneCountInString(req.Note) > 300 {
		writeErr(w, http.StatusBadRequest, "Izoh 300 belgidan oshmasin")
		return
	}
	me := identityFrom(r)
	now := time.Now()
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	st, okS := s.store.studentLocked(req.StudentID)
	if cur == nil || !okS {
		writeErr(w, http.StatusNotFound, "O'quvchi topilmadi")
		return
	}
	crm := s.store.crmLocked(c.ID)
	crm.student(req.StudentID, monthOf(now))
	crm.NextPay++
	p := Payment{ID: fmt.Sprintf("p%d", crm.NextPay), StudentID: req.StudentID, Amount: req.Amount, Method: req.Method,
		At: now.UnixMilli(), Note: strings.TrimSpace(req.Note), By: me.StudentID}
	crm.Payments = append(crm.Payments, p)
	m := crm.moneyOf(req.StudentID, monthOf(now))
	if req.Notify == nil || *req.Notify {
		var b strings.Builder
		fmt.Fprintf(&b, "✅ To'lov qabul qilindi\n«%s»\n\nO'quvchi: %s\nSumma: %s (%s)\nSana: %s\n", cur.Name, st.Name,
			fmtSum(p.Amount), payMethods[p.Method], now.In(uzTime).Format("02.01.2006 15:04"))
		switch {
		case m.Balance < 0:
			fmt.Fprintf(&b, "Qolgan qarz: %s", fmtSum(-m.Balance))
		case m.Balance > 0:
			fmt.Fprintf(&b, "Oldindan to'langan: %s", fmtSum(m.Balance))
		default:
			b.WriteString("Qarz yo'q. Rahmat! 🙏")
		}
		s.notifyStudentAndParentsLocked(req.StudentID, "crm_receipt", b.String(), true)
	}
	s.store.touch("crm", c.ID)
	writeJSON(w, http.StatusOK, map[string]any{"payment": s.paymentViewLocked(p), "money": m})
}

// POST /api/centers/{id}/crm/payments/{pid}/cancel {reason} — xato kiritilgan to'lovni bekor qilish
func (s *Server) handleCRMCancelPayment(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadManager(w, r)
	if !ok {
		return
	}
	var req struct {
		Reason string `json:"reason"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	req.Reason = strings.TrimSpace(req.Reason)
	if utf8.RuneCountInString(req.Reason) < 3 || utf8.RuneCountInString(req.Reason) > 200 {
		writeErr(w, http.StatusBadRequest, "Bekor qilish sababini yozing")
		return
	}
	pid := r.PathValue("pid")
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	crm := s.store.crmLocked(c.ID)
	for i := range crm.Payments {
		p := &crm.Payments[i]
		if p.ID != pid {
			continue
		}
		if p.Cancelled {
			writeErr(w, http.StatusConflict, "To'lov allaqachon bekor qilingan")
			return
		}
		p.Cancelled, p.CancelReason = true, req.Reason
		s.store.touch("crm", c.ID)
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
		return
	}
	writeErr(w, http.StatusNotFound, "To'lov topilmadi")
}

// POST /api/centers/{id}/crm/charges {studentId, groupId, month, amount} — hisobni qo'lda o'zgartirish (0 — o'chirish)
func (s *Server) handleCRMCharge(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadManager(w, r)
	if !ok {
		return
	}
	var req struct {
		StudentID string `json:"studentId"`
		GroupID   string `json:"groupId"`
		Month     string `json:"month"`
		Amount    int    `json:"amount"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Amount < 0 || req.Amount > 100_000_000 {
		writeErr(w, http.StatusBadRequest, "Summa 0 – 100 000 000 so'm")
		return
	}
	if _, err := time.Parse("2006-01", req.Month); err != nil {
		writeErr(w, http.StatusBadRequest, "Oy noto'g'ri")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil || !cur.hasGroup(req.GroupID) {
		writeErr(w, http.StatusBadRequest, "Guruh bu markazda emas")
		return
	}
	crm := s.store.crmLocked(c.ID)
	crm.student(req.StudentID, req.Month)
	if crm.Charges[req.Month] == nil {
		crm.Charges[req.Month] = map[string]int{}
	}
	key := req.StudentID + "|" + req.GroupID
	if req.Amount == 0 {
		// 0 yozib qo'yamiz — keyin avtomatik qayta yozilmasin
		crm.Charges[req.Month][key] = 0
	} else {
		crm.Charges[req.Month][key] = req.Amount
	}
	s.store.touch("crm", c.ID)
	writeJSON(w, http.StatusOK, map[string]any{"money": crm.moneyOf(req.StudentID, monthOf(time.Now()))})
}

// POST /api/centers/{id}/crm/remind {studentIds} — qarzdorlarga hozir eslatma (bo'sh — hammasiga)
func (s *Server) handleCRMRemind(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadManager(w, r)
	if !ok {
		return
	}
	var req struct {
		StudentIDs []string `json:"studentIds"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	now := time.Now()
	month, today := monthOf(now), dateKey(now)
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	crm := s.store.crmLocked(c.ID)
	targets := req.StudentIDs
	if len(targets) == 0 {
		for sid := range crm.Students {
			targets = append(targets, sid)
		}
	}
	students, reached, skipped := 0, 0, 0
	for _, sid := range targets {
		m := crm.moneyOf(sid, month)
		if m.Balance >= 0 {
			continue
		}
		if crm.Reminded[sid] == today {
			skipped++ // bugun allaqachon eslatilgan
			continue
		}
		reached += s.notifyStudentAndParentsLocked(sid, "crm_debt", s.debtTextLocked(cur, crm, sid, m, month), true)
		crm.Reminded[sid] = today
		crm.RemindCount[month+"|"+sid]++
		students++
	}
	s.store.touch("crm", c.ID)
	writeJSON(w, http.StatusOK, map[string]int{"students": students, "reached": reached, "skipped": skipped})
}

// ===================== API: davomat =====================

type AttLesson struct {
	LessonID  string `json:"lessonId"`
	GroupID   string `json:"groupId"`
	Group     string `json:"group"`
	Subject   string `json:"subject"`
	Teacher   string `json:"teacher"`
	Start     string `json:"start"`
	End       string `json:"end"`
	Room      string `json:"room,omitempty"`
	Date      string `json:"date"`
	Cancelled bool   `json:"cancelled,omitempty"`
	Total     int    `json:"total"`
	Marked    int    `json:"marked"`
	Present   int    `json:"present"`
	Absent    int    `json:"absent"`
	Closed    bool   `json:"closed"`
	CodeOpen  bool   `json:"codeOpen"`
	CanEdit   bool   `json:"canEdit"`
}

func validAttDate(date string, now time.Time) bool {
	d, err := time.ParseInLocation("2006-01-02", date, uzTime)
	if err != nil {
		return false
	}
	gap := daysBetween(date, dateKey(now))
	_ = d
	return gap >= 0 && gap <= 60
}

// GET /api/centers/{id}/attendance?date=YYYY-MM-DD — shu kungi darslar va davomat holati
func (s *Server) handleAttendanceDay(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	now := time.Now()
	date := r.URL.Query().Get("date")
	if date == "" {
		date = dateKey(now)
	}
	if !validAttDate(date, now) {
		writeErr(w, http.StatusBadRequest, "Sana bugundan 60 kun oldingacha bo'lishi kerak")
		return
	}
	me := identityFrom(r)
	day, _ := time.ParseInLocation("2006-01-02", date, uzTime)
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	out := []AttLesson{}
	for _, l := range cur.Lessons {
		if !l.on(isoDay(day)) || !cur.hasGroup(l.GroupID) {
			continue
		}
		can := canEditGroup(cur, role, me, l.GroupID) || role == CenterRegistrar
		if !can && !role.manager() {
			continue
		}
		lv := s.lessonViewLocked(cur, l, role, me)
		al := AttLesson{LessonID: l.ID, GroupID: l.GroupID, Group: lv.Group, Subject: lv.Subject, Teacher: lv.Teacher,
			Start: l.Start, End: lv.End, Room: l.Room, Date: date, CanEdit: can,
			Total: len(s.store.groupMembersLocked(l.GroupID))}
		if x := cur.cancelOf(l.ID, date); x != nil {
			al.Cancelled = true
		}
		if a := s.store.Data.Att[attKey(c.ID, l.ID, date)]; a != nil {
			al.Marked, al.Closed = len(a.Marks), a.Closed
			al.CodeOpen = a.Code != "" && now.UnixMilli() < a.CodeUntil
			for _, m := range a.Marks {
				switch m {
				case AttPresent, AttLate:
					al.Present++
				case AttAbsent:
					al.Absent++
				}
			}
		}
		out = append(out, al)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Start < out[j].Start })
	writeJSON(w, http.StatusOK, map[string]any{"date": date, "lessons": out})
}

type AttSheetView struct {
	Lesson   AttLesson `json:"lesson"`
	Students []struct {
		Student Student  `json:"student"`
		Status  string   `json:"status"`
		Att     *AttStat `json:"att,omitempty"`
	} `json:"students"`
	Code      string `json:"code,omitempty"`
	CodeUntil int64  `json:"codeUntil,omitempty"`
	Closed    bool   `json:"closed"`
	CanEdit   bool   `json:"canEdit"`
	Notify    bool   `json:"notify"` // yopilganda ota-onalarga xabar boradimi
}

func (s *Server) attSheetForLocked(c *Center, lessonID, date string) (Lesson, *AttSheet, bool) {
	for _, l := range c.Lessons {
		if l.ID == lessonID {
			day, _ := time.ParseInLocation("2006-01-02", date, uzTime)
			if !l.on(isoDay(day)) {
				return l, nil, false
			}
			return l, s.store.Data.Att[attKey(c.ID, l.ID, date)], true
		}
	}
	return Lesson{}, nil, false
}

func (s *Server) attSheetViewLocked(c *Center, role CenterRole, me Identity, l Lesson, a *AttSheet, date string, now time.Time) AttSheetView {
	lv := s.lessonViewLocked(c, l, role, me)
	v := AttSheetView{Lesson: AttLesson{LessonID: l.ID, GroupID: l.GroupID, Group: lv.Group, Subject: lv.Subject, Teacher: lv.Teacher,
		Start: l.Start, End: lv.End, Room: l.Room, Date: date}, CanEdit: canEditGroup(c, role, me, l.GroupID) || role == CenterRegistrar}
	if crm := s.store.Data.Crm[c.ID]; crm == nil || crm.NotifyAbsent {
		v.Notify = true
	}
	stats := s.store.attStatsLocked(c.ID, dateKey(now.AddDate(0, 0, -30)))
	members := s.store.groupMembersLocked(l.GroupID)
	seen := map[string]bool{}
	add := func(sid string) {
		if seen[sid] {
			return
		}
		seen[sid] = true
		st, ok := s.store.studentLocked(sid)
		if !ok {
			return
		}
		row := struct {
			Student Student  `json:"student"`
			Status  string   `json:"status"`
			Att     *AttStat `json:"att,omitempty"`
		}{Student: st, Att: stats[sid]}
		if a != nil {
			row.Status = a.Marks[sid]
		}
		v.Students = append(v.Students, row)
	}
	for _, sid := range members {
		add(sid)
	}
	if a != nil {
		for sid := range a.Marks { // guruhdan chiqib ketganlar ham ko'rinsin
			add(sid)
		}
		v.Closed = a.Closed
		if a.Code != "" && now.UnixMilli() < a.CodeUntil && v.CanEdit {
			v.Code, v.CodeUntil = a.Code, a.CodeUntil
		}
	}
	sort.Slice(v.Students, func(i, j int) bool { return v.Students[i].Student.Name < v.Students[j].Student.Name })
	if v.Students == nil {
		v.Students = v.Students[:0]
	}
	v.Lesson.Total = len(members)
	return v
}

// GET /api/centers/{id}/attendance/{lid}/{date}
func (s *Server) handleGetAttSheet(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	me := identityFrom(r)
	now := time.Now()
	date := r.PathValue("date")
	if !validAttDate(date, now) {
		writeErr(w, http.StatusBadRequest, "Sana noto'g'ri")
		return
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	l, a, found := s.attSheetForLocked(cur, r.PathValue("lid"), date)
	if !found {
		writeErr(w, http.StatusNotFound, "Bu kuni bunday dars yo'q")
		return
	}
	if !canEditGroup(cur, role, me, l.GroupID) && !role.canAttendance() {
		writeErr(w, http.StatusForbidden, "Bu guruh davomatini faqat uning o'qituvchisi va markaz rahbarlari ko'radi")
		return
	}
	writeJSON(w, http.StatusOK, s.attSheetViewLocked(cur, role, me, l, a, date, now))
}

// POST /api/centers/{id}/attendance/{lid}/{date} {marks, close, code}
//
//	marks: o'quvchi -> holat ("" — belgini olib tashlash); close: varaqni yopish (kelmaganlarning
//	ota-onasiga xabar); code: true — 15 daqiqalik kod ochish, false — yopish.
func (s *Server) handleSaveAttSheet(w http.ResponseWriter, r *http.Request) {
	c, role, ok := s.loadCenter(w, r)
	if !ok {
		return
	}
	var req struct {
		Marks map[string]string `json:"marks"`
		Close bool              `json:"close"`
		Code  *bool             `json:"code"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 128<<10)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri so'rov")
		return
	}
	for _, v := range req.Marks {
		if v != "" && !attStatuses[v] {
			writeErr(w, http.StatusBadRequest, "Noma'lum holat: "+v)
			return
		}
	}
	me := identityFrom(r)
	now := time.Now()
	date := r.PathValue("date")
	if !validAttDate(date, now) {
		writeErr(w, http.StatusBadRequest, "Davomatni bugun va o'tgan 60 kun uchun belgilash mumkin")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Centers[c.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Markaz topilmadi")
		return
	}
	l, a, found := s.attSheetForLocked(cur, r.PathValue("lid"), date)
	if !found {
		writeErr(w, http.StatusNotFound, "Bu kuni bunday dars yo'q")
		return
	}
	if !canEditGroup(cur, role, me, l.GroupID) && role != CenterRegistrar {
		writeErr(w, http.StatusForbidden, "Davomatni guruh o'qituvchisi yoki markaz rahbari belgilaydi")
		return
	}
	if cur.cancelOf(l.ID, date) != nil {
		writeErr(w, http.StatusConflict, "Dars bekor qilingan")
		return
	}
	if a == nil {
		a = &AttSheet{CenterID: c.ID, LessonID: l.ID, GroupID: l.GroupID, Date: date, Start: l.Start, Marks: map[string]string{}, Notified: map[string]bool{}}
		s.store.Data.Att[attKey(c.ID, l.ID, date)] = a
	}
	if a.Notified == nil {
		a.Notified = map[string]bool{}
	}
	members := map[string]bool{}
	for _, sid := range s.store.groupMembersLocked(l.GroupID) {
		members[sid] = true
	}
	for sid, st := range req.Marks {
		if !members[sid] && a.Marks[sid] == "" {
			continue // begona o'quvchi
		}
		if st == "" {
			delete(a.Marks, sid)
		} else {
			a.Marks[sid] = st
		}
	}
	if req.Code != nil {
		if *req.Code {
			n, _ := rand.Int(rand.Reader, big.NewInt(9000))
			a.Code = strconv.Itoa(int(n.Int64()) + 1000)
			a.CodeUntil = now.Add(15 * time.Minute).UnixMilli()
		} else {
			a.Code, a.CodeUntil = "", 0
		}
	}
	a.By, a.At = me.StudentID, now.UnixMilli()
	notified := 0
	if req.Close {
		a.Closed = true
		a.Code, a.CodeUntil = "", 0
		// Belgilanmaganlar — kelmadi
		for sid := range members {
			if a.Marks[sid] == "" {
				a.Marks[sid] = AttAbsent
			}
		}
		crm := s.store.Data.Crm[c.ID]
		if crm == nil || crm.NotifyAbsent {
			g, _ := s.store.groupLocked(l.GroupID)
			d, _ := time.ParseInLocation("2006-01-02", date, uzTime)
			for sid, m := range a.Marks {
				if m != AttAbsent || a.Notified[sid] {
					continue
				}
				st, _ := s.store.studentLocked(sid)
				text := fmt.Sprintf("⚠️ «%s»\n\n%s bugun darsga kelmadi.\n📅 %s, %s · %s", cur.Name, st.Name, d.Format("02.01"), l.Start, g.Name)
				if dateKey(now) != date {
					text = fmt.Sprintf("⚠️ «%s»\n\n%s %s kuni darsga kelmagan.\n🕐 %s · %s", cur.Name, st.Name, d.Format("02.01"), l.Start, g.Name)
				}
				if s.notifyStudentAndParentsLocked(sid, "crm_absent", text, false) > 0 {
					notified++
				}
				a.Notified[sid] = true
			}
		}
	}
	s.store.touch("att", attKey(c.ID, l.ID, date))
	v := s.attSheetViewLocked(cur, role, me, l, a, date, now)
	writeJSON(w, http.StatusOK, map[string]any{"sheet": v, "notified": notified})
}

// ===================== O'quvchi: kod bilan "Keldim" =====================

type OpenCheckin struct {
	CenterID string `json:"centerId"`
	Center   string `json:"center"`
	LessonID string `json:"lessonId"`
	Date     string `json:"date"`
	Group    string `json:"group"`
	Start    string `json:"start"`
	Until    int64  `json:"until"`
	Marked   string `json:"marked,omitempty"`
}

func (s *Server) openCheckinsLocked(sid string, now time.Time) []OpenCheckin {
	out := []OpenCheckin{}
	for _, a := range s.store.Data.Att {
		if a.Code == "" || now.UnixMilli() >= a.CodeUntil || s.store.Data.Memberships[sid][a.GroupID] != MemberMember {
			continue
		}
		c := s.store.Data.Centers[a.CenterID]
		if c == nil {
			continue
		}
		g, _ := s.store.groupLocked(a.GroupID)
		out = append(out, OpenCheckin{CenterID: a.CenterID, Center: c.Name, LessonID: a.LessonID, Date: a.Date, Group: g.Name,
			Start: a.Start, Until: a.CodeUntil, Marked: a.Marks[sid]})
	}
	return out
}

// GET /api/me/checkin
func (s *Server) handleMyCheckins(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	writeJSON(w, http.StatusOK, s.openCheckinsLocked(me.StudentID, time.Now()))
}

// checkinTries: noto'g'ri kod urinishlari (xotirada): "o'quvchi|varaq" -> soni
var checkinTries = struct {
	m map[string]int
}{m: map[string]int{}}

// POST /api/checkin {code}
func (s *Server) handleCheckin(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	var req struct {
		Code string `json:"code"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	req.Code = strings.TrimSpace(req.Code)
	now := time.Now()
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	open := s.openCheckinsLocked(me.StudentID, now)
	if len(open) == 0 {
		writeErr(w, http.StatusNotFound, "Hozir sizning guruhingizda davomat ochiq emas")
		return
	}
	for _, o := range open {
		key := attKey(o.CenterID, o.LessonID, o.Date)
		a := s.store.Data.Att[key]
		tk := me.StudentID + "|" + key
		if checkinTries.m[tk] >= 5 {
			continue
		}
		if a.Code != req.Code {
			continue
		}
		status := AttPresent
		var l Lesson
		if c := s.store.Data.Centers[o.CenterID]; c != nil {
			for _, x := range c.Lessons {
				if x.ID == o.LessonID {
					l = x
				}
			}
		}
		day, _ := time.ParseInLocation("2006-01-02", o.Date, uzTime)
		if l.ID != "" && now.After(l.at(day).Add(10*time.Minute)) {
			status = AttLate
		}
		a.Marks[me.StudentID] = status
		s.store.touch("att", key)
		writeJSON(w, http.StatusOK, map[string]string{"status": status, "group": o.Group})
		return
	}
	for _, o := range open {
		checkinTries.m[me.StudentID+"|"+attKey(o.CenterID, o.LessonID, o.Date)]++
	}
	writeErr(w, http.StatusBadRequest, "Kod noto'g'ri. O'qituvchidan kodni qayta so'rang")
}

// demoCRMLocked: faqat demo — c1 markaziga narxlar, to'lovlar va oxirgi 3 hafta davomati
func (st *Store) demoCRMLocked() {
	c := st.Data.Centers["c1"]
	if c == nil {
		return
	}
	r := Mulberry32(11)
	now := time.Now()
	month := monthOf(now)
	prev := monthOf(time.Date(now.In(uzTime).Year(), now.In(uzTime).Month(), 1, 12, 0, 0, 0, uzTime).AddDate(0, -1, 0))
	crm := newCRM(c.ID)
	crm.PayInfo = "Karta: 8600 1234 5678 9012 (Demo markaz)\nYoki markaz qabulxonasida naqd."
	fees := map[string]int{"g1": 450000, "g2": 450000, "g4": 500000, "g5": 400000}
	for gid, f := range fees {
		if c.hasGroup(gid) {
			crm.Fees[gid] = f
		}
	}
	st.Data.Crm[c.ID] = crm
	for _, m := range []string{prev, month} {
		for _, cg := range c.Groups {
			for _, sid := range st.groupMembersLocked(cg.GroupID) {
				crm.student(sid, prev)
			}
		}
		st.ensureChargesLocked(c, crm, m)
	}
	methods := []string{"cash", "cash", "card", "transfer", "click", "payme"}
	i := 0
	sids := make([]string, 0, len(crm.Students))
	for sid := range crm.Students {
		sids = append(sids, sid)
	}
	sort.Strings(sids)
	for _, sid := range sids {
		owe := crm.moneyOf(sid, month).Charged
		x := r()
		var paid int
		switch {
		case x < 0.55: // to'liq
			paid = owe
		case x < 0.8: // faqat o'tgan oy
			paid = owe / 2
		case x < 0.9: // qisman
			paid = owe / 4
		}
		if i%7 == 0 {
			crm.Students[sid].Discount = 20
		}
		if paid > 0 {
			crm.NextPay++
			at := now.AddDate(0, 0, -int(r()*25)).Add(-time.Duration(r()*8) * time.Hour)
			crm.Payments = append(crm.Payments, Payment{ID: fmt.Sprintf("p%d", crm.NextPay), StudentID: sid, Amount: paid,
				Method: methods[int(r()*float64(len(methods)))], At: at.UnixMilli(), By: "dev-teacher"})
		}
		i++
	}
	sort.Slice(crm.Payments, func(a, b int) bool { return crm.Payments[a].At < crm.Payments[b].At })
	// Davomat: oxirgi 21 kun (bugungisi emas)
	for d := 21; d >= 1; d-- {
		day := now.AddDate(0, 0, -d)
		date := dateKey(day)
		for _, l := range c.Lessons {
			if !l.on(isoDay(day)) || !c.hasGroup(l.GroupID) {
				continue
			}
			a := &AttSheet{CenterID: c.ID, LessonID: l.ID, GroupID: l.GroupID, Date: date, Start: l.Start, Marks: map[string]string{},
				Closed: true, By: c.teacherOf(l.GroupID), At: day.UnixMilli(), Notified: map[string]bool{}}
			for k, sid := range st.groupMembersLocked(l.GroupID) {
				x := r()
				switch {
				case k == 2 && d <= 8: // bitta o'quvchi so'nggi darslarga kelmayapti
					a.Marks[sid] = AttAbsent
				case x < 0.8:
					a.Marks[sid] = AttPresent
				case x < 0.88:
					a.Marks[sid] = AttLate
				case x < 0.96:
					a.Marks[sid] = AttAbsent
				default:
					a.Marks[sid] = AttExcused
				}
			}
			st.Data.Att[attKey(c.ID, l.ID, date)] = a
		}
	}
}
