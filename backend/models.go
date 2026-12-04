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
	// Muddatli test: o'quvchi shu vaqtgacha istalgan paytda boshlaydi, har kimga DurationMin daqiqa
	DeadlineAt *int64 `json:"deadlineAt,omitempty"`
	// Muddatdan oldingi eslatma yuborilgan
	Reminded bool `json:"reminded,omitempty"`
	// Guruh o'zi tanlagan (/test_ishlaylik) musobaqa: o'qituvchisiz, o'zi boshlanadi va davom etadi
	LiveAuto bool `json:"liveAuto,omitempty"`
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

type ResultRow struct {
	Student Student `json:"student"`
	Correct int     `json:"correct"`
	Total   int     `json:"total"`
	Pct     int     `json:"pct"`
	Seconds int     `json:"seconds"`
	Left    int     `json:"left"`
	// Har bir savol to'liq to'g'ri javob berilganmi
	Answers []bool `json:"answers"`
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

// Billing & Plans
type PlanID string

const (
	PlanFree   PlanID = "free"
	PlanPro    PlanID = "pro"
	PlanCenter PlanID = "center"
)

type Plan struct {
	ID       PlanID   `json:"id"`
	Name     string   `json:"name"`
	Price    int      `json:"price"`
	Scans    int      `json:"scans"`
	Groups   int      `json:"groups"`
	Features []string `json:"features"`
}

type Payment struct {
	ID     string `json:"id"`
	Date   string `json:"date"`
	Plan   string `json:"plan"`
	Amount int    `json:"amount"`
}

type BillingData struct {
	Plan     PlanID    `json:"plan"`
	AiUsed   int       `json:"aiUsed"`
	Payments []Payment `json:"payments"`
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
