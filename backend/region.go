package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"
)

// Viloyatlar bo'yicha haftalik reyting: guruh admini guruhining viloyatini belgilaydi va qatnashishga rozilik
// beradi (Group.Region, Group.RegionRating). O'quvchilarning haftalik XP'si (Gamer.WeekXP) viloyat bo'yicha
// yig'iladi. Yakshanba 20:00 dan keyin (liga yakuni bilan birga) bot reyting kanaliga va qatnashgan guruhlarga
// e'lon yuboradi. Ismlar qisqartiriladi ("Aziz R."), guruh nomlari ko'rsatilmaydi.

type Region struct {
	Code string `json:"code"`
	Name string `json:"name"`
}

var regions = []Region{
	{"toshkent-sh", "Toshkent shahri"}, {"toshkent", "Toshkent viloyati"}, {"andijon", "Andijon"},
	{"fargona", "Farg'ona"}, {"namangan", "Namangan"}, {"samarqand", "Samarqand"}, {"buxoro", "Buxoro"},
	{"navoiy", "Navoiy"}, {"qashqadaryo", "Qashqadaryo"}, {"surxondaryo", "Surxondaryo"}, {"jizzax", "Jizzax"},
	{"sirdaryo", "Sirdaryo"}, {"xorazm", "Xorazm"}, {"qoraqalpogiston", "Qoraqalpog'iston"},
}

func regionName(code string) string {
	for _, r := range regions {
		if r.Code == code {
			return r.Name
		}
	}
	return ""
}

// Viloyat jadvaliga kirish uchun kamida shuncha faol o'quvchi kerak (bitta kuchli o'quvchi jadvalni buzmasin)
const regionMinActive = 3

type RatingChannel struct {
	ChatID   int64  `json:"chatId"`
	Title    string `json:"title"`
	Username string `json:"username,omitempty"`
}

type RegionRow struct {
	Code   string `json:"code"`
	Name   string `json:"name"`
	XP     int    `json:"xp"`
	Active int    `json:"active"`
	Avg    int    `json:"avg"`
	Rank   int    `json:"rank"`
}

type RegionStar struct {
	Name       string `json:"name"`
	Region     string `json:"region"`
	RegionName string `json:"regionName"`
	XP         int    `json:"xp"`
	Rank       int    `json:"rank"`       // umumiy
	RegionRank int    `json:"regionRank"` // viloyat ichida
	Me         bool   `json:"me,omitempty"`
}

type RegionReport struct {
	Week     string       `json:"week"`
	Range    string       `json:"range"`
	Regions  []RegionRow  `json:"regions"`
	Stars    []RegionStar `json:"stars"`              // umumiy top
	Local    []RegionStar `json:"local,omitempty"`    // mening viloyatim topi
	Me       *RegionStar  `json:"me,omitempty"`       // mening o'rnim
	MyRegion string       `json:"myRegion,omitempty"` // mening viloyatim (guruhlarim bo'yicha)
	All      []Region     `json:"all"`
	// starsAll: barcha faol o'quvchilar (ichki: guruhlarga xabar uchun)
	starsAll []RegionStar
	sidOf    map[int]string
}

// maskName: "Aziz Rahimov" -> "Aziz R."
func maskName(n string) string {
	f := strings.Fields(n)
	if len(f) == 0 {
		return "O'quvchi"
	}
	if len(f) == 1 {
		return f[0]
	}
	r := []rune(f[1])
	return f[0] + " " + string(r[0]) + "."
}

// weekRange: ISO hafta (dushanba–yakshanba) — "8–14-dekabr" yoki "29-dekabr – 4-yanvar"
func weekRange(t time.Time) string {
	l := t.In(uzTime)
	wd := int(l.Weekday())
	if wd == 0 {
		wd = 7
	}
	mon := time.Date(l.Year(), l.Month(), l.Day(), 0, 0, 0, 0, uzTime).AddDate(0, 0, 1-wd)
	sun := mon.AddDate(0, 0, 6)
	if mon.Month() == sun.Month() {
		return fmt.Sprintf("%d–%d-%s", mon.Day(), sun.Day(), uzMonths[sun.Month()])
	}
	return fmt.Sprintf("%d-%s – %d-%s", mon.Day(), uzMonths[mon.Month()], sun.Day(), uzMonths[sun.Month()])
}

// regionalLocked: hafta (t vaqtidagi) bo'yicha viloyatlar va o'quvchilar reytingi
func (st *Store) regionalLocked(t time.Time, me string) RegionReport {
	wk := weekKey(t)
	rep := RegionReport{Week: wk, Range: weekRange(t), All: regions, Regions: []RegionRow{}, Stars: []RegionStar{}, sidOf: map[int]string{}}
	groupRegion := map[string]string{}
	for _, g := range st.Data.Groups {
		if g.Region != "" && g.RegionRating && !g.Inactive && !g.Staff {
			groupRegion[g.ID] = g.Region
		}
	}
	// Mening viloyatim — a'zo/admin bo'lgan guruhlarim bo'yicha
	for gid := range st.Data.Memberships[me] {
		if r := groupRegion[gid]; r != "" {
			rep.MyRegion = r
			break
		}
	}
	type acc struct {
		sid    string
		region string
		xp     int
	}
	all := []acc{}
	for sid, gm := range st.Data.Gamers {
		by := map[string]int{}
		for k, v := range gm.WeekXP {
			wkg, gid, ok := strings.Cut(k, "|")
			if !ok || wkg != wk {
				continue
			}
			if r := groupRegion[gid]; r != "" {
				by[r] += v
			}
		}
		best, bx, total := "", 0, 0
		for r, v := range by {
			total += v
			if v > bx || (v == bx && r < best) {
				best, bx = r, v
			}
		}
		if total > 0 {
			all = append(all, acc{sid, best, total})
		}
	}
	sort.Slice(all, func(i, j int) bool {
		if all[i].xp != all[j].xp {
			return all[i].xp > all[j].xp
		}
		return all[i].sid < all[j].sid
	})
	rows := map[string]*RegionRow{}
	regionRank := map[string]int{}
	for i, a := range all {
		row := rows[a.region]
		if row == nil {
			row = &RegionRow{Code: a.region, Name: regionName(a.region)}
			rows[a.region] = row
		}
		row.XP += a.xp
		row.Active++
		regionRank[a.region]++
		name := "O'quvchi"
		if s, ok := st.studentLocked(a.sid); ok {
			name = maskName(s.Name)
		}
		star := RegionStar{Name: name, Region: a.region, RegionName: regionName(a.region), XP: a.xp, Rank: i + 1, RegionRank: regionRank[a.region], Me: a.sid == me}
		rep.starsAll = append(rep.starsAll, star)
		rep.sidOf[len(rep.starsAll)-1] = a.sid
		if len(rep.Stars) < 10 {
			rep.Stars = append(rep.Stars, star)
		}
		if star.Me {
			s := star
			rep.Me = &s
		}
	}
	if rep.Me != nil && rep.MyRegion == "" {
		rep.MyRegion = rep.Me.Region
	}
	for _, row := range rows {
		if row.Active < regionMinActive {
			continue
		}
		row.Avg = (row.XP + row.Active/2) / row.Active
		rep.Regions = append(rep.Regions, *row)
	}
	sort.Slice(rep.Regions, func(i, j int) bool {
		a, b := rep.Regions[i], rep.Regions[j]
		if a.Avg != b.Avg {
			return a.Avg > b.Avg
		}
		return a.Active > b.Active
	})
	for i := range rep.Regions {
		rep.Regions[i].Rank = i + 1
	}
	if rep.MyRegion != "" {
		for _, s := range rep.starsAll {
			if s.Region == rep.MyRegion {
				rep.Local = append(rep.Local, s)
				if len(rep.Local) == 10 {
					break
				}
			}
		}
	}
	return rep
}

var medals = []string{"🥇", "🥈", "🥉"}

func place(i int) string {
	if i < 3 {
		return medals[i]
	}
	return fmt.Sprintf("%d.", i+1)
}

// channelText: kanal uchun e'lon matni
func (rep RegionReport) channelText() string {
	var b strings.Builder
	fmt.Fprintf(&b, "🏆 Haftalik reyting · %s\n", rep.Range)
	if len(rep.Regions) > 0 {
		b.WriteString("\n🗺 Viloyatlar (faol o'quvchi boshiga o'rtacha XP):\n")
		for i, r := range rep.Regions {
			fmt.Fprintf(&b, "%s %s — %d XP · %d o'quvchi\n", place(i), r.Name, r.Avg, r.Active)
		}
	}
	if len(rep.Stars) > 0 {
		b.WriteString("\n⭐ Hafta yulduzlari:\n")
		for i, s := range rep.Stars {
			fmt.Fprintf(&b, "%s %s (%s) — %d XP\n", place(i), s.Name, s.RegionName, s.XP)
		}
	}
	// Har viloyat yetakchisi (top 10 ga kirmaganlar ham ko'rinsin)
	leaders := []string{}
	seen := map[string]bool{}
	for _, s := range rep.starsAll {
		if seen[s.Region] {
			continue
		}
		seen[s.Region] = true
		leaders = append(leaders, fmt.Sprintf("• %s: %s — %d XP", s.RegionName, s.Name, s.XP))
	}
	if len(leaders) > 1 {
		sort.Strings(leaders)
		b.WriteString("\n📍 Viloyat yetakchilari:\n")
		b.WriteString(strings.Join(leaders, "\n"))
		b.WriteString("\n")
	}
	if len(rep.Stars) == 0 {
		b.WriteString("\nBu hafta hali natija yo'q.\n")
	}
	b.WriteString("\nXP — test, mashq va jonli musobaqalar uchun beriladi. O'qituvchingiz guruhni viloyat reytingiga qo'shgan bo'lsa, siz ham shu ro'yxatda bo'lasiz!")
	out := b.String()
	if r := []rune(out); len(r) > 4000 {
		out = string(r[:3990]) + "…"
	}
	return out
}

func (s *Server) regionLink() string {
	if s.auth.MiniAppLink == "" {
		return ""
	}
	return s.auth.MiniAppLink + "?startapp=regions"
}

// finishRegionsLocked: hafta yakuni — kanalga va qatnashgan guruhlarga
func (s *Server) finishRegionsLocked(now time.Time) {
	st := s.store
	rep := st.regionalLocked(now, "")
	if ch := st.Data.RatingChannel; ch != nil && s.bot.tg != nil && len(rep.Stars) > 0 {
		s.bot.tg.Post(ch.ChatID, PrioBulk, rep.channelText(), "📲 TestAI'da reyting", s.regionLink())
	}
	// Guruhlarga: viloyat o'rni va guruhdagi eng yaxshi o'quvchining viloyatdagi o'rni
	regionPlace := map[string]RegionRow{}
	for _, r := range rep.Regions {
		regionPlace[r.Code] = r
	}
	bestOf := map[string]RegionStar{} // guruh -> eng yaxshi o'quvchi
	for i, star := range rep.starsAll {
		sid := rep.sidOf[i]
		for gid := range st.Data.Memberships[sid] {
			if _, ok := bestOf[gid]; !ok {
				bestOf[gid] = star
			}
		}
	}
	for _, g := range st.Data.Groups {
		if !g.RegionRating || g.Region == "" || g.Inactive || g.Staff {
			continue
		}
		best, has := bestOf[g.ID]
		if !has || best.Region != g.Region {
			continue
		}
		var b strings.Builder
		fmt.Fprintf(&b, "🗺 Viloyat reytingi · %s\n\n", rep.Range)
		if r, ok := regionPlace[g.Region]; ok {
			fmt.Fprintf(&b, "%s %d viloyat orasida %d-o'rinda (o'rtacha %d XP).\n", r.Name, len(rep.Regions), r.Rank, r.Avg)
		}
		fmt.Fprintf(&b, "⭐ Guruhingizdan eng yaxshi: %s — %s bo'yicha %d-o'rin, %d XP.\n\nKeyingi haftada viloyatingizni yuqoriga olib chiqing! 💪", best.Name, best.RegionName, best.RegionRank, best.XP)
		s.bot.recordAndSend([]string{g.ID}, "region_week", b.String(), "🗺 Viloyat reytingi", s.regionLink())
	}
}

// ===================== API =====================

// GET /api/rating/regions?week=last
func (s *Server) handleRegions(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	t := time.Now()
	if r.URL.Query().Get("week") == "last" {
		t = t.AddDate(0, 0, -7)
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	writeJSON(w, http.StatusOK, s.store.regionalLocked(t, me.StudentID))
}

// POST /api/groups/{id}/region {region, on} — faqat guruh admini
func (s *Server) handleGroupRegion(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	gs := s.groupsByID([]string{id})
	if len(gs) == 0 {
		writeErr(w, http.StatusNotFound, "Guruh topilmadi")
		return
	}
	if s.members.Status(gs[0], identityFrom(r)) != MemberAdmin {
		writeErr(w, http.StatusForbidden, "Faqat guruh admini")
		return
	}
	var req struct {
		Region string `json:"region"`
		On     bool   `json:"on"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || (req.Region != "" && regionName(req.Region) == "") {
		writeErr(w, http.StatusBadRequest, "Viloyat ro'yxatdan tanlanishi kerak")
		return
	}
	if req.Region == "" {
		req.On = false
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	for i := range s.store.Data.Groups {
		g := &s.store.Data.Groups[i]
		if g.ID == id {
			g.Region, g.RegionRating = req.Region, req.On
			_ = s.store.save()
			writeJSON(w, http.StatusOK, *g)
			return
		}
	}
	writeErr(w, http.StatusNotFound, "Guruh topilmadi")
}

// GET /api/admin/rating-channel — sozlama va joriy/o'tgan hafta e'loni matni
func (s *Server) handleRatingChannel(w http.ResponseWriter, r *http.Request) {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	now := time.Now()
	cur := s.store.regionalLocked(now, "")
	last := s.store.regionalLocked(now.AddDate(0, 0, -7), "")
	groups := 0
	for _, g := range s.store.Data.Groups {
		if g.RegionRating && g.Region != "" && !g.Inactive && !g.Staff {
			groups++
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"channel":  s.store.Data.RatingChannel,
		"groups":   groups,
		"current":  cur.channelText(),
		"last":     last.channelText(),
		"lastDone": s.store.Data.RegionDone,
	})
}

// POST /api/admin/rating-channel {chat: "@kanal" yoki "-100..."} — bot kanal admini bo'lishi shart
func (s *Server) handleSetRatingChannel(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Chat string `json:"chat"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri so'rov")
		return
	}
	chat := strings.TrimSpace(req.Chat)
	chat = strings.TrimPrefix(chat, "https://t.me/")
	if chat == "" {
		s.store.mu.Lock()
		s.store.Data.RatingChannel = nil
		_ = s.store.save()
		s.store.mu.Unlock()
		writeJSON(w, http.StatusOK, map[string]any{"channel": nil})
		return
	}
	if !strings.HasPrefix(chat, "@") && !strings.HasPrefix(chat, "-") {
		chat = "@" + chat
	}
	if s.bot.tg == nil {
		writeErr(w, http.StatusServiceUnavailable, "Bot ulanmagan")
		return
	}
	var info struct {
		ID       int64  `json:"id"`
		Title    string `json:"title"`
		Type     string `json:"type"`
		Username string `json:"username"`
	}
	if err := s.bot.tg.call("getChat", url.Values{"chat_id": {chat}}, &info); err != nil {
		writeErr(w, http.StatusBadRequest, "Kanal topilmadi. Botni kanalga admin qilib qo'shing va nomini to'g'ri yozing.")
		return
	}
	if info.Type != "channel" {
		writeErr(w, http.StatusBadRequest, "Bu kanal emas")
		return
	}
	me, err := s.bot.tg.GetMe()
	if err == nil {
		if m, err := s.bot.tg.GetChatMember(info.ID, me.ID); err != nil || m.Status != "administrator" {
			writeErr(w, http.StatusBadRequest, "Bot kanalda admin emas — avval botni kanalga admin (xabar yozish huquqi bilan) qilib qo'shing")
			return
		}
	}
	ch := &RatingChannel{ChatID: info.ID, Title: info.Title, Username: info.Username}
	s.store.mu.Lock()
	s.store.Data.RatingChannel = ch
	// Kanal guruhlar ro'yxatiga tushib qolgan bo'lsa — chiqaramiz
	for i := range s.store.Data.Groups {
		if s.store.Data.Groups[i].TgChatID == info.ID {
			s.store.Data.Groups[i].Inactive = true
		}
	}
	_ = s.store.save()
	s.store.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"channel": ch})
}

// POST /api/admin/rating-channel/post {week: "last"|"current"} — qo'lda e'lon (sinov)
func (s *Server) handlePostRatingChannel(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Week string `json:"week"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	t := time.Now()
	if req.Week == "last" {
		t = t.AddDate(0, 0, -7)
	}
	s.store.mu.RLock()
	ch := s.store.Data.RatingChannel
	text := s.store.regionalLocked(t, "").channelText()
	s.store.mu.RUnlock()
	if ch == nil {
		writeErr(w, http.StatusBadRequest, "Avval reyting kanalini ulang")
		return
	}
	if s.bot.tg == nil {
		writeErr(w, http.StatusServiceUnavailable, "Bot ulanmagan")
		return
	}
	if err := s.bot.tg.Do(ch.ChatID, PrioHigh, "sendMessage", func() error {
		return s.bot.tg.SendMessage(ch.ChatID, text, "📲 TestAI'da reyting", s.regionLink())
	}); err != nil {
		writeErr(w, http.StatusBadGateway, "Telegram xabarni qabul qilmadi: "+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// isRatingChannel: webhook — reyting kanali guruh sifatida ro'yxatga olinmasin
func (s *Server) isRatingChannel(chatID int64) bool {
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	ch := s.store.Data.RatingChannel
	return ch != nil && ch.ChatID == chatID
}

// demoRegionsLocked: demo — guruhlarga viloyat va ishtirok
func (st *Store) demoRegionsLocked() {
	codes := []string{"samarqand", "toshkent-sh", "fargona", "buxoro"}
	k := 0
	for i := range st.Data.Groups {
		g := &st.Data.Groups[i]
		if g.Staff || g.Inactive {
			continue
		}
		g.Region, g.RegionRating = codes[k%len(codes)], true
		k++
	}
}
