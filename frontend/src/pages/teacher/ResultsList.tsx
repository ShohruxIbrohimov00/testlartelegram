import { useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { GraduationCap, History } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Button } from "@/components/ui/button"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/feedback"
import { SearchInput } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Select } from "@/components/ui/select"
import * as api from "@/lib/api"
import { groupName } from "@/lib/names"
import { useKept } from "@/lib/nav"
import type { CourseSummary } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useMyGroups, useMyTests } from "@/store/teacherData"

/** /teacher/results — natijalar: kurs bo'yicha o'zlashtirish va yakunlangan testlar */
export function TeacherResultsList() {
  const navigate = useNavigate()
  const tests = useMyTests()
  const groups = useMyGroups()
  const [courses, setCourses] = useState<CourseSummary[]>([])
  const [pickedId, setPick] = useKept("res-pick", "all")
  const [q, setQ] = useKept("res-q", "")
  useEffect(() => {
    api
      .getTeacherCourses()
      .then((r) => setCourses([...new Map(r.groups.flatMap((x) => x.courses).map((s) => [s.course.id, s])).values()]))
      .catch(() => {})
  }, [])

  // Filtr: kurslar (guruh + kanal birga), keyin kursi yo'q guruhlar
  const filters = useMemo(() => {
    const cs = courses.map((s) => ({ id: s.course.id, label: s.course.title, chats: [s.course.groupId, ...(s.course.linked ?? [])] }))
    const busy = new Set(cs.flatMap((c) => c.chats))
    return [...cs, ...groups.filter((g) => !busy.has(g.id)).map((g) => ({ id: g.id, label: g.name, chats: [g.id] }))]
  }, [courses, groups])
  const done = useMemo(() => tests.filter((t) => t.status === "finished" && t.mode !== "cards"), [tests])
  const pick = filters.some((f) => f.id === pickedId) ? pickedId : "all"
  const chats = filters.find((f) => f.id === pick)?.chats
  const inPick = chats ? done.filter((t) => t.groupIds.some((g) => chats.includes(g))) : done
  const s = q.trim().toLowerCase()
  const list = inPick.filter((t) => !s || t.title.toLowerCase().includes(s))
  const scored = inPick.filter((t) => t.avg != null && t.submitted > 0)
  const avg = scored.length ? Math.round(scored.reduce((n, t) => n + (t.avg ?? 0), 0) / scored.length) : 0
  const joined = inPick.reduce((n, t) => n + t.submitted, 0)
  const of = inPick.reduce((n, t) => n + t.total, 0)
  const shownCourses = courses.filter((c) => c.course.published && (pick === "all" || pick === c.course.id))

  return (
    <Screen title="Natijalar">
      <StatStrip
        items={[
          { label: "Tugagan test", value: inPick.length },
          { label: "O'rtacha natija", value: `${avg}%`, tone: avg >= 70 ? "green" : undefined },
          { label: "Qatnashish", value: `${of ? Math.round((joined / of) * 100) : 0}%` },
        ]}
      />
      {filters.length > 1 && <Select title="Qaysi kurs yoki guruh?" className="bg-card shadow-card md:max-w-[380px]" value={pick} onChange={setPick} options={[{ value: "all", label: "Barcha kurs va guruhlar" }, ...filters.map((f) => ({ value: f.id, label: f.label }))]} />}

      {shownCourses.length > 0 && (
        <Section title="Kurs bo'yicha o'zlashtirish">
          {shownCourses.map((c) => (
            <Row
              key={c.course.id}
              chevron
              onClick={() => navigate(`/teacher/course/${c.course.id}?tab=students`)}
              leading={
                <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
                  <GraduationCap size={19} />
                </span>
              }
              title={c.course.title}
              subtitle={`${c.started ?? 0} o'quvchi boshlagan, ${c.finishers ?? 0} tasi tugatgan`}
              trailing={
                <span className="block w-20">
                  <span className="tabular block font-semibold">{c.avgPct ?? 0}%</span>
                  <Progress value={c.avgPct ?? 0} className="mt-1 h-1" />
                </span>
              }
            />
          ))}
        </Section>
      )}

      {done.length === 0 ? (
        <EmptyState
          icon={<History size={24} />}
          title="Yakunlangan test hali yo'q"
          text="Test tugagach, o'quvchilar bali va savollar tahlili shu yerda yig'iladi."
          action={<Button onClick={() => navigate("/teacher/library")}>Testlarim</Button>}
        />
      ) : (
        <div className="space-y-3">
          {inPick.length > 6 && <SearchInput value={q} onChange={setQ} placeholder="Test nomi" />}
          {list.length === 0 ? (
            <p className="py-8 text-center text-sm text-hint">{s ? "Bunday test topilmadi." : "Bu kursda yakunlangan test yo'q."}</p>
          ) : (
            <Section title="Testlar va imtihonlar">
              {list.map((t) => {
                const p = t.avg ?? 0
                return (
                  <Row
                    key={t.id}
                    chevron
                    onClick={() => navigate(`/teacher/results/${t.id}`)}
                    title={t.title}
                    subtitle={`${t.submitted}/${t.total} topshirdi · ${t.groupIds.map(groupName).join(", ")}`}
                    trailing={<span className={cn("tabular text-[17px] font-bold", t.avg == null ? "text-hint" : p >= 80 ? "text-success" : p >= 50 ? "text-ink" : "text-danger")}>{t.avg == null ? "–" : `${p}%`}</span>}
                  />
                )
              })}
            </Section>
          )}
        </div>
      )}
    </Screen>
  )
}
