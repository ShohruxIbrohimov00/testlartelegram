package main

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Ota-onalarga hisobot.
//  1. O'quvchi (yoki o'qituvchi) ulash havolasini oladi: t.me/<bot>?start=p_<kod>
//  2. Ota-ona havolani bosib botni ochadi — o'quvchiga ulanadi (/stop bilan uzadi)
//  3. Test yakunlanganda ota-onaga farzandining natijasi (yoki topshirmagani) yuboriladi
//  4. Har yakshanba 19:00 da (Toshkent) haftalik hisobot
// Ota-ona faqat o'z farzandining natijasini va guruh o'rtachasini ko'radi.

const (
	parentWeeklyHour = 19 // yakshanba, Toshkent vaqti
	parentCodePrefix = "p_"
)

func newParentCode() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func parentKey(tg int64, studentID string) string { return strconv.FormatInt(tg, 10) + ":" + studentID }

// parentsOfLocked: o'quvchiga ulangan ota-onalar
func (st *Store) parentsOfLocked(studentID string) []*ParentLink {
	out := []*ParentLink{}
	for _, l := range st.Data.Parents {
		if l.StudentID == studentID {
			out = append(out, l)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].LinkedAt < out[j].LinkedAt })
	return out
}

func (s *Server) canManageParents(me Identity, studentID string) bool {
	if me.StudentID == studentID {
		return true
	}
	s.store.mu.RLock()
	groups := s.store.GetStudentGroups(studentID)
	s.store.mu.RUnlock()
	return s.roleIn(me, groups) == MemberAdmin
}

type parentView struct {
	Link    string       `json:"link"`
	Parents []parentItem `json:"parents"`
}
type parentItem struct {
	Tg       int64  `json:"tg"`
	Name     string `json:"name"`
	LinkedAt int64  `json:"linkedAt"`
}

func (s *Server) parentViewLocked(studentID string) parentView {
	v := parentView{Parents: []parentItem{}}
	if inv := s.store.Data.ParentInvites[studentID]; inv != nil {
		bot := strings.TrimPrefix(s.auth.BotUsername, "@")
		v.Link = fmt.Sprintf("https://t.me/%s?start=%s%s", bot, parentCodePrefix, inv.Code)
	}
	for _, l := range s.store.parentsOfLocked(studentID) {
		v.Parents = append(v.Parents, parentItem{Tg: l.ParentTg, Name: l.ParentName, LinkedAt: l.LinkedAt})
	}
	return v
}

// POST /api/students/{id}/parent-invite {rotate} — havola (yo'q bo'lsa yaratiladi; rotate — eskisi bekor)
func (s *Server) handleParentInvite(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !s.canManageParents(identityFrom(r), id) {
		writeErr(w, http.StatusForbidden, "Bu o'quvchi uchun ruxsat yo'q")
		return
	}
	var req struct {
		Rotate bool `json:"rotate"`
	}
	_ = jsonDecodeLimited(w, r, &req)
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	known := false
	for _, st := range s.store.Data.Students {
		if st.ID == id {
			known = true
			break
		}
	}
	if !known {
		writeErr(w, http.StatusNotFound, "O'quvchi topilmadi")
		return
	}
	inv := s.store.Data.ParentInvites[id]
	if inv == nil || req.Rotate {
		inv = &ParentInvite{StudentID: id, Code: newParentCode()}
		s.store.Data.ParentInvites[id] = inv
		s.store.touch("parentinv", id)
	}
	writeJSON(w, http.StatusOK, s.parentViewLocked(id))
}

// GET /api/students/{id}/parents
func (s *Server) handleParents(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !s.canManageParents(identityFrom(r), id) {
		writeErr(w, http.StatusForbidden, "Bu o'quvchi uchun ruxsat yo'q")
		return
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	writeJSON(w, http.StatusOK, s.parentViewLocked(id))
}

// DELETE /api/students/{id}/parents/{tg}
func (s *Server) handleParentRemove(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !s.canManageParents(identityFrom(r), id) {
		writeErr(w, http.StatusForbidden, "Bu o'quvchi uchun ruxsat yo'q")
		return
	}
	tg, _ := strconv.ParseInt(r.PathValue("tg"), 10, 64)
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	key := parentKey(tg, id)
	if _, ok := s.store.Data.Parents[key]; ok {
		delete(s.store.Data.Parents, key)
		s.store.touch("parent", key)
	}
	writeJSON(w, http.StatusOK, s.parentViewLocked(id))
}

// parentMax: bitta o'quvchiga ko'pi bilan shuncha ota-ona ulanadi (havola tarqalib ketsa — cheklov)
const parentMax = 4

// linkParentLocked: ota-onani kod bo'yicha ulaydi. Qaytaradi: o'quvchi ismi va xato matni ("" — ulandi).
// store.mu ushlab turilganda.
func (st *Store) linkParentLocked(parentTg int64, parentName, code string, now int64) (string, string) {
	var studentID string
	for id, inv := range st.Data.ParentInvites {
		if code != "" && inv.Code == code {
			studentID = id
			break
		}
	}
	if studentID == "" {
		return "", "Bu havola eskirgan yoki noto'g'ri. Farzandingizdan yangi havola so'rang."
	}
	student, _ := st.studentByID(studentID)
	if student.TgID != 0 && student.TgID == parentTg {
		return "", "Bu havola ota-onangiz uchun — uni ularga yuboring 🙂"
	}
	key := parentKey(parentTg, studentID)
	if st.Data.Parents[key] != nil {
		return student.Name, ""
	}
	if len(st.parentsOfLocked(studentID)) >= parentMax {
		return "", fmt.Sprintf("%s ga allaqachon %d kishi ulangan. Ortiqchasini ilovada o'chirib, qayta urining.", student.Name, parentMax)
	}
	st.Data.Parents[key] = &ParentLink{ParentTg: parentTg, StudentID: studentID, ParentName: parentName, LinkedAt: now}
	st.touch("parent", key)
	return student.Name, ""
}

// onParentStart: bot /start p_<kod> — ota-ona ulanishi (webhook'dan, goroutine)
func (s *Server) onParentStart(chatID int64, from *TgUser, code string) {
	pname := ""
	if from != nil {
		pname = from.FullName()
	}
	s.store.mu.Lock()
	name, msg := s.store.linkParentLocked(chatID, pname, strings.TrimSpace(code), time.Now().UnixMilli())
	s.store.mu.Unlock()
	if s.tg == nil {
		return
	}
	if msg != "" {
		s.tg.Post(chatID, PrioHigh, msg, "", "")
		return
	}
	s.tg.Post(chatID, PrioHigh, fmt.Sprintf(
		"✅ Siz %s ning ota-onasi sifatida ulandingiz.\n\nEndi:\n• Har test yakunlanganda farzandingiz natijasi keladi\n• Har yakshanba kuni haftalik hisobot yuboriladi\n\nUzish uchun: /stop", name), "", "")
}

// onParentStop: bot /stop — shu ota-onaning hamma ulanishlari o'chadi
func (s *Server) onParentStop(chatID int64) {
	s.store.mu.Lock()
	n := 0
	for key, l := range s.store.Data.Parents {
		if l.ParentTg == chatID {
			delete(s.store.Data.Parents, key)
			s.store.touch("parent", key)
			n++
		}
	}
	s.store.mu.Unlock()
	if s.tg == nil {
		return
	}
	if n == 0 {
		s.tg.Post(chatID, PrioHigh, "Sizga ulangan hisobot yo'q.", "", "")
		return
	}
	s.tg.Post(chatID, PrioHigh, "Hisobotlar o'chirildi. Qayta ulash uchun farzandingizdan yangi havola so'rang.", "", "")
}

// dm: ota-onaga shaxsiy xabar (TgLogs'ni to'ldirmaydi: bu maxfiy)
func (b *BotNotifier) dm(tgID int64, text string) {
	if b.tg == nil || tgID == 0 {
		return
	}
	// ommaviy (har test/hafta oxirida ko'p ota-onaga) — navbatda eng past muhimlik.
	// Ota-ona botni bloklagan bo'lsa (403) — qayta urinilmaydi, logga yoziladi.
	b.tg.Post(tgID, PrioBulk, text, "", "")
}

func pctLabel(pct int) string {
	switch {
	case pct >= 85:
		return "🟢"
	case pct >= 60:
		return "🟡"
	}
	return "🔴"
}

// NotifyParentsTestFinished — store.mu ushlab turilganda: har bir ulangan ota-onaga farzandi natijasi
func (b *BotNotifier) NotifyParentsTestFinished(test Test, rows []ResultRow) {
	if len(b.store.Data.Parents) == 0 {
		return
	}
	byStudent := map[string]int{}
	for i, r := range rows {
		byStudent[r.Student.ID] = i
	}
	avg := 0
	if test.Avg != nil {
		avg = *test.Avg
	}
	names := map[string]string{}
	for _, st := range b.store.Data.Students {
		names[st.ID] = st.Name
	}
	inTest := func(studentID string) bool {
		for _, g := range test.GroupIDs {
			if b.store.Data.Memberships[studentID][g] == MemberMember {
				return true
			}
		}
		return false
	}
	for _, l := range b.store.Data.Parents {
		name := names[l.StudentID]
		if i, ok := byStudent[l.StudentID]; ok {
			r := rows[i]
			b.dm(l.ParentTg, fmt.Sprintf(
				"📊 %s — \"%s\"\n\n%s %d/%d to'g'ri (%d%%) · %02d:%02d\n🏅 Guruhda %d-o'rin (%d kishidan)\n📈 Guruh o'rtachasi: %d%%",
				name, test.Title, pctLabel(r.Pct), r.Correct, r.Total, r.Pct, r.Seconds/60, r.Seconds%60, i+1, len(rows), avg))
		} else if inTest(l.StudentID) && test.Mode != ModeCards {
			b.dm(l.ParentTg, fmt.Sprintf("❗ %s \"%s\" testini topshirmadi.\nGuruhda %d kishi topshirdi, o'rtacha natija %d%%.", name, test.Title, len(rows), avg))
		}
	}
}

// parentWeekKey: "2026-W49" (Toshkent vaqti)
func parentWeekKey(t time.Time) string {
	y, w := t.In(uzTime).ISOWeek()
	return fmt.Sprintf("%d-W%02d", y, w)
}

// checkParentReportsLocked: yakshanba 19:00 dan keyin haftalik hisobotlar (scheduler'dan, store.mu bilan)
func (st *Store) checkParentReportsLocked(bot *BotNotifier, now time.Time) bool {
	lt := now.In(uzTime)
	if lt.Weekday() != time.Sunday || lt.Hour() < parentWeeklyHour || len(st.Data.Parents) == 0 {
		return false
	}
	key := parentWeekKey(now)
	changed := false
	cache := map[string]string{}
	for k, l := range st.Data.Parents {
		if l.LastWeek == key {
			continue
		}
		text, ok := cache[l.StudentID]
		if !ok {
			text = st.weeklyReportLocked(l.StudentID, now)
			cache[l.StudentID] = text
		}
		l.LastWeek = key
		st.touch("parent", k)
		changed = true
		if text != "" {
			bot.dm(l.ParentTg, text)
		}
	}
	return changed
}

// weeklyReportLocked: o'tgan 7 kundagi yakunlangan testlar bo'yicha matn ("" — hisobot yo'q)
func (st *Store) weeklyReportLocked(studentID string, now time.Time) string {
	end := now.UnixMilli()
	start := end - 7*24*3600*1000
	prevStart := start - 7*24*3600*1000
	name := studentID
	for _, s := range st.Data.Students {
		if s.ID == studentID {
			name = s.Name
			break
		}
	}
	type item struct {
		title string
		row   *ResultRow
		avg   int
	}
	var week []item
	prevSum, prevN := 0, 0
	for i := range st.Data.Tests {
		t := &st.Data.Tests[i]
		if t.Status != StatusFinished || t.FinishedAt == nil || t.Mode == ModeCards {
			continue
		}
		mine := false
		for _, g := range t.GroupIDs {
			if st.Data.Memberships[studentID][g] == MemberMember {
				mine = true
			}
		}
		if !mine {
			continue
		}
		var row *ResultRow
		rows := st.Data.Results[t.ID]
		for j := range rows {
			if rows[j].Student.ID == studentID {
				row = &rows[j]
				break
			}
		}
		fa := *t.FinishedAt
		avg := 0
		if t.Avg != nil {
			avg = *t.Avg
		}
		switch {
		case fa >= start && fa <= end:
			week = append(week, item{t.Title, row, avg})
		case fa >= prevStart && fa < start && row != nil:
			prevSum += row.Pct
			prevN++
		}
	}
	if len(week) == 0 {
		return ""
	}
	var sb strings.Builder
	taken, sum, gsum := 0, 0, 0
	var missed []string
	for _, it := range week {
		if it.row == nil {
			missed = append(missed, it.title)
			continue
		}
		taken++
		sum += it.row.Pct
		gsum += it.avg
	}
	sb.WriteString(fmt.Sprintf("📅 Haftalik hisobot — %s\n\n", name))
	sb.WriteString(fmt.Sprintf("✅ Topshirgan testlar: %d/%d\n", taken, len(week)))
	if taken > 0 {
		avg := sum / taken
		sb.WriteString(fmt.Sprintf("%s O'rtacha natija: %d%% (guruh o'rtachasi %d%%)\n", pctLabel(avg), avg, gsum/taken))
		if prevN > 0 {
			d := avg - prevSum/prevN
			switch {
			case d > 0:
				sb.WriteString(fmt.Sprintf("↗️ O'tgan haftadan +%d%% yaxshi\n", d))
			case d < 0:
				sb.WriteString(fmt.Sprintf("↘️ O'tgan haftadan %d%% past\n", d))
			default:
				sb.WriteString("➡️ O'tgan hafta bilan bir xil\n")
			}
		}
		sb.WriteString("\n")
		for _, it := range week {
			if it.row != nil {
				sb.WriteString(fmt.Sprintf("• %s — %d/%d (%d%%)\n", it.title, it.row.Correct, it.row.Total, it.row.Pct))
			}
		}
	}
	if len(missed) > 0 {
		sb.WriteString("\n❗ Topshirmagan: " + strings.Join(missed, ", ") + "\n")
	}
	return strings.TrimSpace(sb.String())
}
