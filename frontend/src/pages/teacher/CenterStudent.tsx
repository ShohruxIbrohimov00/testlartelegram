import { useCallback, useEffect, useState } from "react"
import { useParams } from "react-router-dom"
import { SearchX, UserMinus, UserPlus } from "lucide-react"
import { InviteSheet, RemoveSheet } from "@/components/center/MemberActions"
import { StudentCrm } from "@/components/center/StudentCrm"
import { Button } from "@/components/ui/button"
import { Screen } from "@/components/Screen"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Progress, toneOf } from "@/components/ui/progress"
import * as api from "@/lib/api"
import { fmtDateTime } from "@/lib/exam"
import type { CenterStudentDetail } from "@/lib/types"

/** /teacher/center/:id/student/:sid — o'quvchining markazdagi barcha fanlar bo'yicha tahlili */
export function CenterStudent() {
  const { id = "", sid = "" } = useParams()
  const [data, setData] = useState<CenterStudentDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const back = `/teacher/center/${id}`
  // Har ochilishda varaq yangidan (belgilashlar joriy a'zolikdan) boshlanadi
  const [sheet, setSheet] = useState<{ kind: "add" | "remove"; n: number } | null>(null)

  const load = useCallback(() => {
    api.getCenterStudent(id, sid).then(setData).catch((e) => setError(e?.message || "Xatolik"))
  }, [id, sid])
  useEffect(load, [load])

  if (error)
    return (
      <Screen back={back}>
        <EmptyState icon={<SearchX size={26} />} title="Ochib bo'lmadi" text={error} />
      </Screen>
    )
  if (!data)
    return (
      <Screen back={back} title="O'quvchi">
        <PageSkeleton />
      </Screen>
    )

  return (
    <Screen board back={back} title={data.student.name} subtitle={data.groups.join(", ") || "Markaz guruhlarida emas"}>
      <StatStrip
        className="span-all"
        items={[
          { label: "O'rtacha", value: data.avg != null ? `${data.avg}%` : "—" },
          { label: "Testlar", value: data.tests },
          { label: "Fanlar", value: data.subjects.length },
        ]}
      />

      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => setSheet({ kind: "add", n: Date.now() })}>
          <UserPlus size={17} /> Qo'shish
        </Button>
        <Button
          variant="danger-soft"
          disabled={data.memberIds.length === 0}
          onClick={() => setSheet({ kind: "remove", n: Date.now() })}
        >
          <UserMinus size={17} /> Chiqarish
        </Button>
      </div>
      <StudentCrm centerId={id} student={data.student} />
      <InviteSheet
        key={`add${sheet?.n}`}
        open={sheet?.kind === "add"}
        onClose={() => setSheet(null)}
        centerId={id}
        groups={data.centerGroups.filter((g) => !data.memberIds.includes(g.id))}
        student={data.student}
      />
      <RemoveSheet
        key={`rm${sheet?.n}`}
        open={sheet?.kind === "remove"}
        onClose={() => setSheet(null)}
        centerId={id}
        student={data.student}
        groups={data.centerGroups.filter((g) => data.memberIds.includes(g.id))}
        onDone={load}
      />

      {data.subjects.length > 0 && (
        <Section title="Fanlar bo'yicha" footer="Eng yaxshidan boshlab. Har fan — o'sha fandagi yakunlangan testlar o'rtachasi.">
          <div className="space-y-4 p-4">
            {data.subjects.map((s) => (
              <div key={s.subject}>
                <div className="mb-1.5 flex items-center justify-between text-[15px]">
                  <span className="font-medium">{s.subject}</span>
                  <span className="tabular text-hint">
                    <span className="font-semibold text-ink">{s.avg}%</span> · {s.tests} test
                  </span>
                </div>
                <Progress value={s.avg} tone={toneOf(s.avg)} className="h-2" />
              </div>
            ))}
          </div>
        </Section>
      )}

      {data.history.length === 0 ? (
        <EmptyState title="Hali yakunlangan test yo'q" text="Markaz guruhlaridagi test natijalari shu yerda ko'rinadi." />
      ) : (
        <Section title="Testlar">
          {data.history.map((h) => (
            <Row
              key={h.testId}
              title={h.title}
              subtitle={`${h.subject || "—"} · ${h.group || "—"} · ${fmtDateTime(h.at)}`}
              trailing={
                <span className="text-right">
                  <span className="tabular block font-semibold">{h.pct}%</span>
                  <span className="tabular block text-xs text-hint">
                    {h.rank}/{h.of}-o'rin
                  </span>
                </span>
              }
            />
          ))}
        </Section>
      )}
    </Screen>
  )
}
