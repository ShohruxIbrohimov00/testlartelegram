import { useCallback, useEffect, useMemo, useState } from "react"
import { Navigate, useNavigate } from "react-router-dom"
import { GraduationCap } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Button } from "@/components/ui/button"
import { EmptyState, ListSkeleton } from "@/components/ui/feedback"
import { Select } from "@/components/ui/select"
import * as api from "@/lib/api"
import { useKept } from "@/lib/nav"
import type { CourseSummary, Group } from "@/lib/types"

export const courseChats = (s: CourseSummary) => [s.course.groupId, ...(s.course.linked ?? [])]

/** O'qituvchining kurslari va hali kursi yo'q guruh/kanallari. Bitta guruh va kanal — bitta kurs. */
export function useMyCourses() {
  const [data, setData] = useState<{ group: Group; courses: CourseSummary[] }[] | null>(null)
  const reload = useCallback(() => {
    api
      .getTeacherCourses()
      .then((r) => setData(r.groups))
      .catch(() => setData([]))
  }, [])
  useEffect(reload, [reload])
  // Ulangan kanal orqali ham kelishi mumkin: bitta kurs bir marta ko'rinsin
  const courses = useMemo(() => [...new Map((data ?? []).flatMap((x) => x.courses).map((s) => [s.course.id, s])).values()], [data])
  const free = useMemo(() => {
    const busy = new Set(courses.flatMap(courseChats))
    return (data ?? []).map((x) => x.group).filter((g) => !busy.has(g.id))
  }, [data, courses])
  return { loading: !data, courses, free }
}

/** Oxirgi tanlangan kurs: O'quvchilar va Natijalar bo'limlarida bir xil turadi */
export function useCoursePick(courses: CourseSummary[], wanted?: string | null) {
  const [picked, setPicked] = useKept("course-pick", wanted ?? "")
  useEffect(() => {
    if (wanted) setPicked(wanted)
  }, [wanted]) // eslint-disable-line react-hooks/exhaustive-deps
  const current = courses.find((s) => s.course.id === picked) ?? courses[0]
  return { current, setPicked }
}

/** Kurslar bittadan ko'p bo'lsagina chiqadi */
export function CoursePicker({ courses, value, onChange }: { courses: CourseSummary[]; value: string; onChange: (id: string) => void }) {
  if (courses.length < 2) return null
  return (
    <Select
      title="Qaysi kurs?"
      className="bg-card shadow-card md:max-w-[380px]"
      value={value}
      onChange={onChange}
      options={courses.map((s) => ({ value: s.course.id, label: s.course.title }))}
    />
  )
}

export function NoCourse({ text }: { text: string }) {
  const navigate = useNavigate()
  return <EmptyState icon={<GraduationCap size={24} />} title="Hali kurs yo'q" text={text} action={<Button onClick={() => navigate("/teacher")}>Kurs ochish</Button>} />
}

/** Eski manzillar (/teacher/library, /teacher/books): kutubxona endi kursning ichida */
export function ToCourse({ query }: { query: string }) {
  const { loading, courses } = useMyCourses()
  const { current } = useCoursePick(courses)
  if (loading)
    return (
      <Screen title="Kurs">
        <ListSkeleton rows={4} />
      </Screen>
    )
  return <Navigate to={current ? `/teacher/course/${current.course.id}?${query}` : "/teacher"} replace />
}
