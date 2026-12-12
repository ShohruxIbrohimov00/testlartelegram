package main

// Demo ma'lumotlar: faqat DEV_AUTH=1 rejimida (NewStore seedDemo=true) va /api/demo/reset uchun.
// Productionda bu funksiyalar chaqirilmaydi (AI skaner namunasi ham faqat demo rejimda).

import (
	"fmt"
	"math"
	"net/url"
	"sort"
	"strings"
	"time"
)

func HashStr(s string) uint32 {
	var h uint32 = 2166136261
	for i := 0; i < len(s); i++ {
		h ^= uint32(s[i])
		h *= 16777619
	}
	return h
}

func Mulberry32(seed uint32) func() float64 {
	a := seed
	return func() float64 {
		a += 0x6d2b79f5
		t := (a ^ (a >> 15)) * (1 | a)
		t = (t + ((t ^ (t >> 7)) * (61 | t))) ^ t
		return float64(t^(t>>14)) / 4294967296.0
	}
}

func (s *Store) seedInitialData() {
	defer s.invalidateStudents()
	groups := []Group{
		{ID: "g1", Name: "Dush-Chor-Jum 14:00", Subject: "Matematika", Students: 38},
		{ID: "g2", Name: "Dush-Chor-Jum 16:00", Subject: "Matematika", Students: 41},
		{ID: "g3", Name: "Sesh-Pay-Shan 09:00", Subject: "Kids", Students: 35},
		{ID: "g4", Name: "Sesh-Pay-Shan 11:00", Subject: "Ingliz tili", Students: 40},
		{ID: "g5", Name: "Dush-Chor-Jum 18:00", Subject: "Fizika", Students: 44},
		{ID: "g6", Name: "Sesh-Pay-Shan 15:00", Subject: "Biologiya", Students: 42},
		// Bot yaqinda qo'shilgan, admin hali fanni tanlamagan
		{ID: "g7", Name: "Yangi guruh (Shanba 10:00)", Subject: ""},
	}

	male := []string{"Ali", "Vali", "Sardor", "Javohir", "Bobur", "Jasur", "Aziz", "Otabek", "Sherzod", "Doniyor", "Behruz", "Umid"}
	female := []string{"Malika", "Dilnoza", "Madina", "Nilufar", "Zarina", "Sevara", "Shahzoda", "Gulnora", "Aziza", "Kamola", "Muattar", "Laylo"}
	last := []string{"Aliyev", "Karimov", "Tursunov", "Rahimov", "Yusupov", "Qodirov", "Ergashev", "Nazarov", "Sobirov", "Hamidov", "Abdullayev", "Ismoilov", "Mirzayev", "Xolmatov"}

	var students []Student
	idx := 0
	for _, g := range groups {
		for k := 0; k < g.Students; k++ {
			isMale := idx%2 == 0
			l := last[(idx*7+3)%len(last)]
			var name string
			if isMale {
				name = fmt.Sprintf("%s %s", male[(idx>>1)%len(male)], l)
			} else {
				name = fmt.Sprintf("%s %sa", female[(idx>>1)%len(female)], l)
			}
			students = append(students, Student{
				ID:      fmt.Sprintf("s%d", idx),
				Name:    name,
				GroupID: g.ID,
			})
			idx++
		}
	}
	if len(students) > 5 {
		students[5].Name = "Shohrux Test"
		students[5].TgID = 1
	}

	extraGroups := make(map[string][]string)
	for i, st := range students {
		if i%9 != 0 && i != 5 {
			continue
		}
		gi := 0
		for j, g := range groups {
			if g.ID == st.GroupID {
				gi = j
				break
			}
		}
		other := groups[(gi+1+((i/9)%5))%len(groups)]
		if other.ID != st.GroupID {
			extraGroups[st.ID] = []string{other.ID}
		}
	}

	avg74, avg81 := 74, 81
	nowMs := time.Now().UnixMilli()
	t13Start := nowMs - 15*60000
	t12Start := nowMs - 12*60000
	t11Start := nowMs - 10*60000
	t10Start, t10End := nowMs-2*86400000, nowMs-2*86400000+20*60000
	t9Start, t9End := nowMs-40*86400000, nowMs-40*86400000+40*60000
	t20Start, t20End := nowMs-20*86400000, nowMs-20*86400000+30*60000
	t19Start, t19End := nowMs-9*86400000, nowMs-9*86400000+25*60000
	t18Start, t18End := nowMs-5*86400000, nowMs-5*86400000+20*60000

	t14Start := nowMs - 3*60000
	tests := []Test{
		// O'quv markaz tahlili uchun: bir nechta fan bo'yicha yakunlangan testlar
		{
			ID: "20", Title: "Kasrlar: nazorat ishi", Subject: "Matematika",
			GroupIDs: []string{"g1", "g2"}, Questions: 15, DurationMin: 30, Status: StatusFinished,
			Submitted: 60, Total: 79, Avg: &avg74, Mode: ModeQuestions, AntiCheat: true,
			StartedAt: &t20Start, FinishedAt: &t20End,
		},
		{
			ID: "19", Title: "Irregular verbs", Subject: "Ingliz tili",
			GroupIDs: []string{"g4"}, Questions: 20, DurationMin: 25, Status: StatusFinished,
			Submitted: 36, Total: 40, Avg: &avg81, Mode: ModeQuestions, AntiCheat: true,
			StartedAt: &t19Start, FinishedAt: &t19End,
		},
		{
			ID: "18", Title: "Kinematika", Subject: "Fizika",
			GroupIDs: []string{"g5"}, Questions: 12, DurationMin: 20, Status: StatusFinished,
			Submitted: 38, Total: 44, Avg: &avg74, Mode: ModeQuestions, AntiCheat: true,
			StartedAt: &t18Start, FinishedAt: &t18End,
		},
		{
			// Jonli musobaqa: kutish zalida, o'qituvchi "Boshlash"ni bosadi
			ID: "17", Title: "Jonli: tez hisob", Subject: "Matematika",
			GroupIDs: []string{"g1"}, Questions: 6, DurationMin: 3, Status: StatusActive, Total: 38,
			StartedAt: &t14Start, ClosesAt: "—", Mode: ModeQuestions, Live: true, LiveSec: 20,
		},
		{
			// Faqat kutubxona uchun: rasmiy o'tkazilmagan, o'quvchilar istalgan vaqtda mashq qiladi
			ID: "16", Title: "Arifmetika: kundalik mashq", Subject: "Matematika",
			GroupIDs: []string{"g1"}, Questions: 10, DurationMin: 15, Status: StatusDraft, Total: 38,
			Mode: ModeQuestions, Library: true, Shareable: true,
		},
		{
			ID: "15", Title: "Ingliz tili: 12 ta so'z", Subject: "Ingliz tili",
			GroupIDs: []string{"g1"}, Questions: 12, Status: StatusActive, Total: 38,
			StartedAt: &t14Start, Mode: ModeCards,
		},
		{
			ID: "14", Title: "Aralash savollar: barcha turlar", Subject: "Ona tili",
			GroupIDs: []string{"g1"}, Questions: 7, DurationMin: 60, Status: StatusActive, Total: 38,
			ClosesAt: HHMM(time.UnixMilli(t14Start + 60*60000)), StartedAt: &t14Start, Mode: ModeQuestions,
		},
		{
			ID: "13", Title: "DTM namunaviy blok (javoblar varag'i)", Subject: "Matematika",
			GroupIDs: []string{"g2"}, Questions: 20, DurationMin: 40, Status: StatusActive,
			Submitted: 11, Total: 41, ClosesAt: "16:40", StartedAt: &t13Start, Mode: ModeSheet, AntiCheat: false,
		},
		{
			ID: "12", Title: "Kvadrat tenglamalar", Subject: "Matematika",
			GroupIDs: []string{"g1"}, Questions: 20, DurationMin: 30, Status: StatusActive,
			Submitted: 24, Total: 38, ClosesAt: "14:30", StartedAt: &t12Start, Mode: ModeQuestions, AntiCheat: true,
		},
		{
			ID: "11", Title: "Present Perfect - nazorat", Subject: "Ingliz tili",
			GroupIDs: []string{"g4"}, Questions: 25, DurationMin: 25, Status: StatusActive,
			Submitted: 9, Total: 40, ClosesAt: "11:25", StartedAt: &t11Start, Mode: ModeQuestions, AntiCheat: true,
		},
		{
			ID: "10", Title: "Nyuton qonunlari", Subject: "Fizika",
			GroupIDs: []string{"g5"}, Questions: 15, DurationMin: 20, Status: StatusFinished,
			Submitted: 42, Total: 44, Avg: &avg74, Mode: ModeQuestions, AntiCheat: true, Library: true,
			StartedAt: &t10Start, FinishedAt: &t10End,
		},
		{
			ID: "9", Title: "Hujayra tuzilishi", Subject: "Biologiya",
			GroupIDs: []string{"g6"}, Questions: 30, DurationMin: 40, Status: StatusFinished,
			Submitted: 40, Total: 42, Avg: &avg81, Mode: ModeQuestions, AntiCheat: true,
			StartedAt: &t9Start, FinishedAt: &t9End,
		},
		{
			ID: "8", Title: "Trigonometriya (qoralama)", Subject: "Matematika",
			GroupIDs: []string{"g1", "g2"}, Questions: 0, DurationMin: 45, Status: StatusDraft,
			Submitted: 0, Total: 79, Mode: ModeQuestions, AntiCheat: true,
		},
	}

	banks := map[string][]Question{
		"14": DemoMixedBank(),
		"15": DemoCards(),
		"16": BuildArithmetic(10, HashStr("16")),
		"17": BuildArithmetic(6, HashStr("17")),
		"12": BuildQuadratic(20, 12),
		"11": BuildArithmetic(25, HashStr("11")),
		"10": BuildArithmetic(15, HashStr("10")),
		"9":  BuildArithmetic(30, HashStr("9")),
	}

	r13 := Mulberry32(13)
	keys13 := make([]int, 20)
	for i := 0; i < 20; i++ {
		keys13[i] = int(math.Floor(r13() * 4))
	}
	sheets := map[string]SheetInfo{
		"13": {ImageURL: MakeSheetImage(), Keys: keys13},
	}

	// O'quv markaz: g8 — xodimlar guruhi (dev-teacher — ega), t1–t3 — o'qituvchilar
	groups = append(groups, Group{ID: "g8", Name: "Bilim markazi — xodimlar", Staff: true})
	for i, n := range []string{"Dilnoza Karimova", "Sardor Yusupov", "Madina Tursunova"} {
		students = append(students, Student{ID: fmt.Sprintf("t%d", i+1), Name: n, GroupID: "g8"})
	}

	s.Data = PersistedState{
		Groups:      groups,
		Students:    students,
		ExtraGroups: extraGroups,
		Tests:       tests,
		Banks:       banks,
		Sheets:      sheets,
		Results:     make(map[string][]ResultRow),
		Sessions:    make(map[string]*ExamSession),
		TgLogs:      []TgLogMessage{},
	}

	// Obuna: dev-teacher — Pro tarifi, g1–g6 (g7 qamralmagan — "obuna yo'q" holatini ko'rish uchun)
	subNow := time.Now().UnixMilli()
	day := int64(24 * 3600 * 1000)
	month := monthKey(subNow)
	s.Data.Subscriptions = map[string]*Subscription{
		"dev-teacher": {OwnerID: "dev-teacher", Plan: PlanPro, Until: subNow + 18*day,
			GroupIDs: []string{"g1", "g2", "g3", "g4", "g5", "g6"},
			Usage:    map[string]int{month: 23}, AiUsage: map[string]int{month: 37}, TrialUsed: true},
	}
	s.Data.Orders = map[string]*Order{}
	for i, ago := range []int64{42, 12} {
		id := fmt.Sprintf("%d", 1001+i)
		s.Data.Orders[id] = &Order{ID: id, OwnerID: "dev-teacher", Plan: PlanPro,
			GroupIDs: []string{"g1", "g2", "g3", "g4", "g5", "g6"}, Amount: 100000, Status: OrderPaid,
			CreatedAt: subNow - ago*day, PaidAt: subNow - ago*day, Provider: "demo"}
	}
	s.Data.Centers = map[string]*Center{
		"c1": {ID: "c1", Name: "Bilim markazi", StaffGroupID: "g8", OwnerID: "dev-teacher", CreatedAt: subNow - 60*day,
			Subjects: map[string]string{"dev-teacher": "Matematika", "t1": "Ingliz tili", "t2": "Fizika", "t3": "Kids"},
			Groups: []CenterGroup{
				{GroupID: "g1", TeacherID: "dev-teacher", At: subNow - 59*day},
				{GroupID: "g2", TeacherID: "dev-teacher", At: subNow - 59*day},
				{GroupID: "g4", TeacherID: "t1", At: subNow - 50*day},
				{GroupID: "g5", TeacherID: "t2", At: subNow - 45*day},
			},
			Lessons: []Lesson{
				{ID: "l1", GroupID: "g1", Days: []int{1, 3, 5}, Start: "14:00", DurationMin: 90, Room: "1-xona", CreatedAt: subNow - 40*day},
				{ID: "l2", GroupID: "g2", Days: []int{1, 3, 5}, Start: "16:00", DurationMin: 90, Room: "1-xona", CreatedAt: subNow - 40*day},
				{ID: "l3", GroupID: "g4", Days: []int{2, 4, 6}, Start: "11:00", DurationMin: 90, Room: "2-xona", Note: "Lug'at daftarini olib keling", CreatedAt: subNow - 30*day},
				{ID: "l4", GroupID: "g5", Days: []int{1, 3, 5}, Start: "18:00", DurationMin: 90, Room: "Laboratoriya", CreatedAt: subNow - 30*day},
			}},
	}
	// Sinf makoni: g9 — yopiq kanal + g1 — muhokama guruhi; g1 a'zolari faol, 4 kishi so'rov kutmoqda
	s.Data.Groups = append(s.Data.Groups, Group{ID: "g9", Name: "Matematika — yopiq kanal", Subject: "Matematika", Kind: "channel"})
	sp := &Space{ID: "sp1", Title: "Matematika: DTM tayyorlov", OwnerID: "dev-teacher", ChannelID: "g9", ChatID: "g1",
		Policy: SpacePolicyManual, CreatedAt: subNow - 20*day, Members: map[string]*SpaceMember{},
		Links: map[string]string{"g9": "https://t.me/+DemoYopiqKanal", "g1": "https://t.me/+DemoMuhokama"}}
	for i, st := range s.Data.Students {
		if st.GroupID != "g1" {
			continue
		}
		at := subNow - int64(19-i%19)*day
		sp.Members[st.ID] = &SpaceMember{StudentID: st.ID, Name: st.Name, Status: SpaceActive, In: []string{"g9", "g1"}, JoinedAt: at, ChangedAt: at}
	}
	for i, n := range []string{"Shohjahon Qodirov", "Mohinur Ergasheva", "Abdulloh Nazarov", "Sabina Hamidova", "Islom Sobirov", "Feruza Mirzayeva"} {
		id := fmt.Sprintf("sq%d", i+1)
		s.Data.Students = append(s.Data.Students, Student{ID: id, Name: n})
		m := &SpaceMember{StudentID: id, Name: n, Username: strings.ToLower(strings.Fields(n)[0]) + "_uz"}
		switch {
		case i < 4:
			m.Status, m.Req, m.RequestedAt = SpacePending, []string{"g9"}, subNow-int64(i+1)*3600*1000
			if i == 0 {
				m.Bio = "11-sinf, DTM ga tayyorlanyapman"
			}
		case i == 4:
			m.Status, m.By = SpaceRemoved, "Dev O'qituvchi"
		default:
			m.Status = SpaceLeft
		}
		m.ChangedAt = subNow - int64(i+1)*3600*1000
		sp.Members[id] = m
	}
	s.Data.Spaces = map[string]*Space{"sp1": sp}

	for i := range s.Data.Tests {
		if s.Data.Tests[i].Status != StatusDraft {
			s.Data.Tests[i].Charged = true
		}
	}

	for _, t := range tests {
		if t.Submitted > 0 && t.Questions > 0 {
			s.Data.Results[t.ID] = s.generateMockResults(t)
		}
	}
}

func (s *Store) generateMockResults(test Test) []ResultRow {
	total := test.Questions
	if total == 0 || test.Submitted == 0 {
		return []ResultRow{}
	}
	r := Mulberry32(HashStr("res" + test.ID))
	diff := make([]float64, total)
	for i := 0; i < total; i++ {
		diff[i] = 0.1 + r()*0.55
	}
	if total > 0 {
		idx6 := 6
		if total-1 < idx6 {
			idx6 = total - 1
		}
		diff[idx6] = 0.85
		idx13 := 13
		if total-1 < idx13 {
			idx13 = total - 1
		}
		diff[idx13] = 0.8
	}

	var eligible []Student
	for _, st := range s.Data.Students {
		for _, gid := range test.GroupIDs {
			if st.GroupID == gid || containsStr(s.Data.ExtraGroups[st.ID], gid) {
				eligible = append(eligible, st)
				break
			}
		}
	}
	if len(eligible) > test.Submitted {
		eligible = eligible[:test.Submitted]
	}

	rows := make([]ResultRow, 0, len(eligible))
	for _, student := range eligible {
		ability := 0.45 + r()*0.55
		answers := make([]bool, total)
		correct := 0
		for qi, d := range diff {
			prob := math.Max(0.05, math.Min(0.98, ability*(1.0-d*0.7)+0.15))
			ok := r() < prob
			answers[qi] = ok
			if ok {
				correct++
			}
		}
		pct := int(math.Round((float64(correct) / float64(total)) * 100.0))
		seconds := int(math.Round((0.4 + r()*0.6) * float64(test.DurationMin) * 60.0))
		left := 0
		if r() < 0.15 {
			left = 1 + int(math.Floor(r()*3))
		}
		rows = append(rows, ResultRow{
			Student: student,
			Correct: correct,
			Total:   total,
			Pct:     pct,
			Seconds: seconds,
			Left:    left,
			Answers: answers,
		})
	}

	sort.Slice(rows, func(i, j int) bool {
		if rows[i].Pct != rows[j].Pct {
			return rows[i].Pct > rows[j].Pct
		}
		return rows[i].Seconds < rows[j].Seconds
	})
	return rows
}

func placeQuestion(id, text, correct string, wrong []string, r func() float64) Question {
	pos := int(math.Floor(r() * float64(len(wrong)+1)))
	opts := make([]string, 0, len(wrong)+1)
	opts = append(opts, wrong[:pos]...)
	opts = append(opts, correct)
	opts = append(opts, wrong[pos:]...)
	return Question{ID: id, Text: text, Options: opts, Correct: pos}
}

func termTex(c int, v string) string {
	if c == 0 {
		return ""
	}
	sign := "+"
	if c < 0 {
		sign = "-"
	}
	m := int(math.Abs(float64(c)))
	if v != "" && m == 1 {
		return fmt.Sprintf(" %s %s", sign, v)
	}
	return fmt.Sprintf(" %s %d%s", sign, m, v)
}

func pairTex(a, b int) string {
	if a > b {
		a, b = b, a
	}
	return fmt.Sprintf("$x_1=%d,\\ x_2=%d$", a, b)
}

func BuildQuadratic(n int, seed uint32) []Question {
	r := Mulberry32(seed)
	nz := func() int {
		v := 0
		for v == 0 {
			v = int(math.Floor(r()*13)) - 6
		}
		return v
	}
	out := make([]Question, 0, n)
	for i := 0; i < n; i++ {
		id := fmt.Sprintf("q%d_%d", seed, i+1)
		if i%4 == 3 {
			a := int(math.Floor(r()*3)) + 1
			b := int(math.Floor(r()*13)) - 6
			c := int(math.Floor(r()*11)) - 5
			D := b*b - 4*a*c
			var wrong []string
			cands := []int{b*b + 4*a*c, -D, D + 4, D - 4, D + 8}
			seen := map[int]bool{D: true}
			for _, v := range cands {
				if !seen[v] {
					seen[v] = true
					wrong = append(wrong, fmt.Sprintf("$D=%d$", v))
				}
				if len(wrong) == 3 {
					break
				}
			}
			for k := 1; len(wrong) < 3; k++ {
				v := D + k*3
				if !seen[v] {
					seen[v] = true
					wrong = append(wrong, fmt.Sprintf("$D=%d$", v))
				}
			}
			aStr := ""
			if a != 1 {
				aStr = fmt.Sprintf("%d", a)
			}
			qText := fmt.Sprintf("$%sx^2%s%s = 0$ tenglamaning diskriminanti $D$ ni toping.", aStr, termTex(b, "x"), termTex(c, ""))
			out = append(out, placeQuestion(id, qText, fmt.Sprintf("$D=%d$", D), wrong, r))
			continue
		}
		p := nz()
		q := nz()
		correctTex := pairTex(p, q)
		seen := map[string]bool{correctTex: true}
		var wrong []string
		cands := [][2]int{{-p, -q}, {p, -q}, {-p, q}, {p + 1, q}, {p, q + 1}, {p - 1, q - 1}}
		for _, pair := range cands {
			tex := pairTex(pair[0], pair[1])
			if !seen[tex] {
				seen[tex] = true
				wrong = append(wrong, tex)
			}
			if len(wrong) == 3 {
				break
			}
		}
		for extra := 2; len(wrong) < 3; extra++ {
			wrong = append(wrong, pairTex(p+extra, q))
		}
		qText := fmt.Sprintf("$x^2%s%s = 0$ tenglamaning ildizlarini toping.", termTex(-(p+q), "x"), termTex(p*q, ""))
		out = append(out, placeQuestion(id, qText, correctTex, wrong, r))
	}
	return out
}

func BuildArithmetic(n int, seed uint32) []Question {
	r := Mulberry32(seed)
	out := make([]Question, 0, n)
	for i := 0; i < n; i++ {
		a := int(math.Floor(r()*12)) + 3
		b := int(math.Floor(r()*12)) + 3
		c := int(math.Floor(r()*40)) + 1
		v := a*b + c
		wrong := []string{
			fmt.Sprintf("%d", v+1),
			fmt.Sprintf("%d", v-2),
			fmt.Sprintf("%d", v+10),
		}
		out = append(out, placeQuestion(
			fmt.Sprintf("a%d_%d", seed, i+1),
			fmt.Sprintf("%d * %d + %d = ?", a, b, c),
			fmt.Sprintf("%d", v),
			wrong,
			r,
		))
	}
	return out
}

func MakeSheetImage() string {
	var bars strings.Builder
	for i := 0; i < 16; i++ {
		bars.WriteString(fmt.Sprintf(`<rect x="60" y="%d" width="%d" height="10" rx="5" fill="#d1d5db"/>`, 470+i*38, 420+((i*53)%230)))
	}
	svg := fmt.Sprintf(`<svg xmlns='http://www.w3.org/2000/svg' width='800' height='1120' viewBox='0 0 800 1120'>
<rect width='800' height='1120' fill='white'/>
<text x='60' y='80' font-family='Arial' font-size='34' font-weight='bold' fill='#111'>NAMUNAVIY TEST - 1-variant</text>
<text x='60' y='125' font-family='Arial' font-size='20' fill='#555'>1-10 savollar. Chizmadan foydalaning.</text>
<rect x='60' y='160' width='680' height='270' rx='12' fill='#f3f4f6' stroke='#d1d5db'/>
<polygon points='160,390 420,390 300,210' fill='none' stroke='#111' stroke-width='3'/>
<text x='140' y='410' font-family='Arial' font-size='22' fill='#111'>A</text>
<text x='425' y='410' font-family='Arial' font-size='22' fill='#111'>B</text>
<text x='292' y='200' font-family='Arial' font-size='22' fill='#111'>C</text>
<circle cx='580' cy='300' r='80' fill='none' stroke='#111' stroke-width='3'/>
<text x='565' y='306' font-family='Arial' font-size='22' fill='#111'>O</text>
%s
</svg>`, bars.String())
	return "data:image/svg+xml;utf8," + url.PathEscape(svg)
}

// DemoMixedBank — barcha savol turlaridan bittadan
func DemoMixedBank() []Question {
	qs := []Question{
		{ID: "m1", Type: QSingle, Text: "O'zbekiston poytaxti qaysi shahar?", Options: []string{"Samarqand", "Toshkent", "Buxoro", "Xiva"}, Correct: 1},
		{ID: "m2", Type: QMulti, Text: "Quyidagilardan qaysilari **tub sonlar**?", Options: []string{"2", "9", "11", "15", "17"}, Corrects: []int{0, 2, 4}},
		{ID: "m3", Type: QText, Text: "$3x + 5 = 20$ tenglamani yeching.", Accept: []string{"5"}, Hint: "Faqat sonni yozing, masalan: 7", Explain: "$3x = 15$, demak $x = 5$."},
		{ID: "m4", Type: QCloze, Text: "Alisher Navoiy .... yilda Hirotda tug'ilgan. U \"Xamsa\" asarini .... tilida yozgan.",
			Gaps: []Gap{{Options: []string{"1441", "1483", "1501"}, Correct: 0}, {Options: []string{"fors", "turkiy", "arab"}, Correct: 1}}},
		{ID: "m5", Type: QCloze, Text: "Suv .... gradusda qaynaydi, .... gradusda muzlaydi.", Hint: "Faqat son yozing", Gaps: []Gap{{Accept: []string{"100"}}, {Accept: []string{"0"}}}},
		{ID: "m6", Type: QPassage, Text: "Matnni o'qing va savollarga javob bering.",
			Passage: "Orol dengizi bir vaqtlar dunyodagi to'rtinchi eng katta ko'l edi. 1960-yillardan boshlab Amudaryo va Sirdaryo suvlari paxta dalalarini sug'orish uchun ko'proq olina boshlandi. Natijada dengizga quyiladigan suv keskin kamaydi.\n\nBugungi kunda dengizning katta qismi qurib, o'rnida Orolqum cho'li paydo bo'lgan. Shamol qurigan tubdan tuz va changni yuzlab kilometrga olib ketadi, bu esa odamlar salomatligiga zarar yetkazadi.\n\nSo'nggi yillarda qurigan tubda saksovul ekish ishlari olib borilmoqda. Saksovul qumni mustahkamlaydi va chang bo'ronlarini kamaytiradi.",
			Items: []SubQuestion{
				{Text: "Orol dengizi qurishining asosiy sababi nima?", Options: []string{"Iqlim isishi", "Daryo suvlarining sug'orishga olinishi", "Zilzila", "Yog'ingarchilik ko'payishi"}, Correct: 1},
				{Text: "Qurigan tub o'rnida qanday cho'l paydo bo'ldi?", Options: []string{"Qizilqum", "Qoraqum", "Orolqum"}, Correct: 2},
				{Text: "Saksovul nima uchun ekilmoqda?", Options: []string{"Meva olish uchun", "Qumni mustahkamlash uchun", "Chorva uchun"}, Correct: 1},
			}},
		{ID: "m7", Type: QMatch, Text: "Mamlakatlarni poytaxtlari bilan ulang.",
			Pairs: []Pair{{"Yaponiya", "Tokio"}, {"Fransiya", "Parij"}, {"Misr", "Qohira"}, {"Braziliya", "Braziliya"}}},
	}
	for i := range qs {
		NormalizeQuestion(&qs[i], false)
	}
	return qs
}

// DemoCards — flesh-kartalar namunasi
func DemoCards() []Question {
	words := [][2]string{
		{"apple", "olma"}, {"book", "kitob"}, {"window", "deraza"}, {"river", "daryo"},
		{"friend", "do'st"}, {"teacher", "o'qituvchi"}, {"bridge", "ko'prik"}, {"cloud", "bulut"},
		{"honest", "halol, rostgo'y"}, {"to borrow", "qarzga olmoq"}, {"to improve", "yaxshilamoq"}, {"journey", "sayohat"},
	}
	out := make([]Question, len(words))
	for i, w := range words {
		out[i] = Question{ID: fmt.Sprintf("c%d", i+1), Type: QCard, Text: w[0], Back: w[1]}
	}
	return out
}
