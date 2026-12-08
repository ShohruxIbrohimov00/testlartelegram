package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"
)

// ===================== Savol turlari =====================
//
// Ball:
//   single, multi, text — 1 ball (multi faqat to'liq to'g'ri bo'lsa)
//   cloze  — har bo'sh joy 1 ball
//   passage — har ichki savol 1 ball
//   match  — har juft 1 ball
//   card   — baholanmaydi (flesh-kartalar, faqat brauzerda)

type QType string

const (
	QSingle  QType = "single"
	QMulti   QType = "multi"
	QText    QType = "text"
	QCloze   QType = "cloze"
	QPassage QType = "passage"
	QMatch   QType = "match"
	QCard    QType = "card"
	// QEssay — insho (IELTS/CEFR Writing): avtomatik baholanmaydi, o'qituvchi baholaydi
	QEssay QType = "essay"
)

const maxEssayRunes = 12000

const (
	maxTextRunes    = 5000
	maxPassageRunes = 20000
	maxOptionRunes  = 1000
	maxAnswerRunes  = 300
)

// Gap — cloze savolidagi bo'sh joy. Options bo'lsa — tanlanadi, bo'lmasa — yoziladi (Accept).
type Gap struct {
	Options []string `json:"options,omitempty"`
	Correct int      `json:"correct"`
	Accept  []string `json:"accept,omitempty"`
}

type Pair struct {
	Left  string `json:"left"`
	Right string `json:"right"`
}

// SubQuestion — passage ichidagi bitta javobli savol
type SubQuestion struct {
	Text    string   `json:"text"`
	Options []string `json:"options"`
	Correct int      `json:"correct"`
}

type Question struct {
	ID   string `json:"id"`
	Type QType  `json:"type,omitempty"` // bo'sh = single (eski ma'lumotlar)
	// Savol matni. cloze: bo'sh joylar "...." bilan; passage: topshiriq sarlavhasi; card: old tomoni
	Text     string        `json:"text"`
	Options  []string      `json:"options,omitempty"`
	Correct  int           `json:"correct"`            // single
	Corrects []int         `json:"corrects,omitempty"` // multi
	Accept   []string      `json:"accept,omitempty"`   // text: qabul qilinadigan javoblar
	Hint     string        `json:"hint,omitempty"`     // text/cloze: javob formati izohi
	Gaps     []Gap         `json:"gaps,omitempty"`
	Passage  string        `json:"passage,omitempty"`
	Items    []SubQuestion `json:"items,omitempty"`
	Pairs    []Pair        `json:"pairs,omitempty"`
	// Perm: o'quvchiga ko'rsatiladigan o'ng ustun tartibi (match). Serverda yaratiladi, o'quvchiga berilmaydi.
	Perm    []int  `json:"perm,omitempty"`
	Back    string `json:"back,omitempty"`    // card: orqa tomoni
	Explain string `json:"explain,omitempty"` // test yopilgandan keyin ko'rsatiladigan izoh
	Words   int    `json:"words,omitempty"`   // essay: kamida so'z soni
}

func (q Question) Kind() QType {
	if q.Type == "" {
		return QSingle
	}
	return q.Type
}

// Points — savolning maksimal bali
func (q Question) Points() int {
	switch q.Kind() {
	case QCloze:
		return len(q.Gaps)
	case QPassage:
		return len(q.Items)
	case QMatch:
		return len(q.Pairs)
	case QCard, QEssay:
		return 0
	}
	return 1
}

type SafeGap struct {
	Options []string `json:"options,omitempty"`
}

type SafeSubQuestion struct {
	Text    string   `json:"text"`
	Options []string `json:"options"`
}

// SafeQuestion — o'quvchiga test davomida beriladi: to'g'ri javoblar yo'q
type SafeQuestion struct {
	ID      string            `json:"id"`
	Type    QType             `json:"type"`
	Text    string            `json:"text"`
	Options []string          `json:"options,omitempty"`
	Hint    string            `json:"hint,omitempty"`
	Gaps    []SafeGap         `json:"gaps,omitempty"`
	Passage string            `json:"passage,omitempty"`
	Items   []SafeSubQuestion `json:"items,omitempty"`
	Lefts   []string          `json:"lefts,omitempty"`
	Rights  []string          `json:"rights,omitempty"` // Perm tartibida
	Points  int               `json:"points"`
	Words   int               `json:"words,omitempty"`
}

func (q Question) Safe() SafeQuestion {
	sq := SafeQuestion{ID: q.ID, Type: q.Kind(), Text: q.Text, Hint: q.Hint, Points: q.Points(), Words: q.Words}
	switch q.Kind() {
	case QSingle, QMulti:
		sq.Options = q.Options
	case QCloze:
		sq.Gaps = make([]SafeGap, len(q.Gaps))
		for i, g := range q.Gaps {
			sq.Gaps[i] = SafeGap{Options: g.Options}
		}
	case QPassage:
		sq.Passage = q.Passage
		sq.Items = make([]SafeSubQuestion, len(q.Items))
		for i, it := range q.Items {
			sq.Items[i] = SafeSubQuestion{Text: it.Text, Options: it.Options}
		}
	case QMatch:
		perm := q.matchPerm()
		sq.Lefts = make([]string, len(q.Pairs))
		sq.Rights = make([]string, len(q.Pairs))
		for i, p := range q.Pairs {
			sq.Lefts[i] = p.Left
		}
		for k, orig := range perm {
			sq.Rights[k] = q.Pairs[orig].Right
		}
	}
	return sq
}

// matchPerm: Perm buzilgan bo'lsa ham xavfsiz tartib qaytaradi
func (q Question) matchPerm() []int {
	n := len(q.Pairs)
	if validPerm(q.Perm, n) {
		return q.Perm
	}
	p := make([]int, n)
	for i := range p {
		p[i] = (i + 1) % n // aralash, lekin deterministik
	}
	return p
}

func validPerm(p []int, n int) bool {
	if len(p) != n {
		return false
	}
	seen := make([]bool, n)
	for _, v := range p {
		if v < 0 || v >= n || seen[v] {
			return false
		}
		seen[v] = true
	}
	return true
}

func newPerm(n int) []int {
	p := rand.Perm(n)
	if n > 1 {
		for tries := 0; tries < 8 && isIdentity(p); tries++ {
			p = rand.Perm(n)
		}
		if isIdentity(p) {
			p[0], p[1] = p[1], p[0]
		}
	}
	return p
}

func isIdentity(p []int) bool {
	for i, v := range p {
		if i != v {
			return false
		}
	}
	return true
}

// GapRe — cloze matnidagi bo'sh joy: 4+ nuqta, "…." yoki 3+ pastki chiziq
var GapRe = regexp.MustCompile(`\.{4,}|…\.+|\.+…|_{3,}`)

func CountGaps(text string) int { return len(GapRe.FindAllStringIndex(text, -1)) }

// ===================== Tekshirish (o'qituvchi yaratganda) =====================

func runes(s string) int { return utf8.RuneCountInString(s) }

func cleanList(xs []string) []string {
	out := make([]string, 0, len(xs))
	for _, x := range xs {
		out = append(out, strings.TrimSpace(x))
	}
	return out
}

func nonEmptyList(xs []string) []string {
	out := []string{}
	for _, x := range xs {
		if x = strings.TrimSpace(x); x != "" {
			out = append(out, x)
		}
	}
	return out
}

func checkOptions(opts []string, min, max int) string {
	if len(opts) < min || len(opts) > max {
		return fmt.Sprintf("%d–%d ta variant bo'lishi kerak", min, max)
	}
	seen := map[string]bool{}
	for i, o := range opts {
		if o == "" {
			return fmt.Sprintf("%d-variant bo'sh", i+1)
		}
		if runes(o) > maxOptionRunes {
			return fmt.Sprintf("%d-variant juda uzun", i+1)
		}
		if seen[o] {
			return "Variantlar takrorlanmasin"
		}
		seen[o] = true
	}
	return ""
}

// NormalizeQuestion savolni tozalaydi va tekshiradi. Xato bo'lsa — sababi.
// cardsMode: test flesh-kartalar to'plami (faqat card turi ruxsat).
func NormalizeQuestion(q *Question, cardsMode bool) string {
	q.Text = strings.TrimSpace(q.Text)
	q.Hint = strings.TrimSpace(q.Hint)
	q.Explain = strings.TrimSpace(q.Explain)
	if q.Type == "" {
		q.Type = QSingle
	}
	if cardsMode != (q.Type == QCard) {
		if cardsMode {
			return "flesh-kartalar to'plamida faqat kartalar bo'ladi"
		}
		return "noma'lum savol turi"
	}
	if q.Text == "" {
		return "matni bo'sh"
	}
	if runes(q.Text) > maxTextRunes || runes(q.Explain) > maxTextRunes || runes(q.Hint) > 300 {
		return "matni juda uzun"
	}
	// Boshqa turlarga tegishli maydonlarni tozalaymiz
	keep := *q
	*q = Question{ID: keep.ID, Type: keep.Type, Text: keep.Text, Explain: keep.Explain}

	switch keep.Type {
	case QSingle:
		q.Options = cleanList(keep.Options)
		if m := checkOptions(q.Options, 2, 8); m != "" {
			return m
		}
		if keep.Correct < 0 || keep.Correct >= len(q.Options) {
			return "to'g'ri javob belgilanmagan"
		}
		q.Correct = keep.Correct

	case QMulti:
		q.Options = cleanList(keep.Options)
		if m := checkOptions(q.Options, 3, 8); m != "" {
			return m
		}
		set := map[int]bool{}
		for _, c := range keep.Corrects {
			if c < 0 || c >= len(q.Options) {
				return "to'g'ri javob noto'g'ri belgilangan"
			}
			set[c] = true
		}
		if len(set) < 1 {
			return "kamida bitta to'g'ri javob belgilang"
		}
		for c := range set {
			q.Corrects = append(q.Corrects, c)
		}
		sort.Ints(q.Corrects)

	case QText:
		q.Accept = nonEmptyList(keep.Accept)
		q.Hint = keep.Hint
		if len(q.Accept) == 0 {
			return "to'g'ri javob yozilmagan"
		}
		if q.Hint == "" {
			return "javob formati izohi majburiy (masalan: \"Butun son bilan yozing\")"
		}

	case QCloze:
		n := CountGaps(keep.Text)
		if n == 0 {
			return "matnda bo'sh joy yo'q (\"....\" bilan belgilang)"
		}
		if n > 30 {
			return "bo'sh joylar 30 tadan oshmasin"
		}
		if len(keep.Gaps) != n {
			return fmt.Sprintf("matnda %d ta bo'sh joy, javoblar esa %d ta", n, len(keep.Gaps))
		}
		typed := false
		q.Gaps = make([]Gap, n)
		for i, g := range keep.Gaps {
			if len(g.Options) > 0 {
				opts := cleanList(g.Options)
				if m := checkOptions(opts, 2, 8); m != "" {
					return fmt.Sprintf("%d-bo'sh joy: %s", i+1, m)
				}
				if g.Correct < 0 || g.Correct >= len(opts) {
					return fmt.Sprintf("%d-bo'sh joy: to'g'ri javob belgilanmagan", i+1)
				}
				q.Gaps[i] = Gap{Options: opts, Correct: g.Correct}
			} else {
				acc := nonEmptyList(g.Accept)
				if len(acc) == 0 {
					return fmt.Sprintf("%d-bo'sh joy: to'g'ri javob yozilmagan", i+1)
				}
				q.Gaps[i] = Gap{Accept: acc}
				typed = true
			}
		}
		if typed {
			q.Hint = keep.Hint
			if q.Hint == "" {
				return "yoziladigan bo'sh joylar uchun javob formati izohi majburiy"
			}
		}

	case QPassage:
		q.Passage = strings.TrimSpace(keep.Passage)
		if q.Passage == "" {
			return "o'qish matni bo'sh"
		}
		if runes(q.Passage) > maxPassageRunes {
			return "o'qish matni juda uzun (20 000 belgigacha)"
		}
		if len(keep.Items) < 1 || len(keep.Items) > 15 {
			return "matnga 1–15 ta savol bo'lishi kerak"
		}
		for i, it := range keep.Items {
			it.Text = strings.TrimSpace(it.Text)
			it.Options = cleanList(it.Options)
			if it.Text == "" {
				return fmt.Sprintf("%d-savol matni bo'sh", i+1)
			}
			if m := checkOptions(it.Options, 2, 8); m != "" {
				return fmt.Sprintf("%d-savol: %s", i+1, m)
			}
			if it.Correct < 0 || it.Correct >= len(it.Options) {
				return fmt.Sprintf("%d-savol: to'g'ri javob belgilanmagan", i+1)
			}
			q.Items = append(q.Items, it)
		}

	case QMatch:
		if len(keep.Pairs) < 2 || len(keep.Pairs) > 10 {
			return "2–10 ta juft bo'lishi kerak"
		}
		rights := map[string]bool{}
		for i, p := range keep.Pairs {
			p.Left, p.Right = strings.TrimSpace(p.Left), strings.TrimSpace(p.Right)
			if p.Left == "" || p.Right == "" {
				return fmt.Sprintf("%d-juft to'liq emas", i+1)
			}
			if runes(p.Left) > maxOptionRunes || runes(p.Right) > maxOptionRunes {
				return fmt.Sprintf("%d-juft juda uzun", i+1)
			}
			if rights[p.Right] {
				return "o'ng ustundagi qiymatlar takrorlanmasin"
			}
			rights[p.Right] = true
			q.Pairs = append(q.Pairs, p)
		}
		q.Perm = keep.Perm
		if !validPerm(q.Perm, len(q.Pairs)) {
			q.Perm = newPerm(len(q.Pairs))
		}

	case QCard:
		q.Back = strings.TrimSpace(keep.Back)
		if q.Back == "" {
			return "orqa tomoni bo'sh"
		}
		if runes(q.Back) > maxTextRunes {
			return "orqa tomoni juda uzun"
		}

	case QEssay:
		if keep.Words < 0 || keep.Words > 2000 {
			return "so'z soni 0–2000"
		}
		q.Words = keep.Words
		q.Hint = keep.Hint

	default:
		return "noma'lum savol turi"
	}
	return ""
}

// ===================== O'quvchi javobi =====================

// Answer — bitta savolga javob. Qaysi maydon ishlatilishi savol turiga bog'liq:
//
//	single, sheet  → c
//	multi          → m (tanlangan variantlar)
//	passage        → m (har ichki savol uchun variant, -1 = javobsiz)
//	match          → m (har chap element uchun o'ng ustundagi ko'rsatilgan o'rin, -1 = ulanmagan)
//	text           → t
//	cloze          → g (har bo'sh joy: tanlansa — variant raqami, yozilsa — matn)
type Answer struct {
	C *int     `json:"c,omitempty"`
	M []int    `json:"m,omitempty"`
	T string   `json:"t,omitempty"`
	G []string `json:"g,omitempty"`
}

// Eski formatni ham o'qiydi: {"q1": 2}
func (a *Answer) UnmarshalJSON(b []byte) error {
	b = bytes.TrimSpace(b)
	if len(b) > 0 && (b[0] == '-' || (b[0] >= '0' && b[0] <= '9')) {
		var n int
		if err := json.Unmarshal(b, &n); err != nil {
			return err
		}
		*a = Answer{C: &n}
		return nil
	}
	type plain Answer
	var p plain
	if err := json.Unmarshal(b, &p); err != nil {
		return err
	}
	*a = Answer(p)
	return nil
}

func intp(n int) *int { return &n }

func inRange(v, n int) bool { return v >= 0 && v < n }

func clip(s string) string {
	s = strings.TrimSpace(s)
	if runes(s) > maxAnswerRunes {
		s = string([]rune(s)[:maxAnswerRunes])
	}
	return s
}

// SanitizeAnswer javobni savolga moslab tozalaydi. ok=false — javob bo'sh yoki yaroqsiz.
func SanitizeAnswer(q Question, a Answer) (Answer, bool) {
	switch q.Kind() {
	case QSingle:
		if a.C != nil && inRange(*a.C, len(q.Options)) {
			return Answer{C: intp(*a.C)}, true
		}
	case QMulti:
		set := map[int]bool{}
		for _, v := range a.M {
			if inRange(v, len(q.Options)) {
				set[v] = true
			}
		}
		if len(set) == 0 {
			return Answer{}, false
		}
		m := make([]int, 0, len(set))
		for v := range set {
			m = append(m, v)
		}
		sort.Ints(m)
		return Answer{M: m}, true
	case QText:
		if t := clip(a.T); t != "" {
			return Answer{T: t}, true
		}
	case QEssay:
		t := strings.TrimSpace(a.T)
		if runes(t) > maxEssayRunes {
			t = string([]rune(t)[:maxEssayRunes])
		}
		if t != "" {
			return Answer{T: t}, true
		}
	case QCloze:
		g := make([]string, len(q.Gaps))
		any := false
		for i, gap := range q.Gaps {
			if i >= len(a.G) {
				break
			}
			v := clip(a.G[i])
			if len(gap.Options) > 0 {
				if n, err := strconv.Atoi(v); err != nil || !inRange(n, len(gap.Options)) {
					v = ""
				}
			}
			g[i] = v
			any = any || v != ""
		}
		if any {
			return Answer{G: g}, true
		}
	case QPassage, QMatch:
		n, opts := len(q.Items), 0
		if q.Kind() == QMatch {
			n = len(q.Pairs)
		}
		m := make([]int, n)
		any := false
		for i := range m {
			m[i] = -1
			if i >= len(a.M) {
				continue
			}
			if q.Kind() == QMatch {
				opts = len(q.Pairs)
			} else {
				opts = len(q.Items[i].Options)
			}
			if inRange(a.M[i], opts) {
				m[i] = a.M[i]
				any = true
			}
		}
		if any {
			return Answer{M: m}, true
		}
	}
	return Answer{}, false
}

// ===================== Baholash =====================

var apostrophes = strings.NewReplacer("ʻ", "'", "ʼ", "'", "‘", "'", "’", "'", "`", "'", "´", "'")
var spaces = regexp.MustCompile(`\s+`)

// NormText: katta-kichik harf, ortiqcha bo'shliq, apostrof turlari, oxiridagi nuqta farq qilmaydi
func NormText(s string) string {
	s = strings.ToLower(strings.TrimSpace(apostrophes.Replace(s)))
	s = spaces.ReplaceAllString(s, " ")
	s = strings.TrimRight(s, ".")
	s = strings.ReplaceAll(s, " ,", ",")
	return s
}

func parseNum(s string) (float64, bool) {
	s = strings.ReplaceAll(strings.TrimSpace(s), " ", "")
	s = strings.Replace(s, ",", ".", 1)
	if s == "" {
		return 0, false
	}
	f, err := strconv.ParseFloat(s, 64)
	return f, err == nil
}

// TextMatches: o'quvchi javobi qabul qilinadigan javoblardan biriga mosmi.
// Son bo'lsa qiymat bo'yicha solishtiriladi: "0,5" = ".5" = "0.50".
func TextMatches(got string, accept []string) bool {
	g := NormText(got)
	if g == "" {
		return false
	}
	gn, gIsNum := parseNum(g)
	for _, a := range accept {
		a = NormText(a)
		if a == g {
			return true
		}
		if an, ok := parseNum(a); ok && gIsNum {
			d := an - gn
			if d < 0 {
				d = -d
			}
			if d < 1e-9 {
				return true
			}
		}
	}
	return false
}

// Grade: javob uchun olingan ball (0..q.Points()). Javob sanitizatsiyadan o'tgan bo'lishi kerak.
func Grade(q Question, a Answer, has bool) int {
	if !has {
		return 0
	}
	switch q.Kind() {
	case QSingle:
		if a.C != nil && *a.C == q.Correct {
			return 1
		}
	case QMulti:
		if len(a.M) == len(q.Corrects) {
			for i := range a.M {
				if a.M[i] != q.Corrects[i] {
					return 0
				}
			}
			return 1
		}
	case QText:
		if TextMatches(a.T, q.Accept) {
			return 1
		}
	case QCloze:
		got := 0
		for i, gap := range q.Gaps {
			if i >= len(a.G) || a.G[i] == "" {
				continue
			}
			if len(gap.Options) > 0 {
				if n, err := strconv.Atoi(a.G[i]); err == nil && n == gap.Correct {
					got++
				}
			} else if TextMatches(a.G[i], gap.Accept) {
				got++
			}
		}
		return got
	case QPassage:
		got := 0
		for i, it := range q.Items {
			if i < len(a.M) && a.M[i] == it.Correct {
				got++
			}
		}
		return got
	case QMatch:
		perm := q.matchPerm()
		got := 0
		for i := range q.Pairs {
			if i < len(a.M) && inRange(a.M[i], len(perm)) && perm[a.M[i]] == i {
				got++
			}
		}
		return got
	}
	return 0
}
