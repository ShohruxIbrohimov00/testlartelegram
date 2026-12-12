import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { BookOpen, ClipboardList, Sparkles } from "lucide-react"
import { HomeworkTab } from "@/components/course/HubTabs"
import { TestsPanel } from "@/components/course/TestsPanel"
import { Row, Section } from "@/components/ui/card"
import { Tabs } from "@/components/ui/tabs"
import type { Course, CourseHub } from "@/lib/types"
import { openHomework } from "@/components/course/HubKit"
import { useDraft } from "@/store/draft"

/** Kurs kutubxonasi: shu kursning testlari va kitoblari. Boshqa kursniki bu yerda ko'rinmaydi. */
export function LibraryTab({ course, hub, onReload, books }: { course: Course; hub: CourseHub; onReload: () => void; books: boolean }) {
  const navigate = useNavigate()
  const draft = useDraft()
  const [part, setPart] = useState<"tests" | "books">(books ? "books" : "tests")
  const homework = openHomework(hub.books).length
  const scope = { id: course.id, groupId: course.groupId, title: course.title, kind: "exam" as const }
  return (
    <div className="space-y-4">
      <Tabs
        value={part}
        onChange={setPart}
        items={[
          { value: "tests", label: "Testlar", icon: <ClipboardList size={16} /> },
          { value: "books", label: homework ? `Kitob va vazifa (${homework})` : "Kitob va vazifa", icon: <BookOpen size={16} /> },
        ]}
      />
      {part === "books" ? (
        <HomeworkTab hub={hub} onReload={onReload} />
      ) : (
        <>
          <Section>
            <Row
              chevron
              onClick={() => {
                draft.reset()
                draft.set({ course: scope })
                navigate("/teacher/catalog")
              }}
              leading={
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-warning/12 text-warning">
                  <Sparkles size={19} />
                </span>
              }
              title="Tayyor testlar"
              subtitle="DTM, sertifikat, SAT, IELTS, CEFR va maktab fanlari"
            />
          </Section>
          <TestsPanel chats={[course.groupId, ...(course.linked ?? [])]} course={scope} />
        </>
      )}
    </div>
  )
}
