package main

type Role string

const (
	RoleTeacher Role = "teacher"
	RoleStudent Role = "student"
)

type TestStatus string

const (
	StatusActive    TestStatus = "active"
	StatusFinished  TestStatus = "finished"
	StatusDraft     TestStatus = "draft"
	StatusScheduled TestStatus = "scheduled"
)

type TestMode string

const (
	ModeQuestions TestMode = "questions"
	ModeSheet     TestMode = "sheet"
	// Flesh-kartalar to'plami: baholanmaydi, butunlay brauzerda ishlaydi
	ModeCards TestMode = "cards"
)

// Group — bot qo'shilgan Telegram guruhi (= kurs)
type Group struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// Guruh fani. Bo'sh — admin hali tanlamagan (test yaratishdan oldin tanlanishi shart)
	Subject  string `json:"subject"`
	Students int    `json:"students"`
	TgChatID int64  `json:"tgChatId,omitempty"`
	// Bot guruhdan chiqarilgan bo'lsa true
	Inactive bool `json:"inactive,omitempty"`
	// Guruh bepul sinovni olgan (bir marta beriladi)
	TrialUsed bool `json:"trialUsed,omitempty"`
	// O'quv markaz xodimlari guruhi (sinf guruhi emas: test chiqarilmaydi) — center.go
	Staff bool `json:"staff,omitempty"`
	// /test_ishlaylik chegarasi: 0 — avtomatik (askThreshold jadvali), 1..100 — o'quvchilarning
	// shu foizi so'rasa ovoz berish boshlanadi, -1 — o'quvchilar so'rovi o'chirilgan (faqat admin)
	AskPct int `json:"askPct,omitempty"`
	// Gamifikatsiya: haftalik jamoaviy XP maqsadi (0 — avtomatik) va maqsad yetilgan hafta
	WeekGoal int    `json:"weekGoal,omitempty"`
	GoalHit  string `json:"goalHit,omitempty"`
	// Viloyat reytingi (region.go): viloyat kodi va admin roziligi
	Region       string `json:"region,omitempty"`
	RegionRating bool   `json:"regionRating,omitempty"`
	// "channel" — Telegram kanali (a'zolar yozmaydi: kurs va testlar e'lon posti tugmasi orqali ochiladi)
	Kind string `json:"kind,omitempty"`
	// Bot shu guruhga yozadigan til: "" yoki "uz" — o'zbekcha, "ru" — ruscha (i18n.go)
	Lang string `json:"lang,omitempty"`
}

type Test struct {
	ID          string     `json:"id"`
	Title       string     `json:"title"`
	Subject     string     `json:"subject"`
	GroupIDs    []string   `json:"groupIds"`
	Questions   int        `json:"questions"`
	DurationMin int        `json:"durationMin"`
	Status      TestStatus `json:"status"`
	Submitted   int        `json:"submitted"`
	Total       int        `json:"total"`
	Avg         *int       `json:"avg,omitempty"`
	ClosesAt    string     `json:"closesAt,omitempty"`
	StartedAt   *int64     `json:"startedAt,omitempty"`
	ScheduledAt *int64     `json:"scheduledAt,omitempty"`
	FinishedAt  *int64     `json:"finishedAt,omitempty"`
	Mode        TestMode   `json:"mode"`
	AntiCheat   bool       `json:"antiCheat"`
	Mine        bool       `json:"mine,omitempty"`
	// Guruh kutubxonasida: o'quvchi istalgan vaqtda mashq qiladi (reytingga ta'sir qilmaydi)
	Library bool `json:"library,omitempty"`
	// Jonli musobaqa: savollar hamma uchun bir vaqtda, har savolga LiveSec soniya
	Live    bool `json:"live,omitempty"`
	LiveSec int  `json:"liveSec,omitempty"`
	// Jonli musobaqa sozlamalari: har savoldan keyin o'zi davom etadi (LiveNext), natija ko'rsatilish
	// vaqti (LiveRevealSec), o'quvchi javob berishi bilan to'g'ri/noto'g'riligini ko'radi (LiveInstant),
	// aniq vaqtda o'zi boshlanadi (LiveStartAt, ms)
	LiveNext      bool   `json:"liveNext,omitempty"`
	LiveRevealSec int    `json:"liveRevealSec,omitempty"`
	LiveInstant   bool   `json:"liveInstant,omitempty"`
	LiveStartAt   *int64 `json:"liveStartAt,omitempty"`
	// Muddatli test: o'quvchi shu vaqtgacha istalgan paytda boshlaydi, har kimga DurationMin daqiqa
	DeadlineAt *int64 `json:"deadlineAt,omitempty"`
	// Muddatdan oldingi eslatma yuborilgan
	Reminded bool `json:"reminded,omitempty"`
	// Guruh o'zi tanlagan (/test_ishlaylik) musobaqa: o'qituvchisiz, o'zi boshlanadi va davom etadi
	LiveAuto bool `json:"liveAuto,omitempty"`
	// Obunaning oylik test limitidan hisoblangan (bir marta)
	Charged bool `json:"charged,omitempty"`
	// Imtihon formati (exam.go): dtm | cert | ielts | cefr; bo'limlar va savollar kitobchasi (rasmlar)
	Format   ExamFormat    `json:"format,omitempty"`
	Sections []ExamSection `json:"sections,omitempty"`
	Booklet  []string      `json:"booklet,omitempty"`
	// IELTS: "general" — General Training (Reading jadvali boshqacha); bo'sh — Academic
	Track string `json:"track,omitempty"`
	// Tayyor testlar bazasidan o'zgartirilmasdan olingan: Rasch shu testni olgan barcha guruhlar bilan birga
	CatalogID string `json:"catalogId,omitempty"`
	// Chaqiruvga ochiq (challenge.go): o'quvchilar guruhdan tashqaridagi do'stlariga yubora oladi
	Shareable bool `json:"shareable,omitempty"`
}

// CardStat — o'quvchining flesh-kartalardagi o'rganish holati (o'qituvchi tahlili uchun)
type CardStat struct {
	TestID    string         `json:"testId"`
	StudentID string         `json:"studentId"`
	Known     []string       `json:"known"`          // o'rganilgan karta ID lari
	Hard      map[string]int `json:"hard,omitempty"` // karta ID -> "takrorlash" bosilgan marta
	Opens     int            `json:"opens"`          // nechta sessiya
	LastAt    int64          `json:"lastAt"`
}

// PracticeStat — o'quvchining kutubxona testidagi mashq natijalari
type PracticeStat struct {
	TestID    string `json:"testId"`
	StudentID string `json:"studentId"`
	Attempts  int    `json:"attempts"`
	Best      int    `json:"best"` // eng yaxshi foiz
	Last      int    `json:"last"` // oxirgi urinish foizi
	LastAt    int64  `json:"lastAt"`
}

// EndsAt: test avtomat yopiladigan vaqt (ms), boshlanmagan bo'lsa 0
func (t Test) EndsAt() int64 {
	if t.StartedAt == nil {
		return 0
	}
	if t.DeadlineAt != nil {
		return *t.DeadlineAt
	}
	return *t.StartedAt + int64(t.DurationMin)*60000
}

// EndsAtFor: o'quvchining shaxsiy tugash vaqti. Muddatli testda — o'zi boshlagandan DurationMin,
// lekin muddatdan oshmaydi; oddiy testda — hamma uchun bir xil (EndsAt).
func (t Test) EndsAtFor(sess *ExamSession) int64 {
	if t.DeadlineAt == nil || sess == nil {
		return t.EndsAt()
	}
	if own := sess.StartedAt + int64(t.DurationMin)*60000; own < *t.DeadlineAt {
		return own
	}
	return *t.DeadlineAt
}

type SheetInfo struct {
	ImageURL string `json:"imageUrl"`
	Keys     []int  `json:"keys"`
}

type SafeSheetInfo struct {
	ImageURL string `json:"imageUrl"`
	Count    int    `json:"count"`
}

type Student struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	GroupID string `json:"groupId"`
	TgID    int64  `json:"tgId,omitempty"`
}

// ParentInvite — o'quvchiga ota-onani ulash havolasining maxfiy kodi (Student ichida emas: reyting qatorlarida ko'rinib qolmasin)
type ParentInvite struct {
	StudentID string `json:"studentId"`
	Code      string `json:"code"`
}

// ParentLink — ota-onaning Telegram'i o'quvchiga ulangan: natija va haftalik hisobot yuboriladi
type ParentLink struct {
	ParentTg   int64  `json:"parentTg"`
	StudentID  string `json:"studentId"`
	ParentName string `json:"parentName"`
	LinkedAt   int64  `json:"linkedAt"`
	LastWeek   string `json:"lastWeek,omitempty"` // oxirgi yuborilgan haftalik hisobot kaliti (2026-W49)
}

type ResultRow struct {
	Student Student `json:"student"`
	Correct int     `json:"correct"`
	Total   int     `json:"total"`
	Pct     int     `json:"pct"`
	Seconds int     `json:"seconds"`
	Left    int     `json:"left"`
	// Har bir savol to'liq to'g'ri javob berilganmi
	Answers []bool `json:"answers"`
	// Imtihon formati natijasi (ball, daraja, bo'limlar)
	Exam *ExamScore `json:"exam,omitempty"`
}

// O'quvchining jonli imtihon urinishi (Attempt)
type ExamSession struct {
	TestID     string            `json:"testId"`
	StudentID  string            `json:"studentId"`
	StartedAt  int64             `json:"startedAt"`
	FinishedAt *int64            `json:"finishedAt,omitempty"`
	Answers    map[string]Answer `json:"answers"`
	Left       int               `json:"left"`
	Finished   bool              `json:"finished"`
	Correct    int               `json:"correct"`
	Total      int               `json:"total"`
	Pct        int               `json:"pct"`
	Seconds    int               `json:"seconds"`
}

// Radar uchun jonli qator
type LiveRow struct {
	Student  Student `json:"student"`
	Joined   bool    `json:"joined"`
	Answered int     `json:"answered"`
	Correct  int     `json:"correct"`
	Left     int     `json:"left"`
	Finished bool    `json:"finished"`
}

type Period string

const (
	PeriodMonth Period = "month"
	PeriodAll   Period = "all"
)

type RatingRow struct {
	Rank    int     `json:"rank"`
	Student Student `json:"student"`
	Points  int     `json:"points"`
	Tests   int     `json:"tests"`
	Avg     int     `json:"avg"`
}

type GroupStat struct {
	Group    Group `json:"group"`
	Avg      int   `json:"avg"`
	Students int   `json:"students"`
}

type HistoryItem struct {
	TestID  string `json:"testId"`
	Title   string `json:"title"`
	Subject string `json:"subject"`
	Date    string `json:"date"`
	Correct int    `json:"correct"`
	Total   int    `json:"total"`
	Rank    int    `json:"rank"`
	Of      int    `json:"of"`
}

// Demo Telegram xabarlar logi
type TgLogMessage struct {
	ID        string   `json:"id"`
	Timestamp string   `json:"timestamp"`
	GroupIDs  []string `json:"groupIds"`
	Type      string   `json:"type"` // "test_started" | "test_scheduled" | "test_finished_rating"
	Text      string   `json:"text"`
	ButtonURL string   `json:"buttonUrl,omitempty"`
}
