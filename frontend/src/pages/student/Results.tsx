import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Screen } from "@/components/Screen"
import { Badge } from "@/components/ui/badge"
import { Card, CardText, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import * as api from "@/lib/api"
import type { HistoryItem } from "@/lib/types"
import { useSession } from "@/store/session"

export function StudentResults() {
  const navigate = useNavigate()
  const meId = useSession((s) => s.studentId)
  const [history, setHistory] = useState<HistoryItem[]>([])

  useEffect(() => {
    api.getStudentDetail(meId).then((d) => setHistory((d.history ?? []).map(api.toHistoryItem))).catch(() => {})
  }, [meId])

  if (history.length === 0) return (
    <Screen title="Natijalarim" subtitle="O'tgan testlaringiz tarixi">
      <Card className="py-10 text-center">
        <CardTitle>Hali test ishlamagansiz</CardTitle>
        <CardText className="mt-2">Testlaringiz natijalari shu yerda ko'rinadi.</CardText>
      </Card>
    </Screen>
  )

  const pctOf = (h: HistoryItem) => (h.total ? Math.round((h.correct / h.total) * 100) : 0)
  const pcts = history.map(pctOf)
  const avg = Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length)
  const bestRank = Math.min(...history.map((h) => h.rank))
  const chrono = [...history].reverse()

  return (
    <Screen title="Natijalarim" subtitle="O'tgan testlaringiz tarixi">
      <section className="grid grid-cols-3 gap-3">
        <Card><CardText>Testlar</CardText><p className="mt-1 text-3xl font-bold">{history.length}</p></Card>
        <Card><CardText>O'rtacha</CardText><p className="mt-1 text-3xl font-bold">{avg}%</p></Card>
        <Card><CardText>Eng yaxshi o'rin</CardText><p className="mt-1 text-3xl font-bold">{bestRank}</p></Card>
      </section>
      <Card className="space-y-3">
        <CardTitle className="text-base">Rivojlanish</CardTitle>
        <div className="flex h-32 items-end gap-2">
          {chrono.map((h) => {
            const p = pctOf(h)
            return (
              <div key={h.testId} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-xs font-semibold">{p}%</span>
                <div className="w-full rounded-t-lg bg-primary" style={{ height: `${Math.max(8, p) * 0.9}px` }} />
              </div>
            )
          })}
        </div>
      </Card>
      <section className="grid gap-3 md:grid-cols-2">
        {history.map((h) => {
          const p = pctOf(h)
          return (
            <Card key={h.testId} role="button" onClick={() => navigate(`/test/${h.testId}`)} className="cursor-pointer space-y-2 transition hover:shadow-md">
              <div className="flex items-start justify-between gap-2">
                <CardTitle className="text-base">{h.title}</CardTitle>
                <Badge tone={p >= 80 ? "success" : p >= 60 ? "primary" : "warning"}>{p}%</Badge>
              </div>
              <CardText>{h.subject} · {h.date}</CardText>
              <Progress value={p} tone={p >= 80 ? "success" : "primary"} />
              <div className="flex justify-between text-sm text-hint">
                <span>{h.correct}/{h.total} to'g'ri</span>
                <span>{h.rank}-o'rin / {h.of}</span>
              </div>
            </Card>
          )
        })}
      </section>
    </Screen>
  )
}