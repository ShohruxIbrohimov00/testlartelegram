import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { GraduationCap, Plus, Route, Sparkles } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { EmptyState, ListSkeleton } from "@/components/ui/feedback"
import { Sheet } from "@/components/ui/modal"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import type { CourseSummary } from "@/lib/types"
import { CourseFields } from "@/pages/teacher/CourseEditor"

/** Guruh sahifasidagi "Kurslar" tabi: kurslar ro'yxati va yangi kurs */
export function GroupCourses({ groupId, hasSubject }: { groupId: string; hasSubject: boolean }) {
  const navigate = useNavigate()
  const [list, setList] = useState<CourseSummary[] | null>(null)
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState("")
  const [desc, setDesc] = useState("")
  const [seq, setSeq] = useState(true)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api
      .getGroupCourses(groupId)
      .then((r) => setList(r.courses))
      .catch(() => setList([]))
  }, [groupId])

  const [sampleBusy, setSampleBusy] = useState(false)
  const sample = async () => {
    setSampleBusy(true)
    try {
      const s = await api.createSampleCourse(groupId)
      toast.success("Namunaviy kurs tayyor", "Ko'rib chiqing va e'lon qiling")
      navigate(`/teacher/course/${s.course.id}`)
    } catch (e: any) {
      toast.error("Yaratilmadi", e?.message)
      setSampleBusy(false)
    }
  }

  const create = async () => {
    setBusy(true)
    try {
      const s = await api.createCourse(groupId, { title, desc, sequential: seq })
      toast.success("Kurs yaratildi", "Endi bosqichlarni qo'shing")
      navigate(`/teacher/course/${s.course.id}`)
    } catch (e: any) {
      toast.error("Kurs yaratilmadi", e?.message)
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      {!list ? (
        <ListSkeleton rows={2} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<Route size={24} />}
          title="Guruhni onlayn kursga aylantiring"
          text="Darslar, testlar va flesh-kartalardan bosqichma-bosqich kurs tuzing. O'tish foizi va urinishlarni o'zingiz belgilaysiz — o'quvchi topshiriqni bajarmaguncha keyingisi ochilmaydi."
        />
      ) : (
        <Section footer="Guruhda /test_ishlaylik yoki /kurs yozilsa, bot kursni va peshqadamlarni ko'rsatadi.">
          {list.map((s) => (
            <Row
              key={s.course.id}
              onClick={() => navigate(`/teacher/course/${s.course.id}`)}
              leading={
                <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
                  <Route size={18} />
                </span>
              }
              title={s.course.title}
              subtitle={`${s.total} bosqich · ${s.started ?? 0} boshlagan · ${s.finishers ?? 0} tugatgan`}
              trailing={
                s.course.published ? (
                  (s.finishers ?? 0) > 0 ? (
                    <Badge tone="success">
                      <GraduationCap size={12} /> {s.finishers}
                    </Badge>
                  ) : (
                    <Badge tone="success" dot>
                      E'lon
                    </Badge>
                  )
                ) : (
                  <Badge tone="warning">Qoralama</Badge>
                )
              }
              chevron
            />
          ))}
        </Section>
      )}
      <Button size="lg" variant={list && list.length > 0 ? "secondary" : "primary"} disabled={!hasSubject} onClick={() => setOpen(true)}>
        <Plus size={19} /> Yangi kurs
      </Button>
      <Button size="lg" variant="quiet" disabled={!hasSubject || sampleBusy} loading={sampleBusy} onClick={sample}>
        <Sparkles size={18} /> Namunaviy kurs bilan boshlash
      </Button>
      {list && list.length === 0 && hasSubject && (
        <p className="px-1 text-[13px] leading-snug text-hint">
          Namunaviy kurs: 3 ta dars, flesh-kartalar va 3 ta test (bir/ko'p javobli, yozma javob, moslashtirish, bo'sh joy, matnli masala), o'tish foizi va urinishlar bilan. Uni o'zingizga moslab o'zgartirasiz.
        </p>
      )}
      {!hasSubject && <p className="px-1 text-[13px] text-hint">Avval guruh fanini tanlang.</p>}

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Yangi kurs"
        footer={
          <Button size="lg" disabled={!title.trim()} loading={busy} onClick={create}>
            Yaratish
          </Button>
        }
      >
        <CourseFields title={title} setTitle={setTitle} desc={desc} setDesc={setDesc} seq={seq} setSeq={setSeq} />
      </Sheet>
    </div>
  )
}
