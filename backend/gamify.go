package main

import (
	"fmt"
	"math"
	"net/http"
	"sort"
	"strings"
	"time"
)

// 2-etap (katta yangilanish): gamifikatsiya.
//
//   XP va daraja   — har faoliyat (test, mashq, jonli o'yin, kartalar) XP beradi; daraja XP'dan.
//   Seriya (streak) — ketma-ket faol kunlar (Toshkent vaqti). Har 7 kunda 1 "muzlatish" (ko'pi bilan 2):
//                     o'tkazib yuborilgan kun muzlatish bilan yopiladi va seriya uzilmaydi.
//   Nishonlar      — gameBadges katalogi: hisoblagich (counter) maqsadga yetganda beriladi, XP mukofoti bilan.
//   Guruhlar ligasi — haftalik: guruh a'zolari shu guruh testlaridan olgan XP / o'quvchilar soni.
//                     Fan bo'yicha (butun platforma) va markaz ichida. Yakshanba 20:00 da yakun e'lon qilinadi.
//   Guruh maqsadi  — haftalik jamoaviy XP maqsadi; yetilganda bot guruhni tabriklaydi.
//
// Hammasi store.mu ushlab turilganda (…Locked) ishlaydi; diskka touch("gamer", id) bilan yoziladi.

type Gamer struct {
	StudentID  string `json:"studentId"`
	XP         int    `json:"xp"`
	Streak     int    `json:"streak"`
	BestStreak int    `json:"bestStreak"`
	LastDay    string `json:"lastDay,omitempty"` // YYYY-MM-DD (Toshkent)
	Freezes    int    `json:"freezes"`
	// Days: faol kunlar (oxirgi ~120 tasi), Frozen: muzlatish bilan yopilgan kunlar
	Days   []string         `json:"days,omitempty"`
	Frozen []string         `json:"frozen,omitempty"`
	Badges map[string]int64 `json:"badges,omitempty"` // nishon ID -> olingan vaqt (ms)
	C      map[string]int   `json:"c,omitempty"`      // hisoblagichlar
	// Subjects: faoliyat bo'lgan fanlar
	Subjects map[string]bool `json:"subjects,omitempty"`
	// WeekXP: "2026-W50|guruhID" -> shu haftada shu guruhda olingan XP (joriy va o'tgan hafta)
	WeekXP map[string]int `json:"weekXp,omitempty"`
	// Remind: oxirgi seriya eslatmasi yuborilgan kun
	Remind string `json:"remind,omitempty"`
	// LastPct: oxirgi test natijasi ("Qaytish qahramoni" nishoni uchun)
	LastPct *int `json:"lastPct,omitempty"`
}

func (g *Gamer) clone() *Gamer {
	c := *g
	c.Days = append([]string(nil), g.Days...)
	c.Frozen = append([]string(nil), g.Frozen...)
	c.Badges = map[string]int64{}
	for k, v := range g.Badges {
		c.Badges[k] = v
	}
	c.C = map[string]int{}
	for k, v := range g.C {
		c.C[k] = v
	}
	c.Subjects = map[string]bool{}
	for k, v := range g.Subjects {
		c.Subjects[k] = v
	}
	if g.LastPct != nil {
		p := *g.LastPct
		c.LastPct = &p
	}
	c.WeekXP = map[string]int{}
	for k, v := range g.WeekXP {
		c.WeekXP[k] = v
	}
	return &c
}

// ===================== Daraja =====================

// levelXP: L-darajaga kerak bo'lgan jami XP (1 → 0, 2 → 100, 3 → 300, 5 → 1000, 10 → 4500)
func levelXP(l int) int { return 50 * (l - 1) * l }

func levelOf(xp int) int {
	l := 1
	for levelXP(l+1) <= xp {
		l++
	}
	return l
}

var levelTitles = []struct {
	from  int
	title string
}{
	{1, "Yangi boshlovchi"}, {3, "Izlanuvchi"}, {5, "Bilimdon"}, {8, "Zukko"}, {12, "Ustoz"},
	{16, "Donishmand"}, {20, "Akademik"}, {25, "Alloma"}, {30, "Afsona"},
}

func levelTitle(l int) string {
	t := levelTitles[0].title
	for _, x := range levelTitles {
		if l >= x.from {
			t = x.title
		}
	}
	return t
}

// ===================== Nishonlar =====================

type BadgeTier string

const (
	TierBronze  BadgeTier = "bronze"
	TierSilver  BadgeTier = "silver"
	TierGold    BadgeTier = "gold"
	TierDiamond BadgeTier = "diamond"
	TierLegend  BadgeTier = "legend"
)

var tierXP = map[BadgeTier]int{TierBronze: 10, TierSilver: 25, TierGold: 50, TierDiamond: 100, TierLegend: 250}

type BadgeDef struct {
	ID       string    `json:"id"`
	Title    string    `json:"title"`
	Desc     string    `json:"desc"`
	Icon     string    `json:"icon"` // emoji
	Tier     BadgeTier `json:"tier"`
	Category string    `json:"category"`
	Counter  string    `json:"-"`
	Goal     int       `json:"goal"`
	Secret   bool      `json:"secret,omitempty"` // olinmaguncha shartini ko'rsatmaymiz
	// Scale: ko'rsatishda progress/goal shu songa bo'linadi (IELTS band 6.5 -> 65 saqlanadi)
	Scale int `json:"scale,omitempty"`
}

// Kategoriyalar (frontend shu tartibda ko'rsatadi)
var badgeCategories = []struct{ ID, Title string }{
	{"streak", "Seriya"}, {"tests", "Testlar"}, {"mastery", "Mahorat"}, {"live", "Jonli musobaqa"},
	{"practice", "Mashq"}, {"cards", "Flesh-kartalar"}, {"team", "Jamoa va liga"}, {"level", "Daraja"},
	{"friends", "Do'stlar"}, {"course", "Kurslar"}, {"exam", "Imtihonlar"}, {"growth", "O'sish va barqarorlik"},
	{"special", "Maxsus"},
}

func b(id, title, desc, icon string, tier BadgeTier, cat, counter string, goal int) BadgeDef {
	return BadgeDef{ID: id, Title: title, Desc: desc, Icon: icon, Tier: tier, Category: cat, Counter: counter, Goal: goal}
}

var gameBadges = []BadgeDef{
	// Seriya
	b("streak_3", "Uchqun", "3 kun ketma-ket shug'ullaning", "🔥", TierBronze, "streak", "bestStreak", 3),
	b("streak_7", "Bir hafta olovda", "7 kunlik seriya", "🔥", TierSilver, "streak", "bestStreak", 7),
	b("streak_14", "Ikki hafta", "14 kunlik seriya", "🔥", TierSilver, "streak", "bestStreak", 14),
	b("streak_30", "Oy qahramoni", "30 kunlik seriya", "☄️", TierGold, "streak", "bestStreak", 30),
	b("streak_60", "Temir iroda", "60 kunlik seriya", "⚡", TierGold, "streak", "bestStreak", 60),
	b("streak_100", "Yuz kunlik", "100 kunlik seriya", "💯", TierDiamond, "streak", "bestStreak", 100),
	b("streak_200", "To'xtovsiz", "200 kunlik seriya", "🌋", TierDiamond, "streak", "bestStreak", 200),
	b("streak_365", "Yil afsonasi", "365 kunlik seriya", "👑", TierLegend, "streak", "bestStreak", 365),
	b("freeze_1", "Sovuqqon", "Muzlatish seriyangizni saqlab qoldi", "🧊", TierBronze, "streak", "freezeUsed", 1),
	b("comeback", "Qaytish", "Bir haftalik tanaffusdan keyin qayta boshladingiz", "🌱", TierBronze, "streak", "comeback", 1),
	// Testlar
	b("tests_1", "Birinchi qadam", "Birinchi testni topshiring", "🎯", TierBronze, "tests", "tests", 1),
	b("tests_5", "Qizg'in boshlanish", "5 ta test", "📘", TierBronze, "tests", "tests", 5),
	b("tests_10", "O'nlik", "10 ta test", "📗", TierSilver, "tests", "tests", 10),
	b("tests_25", "Chorak yuz", "25 ta test", "📙", TierSilver, "tests", "tests", 25),
	b("tests_50", "Ellik", "50 ta test", "📚", TierGold, "tests", "tests", 50),
	b("tests_100", "Yuzlik", "100 ta test", "🏛️", TierDiamond, "tests", "tests", 100),
	b("tests_250", "Test ustasi", "250 ta test", "🗿", TierDiamond, "tests", "tests", 250),
	b("tests_500", "Test afsonasi", "500 ta test", "🌌", TierLegend, "tests", "tests", 500),
	b("first_1", "Birinchi bo'lib", "Testni guruhda birinchi topshiring", "🥇", TierBronze, "tests", "first", 1),
	b("first_10", "Doim oldinda", "10 marta birinchi topshiring", "🚀", TierGold, "tests", "first", 10),
	// Mahorat
	b("perfect_1", "Mukammal", "Testdan 100% oling", "💎", TierSilver, "mastery", "perfect", 1),
	b("perfect_5", "Beshta mukammal", "5 marta 100%", "💎", TierGold, "mastery", "perfect", 5),
	b("perfect_25", "Xatosiz", "25 marta 100%", "💠", TierDiamond, "mastery", "perfect", 25),
	b("perfect_100", "Benuqson", "100 marta 100%", "🔱", TierLegend, "mastery", "perfect", 100),
	b("excellent_5", "A'lochi", "5 ta testdan 90%+", "⭐", TierBronze, "mastery", "excellent", 5),
	b("excellent_20", "Yulduz", "20 ta testdan 90%+", "🌟", TierSilver, "mastery", "excellent", 20),
	b("excellent_50", "Yulduzlar turkumi", "50 ta testdan 90%+", "✨", TierGold, "mastery", "excellent", 50),
	b("fast_1", "Chaqmoq", "Vaqtning yarmidan kamida 80%+ bilan topshiring", "⚡", TierSilver, "mastery", "fast", 1),
	b("fast_10", "Yashin", "10 marta tez va aniq", "🌩️", TierGold, "mastery", "fast", 10),
	b("subjects_3", "Ko'p qirrali", "3 xil fandan faoliyat", "🧩", TierSilver, "mastery", "subjects", 3),
	b("subjects_5", "Qomusiy", "5 xil fandan faoliyat", "🦉", TierGold, "mastery", "subjects", 5),
	// Jonli
	b("live_1", "Arenaga xush kelibsiz", "Birinchi jonli musobaqa", "🏟️", TierBronze, "live", "live", 1),
	b("live_10", "Arena jangchisi", "10 ta jonli musobaqa", "⚔️", TierSilver, "live", "live", 10),
	b("live_50", "Gladiator", "50 ta jonli musobaqa", "🛡️", TierGold, "live", "live", 50),
	b("podium_1", "Shohsupada", "Jonli musobaqada top-3", "🥉", TierBronze, "live", "podium", 1),
	b("podium_10", "Shohsupa egasi", "10 marta top-3", "🏅", TierGold, "live", "podium", 10),
	b("win_1", "G'olib", "Jonli musobaqada 1-o'rin", "🏆", TierSilver, "live", "liveWin", 1),
	b("win_5", "Chempion", "5 marta 1-o'rin", "🏆", TierGold, "live", "liveWin", 5),
	b("win_25", "Yengilmas", "25 marta 1-o'rin", "🐉", TierLegend, "live", "liveWin", 25),
	// Mashq
	b("practice_10", "Mashqchi", "10 ta mashq", "🏋️", TierBronze, "practice", "practice", 10),
	b("practice_50", "Tinimsiz", "50 ta mashq", "💪", TierSilver, "practice", "practice", 50),
	b("practice_200", "Mashq ustasi", "200 ta mashq", "🦾", TierGold, "practice", "practice", 200),
	b("practice_perfect_10", "Takrorlash — bilim onasi", "Mashqda 10 marta 100%", "🔁", TierSilver, "practice", "practicePerfect", 10),
	b("improve_1", "O'sish", "Mashqda natijani 60% dan 90%+ ga ko'taring", "📈", TierSilver, "practice", "improve", 1),
	b("improve_10", "To'xtamas o'sish", "10 marta natijani ko'taring", "🚀", TierGold, "practice", "improve", 10),
	// Kartalar
	b("cards_1", "Kartochka", "Birinchi flesh-kartalar to'plami", "🃏", TierBronze, "cards", "cards", 1),
	b("cards_10", "Xotira mashqi", "10 marta kartalar takrori", "🧠", TierSilver, "cards", "cards", 10),
	b("cards_50", "Fil xotirasi", "50 marta kartalar takrori", "🐘", TierGold, "cards", "cards", 50),
	// Kurslar (course.go)
	b("course_step_1", "Yo'lga chiqdim", "Kursning birinchi bosqichini o'ting", "🚩", TierBronze, "course", "courseSteps", 1),
	b("course_step_10", "Bosqichma-bosqich", "Kurslarda 10 ta bosqich", "🪜", TierSilver, "course", "courseSteps", 10),
	b("course_step_50", "Cho'qqiga", "Kurslarda 50 ta bosqich", "🧗", TierGold, "course", "courseSteps", 50),
	b("course_step_200", "Marafonchi", "Kurslarda 200 ta bosqich", "🏔️", TierDiamond, "course", "courseSteps", 200),
	b("course_stars_10", "Uch yulduzli", "10 ta bosqichni 100% bilan o'ting", "🌟", TierSilver, "course", "courseStars3", 10),
	b("course_stars_50", "Yulduzlar ovchisi", "50 ta bosqichni 100% bilan o'ting", "💫", TierGold, "course", "courseStars3", 50),
	b("course_1", "Bitiruvchi", "Birinchi kursni to'liq tugating", "🎓", TierGold, "course", "courses", 1),
	b("course_3", "Uch diplom", "3 ta kursni tugating", "📜", TierDiamond, "course", "courses", 3),
	b("course_10", "Professor", "10 ta kursni tugating", "🏛️", TierLegend, "course", "courses", 10),
	// Jamoa
	b("league_1", "Jamoa g'alabasi", "Guruhingiz haftalik ligada 1-o'rin oldi", "🏰", TierGold, "team", "leagueWin", 1),
	b("league_5", "Sulola", "Guruhingiz 5 marta ligada 1-o'rin", "🏯", TierDiamond, "team", "leagueWin", 5),
	b("mvp_1", "Hafta yulduzi", "Guruhda haftaning eng faol o'quvchisi", "🌠", TierSilver, "team", "mvp", 1),
	b("mvp_5", "Guruh tayanchi", "5 marta hafta yulduzi", "🗼", TierGold, "team", "mvp", 5),
	b("goal_1", "Jamoaviy ruh", "Guruh haftalik maqsadiga hissa qo'shing", "🤝", TierBronze, "team", "goal", 1),
	b("goal_10", "Jamoa yuragi", "10 hafta guruh maqsadiga hissa", "❤️‍🔥", TierGold, "team", "goal", 10),
	// Do'stlar (growth.go)
	b("friends_1", "Do'stona", "Do'stingizni guruhga taklif qiling — u test topshirsin", "🤝", TierBronze, "friends", "friends", 1),
	b("friends_5", "Elchi", "5 ta do'stni guruhga olib keling", "📣", TierSilver, "friends", "friends", 5),
	b("friends_15", "Jamoa yig'uvchi", "15 ta do'st", "🧲", TierGold, "friends", "friends", 15),
	b("friends_50", "Xalq sevgani", "50 ta do'st", "🌍", TierLegend, "friends", "friends", 50),
	b("ref_teacher_1", "Targ'ibotchi", "Taklifingiz bilan o'qituvchi TestAI'dan foydalana boshladi", "🎙️", TierGold, "friends", "refTeachers", 1),
	// Daraja
	b("level_5", "Bilimdon", "5-darajaga yeting", "🎓", TierBronze, "level", "level", 5),
	b("level_10", "Ustoz yo'lida", "10-darajaga yeting", "📜", TierSilver, "level", "level", 10),
	b("level_20", "Akademik", "20-darajaga yeting", "🏛️", TierGold, "level", "level", 20),
	b("level_30", "Afsona", "30-darajaga yeting", "🌠", TierLegend, "level", "level", 30),
	// Maxsus
	b("early_5", "Erta qush", "Soat 08:00 gacha 5 marta shug'ullaning", "🐦", TierBronze, "special", "early", 5),
	b("night_5", "Tungi boyqush", "Soat 22:00 dan keyin 5 marta", "🦉", TierBronze, "special", "night", 5),
	b("weekend_10", "Dam olishda ham", "Dam olish kunlari 10 marta", "🏖️", TierSilver, "special", "weekend", 10),
	{ID: "midnight", Title: "Yarim tun olimi", Desc: "Soat 00:00–00:59 da shug'ullaning", Icon: "🌙", Tier: TierSilver, Category: "special", Counter: "midnight", Goal: 1, Secret: true},
	{ID: "navruz", Title: "Navro'z", Desc: "21-mart kuni shug'ullaning", Icon: "🌷", Tier: TierGold, Category: "special", Counter: "navruz", Goal: 1, Secret: true},
	{ID: "newyear", Title: "Yangi yil", Desc: "1-yanvar kuni shug'ullaning", Icon: "🎆", Tier: TierGold, Category: "special", Counter: "newyear", Goal: 1, Secret: true},
	{ID: "independence", Title: "Mustaqillik", Desc: "1-sentabr kuni shug'ullaning", Icon: "🇺🇿", Tier: TierGold, Category: "special", Counter: "independence", Goal: 1, Secret: true},
	{ID: "teachers_day", Title: "Ustozga hurmat", Desc: "1-oktabr — O'qituvchilar kuni shug'ullaning", Icon: "🍎", Tier: TierSilver, Category: "special", Counter: "teachersday", Goal: 1, Secret: true},
	// Imtihonlar (natija darajasi bo'yicha — eng yaxshi natija)
	b("ielts_6", "Band 6.0", "IELTS formatida umumiy 6.0+", "🇬🇧", TierSilver, "exam", "ieltsBest", 60),
	b("ielts_7", "Band 7.0", "IELTS formatida umumiy 7.0+", "🎡", TierGold, "exam", "ieltsBest", 70),
	b("ielts_8", "Band 8.0", "IELTS formatida umumiy 8.0+", "👑", TierDiamond, "exam", "ieltsBest", 80),
	b("sat_1000", "SAT 1000", "SAT formatida 1000+", "🗽", TierSilver, "exam", "satBest", 1000),
	b("sat_1200", "SAT 1200", "SAT formatida 1200+", "🏙️", TierGold, "exam", "satBest", 1200),
	b("sat_1400", "SAT 1400", "SAT formatida 1400+", "🌉", TierDiamond, "exam", "satBest", 1400),
	b("sat_1500", "Ivy darajasi", "SAT formatida 1500+", "🏛️", TierLegend, "exam", "satBest", 1500),
	b("sat_hard", "Qiyin modul", "SAT'da 2-modulning qiyin variantiga o'ting", "🧗", TierSilver, "exam", "satHard", 1),
	b("cert_b", "Sertifikat B", "Milliy sertifikat formatida B (55+)", "📄", TierSilver, "exam", "certBest", 550),
	b("cert_a", "Sertifikat A", "Milliy sertifikat formatida A (65+)", "🏅", TierGold, "exam", "certBest", 650),
	b("cert_aplus", "Sertifikat A+", "Milliy sertifikat formatida A+ (70+)", "💎", TierDiamond, "exam", "certBest", 700),
	b("cefr_b2", "CEFR B2", "Multilevel formatida B2", "🗣️", TierSilver, "exam", "cefrBest", 510),
	b("cefr_c1", "CEFR C1", "Multilevel formatida C1", "🎙️", TierGold, "exam", "cefrBest", 650),
	b("dtm_150", "DTM 150+", "DTM formatida 150 balldan yuqori", "🎓", TierGold, "exam", "dtmBest", 1500),
	b("dtm_170", "Grant darajasi", "DTM formatida 170 balldan yuqori", "🏆", TierDiamond, "exam", "dtmBest", 1700),
	b("speak_1", "Ovozim bor", "Speaking javobini botga yuboring", "🎤", TierBronze, "exam", "speak", 1),
	b("speak_20", "Notiq", "20 ta Speaking javobi", "🎙️", TierGold, "exam", "speak", 20),
	// O'sish va barqarorlik
	b("steady_5", "Barqaror", "Ketma-ket 5 ta test 80%+", "🧱", TierSilver, "growth", "run80Best", 5),
	b("steady_10", "Tog'dek mustahkam", "Ketma-ket 10 ta test 80%+", "⛰️", TierGold, "growth", "run80Best", 10),
	b("steady_25", "Sinmas", "Ketma-ket 25 ta test 80%+", "🗻", TierLegend, "growth", "run80Best", 25),
	b("rise_3", "Yuksalish", "3 ta test ketma-ket oldingisidan yaxshiroq", "📈", TierSilver, "growth", "riseBest", 3),
	b("rise_5", "Raketa", "5 ta test ketma-ket oldingisidan yaxshiroq", "🚀", TierGold, "growth", "riseBest", 5),
	b("subject_10", "Fan bilimdoni", "Bitta fandan 10 marta 90%+", "🔬", TierSilver, "growth", "subjectBest", 10),
	b("subject_30", "Fan ustasi", "Bitta fandan 30 marta 90%+", "🧪", TierDiamond, "growth", "subjectBest", 30),
	b("fullweek_1", "To'liq hafta", "Dushanbadan yakshanbagacha har kuni shug'ullaning", "📅", TierSilver, "growth", "fullWeek", 1),
	b("fullweek_4", "Intizom", "4 ta to'liq hafta", "🗓️", TierGold, "growth", "fullWeek", 4),
	{ID: "comeback_hero", Title: "Qaytish qahramoni", Desc: "Oldingi natijangizdan 30%+ yaxshiroq topshiring", Icon: "🦸", Tier: TierGold, Category: "special", Counter: "leap", Goal: 1, Secret: true},
	{ID: "lucky_7", Title: "Omadli yetti", Desc: "Soat 7:07 da test topshiring", Icon: "🍀", Tier: TierSilver, Category: "special", Counter: "lucky", Goal: 1, Secret: true},
}

var badgeByID = func() map[string]BadgeDef {
	for i := range gameBadges {
		switch gameBadges[i].Counter {
		case "ieltsBest", "certBest", "cefrBest", "dtmBest":
			gameBadges[i].Scale = 10
		}
	}
	m := map[string]BadgeDef{}
	for _, x := range gameBadges {
		m[x.ID] = x
	}
	return m
}()

// counterValue: nishon hisoblagichining joriy qiymati
func (g *Gamer) counterValue(key string) int {
	switch key {
	case "bestStreak":
		return g.BestStreak
	case "level":
		return levelOf(g.XP)
	case "subjects":
		return len(g.Subjects)
	}
	return g.C[key]
}

// ===================== Vaqt =====================

func dayKey(t time.Time) string { return t.In(uzTime).Format("2006-01-02") }

func weekKey(t time.Time) string {
	y, w := t.In(uzTime).ISOWeek()
	return fmt.Sprintf("%d-W%02d", y, w)
}

func daysBetween(a, b string) int {
	ta, e1 := time.ParseInLocation("2006-01-02", a, uzTime)
	tb, e2 := time.ParseInLocation("2006-01-02", b, uzTime)
	if e1 != nil || e2 != nil {
		return 0
	}
	return int(math.Round(tb.Sub(ta).Hours() / 24))
}

// ===================== Hodisa va mukofot =====================

type GameEvent struct {
	Kind     string // test | practice | live | cards | course
	Subject  string
	Pct      int
	Rank     int  // jonli o'yindagi o'rin (1 — g'olib), 0 — noma'lum
	Fast     bool // vaqtning yarmidan kam sarflab, 80%+
	First    bool // guruhda birinchi topshirdi
	Improved bool // mashqda eng yaxshi natija 60% dan past edi, endi 90%+
	PrevPct  int  // o'quvchining oldingi test natijasi (-1 — yo'q)
	// Kurs (course.go): o'tilgan bosqichlar, ulardan 3 yulduzlilari, tayyor XP, kurs tugadi
	Steps      int
	Stars3     int
	XP         int
	CourseDone bool
	// Imtihon natijasi (exam.go) — imtihon nishonlari uchun
	Exam   *ExamScore
	Groups []string
	At     time.Time
}

type BadgeView struct {
	BadgeDef
	At int64 `json:"at,omitempty"`
}

type Gains struct {
	XP         int         `json:"xp"`
	Total      int         `json:"total"`
	Level      int         `json:"level"`
	LevelUp    bool        `json:"levelUp,omitempty"`
	LevelTitle string      `json:"levelTitle"`
	Streak     int         `json:"streak"`
	StreakUp   bool        `json:"streakUp,omitempty"`   // bugun seriya bir kunga oshdi
	FreezeUsed bool        `json:"freezeUsed,omitempty"` // muzlatish ishlatildi
	Badges     []BadgeView `json:"badges"`
}

func (st *Store) gamerLocked(sid string) *Gamer {
	g := st.Data.Gamers[sid]
	if g == nil {
		g = &Gamer{StudentID: sid}
		st.Data.Gamers[sid] = g
	}
	if g.C == nil {
		g.C = map[string]int{}
	}
	if g.Badges == nil {
		g.Badges = map[string]int64{}
	}
	if g.Subjects == nil {
		g.Subjects = map[string]bool{}
	}
	if g.WeekXP == nil {
		g.WeekXP = map[string]int{}
	}
	return g
}

// eventXP: hodisa uchun asosiy XP
func eventXP(ev GameEvent) int {
	switch ev.Kind {
	case "speaking":
		return 5
	case "test":
		xp := 10 + ev.Pct/5 // 10..30
		if ev.Pct == 100 {
			xp += 10
		}
		if ev.Fast {
			xp += 5
		}
		if ev.First {
			xp += 5
		}
		return xp
	case "live":
		xp := 8 + ev.Pct/10
		switch ev.Rank {
		case 1:
			xp += 25
		case 2:
			xp += 15
		case 3:
			xp += 10
		}
		return xp
	case "practice":
		xp := 3 + ev.Pct/20 // 3..8
		if ev.Improved {
			xp += 10
		}
		return xp
	case "cards":
		return 5
	case "course":
		return ev.XP
	}
	return 0
}

// studentGroupsForLocked: o'quvchi a'zo bo'lgan guruhlar ichidan testning guruhlari (bo'lmasa — testning hammasi)
func (st *Store) studentGroupsForLocked(sid string, groupIDs []string) []string {
	out := []string{}
	for _, gid := range groupIDs {
		if st.Data.Memberships[sid][gid] == MemberMember {
			out = append(out, gid)
		}
	}
	if len(out) == 0 && len(groupIDs) == 1 {
		return groupIDs
	}
	return out
}

// awardLocked: hodisani hisobga oladi — XP, seriya, hisoblagichlar, nishonlar. store.mu ushlab turilganda.
func (st *Store) awardLocked(sid string, ev GameEvent) *Gains {
	if sid == "" {
		return nil
	}
	if ev.At.IsZero() {
		ev.At = time.Now()
	}
	g := st.gamerLocked(sid)
	before := levelOf(g.XP)
	gains := &Gains{Badges: []BadgeView{}}
	xp := eventXP(ev)

	// Seriya
	today := dayKey(ev.At)
	gap := 1
	if g.LastDay != "" {
		gap = daysBetween(g.LastDay, today)
	}
	if g.LastDay == "" || gap > 0 {
		xp += 5 // kunning birinchi faoliyati
		switch {
		case g.LastDay == "":
			g.Streak = 1
		case gap == 1:
			g.Streak++
			gains.StreakUp = true
		case gap-1 <= g.Freezes:
			last, _ := time.ParseInLocation("2006-01-02", g.LastDay, uzTime)
			for i := 1; i < gap; i++ {
				g.Frozen = append(g.Frozen, dayKey(last.AddDate(0, 0, i)))
			}
			g.Freezes -= gap - 1
			g.Streak++
			g.C["freezeUsed"]++
			gains.StreakUp, gains.FreezeUsed = true, true
		default:
			if gap >= 8 {
				g.C["comeback"]++
			}
			g.Streak = 1
		}
		g.LastDay = today
		g.Days = append(g.Days, today)
		if len(g.Days) > 120 {
			g.Days = g.Days[len(g.Days)-120:]
		}
		if len(g.Frozen) > 30 {
			g.Frozen = g.Frozen[len(g.Frozen)-30:]
		}
		if g.Streak%7 == 0 && g.Freezes < 2 {
			g.Freezes++
		}
		if g.Streak > g.BestStreak {
			g.BestStreak = g.Streak
		}
	}

	// Hisoblagichlar
	local := ev.At.In(uzTime)
	switch ev.Kind {
	case "test":
		g.C["tests"]++
		if ev.Pct == 100 {
			g.C["perfect"]++
		}
		if ev.Pct >= 90 {
			g.C["excellent"]++
		}
		if ev.Fast {
			g.C["fast"]++
		}
		if ev.First {
			g.C["first"]++
		}
		if ev.PrevPct >= 0 && ev.Pct-ev.PrevPct >= 30 {
			g.C["leap"]++
		}
		if local.Hour() == 7 && local.Minute() == 7 {
			g.C["lucky"]++
		}
	case "live":
		g.C["live"]++
		if ev.Rank == 1 {
			g.C["liveWin"]++
		}
		if ev.Rank >= 1 && ev.Rank <= 3 {
			g.C["podium"]++
		}
	case "practice":
		g.C["practice"]++
		if ev.Pct == 100 {
			g.C["practicePerfect"]++
		}
		if ev.Improved {
			g.C["improve"]++
		}
	case "cards":
		g.C["cards"]++
	case "speaking":
		g.C["speak"]++
	case "course":
		g.C["courseSteps"] += ev.Steps
		g.C["courseStars3"] += ev.Stars3
		if ev.CourseDone {
			g.C["courses"]++
		}
	}
	if h := local.Hour(); h < 8 && h >= 4 {
		g.C["early"]++
	} else if h >= 22 {
		g.C["night"]++
	}
	if wd := local.Weekday(); wd == time.Saturday || wd == time.Sunday {
		g.C["weekend"]++
	}
	if ev.Subject != "" {
		g.Subjects[ev.Subject] = true
	}
	smartCounters(g, ev, local, today)
	if ev.Kind == "test" || ev.Kind == "live" {
		p := ev.Pct
		g.LastPct = &p
	}

	g.XP += xp
	gains.XP = xp
	st.addWeekXPLocked(g, ev.Groups, xp, ev.At)

	// Nishonlar (daraja nishonlari XP qo'shilgach tekshiriladi; nishon XP'si ham daraja beradi)
	for round := 0; round < 3; round++ {
		got := false
		for _, def := range gameBadges {
			if _, ok := g.Badges[def.ID]; ok {
				continue
			}
			if g.counterValue(def.Counter) >= def.Goal {
				at := ev.At.UnixMilli()
				g.Badges[def.ID] = at
				bonus := tierXP[def.Tier]
				g.XP += bonus
				gains.XP += bonus
				st.addWeekXPLocked(g, ev.Groups, bonus, ev.At)
				gains.Badges = append(gains.Badges, BadgeView{BadgeDef: def, At: at})
				got = true
			}
		}
		if !got {
			break
		}
	}

	gains.Total = g.XP
	gains.Level = levelOf(g.XP)
	gains.LevelUp = gains.Level > before
	gains.LevelTitle = levelTitle(gains.Level)
	gains.Streak = g.Streak
	st.touch("gamer", sid)
	return gains
}

// addWeekXPLocked: haftalik liga uchun guruh(lar)ga XP (bir nechta guruh bo'lsa — teng bo'linadi)
func (st *Store) addWeekXPLocked(g *Gamer, groups []string, xp int, at time.Time) {
	if len(groups) == 0 || xp <= 0 {
		return
	}
	wk := weekKey(at)
	share := xp / len(groups)
	if share == 0 {
		share = 1
	}
	for _, gid := range groups {
		g.WeekXP[wk+"|"+gid] += share
	}
	// Eski haftalarni tozalash: faqat joriy va o'tgan hafta qoladi
	prev := weekKey(at.AddDate(0, 0, -7))
	for k := range g.WeekXP {
		if w, _, _ := strings.Cut(k, "|"); w != wk && w != prev {
			delete(g.WeekXP, k)
		}
	}
}

// awardTestLocked: test yoki jonli o'yin natijasi uchun mukofot
func (st *Store) awardTestLocked(t *Test, row ResultRow, rank int, first bool, at time.Time) *Gains {
	prev := -1
	if g := st.Data.Gamers[row.Student.ID]; g != nil && g.LastPct != nil {
		prev = *g.LastPct
	}
	ev := GameEvent{Kind: "test", Subject: t.Subject, Pct: row.Pct, First: first, PrevPct: prev, Exam: row.Exam,
		Groups: st.studentGroupsForLocked(row.Student.ID, t.GroupIDs), At: at}
	if t.Live {
		ev.Kind, ev.Rank = "live", rank
	} else if t.DurationMin > 0 && row.Pct >= 80 && row.Seconds > 0 && row.Seconds*2 < t.DurationMin*60 {
		ev.Fast = true
	}
	return st.awardLocked(row.Student.ID, ev)
}

// ===================== Ko'rinishlar =====================

type GameBadgeState struct {
	BadgeDef
	At       int64 `json:"at,omitempty"`
	Progress int   `json:"progress"`
}

type GameProfile struct {
	XP         int    `json:"xp"`
	Level      int    `json:"level"`
	LevelTitle string `json:"levelTitle"`
	LevelFrom  int    `json:"levelFrom"` // joriy daraja boshlanishi (XP)
	LevelTo    int    `json:"levelTo"`   // keyingi daraja (XP)
	Streak     int    `json:"streak"`
	BestStreak int    `json:"bestStreak"`
	Freezes    int    `json:"freezes"`
	Today      bool   `json:"today"`  // bugun faol bo'lgan
	AtRisk     bool   `json:"atRisk"` // kecha faol, bugun hali yo'q — seriya xavf ostida
	// Days: oxirgi 28 kun (eskisidan yangisiga): "on" | "frozen" | ""
	Days       []string         `json:"days"`
	WeekXP     int              `json:"weekXp"`
	Badges     []GameBadgeState `json:"badges"`
	Categories []struct {
		ID    string `json:"id"`
		Title string `json:"title"`
	} `json:"categories"`
	Earned int `json:"earned"`
}

func (st *Store) gameProfileLocked(sid string, now time.Time) GameProfile {
	g := st.Data.Gamers[sid]
	if g == nil {
		g = &Gamer{StudentID: sid}
	}
	l := levelOf(g.XP)
	p := GameProfile{XP: g.XP, Level: l, LevelTitle: levelTitle(l), LevelFrom: levelXP(l), LevelTo: levelXP(l + 1),
		BestStreak: g.BestStreak, Freezes: g.Freezes, Badges: []GameBadgeState{}}
	today := dayKey(now)
	gap := 0
	if g.LastDay != "" {
		gap = daysBetween(g.LastDay, today)
	}
	// Seriya ko'rinishi: o'tkazib yuborilgan kunlar muzlatishdan ko'p bo'lsa — uzilgan
	switch {
	case g.LastDay == "":
	case gap == 0:
		p.Streak, p.Today = g.Streak, true
	case gap-1 <= g.Freezes:
		p.Streak, p.AtRisk = g.Streak, true
	}
	on := map[string]string{}
	for _, d := range g.Days {
		on[d] = "on"
	}
	for _, d := range g.Frozen {
		if on[d] == "" {
			on[d] = "frozen"
		}
	}
	for i := 27; i >= 0; i-- {
		p.Days = append(p.Days, on[dayKey(now.AddDate(0, 0, -i))])
	}
	wk := weekKey(now)
	for k, v := range g.WeekXP {
		if strings.HasPrefix(k, wk+"|") {
			p.WeekXP += v
		}
	}
	for _, def := range gameBadges {
		s := GameBadgeState{BadgeDef: def, At: g.Badges[def.ID], Progress: min(g.counterValue(def.Counter), def.Goal)}
		if s.At > 0 {
			p.Earned++
		} else if def.Secret {
			s.Desc = "Maxfiy nishon — sharti ochilganda ko'rinadi"
		}
		p.Badges = append(p.Badges, s)
	}
	for _, c := range badgeCategories {
		p.Categories = append(p.Categories, struct {
			ID    string `json:"id"`
			Title string `json:"title"`
		}{c.ID, c.Title})
	}
	return p
}

// ===================== Guruhlar ligasi =====================

type LeagueRow struct {
	Group    Group  `json:"group"`
	XP       int    `json:"xp"`
	Students int    `json:"students"`
	Score    int    `json:"score"` // XP / max(o'quvchilar, 5)
	Rank     int    `json:"rank"`
	Center   string `json:"center,omitempty"`
}

type LeagueMember struct {
	Student Student `json:"student"`
	XP      int     `json:"xp"`
	Streak  int     `json:"streak"`
	Level   int     `json:"level"`
}

type GroupLeague struct {
	Week     string         `json:"week"`
	EndsAt   int64          `json:"endsAt"` // yakun: yakshanba 20:00 (ms)
	Group    LeagueRow      `json:"group"`
	Subject  []LeagueRow    `json:"subject"`          // shu fan bo'yicha barcha guruhlar (top 50 + o'zi)
	Center   []LeagueRow    `json:"center,omitempty"` // markaz ichida
	CenterNm string         `json:"centerName,omitempty"`
	Members  []LeagueMember `json:"members"` // guruh ichida haftalik XP
	Goal     int            `json:"goal"`
	GoalHit  bool           `json:"goalHit"`
	Prev     *LeagueRow     `json:"prev,omitempty"`   // o'tgan hafta natijasi
	PrevOf   int            `json:"prevOf,omitempty"` // o'tgan haftadagi faol guruhlar soni
}

// weekTotalsLocked: hafta bo'yicha guruh XP'lari
func (st *Store) weekTotalsLocked(wk string) map[string]int {
	out := map[string]int{}
	for _, g := range st.Data.Gamers {
		for k, v := range g.WeekXP {
			if w, gid, ok := strings.Cut(k, "|"); ok && w == wk {
				out[gid] += v
			}
		}
	}
	return out
}

func (st *Store) groupStudentCountsLocked() map[string]int {
	out := map[string]int{}
	for _, m := range st.Data.Memberships {
		for gid, s := range m {
			if s == MemberMember {
				out[gid]++
			}
		}
	}
	return out
}

func leagueScore(xp, students int) int {
	if students < 5 {
		students = 5
	}
	return int(math.Round(float64(xp) / float64(students)))
}

// standingsLocked: berilgan guruhlar reytingi (ball kamayishi bo'yicha)
func (st *Store) standingsLocked(groups []Group, totals, counts map[string]int) []LeagueRow {
	rows := []LeagueRow{}
	for _, g := range groups {
		n := counts[g.ID]
		if n == 0 {
			n = g.Students
		}
		rows = append(rows, LeagueRow{Group: g, XP: totals[g.ID], Students: n, Score: leagueScore(totals[g.ID], n)})
	}
	sort.SliceStable(rows, func(i, j int) bool {
		if rows[i].Score != rows[j].Score {
			return rows[i].Score > rows[j].Score
		}
		return rows[i].XP > rows[j].XP
	})
	for i := range rows {
		rows[i].Rank = i + 1
		if i > 0 && rows[i].Score == rows[i-1].Score && rows[i].XP == rows[i-1].XP {
			rows[i].Rank = rows[i-1].Rank
		}
	}
	return rows
}

// leagueGroupsLocked: ligada qatnashadigan guruhlar — faol sinf guruhlari
func (st *Store) leagueGroupsLocked(filter func(Group) bool) []Group {
	out := []Group{}
	for _, g := range st.Data.Groups {
		if g.Inactive || g.Staff || !filter(g) {
			continue
		}
		out = append(out, g)
	}
	return out
}

// anonGroupName: begona guruh uchun barqaror, lekin nomini oshkor qilmaydigan belgi
func anonGroupName(g Group) string {
	h := uint32(2166136261)
	for _, c := range []byte(g.ID) {
		h = (h ^ uint32(c)) * 16777619
	}
	animals := []string{"Burgutlar", "Lochinlar", "Sherlar", "Yo'lbarslar", "Bo'rilar", "Qoplonlar", "Laylaklar", "Delfinlar", "Ayiqlar", "Tulporlar", "Shunqorlar", "Bulbullar"}
	return fmt.Sprintf("%s #%d", animals[h%uint32(len(animals))], h%900+100)
}

// leagueNameLocked: begona guruhning ligadagi nomi — markazi ruxsat bergan bo'lsa "Markaz · Fan", aks holda taxallus
func (st *Store) leagueNameLocked(g Group) (name, center string) {
	if c := st.centerOfGroupLocked(g.ID); c != nil && c.LeaguePublic {
		name = c.Name
		if g.Subject != "" {
			name += " · " + g.Subject
		}
		return name, c.Name
	}
	return anonGroupName(g), ""
}

// maskLeagueLocked: o'zimizniki bo'lmagan guruhlarning nomi va ID'si (Telegram chat ID) yashiriladi.
// Bir markazning bir nechta guruhi bo'lsa — "#2", "#3" bilan ajratiladi.
func (st *Store) maskLeagueLocked(rows []LeagueRow, mine map[string]bool) {
	seen := map[string]int{}
	for i := range rows {
		r := &rows[i]
		if mine[r.Group.ID] {
			continue
		}
		name, center := st.leagueNameLocked(r.Group)
		if center != "" {
			seen[name]++
			if n := seen[name]; n > 1 {
				name = fmt.Sprintf("%s #%d", name, n)
			}
		}
		r.Group = Group{ID: fmt.Sprintf("x%d", i+1), Name: name, Subject: r.Group.Subject}
		r.Center = center
	}
}

func groupGoal(g Group, students int) int {
	if g.WeekGoal > 0 {
		return g.WeekGoal
	}
	goal := students * 40
	if goal < 150 {
		goal = 150
	}
	return goal
}

// weekEnd: haftalik liga yakuni — shu haftaning yakshanbasi, 20:00 (Toshkent)
func weekEnd(now time.Time) time.Time {
	l := now.In(uzTime)
	wd := int(l.Weekday())
	add := (7 - wd) % 7
	d := time.Date(l.Year(), l.Month(), l.Day(), 20, 0, 0, 0, uzTime).AddDate(0, 0, add)
	return d
}

func (st *Store) groupLeagueLocked(gid string, now time.Time) (GroupLeague, bool) {
	grp, ok := st.groupLocked(gid)
	if !ok {
		return GroupLeague{}, false
	}
	wk := weekKey(now)
	totals := st.weekTotalsLocked(wk)
	counts := st.groupStudentCountsLocked()
	out := GroupLeague{Week: wk, EndsAt: weekEnd(now).UnixMilli(), Subject: []LeagueRow{}, Members: []LeagueMember{}}

	subj := st.standingsLocked(st.leagueGroupsLocked(func(g Group) bool { return g.Subject != "" && g.Subject == grp.Subject }), totals, counts)
	if grp.Subject == "" {
		subj = st.standingsLocked([]Group{grp}, totals, counts)
	}
	for _, r := range subj {
		if r.Group.ID == gid {
			out.Group = r
		}
	}
	// Faol guruhlar (XP > 0) va o'zi; ko'pi bilan 50
	trim := []LeagueRow{}
	for _, r := range subj {
		if (r.XP > 0 && len(trim) < 50) || r.Group.ID == gid {
			trim = append(trim, r)
		}
	}
	out.Subject = trim
	// Boshqa tashkilotlarning guruhlari: nomi va ID'si (Telegram chat ID) ko'rsatilmaydi
	mine := map[string]bool{gid: true}
	if c := st.centerOfGroupLocked(gid); c != nil {
		for _, cg := range c.Groups {
			mine[cg.GroupID] = true
		}
	}
	st.maskLeagueLocked(out.Subject, mine)
	if c := st.centerOfGroupLocked(gid); c != nil && !grp.Staff {
		in := map[string]bool{}
		for _, cg := range c.Groups {
			in[cg.GroupID] = true
		}
		out.Center = st.standingsLocked(st.leagueGroupsLocked(func(g Group) bool { return in[g.ID] }), totals, counts)
		out.CenterNm = c.Name
	}
	key := wk + "|" + gid
	for sid, g := range st.Data.Gamers {
		if v := g.WeekXP[key]; v > 0 {
			s, ok := st.studentLocked(sid)
			if !ok {
				continue
			}
			out.Members = append(out.Members, LeagueMember{Student: s, XP: v, Streak: g.Streak, Level: levelOf(g.XP)})
		}
	}
	sort.Slice(out.Members, func(i, j int) bool {
		if out.Members[i].XP != out.Members[j].XP {
			return out.Members[i].XP > out.Members[j].XP
		}
		return out.Members[i].Student.Name < out.Members[j].Student.Name
	})
	out.Goal = groupGoal(grp, out.Group.Students)
	out.GoalHit = totals[gid] >= out.Goal
	// O'tgan hafta
	pwk := weekKey(now.AddDate(0, 0, -7))
	ptot := st.weekTotalsLocked(pwk)
	if ptot[gid] > 0 {
		prev := st.standingsLocked(st.leagueGroupsLocked(func(g Group) bool { return g.Subject == grp.Subject }), ptot, counts)
		for _, r := range prev {
			if r.Group.ID == gid {
				r := r
				out.Prev = &r
			}
			if r.XP > 0 {
				out.PrevOf++
			}
		}
	}
	return out, true
}

// ===================== Haftalik yakun va eslatmalar =====================

// gameTickLocked: guruh maqsadlari, haftalik liga yakuni va seriya eslatmalari.
// Scheduler har daqiqada chaqiradi; har ish bir marta bajariladi (holat diskka yoziladi).
func (s *Server) gameTick(now time.Time) {
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	st := s.store
	wk := weekKey(now)
	local := now.In(uzTime)

	// 1. Guruh maqsadi yetildi — tabrik (haftasiga bir marta)
	totals := st.weekTotalsLocked(wk)
	counts := st.groupStudentCountsLocked()
	for i := range st.Data.Groups {
		g := &st.Data.Groups[i]
		if g.Inactive || g.Staff || g.GoalHit == wk {
			continue
		}
		goal := groupGoal(*g, counts[g.ID])
		if totals[g.ID] < goal || totals[g.ID] == 0 {
			continue
		}
		g.GoalHit = wk
		key := wk + "|" + g.ID
		n := 0
		for sid, gm := range st.Data.Gamers {
			if gm.WeekXP[key] > 0 {
				gm.C["goal"]++
				st.checkBadgesLocked(gm, now)
				st.touch("gamer", sid)
				n++
			}
		}
		s.bot.recordAndSend([]string{g.ID}, "game_goal", fmt.Sprintf(
			"🎉 Guruh haftalik maqsadiga yetdi: %d / %d XP!\n%d kishi hissa qo'shdi — hammaga «Jamoaviy ruh» 🤝\nHafta oxirigacha yana XP yig'ib, ligada yuqoriga chiqing!", totals[g.ID], goal, n),
			"🏆 Liga", s.bot.leagueLink(g.ID))
		_ = st.save()
	}

	// 2. Haftalik liga yakuni: yakshanba 20:00 dan keyin, shu hafta uchun bir marta
	if local.Weekday() == time.Sunday && local.Hour() >= 20 && st.Data.LeagueDone != wk {
		st.Data.LeagueDone = wk
		s.finishLeagueLocked(wk, totals, counts, now)
		_ = st.save()
	}
	// Viloyatlar reytingi — liga bilan bir vaqtda (region.go)
	if local.Weekday() == time.Sunday && local.Hour() >= 20 && st.Data.RegionDone != wk {
		st.Data.RegionDone = wk
		s.finishRegionsLocked(now)
		_ = st.save()
	}

	// 3. Seriya eslatmasi: 19:00–21:59, kecha faol bo'lib, bugun hali yo'q
	if h := local.Hour(); h >= 19 && h < 22 {
		today := dayKey(now)
		for sid, g := range st.Data.Gamers {
			if g.Streak < 2 || g.Remind == today || daysBetween(g.LastDay, today) != 1 {
				continue
			}
			stu, ok := st.studentLocked(sid)
			if !ok || stu.TgID == 0 {
				continue
			}
			g.Remind = today
			st.touch("gamer", sid)
			extra := ""
			if g.Freezes > 0 {
				extra = fmt.Sprintf("\n🧊 Muzlatish: %d ta (kerak bo'lsa seriyani o'zi saqlaydi).", g.Freezes)
			}
			if s.bot.tg != nil {
				s.bot.tg.Post(stu.TgID, PrioBulk, fmt.Sprintf(
					"🔥 %s, %d kunlik seriyangiz bugun uzilib qolmasin!\nBitta mashq yoki test kifoya — 2 daqiqa.%s", stu.Name, g.Streak, extra),
					"⚡ Mashq qilish", s.bot.miniAppLink+"?startapp=achievements")
			}
		}
	}
}

// checkBadgesLocked: tashqi hisoblagich o'zgargach (liga, maqsad) nishonlarni tekshiradi
func (st *Store) checkBadgesLocked(g *Gamer, now time.Time) []BadgeView {
	if g.Badges == nil {
		g.Badges = map[string]int64{}
	}
	out := []BadgeView{}
	for _, def := range gameBadges {
		if _, ok := g.Badges[def.ID]; ok {
			continue
		}
		if g.counterValue(def.Counter) >= def.Goal {
			g.Badges[def.ID] = now.UnixMilli()
			g.XP += tierXP[def.Tier]
			out = append(out, BadgeView{BadgeDef: def, At: now.UnixMilli()})
		}
	}
	return out
}

func (s *Server) finishLeagueLocked(wk string, totals, counts map[string]int, now time.Time) {
	st := s.store
	// Fan ligalari
	bySubj := map[string][]Group{}
	for _, g := range st.leagueGroupsLocked(func(g Group) bool { return g.Subject != "" }) {
		bySubj[g.Subject] = append(bySubj[g.Subject], g)
	}
	place := map[string]string{} // guruh -> xabar qatori
	winners := map[string]bool{}
	champ := map[string]string{} // fan -> g'olib markaz nomi (faqat ochiq markazlar)
	for subj, gs := range bySubj {
		rows := st.standingsLocked(gs, totals, counts)
		active := 0
		for _, r := range rows {
			if r.XP > 0 {
				active++
			}
		}
		for _, r := range rows {
			if r.XP == 0 {
				continue
			}
			medal := ""
			switch r.Rank {
			case 1:
				medal = "🥇 "
			case 2:
				medal = "🥈 "
			case 3:
				medal = "🥉 "
			}
			place[r.Group.ID] = fmt.Sprintf("%s«%s» ligasi: %d-o'rin (%d guruh orasida), %d ball", medal, subj, r.Rank, active, r.Score)
			if r.Rank == 1 && active >= 3 {
				winners[r.Group.ID] = true
				if _, c := st.leagueNameLocked(r.Group); c != "" {
					champ[subj] = c
				}
			}
		}
	}
	// Markaz ligalari
	cplace := map[string]string{}
	for _, c := range st.Data.Centers {
		in := map[string]bool{}
		for _, cg := range c.Groups {
			in[cg.GroupID] = true
		}
		rows := st.standingsLocked(st.leagueGroupsLocked(func(g Group) bool { return in[g.ID] }), totals, counts)
		if len(rows) < 2 {
			continue
		}
		for _, r := range rows {
			if r.XP > 0 {
				cplace[r.Group.ID] = fmt.Sprintf("🏫 «%s» markazida: %d-o'rin (%d guruh)", c.Name, r.Rank, len(rows))
				if r.Rank == 1 && len(rows) >= 3 {
					winners[r.Group.ID] = true
				}
			}
		}
	}
	// Har guruhga: o'rni va haftaning top-3 o'quvchisi; g'olib guruh a'zolariga nishon; MVP
	for _, g := range st.leagueGroupsLocked(func(Group) bool { return true }) {
		if totals[g.ID] == 0 {
			continue
		}
		key := wk + "|" + g.ID
		type mx struct {
			sid  string
			name string
			xp   int
		}
		ms := []mx{}
		for sid, gm := range st.Data.Gamers {
			if v := gm.WeekXP[key]; v > 0 {
				s, _ := st.studentLocked(sid)
				ms = append(ms, mx{sid, s.Name, v})
			}
		}
		sort.Slice(ms, func(i, j int) bool { return ms[i].xp > ms[j].xp })
		var sb strings.Builder
		fmt.Fprintf(&sb, "🏁 Haftalik liga yakunlandi!\n\n")
		if p := place[g.ID]; p != "" {
			sb.WriteString(p + "\n")
		}
		if p := cplace[g.ID]; p != "" {
			sb.WriteString(p + "\n")
		}
		if c := champ[g.Subject]; c != "" && !winners[g.ID] {
			fmt.Fprintf(&sb, "🏆 «%s» ligasi g'olibi: %s\n", g.Subject, c)
		}
		fmt.Fprintf(&sb, "Guruh XP: %d\n", totals[g.ID])
		if len(ms) > 0 {
			sb.WriteString("\n⭐ Haftaning eng faollari:\n")
			medals := []string{"🥇", "🥈", "🥉"}
			for i := 0; i < len(ms) && i < 3; i++ {
				fmt.Fprintf(&sb, "%s %s — %d XP\n", medals[i], ms[i].name, ms[i].xp)
			}
		}
		if len(ms) >= 3 {
			gm := st.gamerLocked(ms[0].sid)
			gm.C["mvp"]++
			st.checkBadgesLocked(gm, now)
			st.touch("gamer", ms[0].sid)
		}
		if winners[g.ID] {
			sb.WriteString("\n🏰 Guruhingiz ligada 1-o'rin! Hissa qo'shgan har bir a'zoga «Jamoa g'alabasi» nishoni.")
			for _, m := range ms {
				gm := st.gamerLocked(m.sid)
				gm.C["leagueWin"]++
				st.checkBadgesLocked(gm, now)
				st.touch("gamer", m.sid)
			}
		}
		sb.WriteString("\n\nYangi hafta boshlandi — har kim 0 dan. Oldinga! 💪")
		s.bot.recordAndSend([]string{g.ID}, "game_league", sb.String(), "🏆 Liga jadvali", s.bot.leagueLink(g.ID))
	}
}

// ===================== Backfill =====================

// backfillGameLocked: gamifikatsiya qo'shilishidan oldingi faoliyatni (natijalar, mashq, kartalar)
// bir marta qayta o'ynaydi — mavjud o'quvchilar XP, seriya va nishonlarsiz qolmasin.
func (st *Store) backfillGameLocked() {
	if len(st.Data.Gamers) > 0 || st.Data.GameBackfilled {
		return
	}
	type item struct {
		at  int64
		sid string
		fn  func()
	}
	items := []item{}
	for i := range st.Data.Tests {
		t := &st.Data.Tests[i]
		if t.Mode == ModeCards {
			continue
		}
		rows := st.Data.Results[t.ID]
		for ri, row := range rows {
			at := testDate(*t)
			if s := st.Data.Sessions[t.ID+":"+row.Student.ID]; s != nil && s.FinishedAt != nil {
				at = *s.FinishedAt
			}
			if at == 0 {
				continue
			}
			row, rank := row, ri+1
			items = append(items, item{at, row.Student.ID, func() {
				st.awardTestLocked(t, row, rank, false, time.UnixMilli(at))
			}})
		}
	}
	for _, p := range st.Data.Practice {
		if p.LastAt == 0 {
			continue
		}
		p := p
		subj := ""
		var groups []string
		for _, t := range st.Data.Tests {
			if t.ID == p.TestID {
				subj, groups = t.Subject, t.GroupIDs
			}
		}
		items = append(items, item{p.LastAt, p.StudentID, func() {
			st.awardLocked(p.StudentID, GameEvent{Kind: "practice", Subject: subj, Pct: p.Best,
				Groups: st.studentGroupsForLocked(p.StudentID, groups), At: time.UnixMilli(p.LastAt)})
		}})
	}
	for _, c := range st.Data.Cards {
		if c.LastAt == 0 {
			continue
		}
		c := c
		items = append(items, item{c.LastAt, c.StudentID, func() {
			st.awardLocked(c.StudentID, GameEvent{Kind: "cards", At: time.UnixMilli(c.LastAt)})
		}})
	}
	sort.SliceStable(items, func(i, j int) bool { return items[i].at < items[j].at })
	for _, it := range items {
		it.fn()
	}
	st.Data.GameBackfilled = true
	_ = st.save()
}

// ===================== API =====================

// GET /api/me/game — o'quvchining gamifikatsiya profili va guruhlari ligadagi o'rni
func (s *Server) handleMyGame(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	_, member := s.myGroups(me)
	now := time.Now()
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	p := s.store.gameProfileLocked(me.StudentID, now)
	type gl struct {
		Group   Group `json:"group"`
		Rank    int   `json:"rank"`
		Of      int   `json:"of"`
		Score   int   `json:"score"`
		XP      int   `json:"xp"`
		Goal    int   `json:"goal"`
		GoalHit bool  `json:"goalHit"`
		MyXP    int   `json:"myXp"`
	}
	leagues := []gl{}
	g := s.store.Data.Gamers[me.StudentID]
	for _, grp := range member {
		lg, ok := s.store.groupLeagueLocked(grp.ID, now)
		if !ok {
			continue
		}
		x := gl{Group: grp, Rank: lg.Group.Rank, Of: len(lg.Subject), Score: lg.Group.Score, XP: lg.Group.XP, Goal: lg.Goal, GoalHit: lg.GoalHit}
		if g != nil {
			x.MyXP = g.WeekXP[lg.Week+"|"+grp.ID]
		}
		leagues = append(leagues, x)
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": p, "leagues": leagues})
}

// GET /api/groups/{id}/league — guruh a'zosi yoki admini
func (s *Server) handleGroupLeague(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	gs := s.groupsByID([]string{id})
	if len(gs) == 0 {
		writeErr(w, http.StatusNotFound, "Guruh topilmadi")
		return
	}
	if s.members.Status(gs[0], identityFrom(r)) == MemberNone {
		writeErr(w, http.StatusForbidden, "Siz bu guruh a'zosi emassiz")
		return
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	lg, ok := s.store.groupLeagueLocked(id, time.Now())
	if !ok {
		writeErr(w, http.StatusNotFound, "Guruh topilmadi")
		return
	}
	writeJSON(w, http.StatusOK, lg)
}

// GET /api/students/{id}/game — o'qituvchi o'quvchi profilini ko'radi (o'quvchining o'zi ham)
func (s *Server) handleStudentGame(w http.ResponseWriter, r *http.Request) {
	sid := r.PathValue("id")
	me := identityFrom(r)
	if sid != me.StudentID {
		s.store.mu.RLock()
		stGroups := s.store.GetStudentGroups(sid)
		s.store.mu.RUnlock()
		if s.roleIn(me, stGroups) != MemberAdmin {
			writeErr(w, http.StatusForbidden, "Ruxsat yo'q")
			return
		}
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	writeJSON(w, http.StatusOK, s.store.gameProfileLocked(sid, time.Now()))
}

// StartGameScheduler: har daqiqada gameTick
func (s *Server) StartGameScheduler() {
	go func() {
		t := time.NewTicker(time.Minute)
		for now := range t.C {
			s.gameTick(now)
			s.crmTick(now)
			s.growthTick(now)
		}
	}()
}

// demoGameLocked: faqat demo (DEV_AUTH) — bir nechta o'quvchiga so'nggi haftalardagi faollikni simulyatsiya qiladi,
// ekranlar bo'sh ko'rinmasin.
func (st *Store) demoGameLocked() {
	r := Mulberry32(7)
	now := time.Now()
	groupOf := func(sid string) []string {
		out := []string{}
		for gid, s := range st.Data.Memberships[sid] {
			if s == MemberMember {
				out = append(out, gid)
			}
		}
		sort.Strings(out)
		if len(out) > 1 {
			out = out[:1]
		}
		return out
	}
	for i, s := range st.Data.Students {
		if i >= 40 || !strings.HasPrefix(s.ID, "s") {
			continue
		}
		delete(st.Data.Gamers, s.ID) // tartib: eskisidan yangisiga — backfill bilan aralashmasin
		days := 3 + int(r()*20)
		if s.ID == "s1" {
			days = 23
		}
		for d := days; d >= 0; d-- {
			if s.ID != "s1" && r() < 0.25 {
				continue
			}
			at := now.AddDate(0, 0, -d).Add(-time.Duration(r()*5) * time.Hour)
			if d == 0 && at.After(now) {
				at = now
			}
			kind := []string{"practice", "practice", "test", "cards", "live"}[int(r()*5)]
			ev := GameEvent{Kind: kind, Subject: []string{"Matematika", "Fizika", "Ingliz tili", "Kimyo"}[int(r()*4)],
				Pct: 40 + int(r()*61), Rank: 1 + int(r()*6), PrevPct: -1, Groups: groupOf(s.ID), At: at}
			if ev.Pct > 95 {
				ev.Pct = 100
			}
			st.awardLocked(s.ID, ev)
		}
	}
}

// smartCounters: oddiy sanoqdan tashqari nishonlar — imtihon darajasi, barqarorlik, o'sish, fan mahorati,
// to'liq hafta va bayram kunlari. awardLocked ichida (g.LastPct yangilanishidan oldin) chaqiriladi.
func smartCounters(g *Gamer, ev GameEvent, local time.Time, today string) {
	maxC := func(k string, v int) {
		if v > g.C[k] {
			g.C[k] = v
		}
	}
	if ev.Kind == "test" {
		// Barqarorlik: ketma-ket 80%+
		if ev.Pct >= 80 {
			g.C["run80"]++
		} else {
			g.C["run80"] = 0
		}
		maxC("run80Best", g.C["run80"])
		// O'sish: har test oldingisidan yaxshiroq
		if ev.PrevPct >= 0 && ev.Pct > ev.PrevPct {
			g.C["rise"]++
		} else {
			g.C["rise"] = 0
		}
		maxC("riseBest", g.C["rise"])
		// Fan mahorati: bitta fandan 90%+ lar soni
		if ev.Subject != "" && ev.Pct >= 90 {
			k := "sx:" + ev.Subject
			g.C[k]++
			maxC("subjectBest", g.C[k])
		}
	}
	if es := ev.Exam; es != nil && es.Score != nil && !es.Pending {
		sc := *es.Score
		switch es.Format {
		case FmtIELTS:
			maxC("ieltsBest", int(math.Round(sc*10)))
		case FmtSAT:
			maxC("satBest", int(sc))
			for _, p := range es.Parts {
				if p.Route == "hard" {
					g.C["satHard"] = 1
				}
			}
		case FmtCert:
			maxC("certBest", int(math.Round(sc*10)))
		case FmtCEFR:
			maxC("cefrBest", int(math.Round(sc*10)))
		case FmtDTM:
			maxC("dtmBest", int(math.Round(sc*10)))
		}
	}
	// Vaqt va sana
	if local.Hour() == 0 {
		g.C["midnight"]++
	}
	switch local.Format("01-02") {
	case "03-21":
		g.C["navruz"]++
	case "01-01":
		g.C["newyear"]++
	case "09-01":
		g.C["independence"]++
	case "10-01":
		g.C["teachersday"]++
	}
	// To'liq hafta: yakshanba kuni dushanbadan beri har kuni faol (g.Days bugungi kunni ham o'z ichiga oladi)
	if local.Weekday() == time.Sunday && g.C["fullWeekAt"] != dayNum(today) {
		ok := true
		for i := 1; i <= 6; i++ {
			if !containsStr(g.Days, dayKey(local.AddDate(0, 0, -i))) && !containsStr(g.Frozen, dayKey(local.AddDate(0, 0, -i))) {
				ok = false
				break
			}
		}
		if ok && containsStr(g.Days, today) {
			g.C["fullWeek"]++
			g.C["fullWeekAt"] = dayNum(today)
		}
	}
}

// dayNum: "2026-12-13" -> 20261213
func dayNum(d string) int {
	n := 0
	for _, r := range d {
		if r >= '0' && r <= '9' {
			n = n*10 + int(r-'0')
		}
	}
	return n
}
