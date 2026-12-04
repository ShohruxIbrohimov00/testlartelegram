// src/lib/types.ts
export type Role = "teacher" | "student"
export type TestStatus = "active" | "finished" | "draft" | "scheduled"
export type TestMode = "questions" | "sheet" | "cards"
export type Period = "month" | "all"
export type PlanId = "free" | "pro" | "center"

export interface Group {
  id: string
  name: string
  /** Guruh fani. Bo'sh — admin hali tanlamagan */
  subject: string
  students: number
  tgChatId?: number
}

export interface Test {
  id: string
  title: string
  subject: string
  groupIds: string[]
  questions: number
  durationMin: number
  status: TestStatus
  submitted: number
  total: number
  avg?: number
  closesAt?: string
  startedAt?: number
  scheduledAt?: number
  finishedAt?: number
  mode: TestMode
  antiCheat: boolean
  mine?: boolean
  /** Guruh kutubxonasida: o'quvchi istalgan vaqtda mashq qiladi */
  library?: boolean
  /** Jonli musobaqa: savollar hamma uchun bir vaqtda */
  live?: boolean
  /** Jonli musobaqada har savolga soniya */
  liveSec?: number
  /** Muddatli test: shu vaqtgacha (ms) istalgan paytda boshlanadi, har kimga durationMin daqiqa */
  deadlineAt?: number
  /** Guruh o'zi tanlagan (/test_ishlaylik): o'qituvchisiz, o'zi boshlanadi va davom etadi */
  liveAuto?: boolean
}

/* ===== Jonli musobaqa ===== */
export type LivePhase = "lobby" | "question" | "reveal" | "done"

export interface LiveOption {
  count: number
  /** Birinchi 20 ta ism */
  names: string[]
}

export interface LiveTop {
  studentId: string
  name: string
  score: number
  correct: number
}

export interface LiveState {
  testId: string
  title: string
  phase: LivePhase
  /** -1 — kutish zali */
  index: number
  total: number
  sec: number
  deadline?: number
  serverNow: number
  question?: SafeQuestion
  players: number
  answered: number
  /** O'quvchiga — faqat reveal'da, o'qituvchiga — savol davomida ham */
  dist?: LiveOption[]
  correct?: number[]
  top?: LiveTop[]
  joined?: string[]
  /** Avto rejim: kutish zali tugaydigan va keyingi savol ochiladigan vaqt (server soati, ms) */
  auto?: boolean
  startsAt?: number
  nextAt?: number
}

export interface LiveMe {
  joined: boolean
  answer?: Answer
  /** Faqat reveal'da */
  correct?: boolean
  gain: number
  score: number
  rank: number
  correctN: number
}

/** O'quvchining kutubxona testidagi mashq natijalari */
export interface PracticeStat {
  testId: string
  studentId: string
  attempts: number
  best: number
  last: number
  lastAt: number
}

/** Savol turlari. card — flesh-karta (faqat "cards" rejimidagi to'plamda) */
export type QType = "single" | "multi" | "text" | "cloze" | "passage" | "match" | "card"

/** Cloze bo'sh joyi: options bo'lsa — tanlanadi, bo'lmasa — yoziladi (accept) */
export interface Gap {
  options?: string[]
  correct: number
  accept?: string[]
}

export interface Pair {
  left: string
  right: string
}

export interface SubQuestion {
  text: string
  options: string[]
  correct: number
}

/** O'qituvchi ko'radigan to'liq savol (to'g'ri javoblar bilan) */
export interface Question {
  id: string
  /** bo'sh = single (eski savollar) */
  type?: QType
  text: string
  options?: string[]
  correct: number
  corrects?: number[]
  accept?: string[]
  hint?: string
  gaps?: Gap[]
  passage?: string
  items?: SubQuestion[]
  pairs?: Pair[]
  /** match: o'quvchiga ko'rsatiladigan o'ng ustun tartibi (server yaratadi) */
  perm?: number[]
  back?: string
  explain?: string
}

/** O'quvchiga test davomida beriladigan savol — to'g'ri javoblarsiz */
export interface SafeQuestion {
  id: string
  type: QType
  text: string
  options?: string[]
  hint?: string
  gaps?: { options?: string[] }[]
  passage?: string
  items?: { text: string; options: string[] }[]
  lefts?: string[]
  /** server aralashtirgan tartibda */
  rights?: string[]
  points: number
}

/**
 * Bitta savolga javob:
 *  single, sheet → c · multi → m · passage → m (har ichki savolga variant, -1 bo'sh)
 *  match → m (har chap elementga o'ng ustundagi o'rin, -1 bo'sh) · text → t
 *  cloze → g (tanlansa variant raqami matn ko'rinishida, yozilsa matn)
 */
export interface Answer {
  c?: number
  m?: number[]
  t?: string
  g?: string[]
}
export type Answers = Record<string, Answer>

export interface SheetInfo {
  imageUrl: string
  keys: number[]
}

export interface SafeSheetInfo {
  imageUrl: string
  count: number
}

export interface Student {
  id: string
  name: string
  groupId: string
  tgId?: number
}

export interface ResultRow {
  student: Student
  correct: number
  total: number
  pct: number
  seconds: number
  left: number
  answers: boolean[]
}

export interface LiveRow {
  student: Student
  joined: boolean
  answered: number
  correct: number
  left: number
  finished: boolean
}

export interface RatingRow {
  rank: number
  student: Student
  points: number
  tests: number
  avg: number
}

export interface GroupStat {
  group: Group
  avg: number
  students: number
}

export interface HistoryItem {
  testId: string
  title: string
  subject: string
  date: string
  correct: number
  total: number
  rank: number
  of: number
}

export interface Plan {
  id: PlanId
  name: string
  price: number
  scans: number
  groups: number
  features: string[]
}

export interface Payment {
  id: string
  date: string
  plan: string
  amount: number
}

export interface BillingData {
  plan: PlanId
  aiUsed: number
  payments: Payment[]
}

export interface ExamSession {
  testId: string
  studentId: string
  startedAt: number
  finishedAt?: number
  answers: Answers
  left: number
  finished: boolean
  correct: number
  total: number
  pct: number
  seconds: number
}

export interface Bootstrap {
  meId: string
  role: "teacher" | "student"
  /** Men admin bo'lgan guruhlar (= o'qituvchi bo'lgan kurslarim) */
  adminGroupIds: string[]
  /** https://t.me/<bot>/<app> — test havolasi shu orqali ochiladi */
  miniAppLink: string
  /** Bot @username (Telegram getMe) */
  botUsername: string
  subjects: string[]
  groups: Group[]
  students: Student[]
  tests: Test[]
  banks: Record<string, Question[]>
  sheets: Record<string, SheetInfo>
  billing: BillingData
  plans: Plan[]
  /** Kutubxona mashqlarim: testId -> natija */
  practice?: Record<string, PracticeStat>
}