import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { History, Users } from "lucide-react"
import { NoCourse, courseChats, useCoursePick, useMyCourses } from "@/components/course/CourseScope"
import { NextLesson } from "@/components/course/NextLesson"
import { RatingList } from "@/components/RatingList"
import { Screen } from "@/components/Screen"
import { Button } from "@/components/ui/button"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { EmptyState, ListSkeleton } from "@/components/ui/feedback"
import { SearchInput } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { ChipTabs, Tabs } from "@/components/ui/tabs"
import * as api from "@/lib/api"
import { useKept } from "@/lib/nav"
import { matches } from "@/lib/search"
import type { Period, RatingRow } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useMyTests } from "@/store/teacherData"

/** /teacher/results — bitta kurs natijalari: keyingi darsga tayyorlik, imtihon va testlar, o'quvchilarning umumiy natijasi */
export function TeacherResultsList() {
  const navigate = useNavigate()
  const tests = useMyTests()
  const { loading, courses, free } = useMyCourses()
  const { current, setPicked } = useCoursePick(courses)
  const [part, setPart] = useKept<"next" | "tests" | "students">("res-part", "next")
  const [period, setPeriod] = useKept<Period>("res-period", "month")
  const [q, setQ] = useKept("res-q", "")
  // Kurs ochilmasdan oldin o'tkazilgan testlar yo'qolib qolmasin: ular alohida bandda
  const [loose, setLoose] = useState(false)
  const [rows, setRows] = useState<RatingRow[] | null>(null)
  const [failed, setFailed] = useState("")

  const done = tests.filter((t) => t.status === "finished" && t.mode !== "cards")
  const freeIds = free.map((g) => g.id)
  const orphan = done.filter((t) => t.groupIds.every((g) => freeIds.includes(g)))
  const outside = orphan.length > 0 && (loose || !current)
  const id = current?.course.id
  useEffect(() => {
    if (!id || outside || part !== "students") return
    let live = true
    setRows(null)
    setFailed("")
    api
      .getCourseRating(period, id)
      .then((r) => live && setRows(r.rows ?? []))
      .catch((e) => live && setFailed((e as Error).message))
    return () => {
      live = false
    }
  }, [id, period, part, outside])

  if (loading)
    return (
      <Screen title="Natijalar">
        <ListSkeleton rows={5} />
      </Screen>
    )
  if (!current && !outside)
    return (
      <Screen title="Natijalar">
        <NoCourse text="Kurs ochib, imtihon yoki test o'tkazsangiz, natijalar shu yerda yig'iladi." />
      </Screen>
    )

  const chats = current ? courseChats(current) : []
  const mine = outside ? orphan : done.filter((t) => t.groupIds.some((g) => chats.includes(g)))
  const list = mine.filter((t) => matches(q, t.title, t.subject))
  const scored = mine.filter((t) => t.avg != null && t.submitted > 0)
  const avg = scored.length ? Math.round(scored.reduce((n, t) => n + (t.avg ?? 0), 0) / scored.length) : 0
  const joined = mine.reduce((n, t) => n + t.submitted, 0)
  const of = mine.reduce((n, t) => n + t.total, 0)
  const options = [...courses.map((s) => ({ value: s.course.id, label: s.course.title })), ...(orphan.length ? [{ value: "loose", label: "Kursga kirmagan testlar" }] : [])]
  const shownRows = (rows ?? []).filter((r) => matches(q, r.student.name))

  return (
    <Screen title="Natijalar">
      {options.length > 1 && (
        <Select
          title="Qaysi kurs?"
          className="bg-card shadow-card md:max-w-[380px]"
          value={outside ? "loose" : (id ?? "")}
          onChange={(v) => {
            setLoose(v === "loose")
            if (v !== "loose") setPicked(v)
          }}
          options={options}
        />
      )}
      {!outside && (
        <Tabs
          value={part}
          onChange={(v) => {
            setPart(v)
            setQ("")
          }}
          items={[
            { value: "next", label: "Keyingi dars" },
            { value: "tests", label: "Testlar" },
            { value: "students", label: "O'quvchilar" },
          ]}
        />
      )}

      {(outside || part !== "next") && (
        <StatStrip
          items={[
            { label: "Tugagan test", value: mine.length },
            { label: "O'rtacha natija", value: `${avg}%`, tone: avg >= 70 ? "green" : undefined },
            { label: "Qatnashish", value: `${of ? Math.round((joined / of) * 100) : 0}%` },
          ]}
        />
      )}

      {!outside && part === "next" ? (
        id && <NextLesson key={id} courseId={id} />
      ) : outside || part === "tests" ? (
        mine.length === 0 ? (
          <EmptyState
            icon={<History size={24} />}
            title="Yakunlangan imtihon hali yo'q"
            text="Imtihon tugagach, o'quvchilar bali va savollar tahlili shu yerda chiqadi."
            action={<Button onClick={() => navigate(`/teacher/course/${id}?tab=exams`)}>Kurs imtihonlari</Button>}
          />
        ) : (
          <div className="space-y-3">
            <SearchInput value={q} onChange={setQ} placeholder="Test nomi" />
            {list.length === 0 ? (
              <p className="py-8 text-center text-sm text-hint">Bunday test topilmadi.</p>
            ) : (
              <Section>
                {list.map((t) => {
                  const p = t.avg ?? 0
                  return (
                    <Row
                      key={t.id}
                      chevron
                      onClick={() => navigate(`/teacher/results/${t.id}`)}
                      title={t.title}
                      subtitle={`${t.submitted}/${t.total} topshirdi · ${t.questions} savol`}
                      trailing={<span className={cn("tabular text-[17px] font-bold", t.avg == null ? "text-hint" : p >= 80 ? "text-success" : p >= 50 ? "text-ink" : "text-danger")}>{t.avg == null ? "–" : `${p}%`}</span>}
                    />
                  )
                })}
              </Section>
            )}
          </div>
        )
      ) : (
        <div className="space-y-3">
          <ChipTabs
            value={period}
            onChange={setPeriod}
            items={[
              { value: "month", label: "Shu oy" },
              { value: "all", label: "Umumiy" },
            ]}
          />
          {failed ? (
            <EmptyState icon={<Users size={24} />} title="Natijalar ochilmadi" text={failed} />
          ) : !rows ? (
            <ListSkeleton rows={6} />
          ) : rows.length === 0 ? (
            <EmptyState icon={<Users size={24} />} title="Hali natija yo'q" text="Bu davrda yakunlangan imtihon yo'q." />
          ) : (
            <>
              <SearchInput value={q} onChange={setQ} placeholder="O'quvchi ismi" />
              {shownRows.length ? <RatingList rows={shownRows} onSelect={(sid) => navigate(`/teacher/students/${sid}`)} /> : <p className="py-8 text-center text-sm text-hint">Bunday o'quvchi topilmadi.</p>}
            </>
          )}
        </div>
      )}
    </Screen>
  )
}
