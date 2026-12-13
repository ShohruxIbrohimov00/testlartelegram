import type { Material,
  CourseCrm,
  CoursePay,
  MyCoursePay,
  ReadyView,
  SpaceOption,
  BookMark,
  BookReader,
  BookView,
  SpacePolicy,
  SpaceView,
  RatingChannelView,
  RegionReport,
  ProfileView,
  TeacherProfile,
  CatalogItem,
  ChallengeView,
  ClaimResult,
  ReferralView,
    Answer,
    Answers,
    Bootstrap,
    BillingView,
    CenterBrief,
    CenterOverview,
    EssayView,
    EssayReview,
    ExpensesView,
    Forecast,
    Lead,
    LeadsView,
    SalaryMode,
    ExamReport,
    ExamScore,
    ExamTemplate,
    AttLesson,
    AttSheetView,
    CrmCard,
    CrmStudentLedger,
    CrmView,
    OpenCheckin,
    Payment,
    StudentMoney,
    Gains,
    GameProfile,
    GroupLeague,
    MyLeague,
    CenterStudentDetail,
    CenterView,
    CenterBillingView,
    LessonInput,
    LessonView,
    ScheduleView,
    GroupOption,
    GroupResult,
    InviteResult,
    Order,
    PayProvider,
    AdminPayment,
    ExamSession,
    Group,
    GroupStat,
    HistoryItem,
    LiveMe,
    LiveRow,
    LiveState,
    Period,
    PlanId,
    PracticeStat,
    Question,
    RatingRow,
    ResultRow,
    SafeQuestion,
    SafeSheetInfo,
    SheetInfo,
    Student,
    Test,
    Course,
    CourseGain,
    CourseHub,
    CourseSection,
    CourseSlot,
    CourseLeader,
    CourseStep,
    CourseStudentRow,
    CourseSummary,
    StepView,
  } from "./types"
  import type { Role } from "./telegram"
  import { lang } from "./i18n"
  
  // Productionda frontend va backend bitta domenda (Caddy /api ni backendga uzatadi),
  // lokalda esa Vite /api ni localhost:8080 ga proxy qiladi
  const API_BASE = import.meta.env.VITE_API_URL || "/api"
  
  /**
   * Autentifikatsiya:
   *  - Telegram ichida: X-Telegram-Init-Data (server imzoni tekshiradi)
   *  - Lokal demo (backend DEV_AUTH=1): X-Role va X-Student-Id
   */
  let initData = ""
  /** Brauzerdan bot orqali kirilganda (weblogin): X-Session tokeni */
  let sessionToken = ""
  let devRole: Role = "student"
  let studentId = "s5"
  
  export function setInitData(data: string) {
    initData = data
  }
  export function setSessionToken(t: string) {
    sessionToken = t
  }
  export function hasSessionToken() {
    return !!sessionToken
  }
  export function setDevRole(r: Role) {
    devRole = r
  }
  export function setStudentId(id: string) {
    if (id) studentId = id
  }
  export function getStudentId() {
    return studentId
  }
  
  function authHeaders(): Record<string, string> {
    const l = { "X-Lang": lang }
    if (initData) return { ...l, "X-Telegram-Init-Data": initData }
    if (sessionToken) return { ...l, "X-Session": sessionToken }
    return { ...l, "X-Role": devRole, "X-Student-Id": studentId }
  }
  
  export class ApiError extends Error {
    status: number
    constructor(status: number, message: string) {
      super(message)
      this.status = status
    }
  }
  
  async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const res = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...authHeaders(),
        ...(options.headers || {}),
      },
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new ApiError(res.status, (data as any)?.error || `Xatolik (${res.status})`)
    }
    return data as T
  }
  
  const get = <T>(e: string) => request<T>(e, { method: "GET" })
  const post = <T>(e: string, body?: unknown) =>
    request<T>(e, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) })
  const del = <T>(e: string) => request<T>(e, { method: "DELETE" })
  const put = <T>(e: string, body?: unknown) =>
    request<T>(e, { method: "PUT", body: body === undefined ? undefined : JSON.stringify(body) })
  
  // ===== Me =====
  export interface Me {
    /** Biror guruhda admin bo'lsa "teacher" */
    role: Role
    studentId: string
    tgId?: number
    name: string
    adminGroups: Group[]
    memberGroups: Group[]
    platformAdmin?: boolean
  }
  export const getMe = () => get<Me>("/me")

  // ===== Brauzerdan bot orqali kirish =====
  export interface WebLoginStart {
    id: string
    code: string
    link: string
    bot: string
    expiresIn: number
  }
  export const webLoginStart = () => post<WebLoginStart>("/weblogin/start")
  export const webLoginPoll = (id: string) =>
    post<{ status: "pending" | "ok" | "declined" | "expired"; token?: string }>("/weblogin/poll", { id })
  export const webLogout = () => post<{ ok: boolean }>("/weblogin/logout")
  
  // ===== Bootstrap =====
  export const bootstrap = () => get<Bootstrap>("/bootstrap")
  
  // ===== Groups =====
  export const getGroups = () => get<Group[]>("/groups")
  export interface GroupDetail {
    group: Group
    avg: number
    members: {
      student: Student
      avg: number
      tests: number
      otherGroups: string[]
    }[]
    tests: Test[]
    /** Guruh kutubxonasi va mashq statistikasi */
    library: LibraryItem[]
  }
  export interface LibraryItem {
    test: Test
    /** Nechta o'quvchi mashq qilgan */
    students: number
    attempts: number
    /** O'quvchilar eng yaxshi natijasining o'rtachasi */
    avgBest: number
  }
  export const getGroupDetail = (id: string) => get<GroupDetail>(`/groups/${id}`)
  export const setGroupSettings = (id: string, body: { askPct?: number; weekGoal?: number; lang?: "uz" | "ru" }) =>
    post<Group>(`/groups/${id}/settings`, body)
  export const setGroupSubjectApi = (id: string, subject: string) => post<Group>(`/groups/${id}/subject`, { subject })
  
  // ===== Students =====
  /** Serverdagi tarix yozuvi: test, mening natijam va o'rnim */
  export interface HistoryEntry {
    test: Test
    row: ResultRow
    rank: number
    of: number
  }
  export interface StudentDetail {
    student: Student
    groups: string[]
    history: HistoryEntry[]
  }

  /** Sahifalar uchun qulay ko'rinish */
  export function toHistoryItem(h: HistoryEntry): HistoryItem {
    const when = h.test.finishedAt ?? h.test.startedAt
    const d = when ? new Date(when) : null
    return {
      testId: h.test.id,
      title: h.test.title,
      subject: h.test.subject,
      date: d ? `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}` : "—",
      correct: h.row.correct,
      total: h.row.total,
      rank: h.rank,
      of: h.of,
    }
  }
  export const getStudentDetail = (id: string) => get<StudentDetail>(`/students/${id}`)

  // ===== Ota-onalar: natija va haftalik hisobot botdan keladi =====
  export interface ParentItem {
    tg: number
    name: string
    linkedAt: number
  }
  export interface ParentView {
    /** t.me/<bot>?start=p_<kod>; bo'sh — havola hali yaratilmagan */
    link: string
    parents: ParentItem[]
  }
  export const getParents = (id: string) => get<ParentView>(`/students/${id}/parents`)
  export const parentInvite = (id: string, rotate = false) => post<ParentView>(`/students/${id}/parent-invite`, { rotate })
  export const removeParent = (id: string, tg: number) => del<ParentView>(`/students/${id}/parents/${tg}`)
  
  // ===== Tests =====
  export const getTests = () => get<Test[]>("/tests")
  
  export interface CreateTestReq {
    test: Test
    bank?: Question[]
    sheet?: SheetInfo
    draftId?: string
    /** Kurs uchun topshiriq: test kutubxonaga tushadi va kurs oxiriga qo'shiladi */
    courseId?: string
    passPct?: number
    maxTries?: number
  }
  export const createTest = (req: CreateTestReq) => post<Test>("/tests", req)
  export const deleteTest = (id: string) => del<{ ok: boolean }>(`/tests/${id}`)
  export const startTestNow = (id: string) => post<Test>(`/tests/${id}/start`)
  export const extendTestApi = (id: string, minutes: number) => post<Test>(`/tests/${id}/extend`, { minutes })
  export const finishTestApi = (id: string) => post<Test>(`/tests/${id}/finish`)
  export const setLibraryApi = (id: string, on: boolean) => post<Test>(`/tests/${id}/library`, { on })

  // ===== Kutubxona mashqi (reytingga ta'sir qilmaydi) =====
  export interface PracticeResponse {
    state: "ok" | "notfound" | "notmember" | "nopractice" | "locked"
    test: Test
    /** locked: nega yopiq va qaysi kursda */
    why?: string
    courseId?: string
    safeBank?: SafeQuestion[]
    serverNow?: number
    stat?: PracticeStat
  }
  export const getPractice = (id: string) => get<PracticeResponse>(`/tests/${id}/practice`)
  export interface PracticeResult {
    correct: number
    total: number
    pct: number
    seconds: number
    answers: Answers
    /** Mashqda to'g'ri javoblar darhol ko'rsatiladi */
    bank: Question[]
    /** O'qituvchi mashq qilsa — yo'q */
    stat?: PracticeStat
    game?: Gains | null
    /** Test kurs bosqichi bo'lsa: o'tdimi, keyingi bosqich, kurs tugadimi */
    course?: CourseGain
  }
  // ===== Xatolar ustida ishlash =====
  export interface MistakesView {
    total: number
    learned: number
    goal: number
    subjects: { subject: string; count: number }[]
    forecasts: Forecast[]
  }
  export interface MistakesResult {
    bank: Question[]
    answers: Answers
    right: number
    total: number
    learned: number
    left: number
    game?: Gains | null
  }
  export const getMistakes = () => get<MistakesView>("/me/mistakes")
  export const nextMistakes = (subject?: string) =>
    get<{ questions: SafeQuestion[] }>(`/me/mistakes/next${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`)
  export const checkMistakes = (keys: string[], answers: Answers) => post<MistakesResult>("/me/mistakes/check", { keys, answers })

  // ===== Hammaga ochiq mashq (guruh shart emas) =====
  export interface OpenSubject {
    code: string
    name: string
    count: number
    best: number
    attempts: number
  }
  export const getOpenSubjects = () => get<{ subjects: OpenSubject[]; round: number }>("/open")
  export const getOpenRound = (code: string) => get<{ subject: string; questions: SafeQuestion[] }>(`/open/${encodeURIComponent(code)}`)
  export const checkOpenRound = (code: string, keys: string[], answers: Answers, seconds: number) =>
    post<PracticeResult>(`/open/${encodeURIComponent(code)}`, { keys, answers, seconds })

  export const submitPractice = (id: string, answers: Answers, seconds: number) =>
    post<PracticeResult>(`/tests/${id}/practice`, { answers, seconds })

  // ===== Ochiq sahifalar (kirishsiz) =====
  export interface PublicPlan { id: string; name: string; price: number; features: string[] }
  export interface PublicInfo {
    bot: string
    plans: PublicPlan[]
    trial: PublicPlan & { tests: number; scans: number }
    trialDays: number
    centerPlans: PublicPlan[]
    legal: { name: string; stir: string; phone: string; telegram: string }
  }
  export const getPublicInfo = () => get<PublicInfo>("/public")

  // ===== Kurslar (course.go) =====
  export const getMyCourses = () => get<{ courses: CourseSummary[] }>("/courses")
  export const getGroupCourses = (gid: string) => get<{ courses: CourseSummary[]; admin: boolean }>(`/groups/${gid}/courses`)
  export const createCourse = (gid: string, body: { title: string; desc?: string; sequential?: boolean; linked?: string[] }) =>
    post<CourseSummary>(`/groups/${gid}/courses`, body)
  export interface CourseStudentResp {
    state: "ok"
    course: CourseSummary
    steps: StepView[]
    leaders: CourseLeader[]
    group: string
    hub: CourseHub
    gain?: CourseGain
  }
  export interface CourseAdminResp {
    state: "admin"
    course: CourseSummary
    tests: Test[]
    students: CourseStudentRow[]
    group: string
    hub: CourseHub
  }
  export type CourseResp = CourseStudentResp | CourseAdminResp | { state: "notmember"; group?: string } | { state: "draft" }
  export const getCourse = (id: string) => get<CourseResp>(`/courses/${encodeURIComponent(id)}`)
  export const addCourseSteps = (id: string, items: ({ testId: string } | { catalogId: string })[], passPct: number, maxTries: number, sectionId?: string) =>
    post<{ added: number; course: CourseSummary }>(`/courses/${id}/steps/add`, { items, passPct, maxTries, sectionId })
  export const satRoute = (id: string, skill: string, answers: Answers) =>
  post<{ route: "" | "easy" | "hard" }>(`/tests/${id}/sat-route`, { skill, answers })
export const sendSpeaking = (id: string, sid: string) => post<{ sent: number }>(`/tests/${id}/speaking/${sid}/send`)
export const getMaterials = (gid: string) => get<{ materials: Material[]; bot: string }>(`/groups/${gid}/materials`)
export const getCourseSources = (id: string) => get<{ tests: Test[] }>(`/courses/${id}/sources`)
  export const getTeacherCourses = () => get<{ groups: { group: Group; courses: CourseSummary[] }[] }>(`/teacher/courses`)
  export const createSampleCourse = (gid: string) => post<CourseSummary>(`/groups/${gid}/courses/sample`)
  export const saveCourse = (id: string, body: { title?: string; desc?: string; sequential?: boolean; steps?: CourseStep[]; sections?: CourseSection[]; linked?: string[] }) =>
    put<CourseSummary>(`/courses/${id}`, body)
  export const publishCourse = (id: string, on: boolean, notify = false) => post<CourseSummary>(`/courses/${id}/publish`, { on, notify })
  export const saveCourseSchedule = (id: string, body: { lessons: CourseSlot[]; remindMin: number; teacherMin?: number; notify: boolean }) =>
    put<CourseHub>(`/courses/${id}/schedule`, body)
  export const cancelCourseLesson = (id: string, body: { lessonId: string; date: string; reason?: string; undo?: boolean }) =>
    post<CourseHub>(`/courses/${id}/schedule/cancel`, body)
  export const deleteCourse = (id: string) => del<{ ok: boolean }>(`/courses/${id}`)
  export const grantCourseTries = (id: string, studentId: string, stepId: string, tries = 1) =>
    post<{ ok: boolean }>(`/courses/${id}/grant`, { studentId, stepId, tries })
  export const readCourseLesson = (id: string, stepId: string) =>
    post<{ ok: boolean; course?: CourseGain }>(`/courses/${id}/steps/${stepId}/read`)
  export type { Course }
  
  // ===== Exam (o'quvchi) =====
  export interface ExamResponse {
    state: "ok" | "cards" | "notfound" | "notstarted" | "closed" | "notmember" | "locked" | string
    test: Test
    /** locked: kurs bosqichi yopiq */
    why?: string
    courseId?: string
    session?: ExamSession | null
    bank?: Question[]
    safeBank?: SafeQuestion[]
    sheet?: SheetInfo
    safeSheet?: SafeSheetInfo
    /** Test yopiladigan vaqt (server soati, ms); muddatli testda — o'quvchining shaxsiy tugash vaqti */
    endsAt?: number
    serverNow?: number
    /** imtihon formati natijasi (topshirilgan bo'lsa) */
    exam?: ExamScore
    /** AI insho tahlili: Writing bahosi qo'yilgandan keyin */
    essayAi?: EssayReview
  }
  export const getExam = (id: string, opts?: { state?: string; enforceMembership?: boolean; start?: boolean }) => {
    const p = new URLSearchParams()
    if (opts?.state) p.set("state", opts.state)
    if (opts?.start) p.set("start", "1")
    if (opts?.enforceMembership) p.set("enforceMembership", "true")
    const q = p.toString()
    return get<ExamResponse>(`/tests/${id}/exam${q ? `?${q}` : ""}`)
  }
  export const saveProgress = (id: string, answers: Answers, left: number) =>
    post<any>(`/tests/${id}/progress`, { answers, left })
  
  export interface SubmitResponse {
    correct: number
    total: number
    pct: number
    seconds: number
    left: number
    rank: number
    of: number
    top3: ResultRow[]
    game?: Gains | null
    exam?: ExamScore
  }
  export const submitExam = (
    id: string,
    body: { answers: Answers; left: number },
  ) => post<SubmitResponse>(`/tests/${id}/submit`, body)
  
  // ===== Radar & Results =====
  export interface RadarResponse {
    test: Test
    rows: LiveRow[]
  }
  export const getRadar = (id: string) => get<RadarResponse>(`/tests/${id}/radar`)
  
  export interface TestResultsResponse {
    test: Test
    rows: ResultRow[]
    bank: Question[]
    avg: number
    best: number
    avgSec: number
    wrongPct: number[]
  }
  export const getTestResults = (id: string) => get<TestResultsResponse>(`/tests/${id}/results`)
  /** Telegram ichida fayl yuklab bo'lmaydi (sahifa jadvalga almashadi) — bot shaxsiy chatga yuboradi */
  export interface CardsStatsResponse {
    test: Test
    total: number
    members: number
    done: number
    avgPct: number
    students: { student: Student; known: number; hard: number; opens: number; lastAt: number }[]
    notStarted: Student[]
    cards: { id: string; front: string; known: number; hard: number }[]
  }
  export const getCardsStats = (id: string) => get<CardsStatsResponse>(`/tests/${id}/cards/stats`)
  /** keepalive: sahifa yopilayotganda ham so'rov yetib boradi */
  export const sendCardsProgress = (id: string, body: { known: string[]; hard: Record<string, number>; open?: boolean }) =>
    request<{ ok: boolean; game?: Gains | null; course?: CourseGain }>(`/tests/${id}/cards/progress`, { method: "POST", body: JSON.stringify(body), keepalive: true })
  export const sendResultsCsv = (id: string) => post<{ ok: boolean }>(`/tests/${id}/results/send`)
  /** CSV auth sarlavhasi bilan yuklanadi (oddiy havola 401 qaytaradi) */
  export async function downloadResultsCsv(id: string) {
    const res = await fetch(`${API_BASE}/tests/${id}/results.csv`, { headers: authHeaders() })
    if (!res.ok) throw new ApiError(res.status, `CSV yuklab bo'lmadi (${res.status})`)
    const url = URL.createObjectURL(await res.blob())
    const a = document.createElement("a")
    a.href = url
    a.download = `natija-${id}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }
  
  // ===== Rating =====
  export interface RatingResponse {
    /** Qaysi guruh reytingi ("all" — admin bo'lgan barcha guruhlar) */
    groupId: string
    rows: RatingRow[]
    /** Guruhlar jangi — faqat adminlarga */
    groupStats: GroupStat[]
  }
  /** Reyting faqat yakunlangan testlarning haqiqiy natijalaridan */
  export const getRating = (period: Period, groupId?: string) =>
    get<RatingResponse>(`/rating?period=${period}${groupId ? `&groupId=${encodeURIComponent(groupId)}` : ""}`)
  
  /** Kurs reytingi: kurs guruhi va kanali birga */
  export const getCourseRating = (period: Period, courseId: string) => get<RatingResponse>(`/rating?period=${period}&courseId=${encodeURIComponent(courseId)}`)

  // ===== AI Scan =====
  export interface AiScanResponse {
    questions: Question[]
    aiUsed: number
    /** Javob kaliti topilmagan savollar soni (AI o'zi taxmin qilgan) */
    keyUnknown?: number
  }
  export async function aiScan(files: File[], sample = false): Promise<AiScanResponse> {
    const fd = new FormData()
    files.forEach((f) => fd.append("files", f))
    const res = await fetch(`${API_BASE}/ai/scan${sample ? "?sample=true" : ""}`, {
      method: "POST",
      headers: authHeaders(), // Content-Type'ni brauzer o'zi qo'yadi (multipart)
      body: sample ? undefined : fd,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new ApiError(res.status, (data as any)?.error || `Xatolik (${res.status})`)
    return data as AiScanResponse
  }
  
  // ===== Imtihon formatlari =====
  export const getExamTemplates = () => get<ExamTemplate[]>("/exam/templates")
  export const getExamReport = (id: string) => get<ExamReport>(`/tests/${id}/exam-report`)
  export const recalibrate = (id: string) => post<{ persons: number }>(`/tests/${id}/rasch`)
  export const getEssays = (id: string, sid: string) => get<{ essays: EssayView[]; exam?: ExamScore; speaking?: { count: number; seconds: number }; ai?: EssayReview | null }>(`/tests/${id}/essays/${sid}`)
  export const essayAI = (id: string, sid: string) => post<EssayReview>(`/tests/${id}/essays/${sid}/ai`)
  export const gradeExam = (id: string, studentId: string, scores: Record<string, number | null>) =>
    post<ResultRow>(`/tests/${id}/exam-grade`, { studentId, scores })
  /** Audio yoki rasm yuklash (o'qituvchi) — /api/media/... havola qaytadi */
  export async function uploadMedia(file: File): Promise<string> {
    const fd = new FormData()
    fd.append("file", file)
    const res = await fetch(`${API_BASE}/media`, { method: "POST", headers: authHeaders(), body: fd })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new ApiError(res.status, (data as any)?.error || `Xatolik (${res.status})`)
    return (data as { url: string }).url
  }

  // ===== O'sish: taklif, do'stlar, ulashish =====
  export const getReferral = () => get<ReferralView>("/referral")
  export const claimReferral = (code: string) => post<ClaimResult>("/referral/claim", { code })
  export const redeemReferral = (groupIds: string[]) => post<{ until: number }>("/referral/redeem", { groupIds })
  export async function uploadShareImage(blob: Blob): Promise<string> {
    const fd = new FormData()
    fd.append("file", blob, "result.png")
    const res = await fetch(`${API_BASE}/share/image`, { method: "POST", headers: authHeaders(), body: fd })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new ApiError(res.status, (data as any)?.error || `Xatolik (${res.status})`)
    const url = (data as { url: string }).url
    return url.startsWith("http") ? url : `${window.location.origin}${url}`
  }

  // ===== Viloyatlar reytingi =====
  export const getRegions = (week: "current" | "last" = "current") =>
    get<RegionReport>(`/rating/regions${week === "last" ? "?week=last" : ""}`)
  export const setGroupRegion = (id: string, region: string, on: boolean) =>
    post<Group>(`/groups/${id}/region`, { region, on })
  export const getRatingChannel = () => get<RatingChannelView>("/admin/rating-channel")
  export const setRatingChannel = (chat: string) => post<{ channel: RatingChannelView["channel"] }>("/admin/rating-channel", { chat })
  export const postRatingChannel = (week: "current" | "last") => post<{ ok: boolean }>("/admin/rating-channel/post", { week })

  // ===== Ochiq profil =====
  export const getProfile = () => get<ProfileView>("/profile")
  export const saveProfile = (p: TeacherProfile) => post<ProfileView>("/profile", p)

  // ===== Tayyor testlar katalogi =====
  export const getCatalog = () => get<CatalogItem[]>("/catalog")
  export const getCatalogItem = (id: string) => get<CatalogItem>(`/catalog/${encodeURIComponent(id)}`)

  // ===== Chaqiruv =====
  export const setShareable = (id: string, on: boolean) => post<Test>(`/tests/${id}/shareable`, { on })
  export const createChallenge = (testId: string) =>
    post<{ code: string; link: string; pct: number; title: string }>(`/tests/${testId}/challenge`, {})
  export const getChallenge = (code: string) => get<ChallengeView>(`/challenges/${encodeURIComponent(code)}`)
  export interface ChallengeResult extends PracticeResult {
    challenge: ChallengeView
  }
  export const submitChallenge = (code: string, answers: Answers, seconds: number) =>
    post<ChallengeResult>(`/challenges/${encodeURIComponent(code)}`, { answers, seconds })

  // ===== Obuna =====
  export const getBilling = () => get<BillingView>("/billing")
  export const startTrial = (groupId: string) => post<BillingView>("/billing/trial", { groupId })
  export const createOrder = (plan: PlanId, groupIds: string[], provider: PayProvider) =>
    post<{ order: Order; payUrl: string }>("/billing/order", { plan, groupIds, provider })
  /** Faqat demo rejimda: to'lov tizimisiz to'langan deb belgilaydi */
  /** Kartaga to'lov: chek rasmini yuklash */
  export async function uploadReceipt(orderId: string, file: File): Promise<Order> {
    const fd = new FormData()
    fd.append("file", file)
    const res = await fetch(`${API_BASE}/billing/orders/${orderId}/receipt`, { method: "POST", headers: authHeaders(), body: fd })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new ApiError(res.status, (data as any)?.error || `Xatolik (${res.status})`)
    return (data as { order: Order }).order
  }
  /** Chek rasmi (auth sarlavhasi kerak, shuning uchun blob URL) */
  export async function receiptUrl(orderId: string): Promise<string> {
    const res = await fetch(`${API_BASE}/billing/orders/${orderId}/receipt`, { headers: authHeaders() })
    if (!res.ok) throw new ApiError(res.status, "Chekni ochib bo'lmadi")
    return URL.createObjectURL(await res.blob())
  }
  export const adminPayments = () => get<AdminPayment[]>("/admin/payments")

  // ===== Platforma admini paneli =====
  export interface AdminOverview {
    users: { total: number; teachers: number; telegram: number; parents: number; webSessions: number }
    groups: { total: number; active: number; channels: number; centers: number }
    tests: Record<string, number>
    submissions: number
    money: { activeSubs: number; byPlan: Record<string, number>; revenue30: number; revenueAll: number; paidOrders: number; pendingReceipts: number }
    aiScansMonth: number
    daily: { day: string; tests: number; attempts: number }[]
  }
  export interface AdminUser {
    id: string
    name: string
    tgId?: number
    adminGroups: string[]
    memberOf: number
    tests: number
    results: number
    paid: number
    admin?: boolean
    sub?: { plan: string; name: string; until: number; active: boolean; center?: boolean }
  }
  export const adminOverview = () => get<AdminOverview>("/admin/overview")
  export const adminUsers = (role: "teachers" | "all", q: string) =>
    get<{ users: AdminUser[]; total: number }>(`/admin/users?role=${role}&q=${encodeURIComponent(q)}`)
  export const adminGift = (ownerId: string, plan: string, days: number) =>
    post<{ ok: boolean; until: number; groups: number }>("/admin/gift", { ownerId, plan, days })
  export const adminApprove = (id: string) => post<{ ok: boolean }>(`/admin/payments/${id}/approve`)
  export const adminReject = (id: string, note: string) => post<{ ok: boolean }>(`/admin/payments/${id}/reject`, { note })
  export const demoPay = (orderId: string) => post<BillingView>(`/billing/orders/${orderId}/demo-pay`)

  // ===== O'quv markaz =====
  export const getCenters = () =>
    get<{ centers: CenterBrief[]; staffCandidates: GroupOption[]; ineligible?: (GroupOption & { reason: string })[] }>("/centers")
  export const getMyGame = () => get<{ profile: GameProfile; leagues: MyLeague[] }>("/me/game")
  export const getGroupLeague = (id: string) => get<GroupLeague>(`/groups/${id}/league`)
  export const getStudentGame = (id: string) => get<GameProfile>(`/students/${id}/game`)
  // ===== CRM =====
  export const getLeads = (id: string) => get<LeadsView>(`/centers/${id}/crm/leads`)
  export const saveLead = (id: string, body: Partial<Lead>) => post<Lead>(`/centers/${id}/crm/leads`, body)
  export const deleteLead = (id: string, lid: string) => del<{ ok: boolean }>(`/centers/${id}/crm/leads/${lid}`)
  export const getExpenses = (id: string, month?: string) => get<ExpensesView>(`/centers/${id}/crm/expenses${month ? `?month=${month}` : ""}`)
  export const addExpense = (id: string, body: { cat: string; amount: number; month: string; note?: string; teacherId?: string }) =>
    post<{ id: string }>(`/centers/${id}/crm/expenses`, body)
  export const cancelExpense = (id: string, eid: string) => post<{ ok: boolean }>(`/centers/${id}/crm/expenses/${eid}/cancel`)
  export const setSalary = (id: string, body: { teacherId: string; mode: SalaryMode | ""; value: number }) => post<{ ok: boolean }>(`/centers/${id}/crm/salary`, body)
  export const getCRM = (id: string) => get<CrmView>(`/centers/${id}/crm`)
  export const setCRMSettings = (
    id: string,
    body: Partial<{ remindDay: number; remindEvery: number; notifyAbsent: boolean; payInfo: string }>,
  ) => post<{ ok: boolean }>(`/centers/${id}/crm/settings`, body)
  export const setCRMFee = (id: string, groupId: string, fee: number) => post<{ ok: boolean }>(`/centers/${id}/crm/fees`, { groupId, fee })
  export const getCRMStudent = (id: string, sid: string) => get<CrmStudentLedger>(`/centers/${id}/crm/students/${sid}`)
  export const setCRMStudent = (
    id: string,
    sid: string,
    body: Partial<{ discount: number; custom: Record<string, number | null>; pause: boolean; pauseMonth: string; phone: string; parentPhone: string; note: string }>,
  ) => post<CrmCard>(`/centers/${id}/crm/students/${sid}`, body)
  export const addCRMPayment = (id: string, body: { studentId: string; amount: number; method: string; note?: string; notify?: boolean }) =>
    post<{ payment: Payment; money: StudentMoney }>(`/centers/${id}/crm/payments`, body)
  export const cancelCRMPayment = (id: string, pid: string, reason: string) =>
    post<{ ok: boolean }>(`/centers/${id}/crm/payments/${pid}/cancel`, { reason })
  export const setCRMCharge = (id: string, body: { studentId: string; groupId: string; month: string; amount: number }) =>
    post<{ money: StudentMoney }>(`/centers/${id}/crm/charges`, body)
  export const remindCRM = (id: string, studentIds: string[]) =>
    post<{ students: number; reached: number; skipped: number }>(`/centers/${id}/crm/remind`, { studentIds })
  export const getAttendanceDay = (id: string, date: string) =>
    get<{ date: string; lessons: AttLesson[] }>(`/centers/${id}/attendance?date=${date}`)
  export const getAttSheet = (id: string, lid: string, date: string) => get<AttSheetView>(`/centers/${id}/attendance/${lid}/${date}`)
  export const saveAttSheet = (id: string, lid: string, date: string, body: { marks?: Record<string, string>; close?: boolean; code?: boolean }) =>
    post<{ sheet: AttSheetView; notified: number }>(`/centers/${id}/attendance/${lid}/${date}`, body)
  export const getMyCheckins = () => get<OpenCheckin[]>("/me/checkin")
  export const checkin = (code: string) => post<{ status: string; group: string }>("/checkin", { code })

  export const getCenterOverview = (id: string) => get<CenterOverview>(`/centers/${id}/overview`)
  export const setGroupTeacher = (id: string, gid: string, teacherId: string) =>
    post<{ ok: boolean }>(`/centers/${id}/groups/${gid}/teacher`, { teacherId })
  export const announceCenter = (id: string, body: { text: string; groupIds: string[]; parents: boolean; staff: boolean }) =>
    post<{ groups: number; parents: number }>(`/centers/${id}/announce`, body)
  export const createCenter = (groupId: string, name: string) => post<CenterBrief>("/centers", { groupId, name })
  export const getCenter = (id: string) => get<CenterView>(`/centers/${id}`)
  // ===== Darsga tayyorlik va kurs CRM =====
  const crs = (id: string) => `/courses/${encodeURIComponent(id)}`
  export const getReadiness = (id: string, at?: number) => get<ReadyView>(`${crs(id)}/readiness${at ? `?at=${at}` : ""}`)
  export const setReadinessItems = (id: string, at: number, items: string[]) => put<ReadyView>(`${crs(id)}/readiness`, { at, items })
  export const remindReadiness = (id: string) => post<{ sent: number }>(`${crs(id)}/readiness/remind`)
  export const getCourseCrm = (id: string) => get<CourseCrm>(`${crs(id)}/crm`)
  export const courseInvite = (id: string, body: { policy?: SpacePolicy; rotate?: boolean } = {}) => post<CourseCrm>(`${crs(id)}/invite`, body)
  export const removeCourseStudent = (id: string, sid: string) => post<CourseCrm>(`${crs(id)}/students/${encodeURIComponent(sid)}/remove`)
  export const setCoursePay = (id: string, body: CoursePay) => put<CourseCrm>(`${crs(id)}/pay`, body)
  export type PayTo = "student" | "parent" | "both"
  export const remindCoursePay = (id: string, to: PayTo, students: string[] = []) =>
    post<{ sent: number; parents: number }>(`${crs(id)}/pay/remind`, { students, to })
  export const addCoursePayment = (id: string, body: { studentId: string; amount: number; months: number }) => post<CourseCrm>(`${crs(id)}/payments`, body)
  export const decideCoursePayment = (id: string, pid: string, action: "approve" | "reject" | "void", note = "") =>
    post<CourseCrm>(`${crs(id)}/payments/${pid}`, { action, note })
  /** child — ota-ona shu farzandi uchun to'laydi */
  const forChild = (child?: string) => (child ? `?student=${encodeURIComponent(child)}` : "")
  export const getMyCoursePay = (id: string, child?: string) => get<MyCoursePay>(`${crs(id)}/pay${forChild(child)}`)
  export async function sendCourseReceipt(id: string, file: File, child?: string): Promise<MyCoursePay> {
    const fd = new FormData()
    fd.append("file", file)
    const res = await fetch(`${API_BASE}${crs(id)}/pay/receipt${forChild(child)}`, { method: "POST", headers: authHeaders(), body: fd })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new ApiError(res.status, (data as any)?.error || `Xatolik (${res.status})`)
    return data as MyCoursePay
  }
  export async function courseReceiptUrl(id: string, pid: string): Promise<string> {
    const res = await fetch(`${API_BASE}${crs(id)}/payments/${pid}/receipt`, { headers: authHeaders() })
    if (!res.ok) throw new ApiError(res.status, "Chekni ochib bo'lmadi")
    return URL.createObjectURL(await res.blob())
  }
  // ===== Sinf makoni =====
  export const getSpaces = () => get<{ spaces: SpaceView[]; options: SpaceOption[] }>("/spaces")
  export const createSpace = (body: { title: string; channelId?: string; chatId?: string; publicId?: string; policy: SpacePolicy }) =>
    post<{ space: SpaceView; warnings: string[] }>("/spaces", body)
  export const getSpace = (id: string) => get<{ space: SpaceView; warnings: string[] }>(`/spaces/${id}`)
  export const setSpaceSettings = (id: string, body: { title?: string; policy?: SpacePolicy }) =>
    post<{ space: SpaceView; warnings: string[] }>(`/spaces/${id}/settings`, body)
  export const refreshSpaceLinks = (id: string) => post<{ space: SpaceView; warnings: string[] }>(`/spaces/${id}/links`)
  export const spaceMemberAction = (id: string, sid: string, action: "approve" | "decline" | "remove") =>
    post<{ space: SpaceView; warnings: string[] }>(`/spaces/${id}/members/${sid}`, { action })
  export const deleteSpace = (id: string) => del<{ ok: boolean }>(`/spaces/${id}`)
  export const setCenterLeague = (id: string, isPublic: boolean) => post<{ public: boolean }>(`/centers/${id}/league`, { public: isPublic })
  export const linkCenterGroup = (id: string, groupId: string) => post<{ ok: boolean }>(`/centers/${id}/groups`, { groupId })
  export const unlinkCenterGroup = (id: string, groupId: string) => del<{ ok: boolean }>(`/centers/${id}/groups/${groupId}`)
  export const setTeacherSubject = (id: string, teacherId: string, subject: string) =>
    post<{ ok: boolean }>(`/centers/${id}/subjects`, { teacherId, subject })
  /** Xodimga qo'shimcha rol (faqat ega): "" — oddiy, cashier — kassir, registrar — davomatchi */
  export const setStaffRole = (id: string, staffId: string, role: "" | "cashier" | "registrar") =>
    post<{ ok: boolean }>(`/centers/${id}/roles`, { staffId, role })
  export const getCenterStudent = (id: string, sid: string) => get<CenterStudentDetail>(`/centers/${id}/students/${sid}`)
  /** Bir martalik taklif havolalari (studentId bo'lsa — o'quvchiga bot orqali ham yuboriladi) */
  export const centerInvite = (id: string, groupIds: string[], opts: { studentId?: string; name?: string } = {}) =>
    post<InviteResult>(`/centers/${id}/invite`, { groupIds, ...opts })
  /** groupIds bo'sh — markazdagi barcha guruhlaridan */
  export const centerRemove = (id: string, sid: string, groupIds: string[]) =>
    post<{ results: GroupResult[] }>(`/centers/${id}/students/${sid}/remove`, { groupIds })

  // ===== Dars jadvali =====
  export const getSchedule = (id: string) => get<ScheduleView>(`/centers/${id}/schedule`)
  export const createLesson = (id: string, l: LessonInput) => post<LessonView>(`/centers/${id}/lessons`, l)
  export const updateLesson = (id: string, lid: string, l: LessonInput) => put<LessonView>(`/centers/${id}/lessons/${lid}`, l)
  export const deleteLesson = (id: string, lid: string) => del<{ ok: boolean }>(`/centers/${id}/lessons/${lid}`)
  /** Bitta sanadagi darsni bekor qilish (undo — qaytarish); guruhga xabar boradi */
  export const cancelLesson = (id: string, lid: string, date: string, reason = "", undo = false) =>
    post<{ ok: boolean }>(`/centers/${id}/lessons/${lid}/cancel`, { date, reason, undo })
  export const setLessonRemind = (id: string, minutes: number) => post<{ ok: boolean }>(`/centers/${id}/remind`, { minutes })

  // ===== Markaz tarifi =====
  export const getCenterBilling = (id: string) => get<CenterBillingView>(`/centers/${id}/billing`)
  export const centerOrder = (id: string, plan: PlanId, centerIds: string[], provider: PayProvider) =>
    post<{ order: Order; payUrl: string }>(`/centers/${id}/billing/order`, { plan, centerIds, provider })

  // ===== Demo / Telegram =====
  export const getTelegramLogs = () => get<any[]>("/demo/telegram-logs")
  export const resetDemo = () => post<{ ok: boolean }>("/demo/reset")
// ===== Jonli musobaqa =====
export const liveNext = (id: string, finish = false) => post<LiveState>(`/tests/${id}/live/next`, { finish })
export const liveAnswer = (id: string, index: number, answer: Answer) =>
  post<{ ok: boolean }>(`/tests/${id}/live/answer`, { index, answer })

/**
 * SSE oqimi. EventSource auth sarlavhasini yubora olmaydi, shuning uchun fetch + ReadableStream.
 * Uzilsa xato bilan tugaydi — qayta ulanishni chaqiruvchi qiladi (useLive).
 */
/** SSE o'tmasa (masalan, tunnel buferlasa) — holatni oddiy so'rov bilan olish */
export async function pollLive(
  id: string,
  onMessage: (m: { state: LiveState; me?: LiveMe }) => void,
  signal: AbortSignal,
): Promise<void> {
  for (;;) {
    const res = await fetch(`${API_BASE}/tests/${id}/live/stream?once=1`, { headers: authHeaders(), signal, cache: "no-store" })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      throw new ApiError(res.status === 504 ? 0 : res.status, (data as any)?.error || `Xatolik (${res.status})`)
    }
    onMessage(await res.json())
    await new Promise((r) => setTimeout(r, 1000))
  }
}

export async function streamLive(
  id: string,
  onMessage: (m: { state: LiveState; me?: LiveMe }) => void,
  signal: AbortSignal,
): Promise<void> {
  const res = await fetch(`${API_BASE}/tests/${id}/live/stream`, {
    headers: { ...authHeaders(), Accept: "text/event-stream" },
    signal,
  })
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}))
    throw new ApiError(res.status, (data as any)?.error || `Xatolik (${res.status})`)
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buf = ""
  for (;;) {
    const { value, done } = await reader.read()
    if (done) throw new ApiError(0, "Aloqa uzildi")
    buf += value
    let i: number
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i)
      buf = buf.slice(i + 2)
      for (const line of chunk.split("\n")) {
        if (line.startsWith("data: ")) onMessage(JSON.parse(line.slice(6)))
      }
    }
  }
}

  // ===== Kitoblar =====
  export const getBooks = () => get<{ books: BookView[] }>("/books")
  export const createBook = (body: { title: string; author?: string; groups: string[]; total: number; rights: boolean }) =>
    post<BookView>("/books", body)
  export const getBook = (id: string) => get<BookView>(`/books/${id}`)
  export const finishBook = (id: string, notify: boolean) => post<BookView>(`/books/${id}/finish`, { notify })
  export const setBookSettings = (id: string, body: { title?: string; author?: string; groups?: string[] }) =>
    post<BookView>(`/books/${id}/settings`, body)
  export const deleteBook = (id: string) => del<{ ok: boolean }>(`/books/${id}`)
  export const bookProgress = (id: string, page: number) => post<{ seen: number }>(`/books/${id}/progress`, { page })
  export const addBookMark = (id: string, m: Omit<BookMark, "id" | "at" | "by">) => post<BookMark>(`/books/${id}/marks`, m)
  export const updateBookMark = (id: string, m: BookMark) => put<BookMark>(`/books/${id}/marks/${m.id}`, m)
  export const deleteBookMark = (id: string, mid: string) => del<{ ok: boolean }>(`/books/${id}/marks/${mid}`)
  export interface BookTaskInput {
    title: string
    text?: string
    solution?: string
    from: number
    to: number
    due?: number
  }
  export const addBookTask = (id: string, t: BookTaskInput & { notify: boolean }) => post<BookView>(`/books/${id}/tasks`, t)
  export const editBookTask = (id: string, tid: string, t: BookTaskInput) => put<BookView>(`/books/${id}/tasks/${tid}`, t)
  export const deleteBookTask = (id: string, tid: string) => del<BookView>(`/books/${id}/tasks/${tid}`)
  export const bookTaskDone = (id: string, tid: string, done: boolean) => post<{ done: boolean }>(`/books/${id}/tasks/${tid}/done`, { done })
  export const getBookReaders = (id: string) => get<{ readers: BookReader[] }>(`/books/${id}/readers`)

  /** Sahifa rasmi. Sarlavha bilan olinadi — oddiy havola sifatida ochilmaydi. */
  /** Telegram profil rasmi; yo'q yoki yopiq bo'lsa null */
  export async function getAvatar(id: string): Promise<Blob | null> {
    const res = await fetch(`${API_BASE}/avatar/${encodeURIComponent(id)}`, { headers: authHeaders() })
    return res.status === 200 ? res.blob() : null
  }
  export async function getBookPage(id: string, n: number, signal?: AbortSignal): Promise<Blob> {
    const res = await fetch(`${API_BASE}/books/${id}/pages/${n}`, { headers: authHeaders(), signal, cache: "no-store" })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      throw new ApiError(res.status, (data as any)?.error || `Xatolik (${res.status})`)
    }
    return res.blob()
  }
  /** O'qituvchi: bitta sahifa rasmini yuklash */
  export async function uploadBookPage(id: string, n: number, blob: Blob): Promise<{ uploaded: number; total: number }> {
    const fd = new FormData()
    fd.append("file", blob, `${n}.jpg`)
    const res = await fetch(`${API_BASE}/books/${id}/pages/${n}`, { method: "POST", headers: authHeaders(), body: fd })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new ApiError(res.status, (data as any)?.error || `Xatolik (${res.status})`)
    return data as { uploaded: number; total: number }
  }

