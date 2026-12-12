import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { Pencil, Star, Users } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { Callout, EmptyState } from "@/components/ui/feedback"
import { Sheet } from "@/components/ui/modal"
import { Progress } from "@/components/ui/progress"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import type { CourseStep, CourseStudentRow, StepState } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Stars } from "@/pages/student/Course"

const CELL: Record<StepState, string> = {
  done: "bg-success",
  open: "bg-pen/70",
  blocked: "bg-danger",
  locked: "bg-line",
  soon: "bg-line",
}

export function StudentsTab({ rows, steps, onOpen }: { rows: CourseStudentRow[]; steps: CourseStep[]; onOpen: (r: CourseStudentRow) => void }) {
  if (rows.length === 0) return <EmptyState icon={<Users size={24} />} title="Kursda hali o'quvchi yo'q" text="Kurs guruhi yoki kanaliga qo'shilganlar shu yerda o'zi ko'rinadi." />
  const blocked = rows.filter((r) => r.steps.some((s) => s.state === "blocked")).length
  return (
    <div className="space-y-3">
      {blocked > 0 && <Callout tone="danger">{blocked} o'quvchining urinishlari tugagan — ularni bosib, qo'shimcha urinish bering.</Callout>}
      <Section footer="Yashil — o'tilgan, ko'k — navbatdagi, qizil — urinishlar tugagan.">
        {rows.map((r) => (
          <Row
            key={r.student.id}
            onClick={() => onOpen(r)}
            leading={<Avatar id={r.student.id} name={r.student.name} />}
            title={r.student.name}
            subtitle={
              <span className="mt-1 flex gap-[3px]">
                {r.steps.map((s, i) => (
                  <span key={i} className={cn("h-1.5 flex-1 rounded-full", CELL[s.state])} />
                ))}
              </span>
            }
            trailing={
              <span className="flex flex-col items-end">
                <span className="tabular font-semibold">
                  {r.done}/{steps.length}
                </span>
                {r.stars > 0 && (
                  <span className="flex items-center gap-0.5 text-[12px] text-amber-500">
                    <Star size={11} className="fill-amber-400 text-amber-400" />
                    {r.stars}
                  </span>
                )}
              </span>
            }
            chevron
          />
        ))}
      </Section>
    </div>
  )
}

export function StudentSheet({
  courseId,
  row,
  steps,
  onClose,
  onGranted,
}: {
  courseId: string
  row: CourseStudentRow | null
  steps: CourseStep[]
  onClose: () => void
  onGranted: () => void
}) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState<string | null>(null)
  const grant = async (stepId: string) => {
    if (!row) return
    setBusy(stepId)
    try {
      await api.grantCourseTries(courseId, row.student.id, stepId, 1)
      toast.success("+1 urinish berildi", "O'quvchiga xabar yuborildi")
      onGranted()
    } catch (e: any) {
      toast.error("Bo'lmadi", e?.message)
    } finally {
      setBusy(null)
    }
  }
  return (
    <Sheet open={!!row} onClose={onClose} title={row?.student.name} description={row ? `${row.done}/${steps.length} bosqich o'tilgan` : undefined}>
      {row && (
        <div className="space-y-3">
          <Progress value={steps.length ? (row.done / steps.length) * 100 : 0} tone="success" className="h-2" />
          <div className="-mx-4">
            {steps.map((s, i) => {
              const cell = row.steps[i]
              if (!cell) return null
              return (
                <Row
                  key={s.id}
                  leading={<span className="tabular w-6 text-center text-[13px] font-bold text-hint">{i + 1}</span>}
                  title={s.title}
                  subtitle={
                    cell.state === "done"
                      ? `O'tildi · ${cell.best}%${cell.tries ? ` · ${cell.tries} urinish` : ""}`
                      : cell.state === "blocked"
                        ? `Urinishlar tugadi · eng yaxshisi ${cell.best}%`
                        : cell.state === "open"
                          ? cell.tries
                            ? `Ishlayapti · ${cell.best}% · ${cell.tries} urinish`
                            : "Navbatdagi"
                          : cell.state === "soon"
                            ? "Vaqti kelmagan"
                            : "Qulf"
                  }
                  trailing={
                    cell.state === "done" ? (
                      <Stars n={cell.best >= 100 ? 3 : cell.best >= 90 ? 2 : 1} size={12} />
                    ) : cell.state === "blocked" || (cell.state === "open" && s.maxTries) ? (
                      <Button size="sm" variant={cell.state === "blocked" ? "primary" : "quiet"} loading={busy === s.id} onClick={() => grant(s.id)}>
                        +1 urinish
                      </Button>
                    ) : (
                      <Badge>{cell.state === "open" ? "ochiq" : "—"}</Badge>
                    )
                  }
                />
              )
            })}
          </div>
          <Button variant="quiet" className="w-full" onClick={() => navigate(`/teacher/students/${row.student.id}`)}>
            <Pencil size={16} /> Barcha natijalari
          </Button>
        </div>
      )}
    </Sheet>
  )
}
