import { useCallback, useEffect, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { SearchX } from "lucide-react"
import { CoursePicker, NoCourse, useCoursePick, useMyCourses } from "@/components/course/CourseScope"
import { StudentSheet, StudentsTab } from "@/components/course/Students"
import { Screen } from "@/components/Screen"
import { StatStrip } from "@/components/ui/card"
import { EmptyState, ListSkeleton } from "@/components/ui/feedback"
import { SearchInput } from "@/components/ui/input"
import { ChipTabs } from "@/components/ui/tabs"
import * as api from "@/lib/api"
import { matches } from "@/lib/search"
import type { CourseStudentRow } from "@/lib/types"

type Filter = "all" | "idle" | "blocked" | "done"

/** /teacher/students — kurs o'quvchilari: kim qayerga yetgan, kimga yordam kerak */
export function TeacherStudents() {
  const [params, setParams] = useSearchParams()
  const { loading, courses } = useMyCourses()
  const { current, setPicked } = useCoursePick(courses, params.get("course"))
  const id = current?.course.id
  const [data, setData] = useState<api.CourseAdminResp | null>(null)
  const [error, setError] = useState("")
  const [q, setQ] = useState("")
  const [filter, setFilter] = useState<Filter>("all")
  const [student, setStudent] = useState<CourseStudentRow | null>(null)

  const load = useCallback(() => {
    if (!id) return
    let live = true
    setError("")
    api
      .getCourse(id)
      .then((r) => {
        if (!live) return
        if (r.state === "admin") setData(r)
        else setError("Bu kurs o'quvchilarini faqat uning admini ko'radi")
      })
      .catch((e) => live && setError((e as Error).message))
    return () => {
      live = false
    }
  }, [id])
  useEffect(() => {
    setData(null)
    return load()
  }, [load])

  if (!loading && !id)
    return (
      <Screen title="O'quvchilar">
        <NoCourse text="Kurs ochsangiz, uning guruhi va kanalidagi o'quvchilar shu yerda chiqadi." />
      </Screen>
    )

  const steps = data?.course.course.steps ?? []
  const rows = data?.students ?? []
  const is: Record<Filter, (r: CourseStudentRow) => boolean> = {
    all: () => true,
    idle: (r) => r.done === 0,
    blocked: (r) => r.steps.some((s) => s.state === "blocked"),
    done: (r) => steps.length > 0 && r.done === steps.length,
  }
  const n = (f: Filter) => rows.filter(is[f]).length
  const shown = rows.filter((r) => is[filter](r) && matches(q, r.student.name))

  return (
    <Screen title="O'quvchilar">
      <CoursePicker
        courses={courses}
        value={id ?? ""}
        onChange={(v) => {
          setParams({}, { replace: true })
          setPicked(v)
          setFilter("all")
        }}
      />
      {error ? (
        <EmptyState icon={<SearchX size={24} />} title="Ro'yxat ochilmadi" text={error} />
      ) : !data ? (
        <ListSkeleton rows={6} />
      ) : (
        <>
          <StatStrip
            items={[
              { label: "O'quvchi", value: rows.length },
              { label: "Boshlagan", value: rows.length - n("idle") },
              { label: "Tugatgan", value: n("done"), tone: "green" },
            ]}
          />
          {rows.length > 0 && (
            <div className="space-y-3">
              <SearchInput value={q} onChange={setQ} placeholder="O'quvchi ismi" />
              <ChipTabs
                value={filter}
                onChange={setFilter}
                items={(
                  [
                    { value: "all", label: "Hammasi", count: rows.length },
                    { value: "idle", label: "Boshlamagan", count: n("idle") },
                    { value: "blocked", label: "Urinishi tugagan", count: n("blocked") },
                    { value: "done", label: "Tugatgan", count: n("done") },
                  ] as { value: Filter; label: string; count: number }[]
                ).filter((x) => x.value === "all" || x.value === filter || x.count > 0)}
              />
            </div>
          )}
          {rows.length > 0 && shown.length === 0 ? (
            <p className="py-8 text-center text-sm text-hint">Bunday o'quvchi topilmadi.</p>
          ) : (
            <StudentsTab rows={shown} steps={steps} onOpen={setStudent} />
          )}
          <StudentSheet
            courseId={data.course.course.id}
            row={student}
            steps={steps}
            onClose={() => setStudent(null)}
            onGranted={() => {
              setStudent(null)
              load()
            }}
          />
        </>
      )}
    </Screen>
  )
}
