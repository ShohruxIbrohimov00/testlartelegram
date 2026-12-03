// src/lib/types.ts
export type Role = "teacher" | "student"
export type TestStatus = "active" | "finished" | "draft" | "scheduled"
export type TestMode = "questions" | "sheet"
export type Period = "month" | "all"
export type PlanId = "free" | "pro" | "center"

export interface Group {
  id: string
  name: string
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
}

export interface Question {
  id: string
  text: string
  options: string[]
  correct: number
}

export interface SafeQuestion {
  id: string
  text: string
  options: string[]
}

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
  answers: Record<string, number>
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
}