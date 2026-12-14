package main

import (
	"encoding/json"
	"fmt"
	"html/template"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

// O'qituvchining ochiq profili: o'qituvchi yoqadi, sahifa Telegram'siz ham ochiladi (/api/p/{slug}) —
// ota-onalar va yangi o'quvchilarga yuboriladi. Statistika avtomatik (faqat umumiy sonlar, o'quvchi ismlarisiz).

type TeacherProfile struct {
	ID         string `json:"id"`
	Slug       string `json:"slug"`
	Public     bool   `json:"public"`
	Name       string `json:"name"`
	Subject    string `json:"subject"`
	Bio        string `json:"bio"`
	City       string `json:"city"`
	Years      int    `json:"years"`
	Contact    string `json:"contact"` // Telegram username (@siz)
	ShowStats  bool   `json:"showStats"`
	ShowCenter bool   `json:"showCenter"`
	UpdatedAt  int64  `json:"updatedAt"`
}

type ProfileStats struct {
	Groups   int    `json:"groups"`
	Students int    `json:"students"`
	Tests    int    `json:"tests"`
	Attempts int    `json:"attempts"`
	Avg      int    `json:"avg"`
	Center   string `json:"center,omitempty"`
	Since    int64  `json:"since,omitempty"` // birinchi test sanasi (ms)
}

var (
	slugRe     = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{2,31}$`)
	usernameRe = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_]{4,31}$`)
	translit   = strings.NewReplacer("o'", "o", "g'", "g", "oʻ", "o", "gʻ", "g", "ʻ", "", "'", "", "’", "", " ", "-")
)

func slugBase(name string) string {
	s := translit.Replace(strings.ToLower(strings.TrimSpace(name)))
	var b strings.Builder
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' {
			b.WriteRune(r)
		}
	}
	out := strings.Trim(b.String(), "-")
	for strings.Contains(out, "--") {
		out = strings.ReplaceAll(out, "--", "-")
	}
	if len(out) > 24 {
		out = strings.Trim(out[:24], "-")
	}
	if len(out) < 3 {
		out = "ustoz"
	}
	return out
}

func (st *Store) profileBySlugLocked(slug string) *TeacherProfile {
	for _, p := range st.Data.Profiles {
		if p.Slug == slug {
			return p
		}
	}
	return nil
}

// profileLocked: saqlangan profil yoki standart qoralama (saqlamaydi)
func (st *Store) profileLocked(sid string) TeacherProfile {
	if p := st.Data.Profiles[sid]; p != nil {
		return *p
	}
	p := TeacherProfile{ID: sid, ShowStats: true, ShowCenter: true}
	if s, ok := st.studentLocked(sid); ok {
		p.Name = s.Name
	}
	for _, g := range st.adminGroupsLocked(sid) {
		if g.Subject != "" {
			p.Subject = g.Subject
			break
		}
	}
	base := slugBase(p.Name)
	p.Slug = base
	for i := 2; st.profileBySlugLocked(p.Slug) != nil; i++ {
		p.Slug = fmt.Sprintf("%s-%d", base, i)
	}
	return p
}

// devAdminAll: DEV_AUTH demo — dev-teacher barcha guruhlar admini (a'zolik bazada saqlanmaydi)
var devAdminAll bool

func (st *Store) adminGroupsLocked(sid string) []Group {
	out := []Group{}
	for _, g := range st.Data.Groups {
		if g.Inactive || g.Staff {
			continue
		}
		if st.Data.Memberships[sid][g.ID] == MemberAdmin || (devAdminAll && sid == "dev-teacher") {
			out = append(out, g)
		}
	}
	return out
}

func (st *Store) profileStatsLocked(sid string) ProfileStats {
	var ps ProfileStats
	groups := st.adminGroupsLocked(sid)
	ps.Groups = len(groups)
	in := map[string]bool{}
	for _, g := range groups {
		in[g.ID] = true
	}
	students := map[string]bool{}
	for id, m := range st.Data.Memberships {
		for gid, role := range m {
			if in[gid] && role == MemberMember {
				students[id] = true
			}
		}
	}
	ps.Students = len(students)
	sum := 0
	for _, t := range st.Data.Tests {
		mine := false
		for _, gid := range t.GroupIDs {
			if in[gid] {
				mine = true
			}
		}
		if !mine || t.Status == StatusDraft || t.Mode == ModeCards {
			continue
		}
		ps.Tests++
		if t.StartedAt != nil && (ps.Since == 0 || *t.StartedAt < ps.Since) {
			ps.Since = *t.StartedAt
		}
		for _, r := range st.Data.Results[t.ID] {
			ps.Attempts++
			sum += r.Pct
		}
	}
	if ps.Attempts > 0 {
		ps.Avg = (sum + ps.Attempts/2) / ps.Attempts
	}
	for _, c := range st.Data.Centers {
		if c.OwnerID == sid || c.Subjects[sid] != "" {
			ps.Center = c.Name
			break
		}
	}
	return ps
}

func (s *Server) profileLink(slug string) string {
	pub := strings.TrimRight(os.Getenv("PUBLIC_URL"), "/")
	return pub + "/api/p/" + slug
}

// GET /api/profile — o'z profilim (yo'q bo'lsa — to'ldirilgan qoralama)
func (s *Server) handleGetProfile(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	if !s.store.isTeacherLocked(me.StudentID) && !s.auth.DevAuth {
		writeErr(w, http.StatusForbidden, "Profil guruh adminlari (o'qituvchilar) uchun")
		return
	}
	p := s.store.profileLocked(me.StudentID)
	writeJSON(w, http.StatusOK, map[string]any{
		"profile": p,
		"stats":   s.store.profileStatsLocked(me.StudentID),
		"link":    s.profileLink(p.Slug),
		"saved":   s.store.Data.Profiles[me.StudentID] != nil,
	})
}

func cleanLine(s string, max int) (string, bool) {
	s = strings.Join(strings.Fields(s), " ")
	return s, utf8.RuneCountInString(s) <= max
}

// POST /api/profile — saqlash
func (s *Server) handleSaveProfile(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	var req TeacherProfile
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri JSON format")
		return
	}
	var ok bool
	if req.Name, ok = cleanLine(req.Name, 60); !ok || utf8.RuneCountInString(req.Name) < 2 {
		writeErr(w, http.StatusBadRequest, "Ism 2–60 belgi")
		return
	}
	if req.Subject, ok = cleanLine(req.Subject, 60); !ok {
		writeErr(w, http.StatusBadRequest, "Fan nomi 60 belgigacha")
		return
	}
	if req.City, ok = cleanLine(req.City, 60); !ok {
		writeErr(w, http.StatusBadRequest, "Shahar 60 belgigacha")
		return
	}
	req.Bio = strings.TrimSpace(strings.ReplaceAll(req.Bio, "\r", ""))
	if utf8.RuneCountInString(req.Bio) > 800 {
		writeErr(w, http.StatusBadRequest, "O'zingiz haqingizda — 800 belgigacha")
		return
	}
	if req.Years < 0 || req.Years > 60 {
		writeErr(w, http.StatusBadRequest, "Tajriba 0–60 yil")
		return
	}
	req.Contact = strings.TrimPrefix(strings.TrimSpace(req.Contact), "@")
	req.Contact = strings.TrimPrefix(req.Contact, "https://t.me/")
	if req.Contact != "" && !usernameRe.MatchString(req.Contact) {
		writeErr(w, http.StatusBadRequest, "Telegram username noto'g'ri (masalan: @ustoz_aziz)")
		return
	}
	req.Slug = strings.ToLower(strings.TrimSpace(req.Slug))
	if !slugRe.MatchString(req.Slug) {
		writeErr(w, http.StatusBadRequest, "Havola nomi: 3–32 ta lotin harfi, raqam yoki chiziqcha")
		return
	}

	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	if !s.store.isTeacherLocked(me.StudentID) && !s.auth.DevAuth {
		writeErr(w, http.StatusForbidden, "Profil guruh adminlari (o'qituvchilar) uchun")
		return
	}
	if o := s.store.profileBySlugLocked(req.Slug); o != nil && o.ID != me.StudentID {
		writeErr(w, http.StatusConflict, "Bu havola nomi band — boshqasini tanlang")
		return
	}
	req.ID = me.StudentID
	req.UpdatedAt = time.Now().UnixMilli()
	p := req
	s.store.Data.Profiles[me.StudentID] = &p
	s.store.touch("profile", me.StudentID)
	writeJSON(w, http.StatusOK, map[string]any{
		"profile": p,
		"stats":   s.store.profileStatsLocked(me.StudentID),
		"link":    s.profileLink(p.Slug),
		"saved":   true,
	})
}

// ===================== Ochiq sahifa =====================

type profilePage struct {
	P          TeacherProfile
	S          ProfileStats
	Bio        []string
	Initials   string
	ShowStats  bool
	Since      string
	ContactURL string
	JoinURL    string
	Title      string
	Desc       string
	Year       int
}

func initials(name string) string {
	out := ""
	for _, f := range strings.Fields(name) {
		r, _ := utf8.DecodeRuneInString(f)
		out += strings.ToUpper(string(r))
		if utf8.RuneCountInString(out) == 2 {
			break
		}
	}
	return out
}

// GET /api/p/{slug} — HTML (tizimga kirish shart emas)
func (s *Server) handlePublicProfile(w http.ResponseWriter, r *http.Request) {
	slug := strings.ToLower(r.PathValue("slug"))
	s.store.mu.RLock()
	p := s.store.profileBySlugLocked(slug)
	var page profilePage
	found := p != nil && p.Public
	if found {
		page.P = *p
		page.S = s.store.profileStatsLocked(p.ID)
		if code := s.store.Data.Refs[p.ID]; code != nil {
			page.JoinURL = s.addToGroupLink(code.Code)
		}
	}
	s.store.mu.RUnlock()

	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "public, max-age=60")
	w.Header().Set("Vary", "Accept-Language")
	// Sahifa tashrif buyuruvchining brauzer tilida: ruscha yoki o'zbekcha
	ru, tpl := cleanLang(r.Header.Get("Accept-Language")) == LangRu, profileTpl
	if ru {
		tpl = profileTplRu
	}
	if !found {
		w.WriteHeader(http.StatusNotFound)
		_ = tpl.ExecuteTemplate(w, "missing", nil)
		return
	}
	if page.JoinURL == "" {
		page.JoinURL = s.addToGroupLink("")
	}
	if !page.P.ShowCenter {
		page.S.Center = ""
	}
	page.ShowStats = page.P.ShowStats && page.S.Attempts >= 3
	if page.S.Since > 0 {
		t := time.UnixMilli(page.S.Since)
		page.Since = fmt.Sprintf("%d-yil %s", t.Year(), uzMonths[t.Month()])
	}
	for _, para := range strings.Split(page.P.Bio, "\n") {
		if para = strings.TrimSpace(para); para != "" {
			page.Bio = append(page.Bio, para)
		}
	}
	page.Initials = initials(page.P.Name)
	if page.P.Contact != "" {
		page.ContactURL = "https://t.me/" + page.P.Contact
	}
	parts := []string{}
	if page.P.Subject != "" {
		parts = append(parts, page.P.Subject+" o'qituvchisi")
	}
	if page.P.City != "" {
		parts = append(parts, page.P.City)
	}
	if page.P.Years > 0 {
		parts = append(parts, fmt.Sprintf("%d yillik tajriba", page.P.Years))
	}
	page.Title = page.P.Name
	page.Desc = strings.Join(parts, " · ")
	if page.Desc == "" {
		page.Desc = "TestAI'dagi o'qituvchi profili"
	}
	page.Year = time.Now().Year()
	if ru {
		page.Desc = ruProfileLine(page.P)
		page.Since = ""
		if page.S.Since > 0 {
			page.Since = time.UnixMilli(page.S.Since).In(uzTime).Format("02.01.2006")
		}
		if v, ok := ruSubjects[page.P.Subject]; ok {
			page.P.Subject = v
		}
	}
	_ = tpl.ExecuteTemplate(w, "page", page)
}

const profileHTML = `
{{define "head"}}<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="/favicon.ico?v=2" sizes="48x48"><link rel="icon" type="image/svg+xml" href="/favicon.svg?v=2" sizes="any"><link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2">
<style>
:root{--ink:#0f172a;--hint:#64748b;--line:#e2e8f0;--pen:#2541d6;--paper:#eef1f6}
*{box-sizing:border-box}body{margin:0;font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:var(--paper);color:var(--ink)}
.wrap{max-width:640px;margin:0 auto;padding:20px 16px 40px}
.card{background:#fff;border-radius:24px;box-shadow:0 1px 3px rgba(15,23,42,.06),0 8px 24px rgba(15,23,42,.05);padding:22px;margin-bottom:14px}
.hero{background:linear-gradient(135deg,#2541d6,#7c3aed);color:#fff;text-align:center;padding:30px 22px}
.av{width:88px;height:88px;border-radius:50%;background:rgba(255,255,255,.2);display:grid;place-items:center;margin:0 auto 14px;font-size:32px;font-weight:800;letter-spacing:-.02em}
h1{margin:0;font-size:27px;line-height:1.2;letter-spacing:-.02em}.sub{margin-top:6px;opacity:.92}
.chips{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:14px}.chip{background:rgba(255,255,255,.2);border-radius:999px;padding:4px 12px;font-size:14px;font-weight:600}
h2{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--hint);margin:0 0 10px}
.bio p{margin:0 0 10px}.bio p:last-child{margin:0}
.stats{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}.st{background:var(--paper);border-radius:16px;padding:14px}.st b{display:block;font-size:26px;letter-spacing:-.02em}.st span{color:var(--hint);font-size:13px}
.note{color:var(--hint);font-size:13px;margin-top:10px}
.btn{display:block;text-align:center;text-decoration:none;font-weight:700;border-radius:16px;padding:15px;margin-top:10px}
.pri{background:var(--pen);color:#fff}.sec{background:var(--paper);color:var(--ink)}
.foot{text-align:center;color:var(--hint);font-size:13px;margin-top:22px}.foot a{color:var(--pen);font-weight:600;text-decoration:none}
</style>{{end}}
{{define "page"}}{{template "head"}}<title>{{.Title}} — TestAI</title>
<meta name="description" content="{{.Desc}}"><meta property="og:title" content="{{.Title}}"><meta property="og:description" content="{{.Desc}}"><meta property="og:type" content="profile">
</head><body><div class="wrap">
<div class="card hero"><div class="av">{{.Initials}}</div><h1>{{.P.Name}}</h1>
{{if .P.Subject}}<div class="sub">{{.P.Subject}} o'qituvchisi</div>{{end}}
<div class="chips">{{if .P.City}}<span class="chip">📍 {{.P.City}}</span>{{end}}{{if .P.Years}}<span class="chip">🎓 {{.P.Years}} yillik tajriba</span>{{end}}{{if .S.Center}}<span class="chip">🏫 {{.S.Center}}</span>{{end}}</div></div>
{{if .Bio}}<div class="card bio"><h2>O'zim haqimda</h2>{{range .Bio}}<p>{{.}}</p>{{end}}</div>{{end}}
{{if .ShowStats}}<div class="card"><h2>TestAI'dagi natijalar</h2><div class="stats">
<div class="st"><b>{{.S.Students}}</b><span>o'quvchi</span></div>
<div class="st"><b>{{.S.Tests}}</b><span>o'tkazilgan test</span></div>
<div class="st"><b>{{.S.Attempts}}</b><span>topshirilgan ish</span></div>
<div class="st"><b>{{.S.Avg}}%</b><span>o'rtacha natija</span></div></div>
<div class="note">Raqamlar TestAI tomonidan avtomatik hisoblanadi{{if .Since}}, {{.Since}}dan beri{{end}}. O'quvchilar ismi ko'rsatilmaydi.</div></div>{{end}}
{{if .ContactURL}}<div class="card"><h2>Darsga yozilish</h2><div>Savollaringiz bo'lsa yoki darsga yozilmoqchi bo'lsangiz, Telegram orqali yozing.</div>
<a class="btn pri" href="{{.ContactURL}}">✉️ Telegram'da yozish — @{{.P.Contact}}</a></div>{{end}}
<div class="foot">Testlar, reyting va ota-onaga hisobotlar — <a href="{{.JoinURL}}">TestAI</a><br>O'qituvchimisiz? <a href="{{.JoinURL}}">Guruhingizni bepul ulang</a></div>
</div></body></html>{{end}}
{{define "missing"}}{{template "head"}}<title>Profil topilmadi — TestAI</title></head><body><div class="wrap"><div class="card" style="text-align:center"><h1 style="font-size:22px">Profil topilmadi</h1><p class="note">Havola noto'g'ri yoki o'qituvchi profilini yopgan.</p></div></div></body></html>{{end}}
`

var (
	profileTpl   = template.Must(template.New("").Parse(profileHTML))
	profileTplRu = template.Must(template.New("").Parse(profileRu.Replace(profileHTML)))
)

// ruProfileLine: havola ulashilganda ko'rinadigan qisqa tavsif
func ruProfileLine(p TeacherProfile) string {
	parts := []string{}
	if p.Subject != "" {
		sub := p.Subject
		if v, ok := ruSubjects[sub]; ok {
			sub = v
		}
		parts = append(parts, "Преподаватель: "+sub)
	}
	if p.City != "" {
		parts = append(parts, p.City)
	}
	if p.Years > 0 {
		parts = append(parts, fmt.Sprintf("стаж %d %s", p.Years, ruPlural(p.Years, "год", "года", "лет")))
	}
	if len(parts) == 0 {
		return "Профиль преподавателя в TestAI"
	}
	return strings.Join(parts, " · ")
}

var profileRu = strings.NewReplacer(
	`lang="uz"`, `lang="ru"`,
	`{{.P.Subject}} o'qituvchisi`, `Преподаватель: {{.P.Subject}}`,
	`{{.P.Years}} yillik tajriba`, `Стаж (лет): {{.P.Years}}`,
	"O'zim haqimda", "О себе",
	"TestAI'dagi natijalar", "Результаты в TestAI",
	"<span>o'quvchi</span>", "<span>учеников</span>",
	"<span>o'tkazilgan test</span>", "<span>проведено тестов</span>",
	"<span>topshirilgan ish</span>", "<span>сдано работ</span>",
	"<span>o'rtacha natija</span>", "<span>средний результат</span>",
	"Raqamlar TestAI tomonidan avtomatik hisoblanadi{{if .Since}}, {{.Since}}dan beri{{end}}. O'quvchilar ismi ko'rsatilmaydi.",
	"Цифры считает TestAI автоматически{{if .Since}}, с {{.Since}}{{end}}. Имена учеников не показываются.",
	"Darsga yozilish", "Запись на занятия",
	"Savollaringiz bo'lsa yoki darsga yozilmoqchi bo'lsangiz, Telegram orqali yozing.", "Есть вопросы или хотите записаться? Напишите в Telegram.",
	"Telegram'da yozish", "Написать в Telegram",
	"Testlar, reyting va ota-onaga hisobotlar — ", "Тесты, рейтинг и отчёты родителям — ",
	"O'qituvchimisiz?", "Вы преподаватель?",
	"Guruhingizni bepul ulang", "Подключите свою группу бесплатно",
	"Profil topilmadi", "Профиль не найден",
	"Havola noto'g'ri yoki o'qituvchi profilini yopgan.", "Ссылка неверная или преподаватель закрыл профиль.",
)
