package main

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
)

// ===================== Ikki til: o'zbekcha va ruscha =====================
//
// Koddagi matnlar o'zbekcha yoziladi. Ruscha kerak bo'lsa, matn chiqish joyida o'giriladi:
//   - API javobi: X-Lang: ru bilan kelgan so'rovga (writeJSON)
//   - Telegram xabari: qabul qiluvchi odam yoki guruhning tiliga qarab (TgClient.call, callJSON, sendFile)
// Lug'at i18n_ru.json: kalit — koddagi format qatori ("%d ta savol"), qiymat — ruscha ({0}, {0:bir|ikki|ko'p}).
// Ko'p qatorli xabar qatorma-qator o'giriladi. Foydalanuvchi yozgan matn (ism, nom) o'zgarmaydi.
// Yangi matn qo'shilganda TestI18nSources lug'atda yo'qlarini aytadi.

const (
	LangUz = "uz"
	LangRu = "ru"
)

//go:embed i18n_ru.json
var ruJSON []byte

type ruPattern struct {
	re   *regexp.Regexp
	ru   string
	size int // o'zgarmas harflar soni: aniqrog'i oldin tekshiriladi
}

var (
	ruExact    map[string]string
	ruSources  = map[string]bool{} // lug'atdagi format qatorlari (tekshiruv uchun)
	ruPatterns []ruPattern
	ruSlot     = regexp.MustCompile(`\{(\d+)(?::([^}|]*)\|([^}|]*)\|([^}|]*)|(\*))?\}`)
	goVerb     = regexp.MustCompile(`%%|%[-+0-9.]*[a-zA-Z]`)
)

func init() {
	src := map[string]string{}
	if err := json.Unmarshal(ruJSON, &src); err != nil {
		panic("i18n_ru.json: " + err.Error())
	}
	ruExact = map[string]string{}
	for k, v := range src {
		k, v = strings.TrimSpace(k), strings.TrimSpace(v)
		// Ko'p qatorli matn qatorma-qator ham topilsin
		if a, b := strings.Split(k, "\n"), strings.Split(v, "\n"); len(a) > 1 && len(a) == len(b) {
			for i := range a {
				addRu(strings.TrimSpace(a[i]), strings.TrimSpace(b[i]))
			}
		}
		addRu(k, v)
	}
	sort.Slice(ruPatterns, func(i, j int) bool {
		if ruPatterns[i].size != ruPatterns[j].size {
			return ruPatterns[i].size > ruPatterns[j].size
		}
		return ruPatterns[i].ru < ruPatterns[j].ru
	})
}

func addRu(k, v string) {
	if k != "" {
		ruSources[k] = true
		plain := strings.ReplaceAll(goVerb.ReplaceAllString(k, "%%"), "%%", "")
		if !strings.Contains(strings.ReplaceAll(k, "%%", ""), "%") {
			ruExact[strings.ReplaceAll(k, "%%", "%")] = v
			return
		}
		var b strings.Builder
		b.WriteString(`^`)
		at := 0
		for _, m := range goVerb.FindAllStringIndex(k, -1) {
			b.WriteString(regexp.QuoteMeta(k[at:m[0]]))
			switch verb := k[m[0]:m[1]]; {
			case verb == "%%":
				b.WriteString(`%`)
			case strings.HasSuffix(verb, "d"):
				b.WriteString(`(-?\d+)`)
			default:
				b.WriteString(`(.*?)`)
			}
			at = m[1]
		}
		b.WriteString(regexp.QuoteMeta(k[at:]) + `$`)
		ruPatterns = append(ruPatterns, ruPattern{regexp.MustCompile(b.String()), v, len(plain)})
	}
}

// ruPlural: 1 тест, 2 теста, 5 тестов
func ruPlural(n int, one, few, many string) string {
	if n < 0 {
		n = -n
	}
	a, b := n%100, n%10
	switch {
	case a > 10 && a < 20, b == 0, b > 4:
		return many
	case b == 1:
		return one
	}
	return few
}

// Matn ichida argument bo'lib keladigan sana, muddat va summalar
var (
	ruMonthOf  = [...]string{"", "января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"}
	ruMonthNom = [...]string{"", "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"}
	ruWords    = map[string]string{
		"bugun": "сегодня", "ertaga": "завтра",
		"yakshanba": "воскресенье", "dushanba": "понедельник", "seshanba": "вторник", "chorshanba": "среда",
		"payshanba": "четверг", "juma": "пятница", "shanba": "суббота",
		"Yakshanba": "Воскресенье", "Dushanba": "Понедельник", "Seshanba": "Вторник", "Chorshanba": "Среда",
		"Payshanba": "Четверг", "Juma": "Пятница", "Shanba": "Суббота",
		"savol": "вопросы", "karta": "карточки", "naqd": "наличные", "karta orqali": "картой",
	}
	ruSubjects = map[string]string{
		"Matematika": "Математика", "Ingliz tili": "Английский язык", "Fizika": "Физика", "Biologiya": "Биология",
		"Kimyo": "Химия", "Tarix": "История", "Boshqa": "Другое", "Ona tili": "Узбекский язык", "Geografiya": "География",
		"Informatika": "Информатика", "Ingliz tili va Matematika": "Английский язык и Математика", "Rus tili": "Русский язык",
	}
	// Mijoz qayerdan kelgani va dars bekor bo'lish sababi ham tayyor ro'yxatdan tanlanadi
	ruChoices = map[string]string{
		"Tanish orqali": "По знакомству", "Ko'chadan": "С улицы", "Boshqa": "Другое",
	}
	uzSubjects = flip(ruSubjects)
	uzChoices  = flip(ruChoices)

	reWeekday = regexp.MustCompile(`\((yakshanba|dushanba|seshanba|chorshanba|payshanba|juma|shanba)\)`)
	reDays    = regexp.MustCompile(`^(Du|Se|Cho|Pa|Ju|Sha|Ya)((, | )(Du|Se|Cho|Pa|Ju|Sha|Ya))*\b`)
	reDay     = regexp.MustCompile(`\b(Du|Se|Cho|Pa|Ju|Sha|Ya)\b`)
	ruDays    = map[string]string{"Du": "Пн", "Se": "Вт", "Cho": "Ср", "Pa": "Чт", "Ju": "Пт", "Sha": "Сб", "Ya": "Вс"}
	reSpan    = regexp.MustCompile(`^(\d+) (soat|daqiqa|kun)$`)
	rePages   = regexp.MustCompile(`^(\d+)(?:–(\d+))?-bet(?:lar)?$`)
	reSum     = regexp.MustCompile(`^([\d   ]+) so'm$`)
	reDM      = regexp.MustCompile(`(\d+)-(yanvar|fevral|mart|aprel|may|iyun|iyul|avgust|sentabr|oktabr|noyabr|dekabr)\b`)
	reMonth   = regexp.MustCompile(`\b(Yanvar|Fevral|Mart|Aprel|May|Iyun|Iyul|Avgust|Sentabr|Oktabr|Noyabr|Dekabr) (\d{4})\b`)
)

func flip(m map[string]string) map[string]string {
	out := make(map[string]string, len(m))
	for k, v := range m {
		out[v] = k
	}
	return out
}

func uzMonthNo(name string) int {
	for i, m := range uzMonths {
		if i > 0 && strings.EqualFold(m, name) {
			return i
		}
	}
	return 0
}

// ruArg: argument sana, muddat yoki summa bo'lsa — ruscha ko'rinishi, aks holda o'zi (ism, nom)
func ruArg(s string) string {
	if v, ok := ruWords[s]; ok {
		return v
	}
	if m := reSpan.FindStringSubmatch(s); m != nil {
		n, _ := strconv.Atoi(m[1])
		switch m[2] {
		case "soat":
			return m[1] + " " + ruPlural(n, "час", "часа", "часов")
		case "kun":
			return m[1] + " " + ruPlural(n, "день", "дня", "дней")
		}
		return m[1] + " мин"
	}
	if m := rePages.FindStringSubmatch(s); m != nil {
		if m[2] != "" {
			return "стр. " + m[1] + "–" + m[2]
		}
		return "стр. " + m[1]
	}
	if m := reSum.FindStringSubmatch(s); m != nil {
		return m[1] + " сум"
	}
	return ruDates(s)
}

func ruDates(s string) string {
	s = reWeekday.ReplaceAllStringFunc(s, func(x string) string { return "(" + ruWords[strings.Trim(x, "()")] + ")" })
	s = reDM.ReplaceAllStringFunc(s, func(x string) string {
		m := reDM.FindStringSubmatch(x)
		return m[1] + " " + ruMonthOf[uzMonthNo(m[2])]
	})
	s = reMonth.ReplaceAllStringFunc(s, func(x string) string {
		m := reMonth.FindStringSubmatch(x)
		return ruMonthNom[uzMonthNo(m[1])] + " " + m[2]
	})
	if d := reDays.FindString(s); d != "" && (len(s) == len(d) || strings.HasPrefix(s[len(d):], " ")) {
		s = reDay.ReplaceAllStringFunc(d, func(x string) string { return ruDays[x] }) + s[len(d):]
	}
	return s
}

// ruLine bitta qator. ok=false — lug'atda yo'q
func ruLine(s string) (string, bool) {
	core := strings.TrimSpace(s)
	if core == "" {
		return s, true
	}
	i := strings.Index(s, core)
	lead, trail := s[:i], s[i+len(core):]
	if v, ok := ruExact[core]; ok {
		return lead + v + trail, true
	}
	for _, p := range ruPatterns {
		m := p.re.FindStringSubmatch(core)
		if m == nil {
			continue
		}
		v := ruSlot.ReplaceAllStringFunc(p.ru, func(x string) string {
			q := ruSlot.FindStringSubmatch(x)
			n, _ := strconv.Atoi(q[1])
			if n+1 >= len(m) {
				return ""
			}
			arg := m[n+1]
			switch {
			case q[5] == "*": // fan nomi
				if v, ok := ruSubjects[arg]; ok {
					return v
				}
				return arg
			case strings.Contains(x, ":"):
				k, _ := strconv.Atoi(strings.ReplaceAll(arg, " ", ""))
				return ruPlural(k, q[2], q[3], q[4])
			}
			if v, ok := ruLine(arg); ok && arg != "" && v != arg && nestedOK(arg) {
				return v
			}
			return ruArg(arg)
		})
		return lead + v + trail, true
	}
	if v := ruArg(core); v != core {
		return lead + v + trail, true
	}
	// Bo'laklardan yig'ilgan qator: "A · B"
	if parts := strings.Split(core, " · "); len(parts) > 1 {
		hit := false
		for i, p := range parts {
			if v, ok := ruLine(p); ok {
				parts[i], hit = v, true
			}
		}
		return lead + strings.Join(parts, " · ") + trail, hit
	}
	return s, false
}

// nestedOK: argument ichidagi tayyor jumla (masalan "durang 🤝"), odam yozgan nom emas
func nestedOK(s string) bool {
	_, isSubject := ruSubjects[s]
	return !isSubject && strings.ContainsAny(s, " ") && strings.ToLower(s[:1]) == s[:1]
}

// trRu ko'p qatorli matnni ruschaga o'giradi; lug'atda yo'q qatorlar o'zgarmaydi
func trRu(s string) string {
	if s == "" {
		return s
	}
	if v, ok := ruExact[s]; ok {
		return v
	}
	lines := strings.Split(s, "\n")
	for i, l := range lines {
		v, ok := ruLine(l)
		if !ok && trTrace != nil {
			trTrace("matn", l)
		}
		lines[i] = v
	}
	return strings.Join(lines, "\n")
}

// trTrace: testda lug'atda topilmagan qatorlarni yig'ish uchun
var trTrace func(kind, line string)

// ===================== Til tanlovi =====================

// LangBook: Telegram chat ID -> til. Odam (musbat) — ilovada tanlagani yoki Telegram tili; guruh — sozlamasi.
// Alohida qulf: xabar navbatidan, store.mu ushlanmagan yoki ushlangan holatda ham o'qiladi.
type LangBook struct {
	mu sync.RWMutex
	m  map[int64]string
}

func (b *LangBook) Get(chat int64) string {
	b.mu.RLock()
	defer b.mu.RUnlock()
	return b.m[chat]
}

// Set: o'zgargan bo'lsa true
func (b *LangBook) Set(chat int64, lang string) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.m == nil {
		b.m = map[int64]string{}
	}
	if b.m[chat] == lang {
		return false
	}
	b.m[chat] = lang
	return true
}

func cleanLang(s string) string {
	switch {
	case strings.HasPrefix(strings.ToLower(s), "ru"):
		return LangRu
	case strings.HasPrefix(strings.ToLower(s), "uz"):
		return LangUz
	}
	return ""
}

// rememberLang: odam ilovada ishlatayotgan til bot xabarlari uchun ham saqlanadi
func (s *Server) rememberLang(tgID int64, lang string) {
	if tgID <= 0 || lang == "" || s.store.langs.Get(tgID) == lang {
		return
	}
	s.setLang(tgID, lang)
}

func (s *Server) setLang(chat int64, lang string) {
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	s.store.setLangLocked(chat, lang)
}

func (st *Store) setLangLocked(chat int64, lang string) {
	if !st.langs.Set(chat, lang) {
		return
	}
	id := strconv.FormatInt(chat, 10)
	st.Data.Langs[id] = &ChatLang{Lang: lang}
	st.touch("lang", id)
}

// ChatLang: odam yoki guruh tili
type ChatLang struct {
	Lang string `json:"lang"`
}

// ===================== API javoblari =====================

type langWriter struct {
	http.ResponseWriter
}

func (w *langWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }
func (w *langWriter) Flush() {
	if f, ok := w.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

// langMiddleware: X-Lang: ru — javobdagi server matnlari ruscha, so'rovdagi ruscha fan nomlari o'zbekcha qilinadi
func langMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Lang") != LangRu {
			next.ServeHTTP(w, r)
			return
		}
		if r.Body != nil && strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
			if raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 32<<20)); err == nil {
				r.Body = io.NopCloser(bytes.NewReader(uzRequest(raw)))
			}
		}
		next.ServeHTTP(&langWriter{w}, r)
	})
}

func decodeAny(raw []byte) (any, bool) {
	d := json.NewDecoder(bytes.NewReader(raw))
	d.UseNumber()
	var v any
	return v, d.Decode(&v) == nil
}

func uzSubject(s string) string {
	if t, ok := uzSubjects[s]; ok {
		return t
	}
	return s
}

// uzRequest: tanlovlar (fan, manba) bazada doim o'zbekcha saqlanadi
func uzRequest(raw []byte) []byte {
	if !bytes.Contains(raw, []byte(`"subject`)) && !bytes.Contains(raw, []byte(`"source"`)) {
		return raw
	}
	v, ok := decodeAny(raw)
	if !ok {
		return raw
	}
	var walk func(v any, key string) any
	walk = func(v any, key string) any {
		switch x := v.(type) {
		case map[string]any:
			for k, c := range x {
				if key == "subjects" {
					x[k] = walk(c, key)
				} else {
					x[k] = walk(c, k)
				}
			}
		case []any:
			for i, c := range x {
				x[i] = walk(c, key)
			}
		case string:
			switch key {
			case "subject", "subjects":
				return uzSubject(x)
			case "source":
				if t, ok := uzChoices[x]; ok {
					return t
				}
			}
		}
		return v
	}
	out, err := json.Marshal(walk(v, ""))
	if err != nil {
		return raw
	}
	return out
}

// ruKeys: javobdagi doim server yozadigan matnlar
var ruKeys = map[string]bool{"error": true, "why": true, "levelTitle": true, "newBadges": true, "features": true,
	"regionName": true, "range": true, "cats": true, "methods": true, "categories": true}

// ruShapes: name, title, desc, text ko'pincha odam yozgan matn. Server ro'yxatlari (nishon, tarif, viloyat, fan,
// katalog) yonidagi kalitlardan taniladi, faqat o'shalarda o'giriladi.
var ruShapes = []struct {
	has  []string
	text []string
}{
	{[]string{"tier", "category", "goal"}, []string{"title", "desc"}},             // nishon (gamify.go)
	{[]string{"key", "icon", "have", "need"}, []string{"title", "text"}},          // kurs nishoni (course_hub.go)
	{[]string{"format", "title", "minutes", "sections"}, []string{"title"}},       // imtihon shabloni (exam_templates.go)
	{[]string{"title", "skill"}, []string{"title"}},                               // imtihon bo'limi
	{[]string{"student", "missed", "reason"}, []string{"reason"}},                 // xavf ostidagi o'quvchi (center_admin.go)
	{[]string{"features"}, []string{"name"}},                                      // tarif (billing.go)
	{[]string{"code", "name"}, []string{"name"}},                                  // viloyat, ochiq mashq fani
	{[]string{"category", "subject", "desc"}, []string{"title", "desc", "level"}}, // tayyor testlar (catalog.go)
	{[]string{"id", "name", "reason"}, []string{"reason"}},                        // e'tibor kerak (center.go)
}

func ruResponse(data any) any {
	raw, err := json.Marshal(data)
	if err != nil {
		return data
	}
	v, ok := decodeAny(raw)
	if !ok {
		return data
	}
	return ruWalk(v, "")
}

func ruWalk(v any, key string) any {
	switch x := v.(type) {
	case map[string]any:
		for _, sh := range ruShapes {
			ok := true
			for _, k := range sh.has {
				if _, in := x[k]; !in {
					ok = false
				}
			}
			if !ok {
				continue
			}
			for _, k := range sh.text {
				if s, is := x[k].(string); is {
					if t, isSubject := ruSubjects[s]; isSubject {
						x[k] = t
					} else {
						x[k] = trRu(s)
					}
				}
			}
		}
		for k, c := range x {
			switch {
			case key == "cats" || key == "methods" || key == "subjects":
				x[k] = ruWalk(c, key)
			case key == "categories" && k == "title":
				x[k] = ruWalk(c, "cats")
			default:
				x[k] = ruWalk(c, k)
			}
		}
	case []any:
		for i, c := range x {
			x[i] = ruWalk(c, key)
		}
	case string:
		if trTrace != nil {
			if _, ok := ruLine(x); ok && x != "" {
				trTrace("kalit "+key, x)
			} else if key == "error" {
				trTrace("xato", x)
			}
		}
		switch {
		case key == "subject" || key == "subjects":
			if t, ok := ruSubjects[x]; ok {
				return t
			}
		case key == "source":
			if t, ok := ruChoices[x]; ok {
				return t
			}
		case ruKeys[key]:
			return trRu(x)
		}
	}
	return v
}

// ===================== Telegram xabarlari =====================

var trKeys = []string{"text", "caption", "question", "description"}

// ru: shu chatga ruscha yozilsinmi
func (c *TgClient) ru(chat int64) bool {
	return c.langOf != nil && c.langOf(chat) == LangRu
}

// tr: matn chat tilida
func (c *TgClient) tr(chat int64, s string) string {
	if c == nil || !c.ru(chat) {
		if trTrace != nil {
			trRu(s)
		}
		return s
	}
	return trRu(s)
}

// ruPayload: chat_id dagi odam yoki guruh ruscha tanlagan bo'lsa — matn, tugma va so'rovnoma ruscha
func (c *TgClient) ruPayload(body []byte) []byte {
	v, ok := decodeAny(body)
	m, isMap := v.(map[string]any)
	if !ok || !isMap {
		return body
	}
	n, _ := m["chat_id"].(json.Number)
	chat, _ := n.Int64()
	if chat == 0 || !c.ru(chat) && trTrace == nil {
		return body
	}
	var walk func(v any)
	walk = func(v any) {
		switch x := v.(type) {
		case map[string]any:
			for k, c := range x {
				if s, ok := c.(string); ok {
					for _, t := range trKeys {
						if k == t {
							x[k] = trRu(s)
						}
					}
				} else {
					walk(c)
				}
			}
		case []any:
			for _, c := range x {
				walk(c)
			}
		}
	}
	walk(m)
	if !c.ru(chat) {
		return body
	}
	out, err := json.Marshal(m)
	if err != nil {
		return body
	}
	return out
}

// adoptGroupLang: yangi guruh uni qo'shgan o'qituvchi tilida boshlanadi (keyin guruh sozlamasida almashtiriladi)
func (s *Server) adoptGroupLang(chat, by int64) {
	if s.store.langs.Get(by) != LangRu {
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	for i := range s.store.Data.Groups {
		if g := &s.store.Data.Groups[i]; g.TgChatID == chat && g.Lang == "" {
			g.Lang = LangRu
			s.store.langs.Set(chat, LangRu)
			_ = s.store.save()
		}
	}
}

// ruCopy: ma'lumotning ruscha nusxasi (namunaviy kurs va uning testlari ruscha o'qituvchiga ruscha yaratiladi)
func ruCopy[T any](v T) T {
	raw, err := json.Marshal(v)
	if err != nil {
		return v
	}
	x, ok := decodeAny(raw)
	if !ok {
		return v
	}
	var walk func(v any, key string) any
	walk = func(v any, key string) any {
		switch x := v.(type) {
		case map[string]any:
			for k, c := range x {
				x[k] = walk(c, k)
			}
		case []any:
			for i, c := range x {
				x[i] = walk(c, key)
			}
		case string:
			if key != "id" && key != "subject" {
				return trRu(x)
			}
		}
		return v
	}
	out, err := json.Marshal(walk(x, ""))
	if err != nil {
		return v
	}
	var res T
	if json.Unmarshal(out, &res) != nil {
		return v
	}
	return res
}
