import { lazy, Suspense } from "react"
import { Navigate, Route, Routes, useLocation } from "react-router-dom"
import { ErrorBoundary } from "@/components/ErrorBoundary"
import { AppShell } from "@/components/AppShell"
import { useSession } from "@/store/session"
import { Spinner } from "@/components/ui/spinner"

// Sahifalar alohida yuklanadi: o'quvchi o'qituvchi sahifalari kodini yuklamaydi
const AttendanceSheet = lazy(() => import("@/pages/teacher/AttendanceSheet").then((m) => ({ default: m.AttendanceSheet })))
const ExamBuilder = lazy(() => import("@/pages/teacher/ExamBuilder").then((m) => ({ default: m.ExamBuilder })))
const TeacherHome = lazy(() => import("@/pages/teacher/Home").then((m) => ({ default: m.TeacherHome })))
const TeacherGroups = lazy(() => import("@/pages/teacher/Groups").then((m) => ({ default: m.TeacherGroups })))
const AdminPayments = lazy(() => import("@/pages/admin/Payments").then((m) => ({ default: m.AdminPayments })))
const CardsStats = lazy(() => import("@/pages/teacher/CardsStats").then((m) => ({ default: m.CardsStats })))
const GroupDetail = lazy(() => import("@/pages/teacher/GroupDetail").then((m) => ({ default: m.GroupDetail })))
const StudentDetail = lazy(() => import("@/pages/teacher/StudentDetail").then((m) => ({ default: m.StudentDetail })))
const CenterHome = lazy(() => import("@/pages/teacher/Center").then((m) => ({ default: m.CenterHome })))
const CenterDetail = lazy(() => import("@/pages/teacher/Center").then((m) => ({ default: m.CenterDetail })))
const CenterStudent = lazy(() => import("@/pages/teacher/CenterStudent").then((m) => ({ default: m.CenterStudent })))
const CenterBilling = lazy(() => import("@/pages/teacher/CenterBilling").then((m) => ({ default: m.CenterBilling })))
const Billing = lazy(() => import("@/pages/teacher/Billing").then((m) => ({ default: m.Billing })))
const NewTest = lazy(() => import("@/pages/teacher/NewTest").then((m) => ({ default: m.NewTest })))
const EditTest = lazy(() => import("@/pages/teacher/EditTest").then((m) => ({ default: m.EditTest })))
const Launch = lazy(() => import("@/pages/teacher/Launch").then((m) => ({ default: m.Launch })))
const Radar = lazy(() => import("@/pages/teacher/Radar").then((m) => ({ default: m.Radar })))
const TeacherResults = lazy(() => import("@/pages/teacher/Results").then((m) => ({ default: m.TeacherResults })))
const TeacherRating = lazy(() => import("@/pages/teacher/Rating").then((m) => ({ default: m.TeacherRating })))
const StudentHome = lazy(() => import("@/pages/student/Home").then((m) => ({ default: m.StudentHome })))
const StudentRating = lazy(() => import("@/pages/student/Rating").then((m) => ({ default: m.StudentRating })))
const StudentResults = lazy(() => import("@/pages/student/Results").then((m) => ({ default: m.StudentResults })))
const TestPage = lazy(() => import("@/pages/student/TestPage").then((m) => ({ default: m.TestPage })))
const LiveRoom = lazy(() => import("@/pages/student/LiveRoom").then((m) => ({ default: m.LiveRoom })))
const LiveHost = lazy(() => import("@/pages/teacher/LiveHost").then((m) => ({ default: m.LiveHost })))
const Achievements = lazy(() => import("@/pages/student/Achievements").then((m) => ({ default: m.Achievements })))
const LeaguePage = lazy(() => import("@/pages/League").then((m) => ({ default: m.LeaguePage })))
const RegionsPage = lazy(() => import("@/pages/Regions").then((m) => ({ default: m.RegionsPage })))
const RatingChannelPage = lazy(() => import("@/pages/admin/RatingChannel").then((m) => ({ default: m.RatingChannelPage })))
const TeacherProfilePage = lazy(() => import("@/pages/teacher/Profile").then((m) => ({ default: m.TeacherProfilePage })))
const CatalogPage = lazy(() => import("@/pages/teacher/Catalog").then((m) => ({ default: m.CatalogPage })))
const ChallengePage = lazy(() => import("@/pages/Challenge").then((m) => ({ default: m.ChallengePage })))
const Invite = lazy(() => import("@/pages/Invite").then((m) => ({ default: m.Invite })))
const Join = lazy(() => import("@/pages/Join").then((m) => ({ default: m.Join })))
const CoursePage = lazy(() => import("@/pages/student/Course").then((m) => ({ default: m.CoursePage })))
const CoursesPage = lazy(() => import("@/pages/student/Course").then((m) => ({ default: m.CoursesPage })))
const TeacherCourses = lazy(() => import("@/pages/teacher/Courses").then((m) => ({ default: m.TeacherCourses })))
const CourseEditor = lazy(() => import("@/pages/teacher/CourseEditor").then((m) => ({ default: m.CourseEditor })))
const PracticePage = lazy(() => import("@/pages/student/Practice").then((m) => ({ default: m.PracticePage })))

function RootRedirect() {
  const role = useSession((s) => s.role)
  return <Navigate to={role === "teacher" ? "/teacher" : "/student"} replace />
}

export default function App() {
  const { pathname } = useLocation()
  return (
    <ErrorBoundary resetKey={pathname}>
    <Suspense fallback={<div className="grid min-h-dvh place-items-center text-pen"><Spinner size={26} /></div>}>
    <Routes>
      {/* Test ishlash: to'liq ekran, yon panelsiz */}
      <Route path="/test/:id" element={<TestPage />} />
      {/* Guruh kutubxonasidan mashq */}
      <Route path="/practice/:id" element={<PracticePage />} />
      <Route path="/challenge/:code" element={<ChallengePage />} />
      {/* Jonli musobaqa (o'quvchi) */}
      <Route path="/live/:id" element={<LiveRoom />} />

      <Route element={<AppShell />}>
        <Route path="/" element={<RootRedirect />} />

        <Route path="/admin/payments" element={<AdminPayments />} />
        <Route path="/admin/channel" element={<RatingChannelPage />} />
        <Route path="/regions" element={<RegionsPage />} />
        <Route path="/teacher" element={<TeacherHome />} />
        <Route path="/teacher/groups" element={<TeacherGroups />} />
        <Route path="/teacher/groups/:id" element={<GroupDetail />} />
        <Route path="/teacher/courses" element={<TeacherCourses />} />
        <Route path="/teacher/course/:id" element={<CourseEditor />} />
        <Route path="/course/:id" element={<CoursePage />} />
        <Route path="/courses" element={<CoursesPage />} />
        <Route path="/teacher/students/:id" element={<StudentDetail />} />
        <Route path="/teacher/billing" element={<Billing />} />
        <Route path="/teacher/center" element={<CenterHome />} />
        <Route path="/teacher/center/:id" element={<CenterDetail />} />
        <Route path="/teacher/center/:id/student/:sid" element={<CenterStudent />} />
        <Route path="/teacher/center/:id/billing" element={<CenterBilling />} />
        <Route path="/teacher/center/:id/attendance/:lid/:date" element={<AttendanceSheet />} />
        <Route path="/teacher/rating" element={<TeacherRating />} />
        <Route path="/teacher/new" element={<NewTest />} />
        <Route path="/teacher/catalog" element={<CatalogPage />} />
        <Route path="/teacher/profile" element={<TeacherProfilePage />} />
        <Route path="/teacher/edit" element={<EditTest />} />
        <Route path="/teacher/exam/:format" element={<ExamBuilder />} />
        <Route path="/teacher/launch" element={<Launch />} />
        <Route path="/teacher/radar/:id" element={<Radar />} />
        <Route path="/teacher/cards/:id" element={<CardsStats />} />
        <Route path="/teacher/live/:id" element={<LiveHost />} />
        <Route path="/teacher/results/:id" element={<TeacherResults />} />

        <Route path="/student" element={<StudentHome />} />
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