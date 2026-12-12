import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import * as api from "@/lib/api"
import type { BookView, CourseSummary } from "@/lib/types"
import { BookCard } from "@/components/book/BookKit"
import { HomeworkRow, WeekBoard, openHomework, type WeekItem } from "@/components/course/HubKit"
import { CourseCards } from "@/pages/student/Course"
import { InviteBanner } from "@/components/growth/InviteBanner"
import { BellRing, BookOpen, Clock, Zap, FileImage, Layers, ListChecks } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Row, Section } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/feedback"
import { closesText } from "@/lib/exam"
import { libraryHref, libraryOpen } from "@/lib/library"
import { groupName } from "@/lib/names"
import type { PracticeStat, Test } from "@/lib/types"
import { useTests } from "@/store/tests"
import { knownCount } from "@/components/question/Flashcards"
import { CheckinBanner } from "@/components/CheckinBanner"
import { MistakesBanner } from "@/pages/student/Mistakes"
import { GameSummary } from "@/components/game/GameSummary"

export function StudentHome() {
  const navigate = useNavigate()
  const tests = useTests((s) => s.tests)
  const [courses, setCourses] = useState<CourseSummary[]>([])
  const [books, setBooks] = useState<BookView[]>([])
  useEffect(() => {
    api
      .getBooks()
      .then((r) => setBooks(r.books.filter((b) => b.role === "student")))
      .catch(() => {})
  }, [])
  useEffect(() => {
    api
      .getMyCourses()
      .then((r) => setCourses(r.courses))
      .catch(() => {})
  }, [])
  const homework = openHomework(books)
  const lessons: WeekItem[] = courses
    .flatMap((s) => (s.lessons ?? []).map((o) => ({ ...o, course: courses.length > 1 ? s.course.title : undefined, courseId: s.course.id })))
    .sort((a, b) => a.at - b.at)
  // Kurs testlari kutubxona ro'yxatida takrorlanmaydi: ular kurs yo'lida, navbati bilan ochiladi
  const courseTests = new Set(courses.flatMap((c) => c.course.steps.map((s) => s.testId).filter(Boolean)))
  // O'zim admin bo'lgan guruh testlari bu yerda emas (ular o'qituvchi bo'limida)
  const active = tests.filter((t) => t.status === "active" && !t.mine && !(t.mode === "cards" && t.library))
  const library = tests.filter((t) => !t.mine && libraryOpen(t) && !courseTests.has(t.id))
  const practice = useTests((s) => s.practice)

  return (
    <Screen
      title="Kursim"
      asideFirst
      aside={
        <>
          <CheckinBanner />
          <GameSummary />
          <MistakesBanner />
          <InviteBanner />
        </>
      }
    >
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
      {courses.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-[13px] font-semibold text-hint">{courses.length > 1 ? "Kurslarim" : "Kursim"}</h2>
          <CourseCards list={courses} />
        </section>
      )}
      {active.length === 0 && library.length === 0 && (courses.length > 0 || books.length > 0) ? null : active.length === 0 && library.length === 0 ? (
        <EmptyState
          icon={<BellRing size={24} />}
          title="Hozircha faol test yo'q"
          text="O'qituvchi test boshlaganda guruhingizga xabar keladi. Xabardagi tugmani bossangiz, test shu yerda ochiladi."
        />
      ) : active.length === 0 ? (
        <p className="flex items-center gap-2 px-1 text-sm text-hint">
          <BellRing size={16} /> Hozircha faol test yo'q. Kutubxonadagi testlarni mashq qilib turing.
        </p>
      ) : (
        <section className="space-y-2">
        <h2 className="px-1 text-[13px] font-semibold text-hint">Hozir ishlanadigan testlar</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[repeat(auto-fill,minmax(330px,1fr))] md:gap-4">
          {active.map((t) => (
            <article key={t.id} className="flex flex-col rounded-card bg-card p-5 shadow-card">
              <div className="flex items-center justify-between gap-2">
                {t.live ? (
                  <Badge tone="warning">
                    <Zap size={12} /> {t.liveAuto ? "Guruh tanlovi" : "Jonli musobaqa"}
                  </Badge>
                ) : (
                  <Badge tone="success" dot>
                    Faol
                  </Badge>
                )}
                {!t.live && closesText(t) && <span className="text-[13px] text-hint">{closesText(t)}</span>}
              </div>
              <h3 className="mt-2.5 text-[20px] font-bold leading-snug tracking-[-0.02em]">{t.title}</h3>
              <p className="mt-0.5 text-sm text-hint">
                {t.subject}
                {t.groupIds[0] ? ` · ${groupName(t.groupIds[0])}` : ""}
              </p>
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
                <span className="flex items-center gap-1.5">
                  {t.mode === "cards" ? <Layers size={16} className="text-hint" /> : <ListChecks size={16} className="text-hint" />}
                  {t.questions} ta {t.mode === "cards" ? "karta" : "savol"}
                </span>
                {t.mode !== "cards" && (
                  <span className="flex items-center gap-1.5">
                    <Clock size={16} className="text-hint" /> {t.live ? `har savolga ${t.liveSec} soniya` : t.deadlineAt ? `boshlagach ${t.durationMin} daqiqa` : `${t.durationMin} daqiqa`}
                  </span>
                )}
                {t.mode === "sheet" && (
                  <span className="flex items-center gap-1.5">
                    <FileImage size={16} className="text-hint" /> Javoblar varag'i
                  </span>
                )}
              </div>
              <div className="mt-auto pt-5"><Button size="lg" className="w-full" onClick={() => navigate(t.live ? `/live/${t.id}` : `/test/${t.id}`)}>
                {t.mode === "cards" ? "Kartalarni ochish" : t.live ? "Musobaqaga kirish" : "Testni boshlash"}
              </Button></div>
            </article>
          ))}
        </div>
        </section>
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
      {library.length > 0 && <LibraryList tests={library} practice={practice} />}
    </Screen>
  )
}

/** Guruh kutubxonasi: istalgan vaqtda mashq, reytingga ta'sir qilmaydi */
function LibraryList({ tests, practice }: { tests: Test[]; practice: Record<string, PracticeStat> }) {
  const navigate = useNavigate()
  // Hali mashq qilinmaganlar tepada
  const sorted = [...tests].sort((a, b) => Number(!!practice[a.id]) - Number(!!practice[b.id]))
  return (
    <Section title="Guruh kutubxonasi" footer="Istalgan vaqtda, istalgancha mashq qiling. Natija reytingga ta'sir qilmaydi.">
      {sorted.map((t) => {
        const st = practice[t.id]
        const cards = t.mode === "cards"
        return (
          <Row
            key={t.id}
            chevron
            onClick={() => navigate(libraryHref(t))}
            leading={
              <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
                {cards ? <Layers size={18} /> : <BookOpen size={18} />}
              </span>
            }
            title={t.title}
            subtitle={`${t.subject}${t.groupIds[0] ? ` · ${groupName(t.groupIds[0])}` : ""} · ${t.questions} ta ${cards ? "karta" : "savol"}`}
            trailing={
              cards ? (
                <CardsProgress id={t.id} total={t.questions} />
              ) : st ? (
                <span className="tabular font-semibold">{st.best}%</span>
              ) : (
                <Badge tone="primary">Yangi</Badge>
              )
            }
          />
        )
      })}
    </Section>
  )
}

/** Flesh-kartalar: shu qurilmada nechta karta o'rganilgan */
function CardsProgress({ id, total }: { id: string; total: number }) {
  const n = Math.min(knownCount(`cards:${id}`), total)
  if (n === 0) return <Badge tone="primary">Yangi</Badge>
  if (n >= total) return <Badge tone="success">✓ O'rganildi</Badge>
  return (
    <span className="tabular font-semibold">
      {n}/{total}
    </span>
  )
}
