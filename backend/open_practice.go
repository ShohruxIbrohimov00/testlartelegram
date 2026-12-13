package main

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
)

// Ochiq mashq: guruhi yo'q odam ham (reklama yoki do'st taklifi bilan kelgan) fan tanlab 10 ta savol ishlaydi.
// Savollar tayyor testlar katalogidan (maktab, DTM, Milliy sertifikat) fan bo'yicha aralash olinadi.
//
// Katalog testini o'qituvchi rasmiy o'tkazayotgan bo'lsa (faol yoki rejada), uning savollari mashqda chiqmaydi:
// javoblar oldindan tarqalmasin (practiceOpen qoidasi bilan bir xil).

const (
	openRound  = 10
	openRecent = 60 // oxirgi ko'rilgan shuncha savol navbatdagi safarlarda takrorlanmaydi
	openPrefix = "open|"
)

type openSubject struct {
	Code string `json:"code"`
	Name string `json:"name"`
}

var openSubjects = []openSubject{
	{"matematika", "Matematika"}, {"onatili", "Ona tili"}, {"tarix", "Tarix"}, {"ingliztili", "Ingliz tili"},
	{"biologiya", "Biologiya"}, {"kimyo", "Kimyo"}, {"fizika", "Fizika"}, {"geografiya", "Geografiya"},
}

type openItem struct {
	Key  string // open|katalog/savol — xatolar daftaridagi kalit ham shu
	Text string
	Q    Question
	Sub  *Test // faqat fan nomi uchun
	Code string
}

var (
	openOnce  sync.Once
	openPools map[string][]openItem
	openByKey map[string]openItem
)

func openText(s string) string { return strings.ToLower(strings.Join(strings.Fields(s), " ")) }

// openSubjectOf: DTM bo'limi sarlavhasidan fan ("Matematika (majburiy)", "O'zbekiston tarixi (majburiy)")
func openSubjectOf(title string) string {
	t := strings.ToLower(title)
	if strings.Contains(t, "tarix") {
		return "tarix"
	}
	for _, s := range openSubjects {
		if strings.HasPrefix(t, strings.ToLower(s.Name)) {
			return s.Code
		}
	}
	return ""
}

func loadOpen() {
	openOnce.Do(func() {
		openPools, openByKey = map[string][]openItem{}, map[string]openItem{}
		items, err := loadCatalog()
		if err != nil {
			return
		}
		subs := map[string]*Test{}
		for _, s := range openSubjects {
			subs[s.Code] = &Test{Subject: s.Name}
		}
		seen := map[string]bool{}
		for i := range items {
			it := &items[i]
			if it.Category != "school" && it.Category != "dtm" && it.Category != "cert" {
				continue // IELTS, CEFR, SAT — matn va modullari bilan butun imtihon
			}
			alone := standalone(&Test{Sections: it.Sections}, len(it.Questions))
			codes := make([]string, len(it.Questions))
			k := 0
			for _, sec := range it.Sections {
				for j := 0; j < sec.Count && k < len(codes); j, k = j+1, k+1 {
					if it.Category == "dtm" {
						codes[k] = openSubjectOf(sec.Title)
					}
				}
			}
			for k, q := range it.Questions {
				code, text := codes[k], openText(q.Text)
				if code == "" && it.Category != "dtm" {
					code = openSubjectOf(it.Subject)
				}
				if code == "" || !alone[k] || q.Points() == 0 || seen[code+text+strings.Join(q.Options, "|")] {
					continue
				}
				seen[code+text+strings.Join(q.Options, "|")] = true
				x := openItem{Key: openPrefix + it.ID + "/" + q.ID, Text: text, Q: q, Sub: subs[code], Code: code}
				openPools[code] = append(openPools[code], x)
				openByKey[x.Key] = x
			}
		}
	})
}

// openBusyLocked: hozir rasmiy o'tkazilayotgan (faol yoki rejadagi) testlar savollari matni
func (st *Store) openBusyLocked() map[string]bool {
	busy := map[string]bool{}
	for i := range st.Data.Tests {
		t := &st.Data.Tests[i]
		if t.Mode != ModeQuestions || (t.Status != StatusActive && t.Status != StatusScheduled) {
			continue
		}
		for _, q := range st.GetBank(t.ID, t.Questions) {
			busy[openText(q.Text)] = true
		}
	}
	return busy
}

// openSeen: kim qaysi savollarni yaqinda ko'rgan (faqat xotirada: qayta ishga tushsa, savol takrorlanishi mumkin xolos)
var openSeen = struct {
	sync.Mutex
	by map[string][]string
}{by: map[string][]string{}}

func openRemember(sid string, keys []string) {
	openSeen.Lock()
	defer openSeen.Unlock()
	if len(openSeen.by) > 20000 {
		openSeen.by = map[string][]string{}
	}
	all := append(openSeen.by[sid], keys...)
	if len(all) > openRecent {
		all = append([]string(nil), all[len(all)-openRecent:]...)
	}
	openSeen.by[sid] = all
}

func openStatID(code string) string { return "open-" + code }

// GET /api/open — fanlar va o'zining natijalari
func (s *Server) handleOpenSubjects(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	loadOpen()
	type row struct {
		openSubject
		Count    int `json:"count"`
		Best     int `json:"best"`
		Attempts int `json:"attempts"`
	}
	out := []row{}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	for _, x := range openSubjects {
		v := row{openSubject: x, Count: len(openPools[x.Code])}
		if v.Count < openRound {
			continue
		}
		if p := s.store.Data.Practice[openStatID(x.Code)+":"+me.StudentID]; p != nil {
			v.Best, v.Attempts = p.Best, p.Attempts
		}
		out = append(out, v)
	}
	writeJSON(w, http.StatusOK, map[string]any{"subjects": out, "round": openRound})
}

// GET /api/open/{code} — navbatdagi 10 ta savol (javoblarsiz)
func (s *Server) handleOpenNext(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	loadOpen()
	pool := openPools[r.PathValue("code")]
	if len(pool) == 0 {
		writeErr(w, http.StatusNotFound, "Bunday fan topilmadi")
		return
	}
	s.store.mu.RLock()
	busy := s.store.openBusyLocked()
	s.store.mu.RUnlock()
	openSeen.Lock()
	order := map[string]int{}
	for i, k := range openSeen.by[me.StudentID] {
		order[k] = i + 1
	}
	openSeen.Unlock()
	list := make([]openItem, 0, len(pool))
	for _, x := range pool {
		if !busy[x.Text] {
			list = append(list, x)
		}
	}
	rand.Shuffle(len(list), func(i, j int) { list[i], list[j] = list[j], list[i] })
	// Ko'rilmaganlar oldin, keyin eng avval ko'rilganlari
	sort.SliceStable(list, func(i, j int) bool { return order[list[i].Key] < order[list[j].Key] })
	if len(list) > openRound {
		list = list[:openRound]
	}
	out := make([]SafeQuestion, len(list))
	keys := make([]string, len(list))
	for i, x := range list {
		out[i] = x.Q.Safe()
		out[i].ID, keys[i] = x.Key, x.Key
	}
	openRemember(me.StudentID, keys)
	writeJSON(w, http.StatusOK, map[string]any{"subject": pool[0].Sub.Subject, "questions": out})
}

// POST /api/open/{code} {keys, answers, seconds} — tekshirish: to'g'ri javoblar, XP va xatolar daftari
func (s *Server) handleOpenCheck(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	loadOpen()
	code := r.PathValue("code")
	var req struct {
		Keys    []string          `json:"keys"`
		Answers map[string]Answer `json:"answers"`
		Seconds int               `json:"seconds"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&req); err != nil || len(req.Keys) == 0 || len(req.Keys) > openRound {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri so'rov")
		return
	}
	st := s.store
	st.mu.Lock()
	defer st.mu.Unlock()
	busy := st.openBusyLocked()
	now := time.Now()
	bank, answers, done := []Question{}, map[string]Answer{}, map[string]bool{}
	correct, total, right := 0, 0, 0
	subject := ""
	for _, key := range req.Keys {
		x, ok := openByKey[key]
		if !ok || x.Code != code || done[key] || busy[x.Text] {
			continue
		}
		done[key] = true
		a, has := req.Answers[key]
		if has {
			a, has = SanitizeAnswer(x.Q, a)
		}
		got, max := Grade(x.Q, a, has), x.Q.Points()
		correct, total = correct+got, total+max
		full := got == max
		if full {
			right++
		}
		// To'g'ri yechilgan savol daftarda bo'lsagina belgilanadi, xato — doim yoziladi
		book := st.Data.Mistakes[me.StudentID]
		if !full || (book != nil && book.Q[key] != nil) {
			st.markMistakeLocked(me.StudentID, key, full, now.UnixMilli())
			st.touch("mistake", me.StudentID)
		}
		subject = x.Sub.Subject
		q := x.Q
		q.ID = key
		bank = append(bank, q)
		if has {
			answers[key] = a
		}
	}
	if len(bank) == 0 {
		writeErr(w, http.StatusConflict, "Bu savollar hozir yopiq, boshqa savollarni oling")
		return
	}
	pct := pctOf(correct, total)
	resp := map[string]any{"correct": correct, "total": total, "pct": pct, "seconds": min(max(req.Seconds, 0), 24*3600), "answers": answers, "bank": bank}
	if len(bank) >= 5 {
		id := openStatID(code)
		key := id + ":" + me.StudentID
		p := st.Data.Practice[key]
		if p == nil {
			p = &PracticeStat{TestID: id, StudentID: me.StudentID}
			st.Data.Practice[key] = p
		}
		p.Attempts++
		p.Last, p.LastAt = pct, now.UnixMilli()
		p.Best = max(p.Best, pct)
		st.touch("practice", key)
		resp["stat"] = *p
		resp["game"] = st.awardLocked(me.StudentID, GameEvent{Kind: "practice", Subject: subject, Pct: pct, Groups: st.memberGroupsLocked(me.StudentID)})
		if right*2 >= len(bank) { // taxminan bosib chiqqan hisobga o'tmaydi
			st.openFriendLocked(me.StudentID, now.UnixMilli())
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

// openFriendLocked: botga taklif bilan kelgan do'st hali guruhsiz bo'lsa, birinchi yaxshi mashqi "birinchi test" o'rniga o'tadi
func (st *Store) openFriendLocked(sid string, now int64) {
	r := st.Data.Refs[sid]
	if r == nil || r.JoinedBy == "" || r.JoinedGroup != "" || r.JoinRewarded {
		return
	}
	if inv := st.Data.Refs[r.JoinedBy]; inv != nil && inv.Friends >= friendStartMax {
		return
	}
	st.rewardFriendLocked(r, sid, now)
}

// openLink: Mini App ochiq mashq sahifasi bilan (startapp=open). Reklama havolasi ham shu; fan uchun — open_matematika
func (s *Server) openLink() string {
	if s.auth.MiniAppLink == "" {
		return ""
	}
	return s.auth.MiniAppLink + "?startapp=open"
}

// welcomeButtons: guruhsiz /start — o'quvchiga mashq, o'qituvchiga guruh ulash
func (s *Server) welcomeButtons() [][]map[string]string {
	rows := [][]map[string]string{}
	if s.auth.MiniAppLink != "" { // landing: kurs, test va vazifalar bosqichma-bosqich
		rows = append(rows, []map[string]string{{"text": "👀 O'qituvchiman: qanday ishlaydi?", "url": s.auth.MiniAppLink + "?startapp=welcome"}})
	}
	if u := s.addToGroupLink(""); u != "" {
		rows = append(rows, []map[string]string{{"text": "➕ Botni guruhimga qo'shish", "url": u}})
	}
	if u := s.openLink(); u != "" {
		rows = append(rows, []map[string]string{{"text": "✍️ O'quvchiman: mashqni boshlash", "url": u}})
	}
	return rows
}

// welcomeText: botning birinchi xabari (ruschasi i18n_ru.json da, qatorma-qator)
const welcomeText = "Assalomu alaykum! 👋 Bu TestAI.\n" +
	"Telegram guruh va kanalingizda onlayn kurs va imtihonga tayyorlovni samarali tashkil qiling: darslar, sinov imtihonlari, to'lovlar va nazorat bitta botda.\n\n" +
	"🎯 Qaysi imtihonlarga tayyorlash mumkin:\n" +
	"• Milliy sertifikat — ball Rasch modeli bilan hisoblanadi: 0–75 ball, A+ dan C gacha daraja\n" +
	"• SAT — 2-modul o'quvchi natijasiga qarab oson yoki qiyin chiqadi, 400–1600 ball\n" +
	"• IELTS — 4 ta bo'lim, band 0–9. Writing va Speaking'ni o'zingiz baholaysiz\n" +
	"• CEFR Multilevel — 0–75 ball, B1, B2, C1 daraja\n" +
	"• DTM — majburiy va mutaxassislik fanlari, 189 ball\n\n" +
	"Nega samarali: tayyor sinov variantlari bor, imtihon haqiqiysidek vaqt bilan o'tadi, test ballari o'zi hisoblanadi. Rasch modeli savol qiyinligini ham hisobga oladi, shuning uchun o'quvchining haqiqiy darajasi ko'rinadi. Qaysi savolda ko'p xato qilingani ham chiqadi, darsda shuni takrorlaysiz.\n\n" +
	"👨‍🏫 O'qituvchi uchun:\n" +
	"📚 Kurs — darslar tartib bilan ochiladi: o'quvchi testdan o'tmasa, keyingi dars yopiq turadi.\n" +
	"📝 Testlar — savollarni rasm yoki PDF'dan AI o'zi ajratadi. Maktab fanlaridan tayyor testlar ham bor.\n" +
	"💳 To'lovlar — pul o'z kartangizga tushadi. O'quvchi chekni yuklaydi, siz botda bitta tugma bilan tasdiqlaysiz.\n" +
	"📊 Nazorat — kim darsga tayyor, kim orqada qolgan, kim to'lamagan: hammasi ko'rinib turadi.\n" +
	"👨‍👩‍👧 Ota-onalar — farzandining natijasi va haftalik hisobotini botdan oladi.\n" +
	"🏆 Qiziqish — reyting, nishonlar va guruhda jonli musobaqalar.\n\n" +
	"Boshlash oson: botni guruhingizga admin qilib qo'shing. %d kun bepul, karta so'ralmaydi.\n\n" +
	"✍️ O'quvchi uchun: fan tanlang va hoziroq mashq qiling, to'g'ri javoblar darrov chiqadi."

func (s *Server) sendWelcome(chatID int64) {
	payload := map[string]any{"chat_id": chatID, "text": fmt.Sprintf(welcomeText, trialDays)}
	if rows := s.welcomeButtons(); len(rows) > 0 {
		payload["reply_markup"] = map[string]any{"inline_keyboard": rows}
	}
	s.tg.Queue(chatID, PrioHigh, "welcome", func() error { return s.tg.callJSON("sendMessage", payload, nil) })
}
