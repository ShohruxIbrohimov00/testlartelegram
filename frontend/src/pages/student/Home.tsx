import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { GraduationCap, Layers, ListChecks, Zap } from "lucide-react"
import { BookCard } from "@/components/book/BookKit"
import { CheckinBanner } from "@/components/CheckinBanner"
import { HomeworkRow, WeekBoard, openHomework, type WeekItem } from "@/components/course/HubKit"
import { HomeTip } from "@/components/HomeTip"
import { Screen } from "@/components/Screen"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { EmptyState, ListSkeleton } from "@/components/ui/feedback"
import * as api from "@/lib/api"
import { closesText } from "@/lib/exam"
import type { BookView, CourseSummary } from "@/lib/types"
import { CourseCards } from "@/pages/student/Course"
import { useTests } from "@/store/tests"

/** /student — kurslarim: dars jadvali, uyga vazifa, kurslar va kitoblar */
export function StudentHome() {
  const navigate = useNavigate()
  const tests = useTests((s) => s.tests)
  const [courses, setCourses] = useState<CourseSummary[] | null>(null)
  const [books, setBooks] = useState<BookView[]>([])
  useEffect(() => {
    api
      .getBooks()
      .then((r) => setBooks(r.books.filter((b) => b.role === "student")))
      .catch(() => {})
    api
      .getMyCourses()
      .then((r) => setCourses(r.courses))
      .catch(() => setCourses([]))
  }, [])
  const list = courses ?? []
  const homework = openHomework(books)
  const lessons: WeekItem[] = list
    .flatMap((s) => (s.lessons ?? []).map((o) => ({ ...o, course: list.length > 1 ? s.course.title : undefined, courseId: s.course.id })))
    .sort((a, b) => a.at - b.at)
  const active = tests.filter((t) => t.status === "active" && !t.mine && !(t.mode === "cards" && t.library))

  return (
    <Screen title="Kurslar">
      <CheckinBanner />
      <HomeTip />
      {!courses ? (
        <ListSkeleton rows={3} />
      ) : (
        <>
          {active.length > 0 && (
            <Section
              title="Hozir ishlanadigan testlar"
              action={
                active.length > 2 ? (
                  <button type="button" className="text-[13px] font-semibold text-pen" onClick={() => navigate("/student/tests")}>
                    Hammasi ({active.length})
                  </button>
                ) : undefined
              }
            >
              {active.slice(0, 2).map((t) => (
                <Row
                  key={t.id}
                  chevron
                  onClick={() => navigate(t.live ? `/live/${t.id}` : `/test/${t.id}`)}
                  leading={
                    <span className="grid h-10 w-10 place-items-center rounded-full bg-success/12 text-success">{t.live ? <Zap size={18} /> : t.mode === "cards" ? <Layers size={18} /> : <ListChecks size={18} />}</span>
                  }
                  title={t.title}
                  subtitle={[`${t.questions} ta ${t.mode === "cards" ? "karta" : "savol"}`, t.live ? "jonli musobaqa" : closesText(t)].filter(Boolean).join(", ")}
                />
              ))}
            </Section>
          )}
          {lessons.length > 0 && (
            <section className="space-y-2">
              <h2 className="px-1 text-[13px] font-semibold text-hint">Dars jadvali</h2>
              <WeekBoard lessons={lessons} onPick={(o) => navigate(`/course/${o.courseId}`)} />
            </section>
          )}
          {homework.length > 0 && (
            <Section title="Uyga vazifa">
              {homework.slice(0, 5).map((h) => (
                <HomeworkRow key={`${h.book.id}-${h.task.id}`} h={h} onClick={() => navigate(`/book/${h.book.id}?page=${h.task.from}`)} />
              ))}
            </Section>
          )}
          {list.length > 0 ? (
            <section className="space-y-2">
              <h2 className="px-1 text-[13px] font-semibold text-hint">{list.length > 1 ? "Kurslarim" : "Kursim"}</h2>
              <CourseCards list={list} />
            </section>
          ) : (
            <EmptyState
              icon={<GraduationCap size={26} />}
              title="Hozircha kursingiz yo'q"
              text="O'qituvchingiz kurs ochganda u shu yerda paydo bo'ladi: dars jadvali, vazifalar, kitoblar va testlar bilan."
              action={<Button onClick={() => navigate("/student/tests")}>Testlarni ko'rish</Button>}
            />
          )}
          {books.length > 0 && (
            <section className="space-y-2">
              <h2 className="px-1 text-[13px] font-semibold text-hint">Kitoblarim</h2>
              <div className="grid gap-3 md:grid-cols-[repeat(auto-fill,minmax(330px,1fr))]">
                {books.map((b) => (
                  <BookCard key={b.id} b={b} onClick={() => navigate(`/book/${b.id}`)} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </Screen>
  )
}
