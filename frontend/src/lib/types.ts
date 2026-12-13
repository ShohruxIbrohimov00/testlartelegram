// src/lib/types.ts
export type Role = "teacher" | "student"
export type TestStatus = "active" | "finished" | "draft" | "scheduled"
export type TestMode = "questions" | "sheet" | "cards"
export type Period = "month" | "all"
export type PlanId = "trial" | "course" | "course2" | "starter" | "teacher" | "pro" | "center" | "center_plus" | "network"

export interface Group {
  id: string
  name: string
  /** Guruh fani. Bo'sh — admin hali tanlamagan */
  subject: string
  students: number
  tgChatId?: number
  /** /test_ishlaylik chegarasi: 0 — avtomatik, 1..100 — foiz, -1 — faqat admin */
  askPct?: number
  /** Haftalik jamoaviy XP maqsadi (0 — avtomatik) */
  weekGoal?: number
  /** Bot shu guruhga yozadigan til */
  lang?: "uz" | "ru"
  region?: string
  regionRating?: boolean
  /** "channel" — Telegram kanali */
  kind?: "channel"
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
  /** Har savoldan keyin o'zi keyingisiga o'tadi */
  liveNext?: boolean
  /** Natija ko'rsatiladigan soniya (avto davom etganda) */
  liveRevealSec?: number
  /** O'quvchi javob berishi bilan to'g'ri/noto'g'riligini ko'radi */
  liveInstant?: boolean
  /** Aniq vaqtda o'zi boshlanadi (ms) */
  liveStartAt?: number
  /** Muddatli test: shu vaqtgacha (ms) istalgan paytda boshlanadi, har kimga durationMin daqiqa */
  deadlineAt?: number
  /** Guruh o'zi tanlagan (/test_ishlaylik): o'qituvchisiz, o'zi boshlanadi va davom etadi */
  liveAuto?: boolean
  /** Imtihon formati */
  format?: ExamFormat
  sections?: ExamSection[]
  /** Savollar kitobchasi sahifalari (rasm URL) */
  booklet?: string[]
  /** IELTS: "general" — General Training */
  track?: string
  /** Tayyor testlar bazasidan o'zgartirilmasdan olingan (Rasch hamma guruhlar bilan birga) */
  catalogId?: string
  /** Chaqiruvga ochiq: o'quvchilar guruhdan tashqaridagi do'stlariga yubora oladi */
  shareable?: boolean
}

/* ===== Imtihon formatlari ===== */
export type ExamFormat = "dtm" | "cert" | "ielts" | "cefr" | "sat"
export type ExamSkill = "block" | "listening" | "reading" | "writing" | "speaking" | "rw" | "math"

export interface ExamSection {
  id: string
  title: string
  skill: ExamSkill
  count: number
  /** DTM/sertifikat: bir savol bali */
  weight?: number
  minutes?: number
  audio?: string
  passage?: string
  intro?: string
  /** SAT: modul (1 | 2) va 2-modul varianti */
  module?: number
  route?: "easy" | "hard"
}

export interface ExamTemplate {
  format: ExamFormat
  /** IELTS: "general" — General Training */
  track?: string
  title: string
  minutes: number
  sections: ExamSection[]
}

export interface ExamPart {
  id: string
  title: string
  skill: ExamSkill
  correct: number
  total: number
  score?: number
  max?: number
  manual?: boolean
  /** SAT: berilgan 2-modul */
  route?: "easy" | "hard"
}

export interface ExamScore {
  format: ExamFormat
  score?: number
  max: number
  grade?: string
  parts: ExamPart[]
  pending?: boolean
  /** Rasch kalibrlashdagi ishtirokchilar (0 — dastlabki) */
  rasch?: number
  theta?: number
  manual?: Record<string, number>
}

export interface ExamReport {
  items: { n: number; correct: number; b?: number; section: string }[]
  grades: Record<string, number>
  parts: Record<string, number>
  avg?: number
  pending: number
  rasch: number
  n: number
}

/** AI insho tahlili (o'qituvchiga taklif; baho qo'yilgach o'quvchiga ham ko'rinadi) */
export interface EssayReview {
  at: number
  score: number
  items: {
    score: number
    criteria: { name: string; score: number; comment: string }[]
    fixes: { wrong: string; right: string; why: string }[]
    summary: string
  }[]
}

export interface Forecast {
  format: ExamFormat
  subject: string
  score: number
  low: number
  high: number
  max: number
  grade?: string
  count: number
  last: number
}

export type LeadStatus = "new" | "contacted" | "trial" | "joined" | "lost"
export interface Lead {
  id: string
  name: string
  phone: string
  subject?: string
  source?: string
  status: LeadStatus
  note?: string
  nextAt?: string
  createdAt: number
}
export interface LeadsView {
  leads: Lead[]
  counts: Partial<Record<LeadStatus, number>>
  due: number
  conversion: number
  today: string
}
export interface Expense {
  id: string
  cat: string
  amount: number
  month: string
  note?: string
  teacherId?: string
  teacher?: string
  at: number
  byName: string
  cancelled?: boolean
}
export type SalaryMode = "percent" | "lesson" | "fixed"
export interface SalaryRow {
  teacherId: string
  name: string
  groups: number
  rule?: { mode: SalaryMode; value: number }
  base: number
  lessons: number
  earned: number
  paid: number
  due: number
}
export interface ExpensesView {
  month: string
  income: number
  total: number
  profit: number
  byCat: Record<string, number>
  expenses: Expense[]
  salaries: SalaryRow[]
  cats: Record<string, string>
}

export interface EssayView {
  section: string
  prompt: string
  words: number
  text: string
  count: number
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
export type QType = "single" | "multi" | "text" | "cloze" | "passage" | "match" | "card" | "essay"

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
  /** essay: kamida so'z soni */
  words?: number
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
  words?: number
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
  exam?: ExamScore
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
  /** so'm, 30 kun uchun */
  price: number
  /** nechta kurs (guruh + ulangan kanal) */
  groups: number
  /** oyiga nechta test */
  tests: number
  /** oyiga AI skaner */
  scans: number
  features: string[]
  /** markaz tarifi */
  center?: boolean
  /** nechta filial (markaz) */
  centers?: number
}

/** O'qituvchi obunasi: tanlangan guruhlarni qamraydi, to'lov 30 kunga uzaytiradi */
export interface Subscription {
  ownerId: string
  plan: PlanId
  /** ms; o'tgan bo'lsa — tugagan */
  until: number
  groupIds: string[]
  /** "2026-12" -> chiqarilgan testlar */
  usage: Record<string, number>
  aiUsage: Record<string, number>
  trialUsed: boolean
}

export type OrderStatus = "pending" | "paid" | "cancelled"
export type PayProvider = "payme" | "click" | "demo" | "card"

export interface Order {
  id: string
  plan: PlanId
  groupIds: string[]
  /** markaz tarifi: filiallar */
  centerIds?: string[]
  amount: number
  status: OrderStatus
  createdAt: number
  paidAt?: number
  provider: PayProvider
  /** Kartaga to'lov: chek yuklangan vaqt va rad sababi */
  receiptAt?: number
  rejectNote?: string
}

/** Kartaga qo'lda to'lov rekvizitlari */
export interface CardInfo {
  number: string
  holder: string
}

export interface AdminPayment {
  order: Order
  ownerName: string
  planName: string
}

export interface BillingGroup {
  id: string
  name: string
  /** mening obunamda */
  mine: boolean
  /** boshqa admin obunasi qamragan */
  byOther: boolean
  /** markaz tarifi qamragan (markaz nomi) */
  byCenter?: string
  /** shu guruh uchun bepul sinov olish mumkin */
  trialOpen: boolean
  /** shu guruhda kurs ochsa bo'ladi (obuna, bepul hafta yoki tarifdagi bo'sh o'rin) */
  canCourse: boolean
  /** kursning asosiy guruhi (kursi yo'q — o'zi): guruh va kanali bitta joy egallaydi */
  main: string
  course?: string
}

export interface BillingView {
  plans: Plan[]
  /** endi sotilmaydigan tariflar: nomi va limitini ko'rsatish uchun */
  legacy?: Plan[]
  trial: Plan
  sub: Subscription | null
  active: boolean
  usedTests: number
  usedScans: number
  groups: BillingGroup[]
  orders: Order[]
  providers: { payme: boolean; click: boolean; card?: boolean }
  card?: CardInfo
  demoPay: boolean
  serverNow: number
  /** AI skaner limiti (shaxsiy obuna, bo'lmasa markaz tarifi) */
  scanMax: number
  scanCenter?: boolean
  /** Shaxsiy obunadagi kurs o'rinlari */
  courseUsed: number
  courseMax: number
}

/** Bootstrap'dagi qisqa holat */
export interface SubSummary {
  plan: PlanId
  name: string
  until: number
  active: boolean
  usedTests: number
  tests: number
  groups: number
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
  /** O'qituvchi obunasi (faqat adminlarga; yo'q bo'lsa — null) */
  sub?: SubSummary | null
  /** Kutubxona mashqlarim: testId -> natija */
  practice?: Record<string, PracticeStat>
}
/* ---------------- O'quv markaz (5-etap) ---------------- */

/** cashier — kassir (faqat moliya), registrar — davomatchi (barcha guruhlar davomati) */
export type CenterRole = "owner" | "admin" | "teacher" | "cashier" | "registrar"

export interface CenterGroupLink {
  groupId: string
  /** guruhni ulagan xodim — guruh o'qituvchisi */
  teacherId: string
  at: number
}

export interface Center {
  id: string
  name: string
  staffGroupId: string
  ownerId: string
  createdAt: number
  /** xodim ID -> fan */
  subjects: Record<string, string>
  groups: CenterGroupLink[]
  /** Fan ligasida boshqa guruhlarga markaz nomi ko'rinadi */
  leaguePublic?: boolean
}

export interface CenterBrief {
  id: string
  name: string
  role: CenterRole
  groups: number
}

export interface GroupOption {
  id: string
  name: string
}

export interface StaffMember {
  student: Student
  role: CenterRole
  subject?: string
  /** ulagan sinf guruhlari */
  groups: number
}

export interface CenterGroupView {
  group: Group
  teacherId: string
  teacher: string
  students: number
  /** yakunlangan testlar */
  tests: number
  avg?: number
  /** markaz tarifi qamragan */
  covered: boolean
}

export interface SubjectAvg {
  subject: string
  avg: number
  tests: number
}

export interface CenterStudentRow {
  student: Student
  /** markazdagi guruhlari (nomlari) */
  groups: string[]
  tests: number
  avg?: number
  subjects: SubjectAvg[]
  lastAt?: number
}

export interface CenterView {
  center: Center
  role: CenterRole
  staff: StaffMember[]
  groups: CenterGroupView[]
  /** faqat ega va adminlarga */
  students?: CenterStudentRow[]
  avg?: number
  tests: number
  /** markazga ulash mumkin bo'lgan guruhlarim */
  linkable: GroupOption[]
  subjects: string[]
  /** markaz tarifi (hech olinmagan bo'lsa — yo'q) */
  plan?: CenterPlanBrief
}

export interface TeacherStat {
  student: Student
  role: CenterRole
  subject?: string
  groups: number
  students: number
  /** oxirgi 30 kunda yakunlangan testlar */
  tests30: number
  avg?: number
  /** oxirgi 30 kundagi testlarda qatnashish, % */
  participation?: number
}

export interface RiskStudent {
  student: Student
  groups: string[]
  avg?: number
  missed: number
  reason: string
}

export interface CenterOverview {
  teachers: TeacherStat[]
  risk: RiskStudent[]
  active: number
  /** oxirgi 30 kun davomati, % */
  att?: number
  money?: { expected: number; collected: number; debt: number; debtors: number }
  week: { tests: number; avg?: number; prevAvg?: number; results: number }
}

export interface CenterPlanBrief {
  plan: PlanId
  name: string
  until: number
  active: boolean
  /** qamralgan guruhlar (barcha filiallar) */
  groups: number
  maxGroups: number
  usedTests: number
  tests: number
  daysLeft: number
  /** shu markazda tarifdan tashqari qolgan guruhlar */
  overGroups: number
}

export interface CenterBillingView {
  plans: Plan[]
  sub: (Subscription & { centerIds?: string[] }) | null
  active: boolean
  usedTests: number
  usedScans: number
  covered: number
  /** egasining markazlari (filiallar) */
  centers: { id: string; name: string; groups: number; mine: boolean }[]
  canPay: boolean
  owner: string
  orders: Order[]
  providers: { payme: boolean; click: boolean; card?: boolean }
  card?: CardInfo
  demoPay: boolean
  serverNow: number
  currentId: string
  /** markaz guruhlarini shaxsiy obuna bilan qamrab turgan o'qituvchilar */
  teacherSubs: number
}

// ===== Dars jadvali =====
export interface LessonInput {
  groupId: string
  /** 1 — dushanba ... 7 — yakshanba */
  days: number[]
  /** "HH:MM", Uzbekiston vaqti */
  start: string
  durationMin: number
  room?: string
  note?: string
}

export interface LessonView extends LessonInput {
  id: string
  createdAt: number
  end: string
  group: string
  subject: string
  teacherId: string
  teacher: string
  canEdit: boolean
}

export interface LessonOcc {
  lessonId: string
  groupId: string
  group: string
  subject: string
  teacherId: string
  teacher: string
  start: string
  end: string
  room?: string
  note?: string
  at: number
  cancelled: boolean
  reason?: string
  past: boolean
  now: boolean
  canEdit: boolean
}

export interface ScheduleView {
  /** darsdan necha daqiqa oldin eslatiladi; 0 — o'chiq */
  remindMin: number
  remindChoices: number[]
  lessons: LessonView[]
  days: { date: string; day: number; items: LessonOcc[] }[]
  /** dars qo'shish mumkin bo'lgan guruhlar */
  groups: { id: string; name: string; subject: string }[]
  canSettings: boolean
}

export interface CenterHistoryItem {
  testId: string
  title: string
  subject: string
  group: string
  at: number
  correct: number
  total: number
  pct: number
  rank: number
  of: number
}

export interface CenterStudentDetail {
  student: Student
  groups: string[]
  /** markazdagi a'zo bo'lgan guruhlari (ID) */
  memberIds: string[]
  /** markazning barcha guruhlari */
  centerGroups: GroupOption[]
  avg?: number
  tests: number
  subjects: SubjectAvg[]
  history: CenterHistoryItem[]
}

export interface InviteLink {
  groupId: string
  group: string
  url?: string
  error?: string
}

export interface InviteResult {
  links: InviteLink[]
  /** o'quvchiga ulashish uchun tayyor matn */
  text: string
  /** havolalar o'quvchiga bot orqali yuborildi */
  sent: boolean
}

export interface GroupResult {
  groupId: string
  group: string
  ok: boolean
  error?: string
}

// ===== Gamifikatsiya =====
export type BadgeTier = "bronze" | "silver" | "gold" | "diamond" | "legend"

export interface BadgeDef {
  id: string
  title: string
  desc: string
  icon: string
  tier: BadgeTier
  category: string
  goal: number
  secret?: boolean
  /** progress/goal shu songa bo'lib ko'rsatiladi (IELTS 65 -> 6.5) */
  scale?: number
}

export interface BadgeView extends BadgeDef {
  at?: number
}

export interface GameBadgeState extends BadgeDef {
  at?: number
  progress: number
}

/** Faoliyatdan keyin: qancha XP, yangi daraja, seriya, yangi nishonlar */
export interface Gains {
  xp: number
  total: number
  level: number
  levelUp?: boolean
  levelTitle: string
  streak: number
  streakUp?: boolean
  freezeUsed?: boolean
  badges: BadgeView[]
}

export interface GameProfile {
  xp: number
  level: number
  levelTitle: string
  levelFrom: number
  levelTo: number
  streak: number
  bestStreak: number
  freezes: number
  today: boolean
  atRisk: boolean
  /** oxirgi 28 kun: "on" | "frozen" | "" */
  days: string[]
  weekXp: number
  badges: GameBadgeState[]
  categories: { id: string; title: string }[]
  earned: number
}

export interface MyLeague {
  group: Group
  rank: number
  of: number
  score: number
  xp: number
  goal: number
  goalHit: boolean
  myXp: number
}

export interface LeagueRow {
  group: Group
  xp: number
  students: number
  score: number
  rank: number
  /** Begona guruh markazi nomini ochiq qilgan bo'lsa */
  center?: string
}

export interface LeagueMember {
  student: Student
  xp: number
  streak: number
  level: number
}

export interface GroupLeague {
  week: string
  endsAt: number
  group: LeagueRow
  subject: LeagueRow[]
  center?: LeagueRow[]
  centerName?: string
  members: LeagueMember[]
  goal: number
  goalHit: boolean
  prev?: LeagueRow
  /** O'tgan haftadagi faol guruhlar soni */
  prevOf?: number
}

// ===== CRM: moliya va davomat =====
export type AttStatus = "present" | "late" | "absent" | "excused"

export interface AttStat {
  present: number
  late: number
  absent: number
  excused: number
  pct?: number
  /** ketma-ket kelmagan darslar */
  streak: number
  lastDate?: string
}

export interface CrmCard {
  studentId: string
  discount?: number
  custom?: Record<string, number>
  paused?: Record<string, boolean>
  phone?: string
  parentPhone?: string
  note?: string
  since: string
}

export interface StudentMoney {
  charged: number
  paid: number
  /** + oldindan, − qarz */
  balance: number
  lastPaid?: number
  monthDue: number
}

export interface Payment {
  id: string
  studentId: string
  amount: number
  method: string
  at: number
  note?: string
  by: string
  cancelled?: boolean
  cancelReason?: string
  student: string
  byName: string
}

export interface CrmStudentRow {
  student: Student
  groups: string[]
  money: StudentMoney
  att?: AttStat
  card?: CrmCard
  reminded?: string
  parents: number
  flags: ("debt" | "absent3" | "noParent")[]
}

export interface CrmGroupFee {
  group: Group
  fee: number
  students: number
  expected: number
}

export interface CrmView {
  month: string
  settings: { remindDay: number; remindEvery: number; notifyAbsent: boolean; payInfo: string }
  summary: { expected: number; collected: number; debt: number; debtors: number; prepaid: number; prevCollected: number }
  groups: CrmGroupFee[]
  students: CrmStudentRow[]
  recent: Payment[]
  methods: Record<string, string>
}

export interface LedgerItem {
  kind: "charge" | "payment"
  month?: string
  group?: string
  groupId?: string
  amount: number
  at: number
  payment?: Payment
}

export interface CrmStudentLedger {
  money: StudentMoney
  ledger: LedgerItem[]
  card?: CrmCard | null
  att?: AttStat | null
  attendance: { date: string; start: string; group: string; status: AttStatus }[]
  groups: CrmGroupFee[]
  month: string
  methods: Record<string, string>
  reminded?: string
  parents: number
}

export interface AttLesson {
  lessonId: string
  groupId: string
  group: string
  subject: string
  teacher: string
  start: string
  end: string
  room?: string
  date: string
  cancelled?: boolean
  total: number
  marked: number
  present: number
  absent: number
  closed: boolean
  codeOpen: boolean
  canEdit: boolean
}

export interface AttSheetView {
  lesson: AttLesson
  students: { student: Student; status: AttStatus | ""; att?: AttStat }[]
  code?: string
  codeUntil?: number
  closed: boolean
  canEdit: boolean
  notify: boolean
}

export interface OpenCheckin {
  centerId: string
  center: string
  lessonId: string
  date: string
  group: string
  start: string
  until: number
  marked?: AttStatus
}

// ===== O'sish: taklif va ulashish (5-qadam) =====
export interface RefInvitee {
  name: string
  at: number
  activated: boolean
  paid: boolean
}
export interface RefReward {
  at: number
  days?: number
  xp?: number
  from?: string
  reason: "trial" | "activated" | "paid" | "friend" | "redeem"
}
export interface FriendGroup {
  id: string
  name: string
  link?: string
}
export interface ReferralView {
  code: string
  appLink: string
  botLink: string
  groupLink: string
  teacher: boolean
  bank: number
  days: number
  capLeft: number
  xp: number
  invited: RefInvitee[]
  byName?: string
  rewards: RefReward[]
  friends: number
  groups: FriendGroup[]
  subActive: boolean
  rules: Record<"activated" | "paid" | "activateMin" | "cap" | "studentXP" | "friendXP" | "joinXP" | "startXP", number>
}
export interface ClaimResult {
  by: string
  claimed?: boolean
  reason?: string
  trialDays: number
  groupLink: string
}

// ===== Chaqiruv =====
export interface ChallengeTry {
  studentId: string
  name: string
  pct: number
  seconds: number
  attempts: number
  at: number
}
export interface ChallengeView {
  code: string
  test: Test
  byName: string
  byPct: number
  mine: boolean
  open: boolean
  tries: ChallengeTry[]
  me?: ChallengeTry
  myRank?: number
  safeBank?: SafeQuestion[]
  serverNow: number
  link?: string
}

// ===== Tayyor testlar katalogi =====
export type CatalogCategory = "dtm" | "cert" | "sat" | "ielts" | "cefr" | "school"
export interface CatalogItem {
  id: string
  category: CatalogCategory
  subject: string
  title: string
  desc: string
  level?: string
  minutes: number
  format?: ExamFormat
  sections?: ExamSection[]
  count: number
  preview?: string[]
  questions?: Question[]
}

// ===== O'qituvchining ochiq profili =====
export interface TeacherProfile {
  id: string
  slug: string
  public: boolean
  name: string
  subject: string
  bio: string
  city: string
  years: number
  contact: string
  showStats: boolean
  showCenter: boolean
  updatedAt?: number
}
export interface ProfileStats {
  groups: number
  students: number
  tests: number
  attempts: number
  avg: number
  center?: string
  since?: number
}
export interface ProfileView {
  profile: TeacherProfile
  stats: ProfileStats
  link: string
  saved: boolean
}

// ===== Viloyatlar reytingi =====
export interface Region {
  code: string
  name: string
}
export interface RegionRow extends Region {
  xp: number
  active: number
  avg: number
  rank: number
}
export interface RegionStar {
  name: string
  region: string
  regionName: string
  xp: number
  rank: number
  regionRank: number
  me?: boolean
}
export interface RegionReport {
  week: string
  range: string
  regions: RegionRow[]
  stars: RegionStar[]
  local?: RegionStar[]
  me?: RegionStar
  myRegion?: string
  all: Region[]
}
export interface RatingChannelView {
  channel: { chatId: number; title: string; username?: string } | null
  groups: number
  current: string
  last: string
  lastDone?: string
}

// ===================== Kurslar (backend course.go) =====================

/** book — kitobdan vazifa: nomi, muddati va o'chirilishi kitobda */
export type CourseStepKind = "test" | "lesson" | "book"

export interface CourseStep {
  id: string
  kind: CourseStepKind
  title: string
  testId?: string
  body?: string
  link?: string
  /** Dars materiali: kurs kanali/guruhidagi post (video, PDF, rasm) — Telegram'da ochiladi */
  media?: StepMedia
  /** O'tish foizi: savolli testda — eng yaxshi natija, kartalarda — o'rganilgan ulush */
  passPct: number
  /** 0 — cheksiz */
  maxTries?: number
  /** Shu vaqtgacha yopiq (ms) */
  opensAt?: number
  /** Bo'lim (Course.sections) */
  sectionId?: string
  tag?: StepTag
  bookId?: string
  taskId?: string
}

/** Dars: "" | yechim; test: "" | oraliq nazorat | mock | yakuniy */
export type StepTag = "" | "solution" | "midterm" | "mock" | "final"

export interface CourseSection {
  id: string
  title: string
}

/** Aniq sanadagi dars (kurs yoki markaz jadvalidan) */
export interface CourseOcc {
  lessonId: string
  at: number
  endAt: number
  date: string
  /** 1 — dushanba */
  day: number
  start: string
  end: string
  room?: string
  note?: string
  /** Markaz jadvalidan: kursda o'zgartirilmaydi */
  center?: boolean
  cancelled?: boolean
  reason?: string
}

export interface CourseSlot {
  id: string
  days: number[]
  start: string
  durationMin: number
  room?: string
  note?: string
}

export interface CourseBadge {
  key: string
  icon: string
  title: string
  text: string
  have: number
  need: number
  at?: number
  /** o'qituvchi uchun: nechta o'quvchi olgan */
  earned?: number
}

export interface CourseHub {
  lessons: CourseOcc[]
  schedule: CourseSlot[]
  remindMin: number
  /** O'qituvchining o'ziga shaxsiy eslatma, daqiqa (0 — yo'q) */
  teacherMin: number
  books: BookView[]
  badges: CourseBadge[]
  newBadges?: string[]
  chats: { id: string; name: string; kind?: string; url?: string }[]
  space?: { id: string; pending: number; active: number }
}

export type MaterialKind = "video" | "document" | "audio" | "photo" | "post"

export interface StepMedia {
  groupId: string
  msgId: number
  kind: MaterialKind
  title?: string
  /** Albomdagi rasmlar soni */
  count?: number
}

/** Kanal/guruhdagi media post (fayl serverga yuklanmaydi — faqat post manzili) */
export interface Material {
  groupId: string
  msgId: number
  kind: MaterialKind
  title: string
  /** Post tagidagi to'liq matn */
  text?: string
  /** Rasmlar albomi: undagi hamma xabarlar */
  msgs?: number[]
  fileName?: string
  size?: number
  duration?: number
  at: number
}

export interface Course {
  id: string
  groupId: string
  title: string
  desc?: string
  sequential: boolean
  published: boolean
  steps: CourseStep[]
  /** Ulangan kanal/guruhlar: obunachilari ham kursni o'tadi */
  linked?: string[]
  sections?: CourseSection[]
  /** Haftalik jadval (kursning o'ziniki) */
  lessons?: CourseSlot[]
  pay?: CoursePay
  createdAt: number
  updatedAt: number
}

export type StepState = "done" | "open" | "locked" | "blocked" | "soon"

export interface StepView extends CourseStep {
  state: StepState
  why?: string
  best: number
  stars: number
  tries: number
  /** -1 — cheksiz */
  triesLeft: number
  questions?: number
  mode?: TestMode
  missing?: boolean
  /** Dars materiali posti havolasi */
  mediaUrl?: string
  /** Kitobdan vazifa: sahifalar va muddat */
  from?: number
  to?: number
  due?: number
}

export interface CourseSummary {
  course: Course
  done: number
  total: number
  stars: number
  finished?: boolean
  next?: string
  teacher?: string
  started?: number
  finishers?: number
  avgPct?: number
  pending?: number
  books?: number
  homework?: number
  lessons?: CourseOcc[]
}

export interface CourseLeader {
  rank: number
  studentId: string
  name: string
  done: number
  stars: number
  finished?: number
  me?: boolean
}

export interface CourseGain {
  courseId: string
  title: string
  stepId?: string
  stepTitle?: string
  passPct: number
  passed: boolean
  justDone?: string[]
  stars?: number
  next?: string
  nextId?: string
  triesLeft: number
  finished?: boolean
  place?: number
  done: number
  total: number
  game?: Gains | null
}

export interface CourseStudentRow {
  student: Student
  done: number
  stars: number
  steps: { state: StepState; best: number; tries: number; triesLeft: number }[]
  lastAt?: number
}

/* ================= Darsga tayyorlik (readiness.go) ================= */

export interface ReadyItem {
  key: string
  kind: "lesson" | "test" | "cards" | "homework"
  title: string
  done: number
}
export interface ReadyRow {
  student: Student
  state: "ready" | "near" | "going" | "idle"
  pct: number
  cells: { state: "done" | "late" | "part" | "blocked" | "todo"; pct: number }[]
  late?: boolean
  blocked?: boolean
  /** Oldinroqdagi tugatilmagan bosqich */
  behind?: string
}
export interface ReadyView {
  source: "schedule" | "opens" | "none"
  lesson?: CourseOcc
  past?: boolean
  lessons: CourseOcc[]
  /** current — aniq vazifa yo'q, ko'pchilik turgan mavzu */
  mode: "auto" | "custom" | "current"
  items: ReadyItem[]
  choices: ReadyItem[]
  rows: ReadyRow[]
  opensTitle?: string
  opensAt?: number
  nudgedAt?: number
}

/* ================= Kurs CRM (course_crm.go) ================= */

export interface PayCard {
  number: string
  holder: string
}
export interface CoursePay {
  price: number
  monthly: boolean
  cards: PayCard[]
  note?: string
}
export interface PayState {
  /** off — narx qo'yilmagan */
  state: "off" | "paid" | "unpaid"
  until?: number
  /** tekshirilmagan chek (to'lov ID) */
  wait?: string
  total: number
}
export interface CoursePayment {
  id: string
  courseId: string
  studentId: string
  amount: number
  status: "pending" | "paid" | "rejected" | "void"
  months?: number
  until?: number
  manual?: boolean
  ext?: string
  /** chekni ota-onasi yuborgan */
  payerTg?: number
  createdAt: number
  decidedAt?: number
  by?: string
  note?: string
  name?: string
}
export interface CrmRow {
  student: Student
  username?: string
  joinedAt?: number
  pay: PayState
  /** ulangan ota-onalar soni */
  parents: number
}
export interface CourseCrm {
  courseId: string
  title: string
  pay?: CoursePay
  chats: SpaceChat[]
  spaceId?: string
  link?: string
  policy: SpacePolicy
  rows: CrmRow[]
  requests: SpaceMember[]
  payments: CoursePayment[]
  month: number
  warnings?: string[]
}
export interface MyCoursePay {
  courseId: string
  title: string
  /** kim uchun to'lanadi */
  student?: string
  pay?: CoursePay
  state: PayState
  payments: CoursePayment[]
}

/* ================= Sinf makoni (space.go) ================= */

export type SpaceStatus = "pending" | "active" | "declined" | "removed" | "left"
export type SpacePolicy = "manual" | "auto"

export interface SpaceMember {
  studentId: string
  name: string
  tgId?: number
  username?: string
  status: SpaceStatus
  /** hozir a'zo bo'lgan yopiq chatlar */
  in?: string[]
  /** javob kutayotgan so'rovlar (chat) */
  req?: string[]
  bio?: string
  requestedAt?: number
  joinedAt?: number
  changedAt?: number
  by?: string
}

export interface SpaceChat {
  id: string
  name: string
  role: "channel" | "chat" | "public"
  link?: string
  inactive?: boolean
}

export interface SpaceView {
  id: string
  title: string
  policy: SpacePolicy
  createdAt: number
  owner: boolean
  chats: SpaceChat[]
  counts: { pending: number; active: number; left: number; removed: number; declined: number }
  members?: SpaceMember[]
}

export interface SpaceOption {
  group: Group
  /** Telegram'da shu kanalga ulangan muhokama guruhi */
  linked?: string
}

// ===== Kitob =====
export type BookRole = "owner" | "teacher" | "student"
export type BookMarkKind = "hl" | "pen" | "note" | "text" | "line" | "arrow" | "box" | "oval"
export type BookColor = "yellow" | "green" | "pink" | "blue" | "red"

export interface BookPage {
  w: number
  h: number
}

/** O'qituvchi izohi; koordinatalar sahifaga nisbatan 0..1 */
export interface BookMark {
  id: string
  page: number
  kind: BookMarkKind
  color: BookColor
  x: number
  y: number
  w?: number
  h?: number
  pts?: number[]
  /** chiziq qalinligi / yozuv kattaligi: 1..3 */
  s?: number
  /** yozuv o'lchami (sahifa kengligi 1000 birlik); bo'lmasa — s bo'yicha */
  f?: number
  text?: string
  by?: string
  at: number
}

export interface BookTask {
  id: string
  title: string
  text?: string
  from: number
  to: number
  due?: number
  /** Yechim: o'quvchiga bajargach yoki muddat o'tgach keladi */
  solution?: string
  solutionLocked?: boolean
  by?: string
  at: number
  /** o'quvchi uchun */
  done?: boolean
  /** o'qituvchi uchun */
  doneCount?: number
}

export interface BookView {
  id: string
  title: string
  author?: string
  ownerName?: string
  role: BookRole
  total: number
  uploaded: number
  ready: boolean
  groups: { id: string; name: string }[]
  pages?: BookPage[]
  marks?: BookMark[]
  tasks: BookTask[]
  createdAt: number
  updatedAt: number
  last?: number
  seen?: number
  members?: number
  readers?: number
  /** Kitob guruhlarining yaqin darslari (o'qituvchi uchun) */
  lessons?: CourseOcc[]
}

export interface BookReader {
  studentId: string
  name: string
  seen: number
  last?: number
  lastAt?: number
  done?: Record<string, number>
  blocked?: number
}
