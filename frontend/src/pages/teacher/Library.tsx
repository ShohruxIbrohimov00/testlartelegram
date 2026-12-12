import { useCallback, useEffect, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { SearchX, Sparkles } from "lucide-react"
import { CoursePicker, NoCourse, useCoursePick, useMyCourses } from "@/components/course/CourseScope"
import { LibraryTab } from "@/components/course/LibraryTab"
import { Screen } from "@/components/Screen"
import { Row, Section } from "@/components/ui/card"
import { EmptyState, ListSkeleton } from "@/components/ui/feedback"
import * as api from "@/lib/api"

/** /teacher/library — tanlangan kursning testlari, kitoblari va tayyor testlar bazasi */
export function TeacherLibrary() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { loading, courses } = useMyCourses()
  const { current, setPicked } = useCoursePick(courses, params.get("course"))
  const id = current?.course.id
  const [data, setData] = useState<api.CourseAdminResp | null>(null)
  const [error, setError] = useState("")

  const load = useCallback(() => {
    if (!id) return
    let live = true
    setError("")
    api
      .getCourse(id)
      .then((r) => {
        if (!live) return
        if (r.state === "admin") setData(r)
        else setError("Bu kurs kutubxonasini faqat uning admini ko'radi")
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
      <Screen title="Kutubxona">
        <NoCourse text="Kurs ochsangiz, uning testlari va kitoblari shu yerda yig'iladi." />
        <Section>
          <Row
            chevron
            onClick={() => navigate("/teacher/catalog")}
            leading={
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-warning/12 text-warning">
                <Sparkles size={19} />
              </span>
            }
            title="Tayyor testlar"
            subtitle="DTM, sertifikat, SAT, IELTS, CEFR va maktab fanlari"
          />
        </Section>
      </Screen>
    )

  return (
    <Screen title="Kutubxona">
      <CoursePicker
        courses={courses}
        value={id ?? ""}
        onChange={(v) => {
          setParams({}, { replace: true })
          setPicked(v)
        }}
      />
      {error ? (
        <EmptyState icon={<SearchX size={24} />} title="Kutubxona ochilmadi" text={error} />
      ) : !data ? (
        <ListSkeleton rows={6} />
      ) : (
        <LibraryTab key={data.course.course.id} course={data.course.course} hub={data.hub} onReload={load} books={params.get("tab") === "books"} />
      )}
    </Screen>
  )
}
