import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { History } from "lucide-react"
import { ParentsSection } from "@/components/ParentsSection"
import { Screen } from "@/components/Screen"
import { TrendBars } from "@/components/TrendBars"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import * as api from "@/lib/api"
import type { HistoryItem } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useSession } from "@/store/session"

export function StudentResults() {
  const navigate = useNavigate()
  const meId = useSession((s) => s.studentId)
  const myName = useSession((s) => s.studentName)
  const [history, setHistory] = useState<HistoryItem[] | null>(null)

  useEffect(() => {
    api
      .getStudentDetail(meId)
      .then((d) => setHistory((d.history ?? []).map(api.toHistoryItem)))
      .catch(() => setHistory([]))
  }, [meId])

  if (!history)
    return (
      <Screen title="Natijalarim">
        <PageSkeleton />
      </Screen>
    )

  if (history.length === 0)
    return (
      <Screen title="Natijalarim">
        <EmptyState
          icon={<History size={24} />}
          title="Hali test ishlamagansiz"
          text="Birinchi testingizni topshirganingizdan keyin natijalar shu yerda yig'iladi."
          action={<button className="text-sm font-semibold text-pen" onClick={() => navigate("/student")}>Faol testlarni ko'rish</button>}
        />
        <ParentsSection studentId={meId} studentName={myName} self />
      </Screen>
    )

  const pctOf = (h: HistoryItem) => (h.total ? Math.round((h.correct / h.total) * 100) : 0)
  const pcts = history.map(pctOf)
  const avg = Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length)
  const bestRank = Math.min(...history.map((h) => h.rank))
  const chrono = [...history].reverse()

  return (
    <Screen title="Natijalarim">
      <StatStrip
        items={[
          { label: "Testlar", value: history.length },
          { label: "O'rtacha", value: `${avg}%` },
          { label: "Eng yaxshi o'rin", value: bestRank, tone: bestRank <= 3 ? "green" : undefined },
        ]}
      />

      {chrono.length > 1 && (
        <Section title="Rivojlanish">
          <div className="p-4">
            <TrendBars values={chrono.map(pctOf)} labels={chrono.map((h) => h.title)} />
          </div>
        </Section>
      )}

      <Section title="Barcha testlar" footer="Testni bossangiz, xatolar tahlili ochiladi (test yopilgandan keyin).">
        {history.map((h) => {
          const p = pctOf(h)
          return (
            <Row
              key={h.testId}
              chevron
              onClick={() => navigate(`/test/${h.testId}`, { state: { from: "results" } })}
              title={h.title}
              subtitle={`${h.date} · ${h.correct}/${h.total} ball · ${h.rank}-o'rin / ${h.of}`}
              trailing={
                <span
                  className={cn(
                    "tabular text-lg font-bold",
                    p >= 80 ? "text-success" : p >= 60 ? "text-ink" : p >= 40 ? "text-warning" : "text-danger",
                  )}
                >
                  {p}%
                </span>
              }
            />
          )
        })}
      </Section>

      <ParentsSection studentId={meId} studentName={myName} self />
    </Screen>
  )
}
