import { useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { FileQuestion, Layers } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Rich } from "@/components/Rich"
import { Avatar } from "@/components/Avatar"
import { Button } from "@/components/ui/button"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Progress } from "@/components/ui/progress"
import * as api from "@/lib/api"
import type { CardsStatsResponse } from "@/lib/api"

const ago = (ms: number) => {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000))
  if (m < 1) return "hozir"
  if (m < 60) return `${m} daq oldin`
  if (m < 1440) return `${Math.round(m / 60)} soat oldin`
  return `${Math.round(m / 1440)} kun oldin`
}

/** O'qituvchi: flesh-kartalarni kim qancha o'rgangani va qaysi kartalar qiyin */
export function CardsStats() {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const [data, setData] = useState<CardsStatsResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api
      .getCardsStats(id)
      .then(setData)
      .catch((e) => setError(e?.message || "Xatolik"))
  }, [id])

  if (error)
    return (
      <Screen back="/teacher/library">
        <EmptyState icon={<FileQuestion size={26} />} title="Tahlilni ochib bo'lmadi" text={error} />
      </Screen>
    )
  if (!data)
    return (
      <Screen back="/teacher/library" title="Kartalar tahlili">
        <PageSkeleton />
      </Screen>
    )

  const { test, total, members, students, notStarted, cards, done, avgPct } = data
  const hardest = cards.filter((c) => c.hard > 0).slice(0, 5)

  return (
    <Screen
      back="/teacher/library"
      title={test.title}
      subtitle={`${test.subject} · ${total} ta flesh-karta`}
      actions={
        <Button size="sm" variant="secondary" onClick={() => navigate(`/test/${id}`)}>
          <Layers size={16} /> Kartalar
        </Button>
      }
    >
      <StatStrip
        items={[
          { label: "Boshladi", value: `${students.length}/${members}` },
          { label: "Hammasini o'rgandi", value: done, tone: "green" },
          { label: "O'rtacha", value: `${avgPct}%`, tone: "pen" },
        ]}
      />

      {students.length === 0 ? (
        <EmptyState
          icon={<Layers size={26} />}
          title="Hali hech kim ochmagan"
          text="O'quvchilar kartalarni ochgach, bu yerda natijalar chiqadi."
        />
      ) : (
        <>
          {hardest.length > 0 && (
            <Section title="Eng qiyin kartalar" footer="O'quvchilar eng ko'p «Takrorlash» bosgan kartalar. Darsda shularni qayta tushuntiring.">
              {hardest.map((c) => (
                <Row
                  key={c.id}
                  title={<Rich>{c.front}</Rich>}
                  subtitle={`${c.known} kishi o'rgangan`}
                  trailing={<span className="tabular text-sm font-semibold text-danger">{c.hard} marta</span>}
                />
              ))}
            </Section>
          )}

          <Section title="O'quvchilar">
            {students.map((s) => {
              const pct = total ? Math.round((s.known / total) * 100) : 0
              return (
                <Row
                  key={s.student.id}
                  leading={<Avatar id={s.student.id} name={s.student.name} size={40} />}
                  title={s.student.name}
                  subtitle={
                    <span className="flex items-center gap-2">
                      <Progress value={pct} className="h-1.5 w-20" />
                      {s.known}/{total} · {ago(s.lastAt)}
                    </span>
                  }
                  trailing={<span className="tabular font-semibold">{pct}%</span>}
                />
              )
            })}
          </Section>
        </>
      )}

      {notStarted.length > 0 && (
        <Section title={`Hali ochmaganlar (${notStarted.length})`}>
          {notStarted.map((s) => (
            <Row key={s.id} leading={<Avatar id={s.id} name={s.name} size={36} />} title={s.name} />
          ))}
        </Section>
      )}
    </Screen>
  )
}
