import { lazy, Suspense } from "react"
import { Navigate, Route, Routes, useLocation } from "react-router-dom"
import { ErrorBoundary } from "@/components/ErrorBoundary"
import { AppShell } from "@/components/AppShell"
import { useSession } from "@/store/session"
import { Spinner } from "@/components/ui/spinner"
import { useNavTracker } from "@/lib/nav"
import { parseStartParam } from "@/lib/telegram"
import { WELCOME_SEEN } from "@/lib/init"
import { useTests } from "@/store/tests"

// Tez-tez birinchi ochiladigan sahifalar: preloadPage() ularni sessiya so'rovi bilan parallel yuklaydi
const loadTeacherHome = () => import("@/pages/teacher/Home")
const loadStudentHome = () => import("@/pages/student/Home")
const loadTestPage = () => import("@/pages/student/TestPage")
const loadAchievements = () => import("@/pages/student/Achievements")
const loadChallengePage = () => import("@/pages/Challenge")
const loadJoin = () => import("@/pages/Join")
const loadPracticePage = () => import("@/pages/student/Practice")
const loadBilling = () => import("@/pages/teacher/Billing")
const loadCourse = () => import("@/pages/student/Course")

/** Mini App ochilishida kutilgan sahifa kodini darhol yuklashni boshlaydi (tarmoq kutishini qisqartiradi) */
export function preloadPage() {
  try {
    const sp = (window as any).Telegram?.WebApp?.initDataUnsafe?.start_param as string | undefined
    const path = parseStartParam(sp) ?? window.location.pathname
    let role: string | undefined
    try { role = JSON.parse(localStorage.getItem("session") || "{}")?.state?.role } catch { /* yo'q */ }
    const go = (f: () => Promise<unknown>) => { f().catch(() => {}) }
    if (path.startsWith("/test/")) go(loadTestPage)
    else if (path.startsWith("/practice/")) go(loadPracticePage)
    else if (path.startsWith("/challenge/")) go(loadChallengePage)
    else if (path.startsWith("/join/")) go(loadJoin)
    else if (path.startsWith("/course")) go(loadCourse)
    else if (path === "/student/achievements") go(loadAchievements)
    else if (path === "/teacher/billing") go(loadBilling)
    else if (path.startsWith("/teacher") || (path === "/" && role === "teacher")) go(loadTeacherHome)
    else if (path === "/" || path.startsWith("/student")) go(loadStudentHome)
  } catch { /* ixtiyoriy tezlashtirish */ }
}

// Sahifalar alohida yuklanadi: o'quvchi o'qituvchi sahifalari kodini yuklamaydi
const AttendanceSheet = lazy(() => import("@/pages/teacher/AttendanceSheet").then((m) => ({ default: m.AttendanceSheet })))
const ExamBuilder = lazy(() => import("@/pages/teacher/ExamBuilder").then((m) => ({ default: m.ExamBuilder })))
const TeacherHome = lazy(() => loadTeacherHome().then((m) => ({ default: m.TeacherHome })))
const TeacherStudents = lazy(() => import("@/pages/teacher/Students").then((m) => ({ default: m.TeacherStudents })))
const TeacherLibrary = lazy(() => import("@/pages/teacher/Library").then((m) => ({ default: m.TeacherLibrary })))
const Welcome = lazy(() => import("@/pages/Welcome").then((m) => ({ default: m.Welcome })))
const TeacherResultsList = lazy(() => import("@/pages/teacher/ResultsList").then((m) => ({ default: m.TeacherResultsList })))
const TeacherGroups = lazy(() => import("@/pages/teacher/Groups").then((m) => ({ default: m.TeacherGroups })))
const AdminHome = lazy(() => import("@/pages/admin/AdminHome").then((m) => ({ default: m.AdminHome })))
const AdminPayments = lazy(() => import("@/pages/admin/Payments").then((m) => ({ default: m.AdminPayments })))
const CardsStats = lazy(() => import("@/pages/teacher/CardsStats").then((m) => ({ default: m.CardsStats })))
const TeacherBook = lazy(() => import("@/pages/teacher/Books").then((m) => ({ default: m.TeacherBook })))
const BookReader = lazy(() => import("@/pages/BookReader").then((m) => ({ default: m.BookReader })))
const SpacePage = lazy(() => import("@/pages/teacher/Space").then((m) => ({ default: m.SpacePage })))
const GroupDetail = lazy(() => import("@/pages/teacher/GroupDetail").then((m) => ({ default: m.GroupDetail })))
const StudentDetail = lazy(() => import("@/pages/teacher/StudentDetail").then((m) => ({ default: m.StudentDetail })))
const CenterHome = lazy(() => import("@/pages/teacher/Center").then((m) => ({ default: m.CenterHome })))
const CenterDetail = lazy(() => import("@/pages/teacher/Center").then((m) => ({ default: m.CenterDetail })))
const CenterStudent = lazy(() => import("@/pages/teacher/CenterStudent").then((m) => ({ default: m.CenterStudent })))
const CenterBilling = lazy(() => import("@/pages/teacher/CenterBilling").then((m) => ({ default: m.CenterBilling })))
const Billing = lazy(() => loadBilling().then((m) => ({ default: m.Billing })))
const NewTest = lazy(() => import("@/pages/teacher/NewTest").then((m) => ({ default: m.NewTest })))
const EditTest = lazy(() => import("@/pages/teacher/EditTest").then((m) => ({ default: m.EditTest })))
const Launch = lazy(() => import("@/pages/teacher/Launch").then((m) => ({ default: m.Launch })))
const Radar = lazy(() => import("@/pages/teacher/Radar").then((m) => ({ default: m.Radar })))
const TeacherResults = lazy(() => import("@/pages/teacher/Results").then((m) => ({ default: m.TeacherResults })))
const StudentHome = lazy(() => loadStudentHome().then((m) => ({ default: m.StudentHome })))
const MistakesPage = lazy(() => import("@/pages/student/Mistakes").then((m) => ({ default: m.MistakesPage })))
const StudentRating = lazy(() => import("@/pages/student/Rating").then((m) => ({ default: m.StudentRating })))
const StudentTests = lazy(() => import("@/pages/student/Tests").then((m) => ({ default: m.StudentTests })))
const StudentResults = lazy(() => import("@/pages/student/Results").then((m) => ({ default: m.StudentResults })))
const TestPage = lazy(() => loadTestPage().then((m) => ({ default: m.TestPage })))
const LiveRoom = lazy(() => import("@/pages/student/LiveRoom").then((m) => ({ default: m.LiveRoom })))
const LiveHost = lazy(() => import("@/pages/teacher/LiveHost").then((m) => ({ default: m.LiveHost })))
const Achievements = lazy(() => loadAchievements().then((m) => ({ default: m.Achievements })))
const LeaguePage = lazy(() => import("@/pages/League").then((m) => ({ default: m.LeaguePage })))
const RatingChannelPage = lazy(() => import("@/pages/admin/RatingChannel").then((m) => ({ default: m.RatingChannelPage })))
const TeacherProfilePage = lazy(() => import("@/pages/teacher/Profile").then((m) => ({ default: m.TeacherProfilePage })))
const CatalogPage = lazy(() => import("@/pages/teacher/Catalog").then((m) => ({ default: m.CatalogPage })))
const ChallengePage = lazy(() => loadChallengePage().then((m) => ({ default: m.ChallengePage })))
const Invite = lazy(() => import("@/pages/Invite").then((m) => ({ default: m.Invite })))
const Join = lazy(() => loadJoin().then((m) => ({ default: m.Join })))
const CoursePage = lazy(() => loadCourse().then((m) => ({ default: m.CoursePage })))
const CoursesPage = lazy(() => loadCourse().then((m) => ({ default: m.CoursesPage })))
const CoursePayPage = lazy(() => import("@/pages/student/CoursePay").then((m) => ({ default: m.CoursePayPage })))
const CourseEditor = lazy(() => import("@/pages/teacher/CourseEditor").then((m) => ({ default: m.CourseEditor })))
const OpenPage = lazy(() => import("@/pages/student/Open").then((m) => ({ default: m.OpenPage })))
const OpenRound = lazy(() => import("@/pages/student/Open").then((m) => ({ default: m.OpenRound })))
const PracticePage = lazy(() => loadPracticePage().then((m) => ({ default: m.PracticePage })))

function RootRedirect() {
  const role = useSession((s) => s.role)
  const canTeach = useSession((s) => s.canTeach)
  const groups = useTests((s) => s.groups)
  // Hech qaysi guruhda yo'q va tanishtiruvni ko'rmagan — yangi odam
  if (!canTeach && groups.length === 0 && !localStorage.getItem(WELCOME_SEEN)) return <Navigate to="/welcome" replace />
  return <Navigate to={role === "teacher" ? "/teacher" : "/student"} replace />
}

export default function App() {
  useNavTracker()
  const { pathname } = useLocation()
  return (
    <ErrorBoundary resetKey={pathname}>
    <Suspense fallback={<div className="grid min-h-dvh place-items-center text-pen"><Spinner size={26} /></div>}>
    <Routes>
      {/* Test ishlash: to'liq ekran, yon panelsiz */}
      <Route path="/test/:id" element={<TestPage />} />
      {/* Kurs kutubxonasidan mashq */}
      <Route path="/practice/:id" element={<PracticePage />} />
      <Route path="/open" element={<OpenPage />} />
      <Route path="/open/:code" element={<OpenRound />} />
      <Route path="/challenge/:code" element={<ChallengePage />} />
      {/* Jonli musobaqa (o'quvchi) */}
      <Route path="/live/:id" element={<LiveRoom />} />

      {/* Tanishtiruv: yangi foydalanuvchi birinchi ko'radigan sahifa */}
      <Route path="/welcome" element={<Welcome />} />

      <Route element={<AppShell />}>
        <Route path="/" element={<RootRedirect />} />

        <Route path="/admin" element={<AdminHome />} />
        <Route path="/admin/payments" element={<AdminPayments />} />
        <Route path="/admin/channel" element={<RatingChannelPage />} />
        <Route path="/regions" element={<RootRedirect />} />
        <Route path="/teacher" element={<TeacherHome />} />
        <Route path="/teacher/groups" element={<TeacherGroups />} />
        <Route path="/teacher/groups/:id" element={<GroupDetail />} />
        <Route path="/teacher/spaces/:id" element={<SpacePage />} />
        <Route path="/teacher/books" element={<Navigate to="/teacher/library?tab=books" replace />} />
        <Route path="/teacher/books/:id" element={<TeacherBook />} />
        <Route path="/book/:id" element={<BookReader />} />
        <Route path="/teacher/courses" element={<Navigate to="/teacher" replace />} />
        <Route path="/teacher/library" element={<TeacherLibrary />} />
        <Route path="/teacher/students" element={<TeacherStudents />} />
        <Route path="/teacher/course/:id" element={<CourseEditor />} />
        <Route path="/course/:id" element={<CoursePage />} />
        <Route path="/course/:id/pay" element={<CoursePayPage />} />
        <Route path="/courses" element={<CoursesPage />} />
        <Route path="/teacher/students/:id" element={<StudentDetail />} />
        <Route path="/teacher/billing" element={<Billing />} />
        <Route path="/teacher/center" element={<CenterHome />} />
        <Route path="/teacher/center/:id" element={<CenterDetail />} />
        <Route path="/teacher/center/:id/student/:sid" element={<CenterStudent />} />
        <Route path="/teacher/center/:id/billing" element={<CenterBilling />} />
        <Route path="/teacher/center/:id/attendance/:lid/:date" element={<AttendanceSheet />} />
        <Route path="/teacher/rating" element={<Navigate to="/teacher/results" replace />} />
        <Route path="/teacher/new" element={<NewTest />} />
        <Route path="/teacher/catalog" element={<CatalogPage />} />
        <Route path="/teacher/profile" element={<TeacherProfilePage />} />
        <Route path="/teacher/edit" element={<EditTest />} />
        <Route path="/teacher/exam/:format" element={<ExamBuilder />} />
        <Route path="/teacher/launch" element={<Launch />} />
        <Route path="/teacher/radar/:id" element={<Radar />} />
        <Route path="/teacher/cards/:id" element={<CardsStats />} />
        <Route path="/teacher/live/:id" element={<LiveHost />} />
        <Route path="/teacher/results" element={<TeacherResultsList />} />
        <Route path="/teacher/results/:id" element={<TeacherResults />} />

        <Route path="/student" element={<StudentHome />} />
        <Route path="/student/tests" element={<StudentTests />} />
        <Route path="/student/mistakes" element={<MistakesPage />} />
        <Route path="/student/rating" element={<StudentRating />} />
        <Route path="/student/results" element={<StudentResults />} />
        <Route path="/student/achievements" element={<Achievements />} />
        <Route path="/league/:id" element={<LeaguePage />} />
        <Route path="/invite" element={<Invite />} />
        <Route path="/join/:code" element={<Join />} />

        <Route path="*" element={<RootRedirect />} />
      </Route>
    </Routes>
    </Suspense>
    </ErrorBoundary>
  )
}