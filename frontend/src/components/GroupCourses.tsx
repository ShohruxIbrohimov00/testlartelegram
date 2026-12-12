import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Plus } from "lucide-react"
import { CourseCard, CreateCourseSheet } from "@/components/course/CourseKit"
import { Button } from "@/components/ui/button"
import { ListSkeleton } from "@/components/ui/feedback"
import * as api from "@/lib/api"
import type { CourseSummary } from "@/lib/types"
import { useMyGroups } from "@/store/teacherData"

/** Guruh sahifasidagi "Kurslar" tabi: shu guruh kurslari va yangi kurs */
export function GroupCourses({ groupId, hasSubject }: { groupId: string; hasSubject: boolean }) {
  const navigate = useNavigate()
  const groups = useMyGroups()
  const [list, setList] = useState<CourseSummary[] | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    api
      .getGroupCourses(groupId)
      .then((r) => setList(r.courses))
      .catch(() => setList([]))
  }, [groupId])

  return (
    <div className="space-y-3">
      {!list ? (
        <ListSkeleton rows={2} />
      ) : list.length === 0 ? (
        <div className="rounded-card border-2 border-dashed border-line p-5 text-center">
          <p className="text-[15px] font-semibold">Bu guruhda hali kurs yo'q</p>
          <p className="mt-1 text-[13px] leading-snug text-hint">Darslar, testlar va kartalardan bosqichma-bosqich kurs tuzing — o'quvchilar ketma-ket o'tadi.</p>
        </div>
      ) : (
        list.map((s) => <CourseCard key={s.course.id} s={s} onClick={() => navigate(`/teacher/course/${s.course.id}`)} />)
      )}
      {/* Bitta guruh — bitta kurs: kursi borida yangisi ochilmaydi */}
      {list?.length === 0 && (
        <Button size="lg" disabled={!hasSubject} onClick={() => setOpen(true)}>
          <Plus size={19} /> Kurs yaratish
        </Button>
      )}
      {!hasSubject && <p className="px-1 text-[13px] text-hint">Avval guruh fanini tanlang.</p>}
      {list && list.length > 0 && (
        <p className="px-1 text-[13px] leading-snug text-hint">Guruhda /test_ishlaylik yozilsa, bot kursni va peshqadamlarni ko'rsatadi.</p>
      )}
      <CreateCourseSheet open={open} groups={groups.filter((g) => g.id === groupId || g.kind === "channel")} groupId={groupId} onClose={() => setOpen(false)} />
    </div>
  )
}
