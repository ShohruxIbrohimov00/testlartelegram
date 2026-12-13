import { useEffect, useMemo, useState } from "react"
import { RatingTabs } from "@/components/RatingTabs"
import { useKept } from "@/lib/nav"
import { Trophy, Users } from "lucide-react"
import { courseChats } from "@/components/course/CourseScope"
import { Screen } from "@/components/Screen"
import { RatingList } from "@/components/RatingList"
import { EmptyState, ListSkeleton } from "@/components/ui/feedback"
import { Select } from "@/components/ui/select"
import { Tabs } from "@/components/ui/tabs"
import * as api from "@/lib/api"
import type { CourseSummary, Period } from "@/lib/types"
import { useSession } from "@/store/session"
import { useTests } from "@/store/tests"

/** O'quvchi reytingi: kurs ichida. Kurslar bir nechta o'qituvchidan bo'lishi mumkin */
export function StudentRating() {
  const [period, setPeriod] = useKept<Period>("st-period", "month")
  const meId = useSession((s) => s.studentId)
  const allGroups = useTests((s) => s.groups)
  const adminIds = useTests((s) => s.adminGroupIds)
  const myGroups = useMemo(() => allGroups.filter((g) => !adminIds.includes(g.id)), [allGroups, adminIds])

  const [courses, setCourses] = useState<CourseSummary[] | null>(null)
  useEffect(() => {
    api
      .getMyCourses()
      .then((r) => setCourses(r.courses))
      .catch(() => setCourses([]))
  }, [])
  // Kursi hali ochilmagan guruhdagi natijalar ham yo'qolmasin: ular ro'yxat oxirida
  const options = useMemo(() => {
    const list = courses ?? []
    const inCourse = new Set(list.flatMap(courseChats))
    return [
      ...list.map((s) => ({ value: s.course.id, label: s.course.title, hint: s.teacher, group: false })),
      ...myGroups.filter((g) => !inCourse.has(g.id)).map((g) => ({ value: g.id, label: g.name, hint: "Kurs hali ochilmagan", group: true })),
    ]
  }, [courses, myGroups])
  const [picked, setPicked] = useKept("st-rating-course", "")
  const current = options.find((o) => o.value === picked) ?? options[0]
  const id = current?.value ?? ""
  const isGroup = !!current?.group

  const [data, setData] = useState<api.RatingResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!courses || !id) return
    let live = true
    setData(null)
    setError(null)
    ;(isGroup ? api.getRating(period, id) : api.getCourseRating(period, id))
      .then((r) => live && setData(r))
      .catch((e) => live && setError(e?.message || "Xatolik"))
    return () => {
      live = false
    }
  }, [period, courses, id, isGroup])

  if (!courses)
    return (
      <Screen title="Reyting">
        <RatingTabs value="rating" />
        <ListSkeleton rows={6} />
      </Screen>
    )
  if (!current)
    return (
      <Screen title="Reyting">
        <RatingTabs value="rating" />
        <EmptyState
          icon={<Users size={24} />}
          title="Hali kursingiz yo'q"
          text="Kursga qo'shilganingizdan keyin undagi o'rningiz shu yerda ko'rinadi."
        />
      </Screen>
    )

  const rows = data?.rows ?? []
  const meRow = rows.find((r) => r.student.id === meId)

  return (
    <Screen title="Reyting">
      <RatingTabs value="rating" />
      {options.length > 1 && (
        <Select
          title="Kursni tanlang"
          className="bg-card shadow-card md:max-w-[380px]"
          value={id}
          onChange={setPicked}
          options={options}
        />
      )}
      <Tabs
        value={period}
        onChange={setPeriod}
        items={[
          { value: "month", label: "Shu oy" },
          { value: "all", label: "Umumiy" },
        ]}
      />

      {error ? (
        <EmptyState title="Reytingni yuklab bo'lmadi" text={error} />
      ) : !data ? (
        <ListSkeleton rows={6} />
      ) : (
        <>
          {/* Mening o'rnim */}
          <section className="flex items-center gap-4 rounded-card bg-pen p-5 text-primary-fg shadow-card">
            <div className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-white/15">
              {meRow ? (
                <span className="tabular text-2xl font-bold">{meRow.rank}</span>
              ) : (
                <Trophy size={24} />
              )}
            </div>
            <div className="min-w-0">
              {meRow ? (
                <>
                  <p className="text-[19px] font-bold leading-tight">
                    {meRow.rank}-o'rin, {rows.length} kishidan
                  </p>
                  <p className="mt-0.5 text-sm opacity-80">
                    {meRow.points} ball · o'rtacha {meRow.avg}% · {current.label}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-[17px] font-bold leading-tight">{current.label}</p>
                  <p className="mt-0.5 text-sm opacity-80">
                    {period === "month" ? "Bu oy" : "Hali"} yakunlangan testlarda natijangiz yo'q.
                  </p>
                </>
              )}
            </div>
          </section>

          {rows.length === 0 ? (
            <EmptyState title="Reyting hali bo'sh" text="Birinchi test yakunlangandan keyin ro'yxat paydo bo'ladi." />
          ) : (
            <RatingList rows={rows.slice(0, 10)} meId={meId} extra={meRow} />
          )}
        </>
      )}
    </Screen>
  )
}
