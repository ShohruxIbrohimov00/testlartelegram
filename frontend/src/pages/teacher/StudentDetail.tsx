import { useEffect, useMemo, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { ArrowLeft } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { Rich } from "@/components/Rich"
import { Screen } from "@/components/Screen"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardText, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import * as api from "@/lib/api"
import { fmtClock } from "@/lib/exam"
import { groupName } from "@/lib/names"
import type { ResultRow, Test } from "@/lib/types"

interface HistoryEntry {
  test: Test
  row: ResultRow
  rank: number
  of: number
}

export function StudentDetail() {
  const { id = "" } = useParams()
  const navigate = useNavigate()

  const [detail, setDetail] = useState<api.StudentDetail | null>(null)
  const [rating, setRating] = useState<api.RatingResponse | null>(null)
  const [banks, setBanks] = useState<Record<string, any[]>>({})

  useEffect(() => {
    api
      .getStudentDetail(id)
      .then((d) => {
        setDetail(d)
        // O'rin — o'quvchining asosiy guruhi ichida
        return api.getRating("all", d.student.groupId || d.groups[0]).then(setRating)
      })
      .catch(() => {})
  }, [id])

  const history: HistoryEntry[] = useMemo(() => {
    if (!detail) return []
    return (detail.history as any[]).map((h) => ({
      test: h.test,
      row: h.row,
      rank: h.rank,
      of: h.of,
    }))
  }, [detail])

  // Xato qilgan savollarni topish uchun bank'larni yuklash
  useEffect(() => {
    const questionTests = history.filter((h) => h.test.mode === "questions")
    Promise.all(
      questionTests.map((h) =>
        api.getTestResults(h.test.id).then((res) => ({ id: h.test.id, bank: res.bank })),
      ),
    )
      .then((results) => {
        const map: Record<string, any[]> = {}
        results.forEach((r) => (map[r.id] = r.bank))
        setBanks(map)
      })
      .catch(() => {})
  }, [history])

  const weak = useMemo(() => {
    const out: { key: string; testTitle: string; n: number; text: string }[] = []
    for (const h of history) {
      if (h.test.mode !== "questions") continue
      const bank = banks[h.test.id]
      if (!bank) continue
      h.row.answers.forEach((ok, i) => {
        if (!ok && bank[i]) out.push({ key: `${h.test.id}-${i}`, testTitle: h.test.title, n: i + 1, text: bank[i].text })
      })
    }
    return out
  }, [history, banks])

  if (!detail)
    return (
      <Screen title="O'quvchi">
        <div className="grid place-items-center py-20 text-hint">Yuklanmoqda…</div>
      </Screen>
    )

  const student = detail.student
  const rank = rating?.rows.find((r) => r.student.id === id)
  const avg = history.length ? Math.round(history.reduce((s, h) => s + h.row.pct, 0) / history.length) : 0
  const lefts = history.reduce((s, h) => s + h.row.left, 0)
  const chrono = [...history].reverse()

  return (
    <Screen
      title={student.name}
      subtitle="O'quvchi profili"
      actions={
        <Button variant="outline" onClick={() => navigate(-1)}>
          <ArrowLeft size={18} /> Orqaga
        </Button>
      }
    >
      <Card className="flex flex-wrap items-center gap-4">
        <Avatar name={student.name} size={56} />
        <div className="min-w-0 flex-1">
          <p className="text-lg font-bold">{student.name}</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {detail.groups.map((g) => (
              <Badge key={g} tone="primary">
                {groupName(g)}
              </Badge>
            ))}
          </div>
        </div>
      </Card>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardText>Ishlagan testlar</CardText>
          <p className="mt-1 text-3xl font-bold">{history.length}</p>
        </Card>
        <Card>
          <CardText>O'rtacha natija</CardText>
          <p className="mt-1 text-3xl font-bold">{avg}%</p>
        </Card>
        <Card>
          <CardText>Markazda o'rni</CardText>
          <p className="mt-1 text-3xl font-bold">{rank ? `${rank.rank}` : "—"}</p>
        </Card>
        <Card>
          <CardText>Chiqib ketgan</CardText>
          <p className={`mt-1 text-3xl font-bold ${lefts > 0 ? "text-warning" : ""}`}>{lefts}</p>
        </Card>
      </section>

      {history.length === 0 ? (
        <Card className="py-10 text-center">
          <CardTitle>Hali test ishlamagan</CardTitle>
          <CardText className="mt-1">Bu o'quvchi ishlagan testlar shu yerda ko'rinadi.</CardText>
        </Card>
      ) : (
        <>
          <Card className="space-y-3">
            <CardTitle className="text-base">Rivojlanish</CardTitle>
            <div className="flex h-32 items-end gap-2">
              {chrono.map((h) => (
                <div key={h.test.id} className="flex flex-1 flex-col items-center gap-1">
                  <span className="text-xs font-semibold">{h.row.pct}%</span>
                  <div className="w-full rounded-t-lg bg-primary" style={{ height: `${Math.max(8, h.row.pct) * 0.9}px` }} />
                </div>
              ))}
            </div>
          </Card>

          <section className="grid gap-3 md:grid-cols-2">
            {history.map((h) => (
              <Card key={h.test.id} className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-base">{h.test.title}</CardTitle>
                  <Badge tone={h.row.pct >= 80 ? "success" : h.row.pct >= 60 ? "primary" : h.row.pct >= 40 ? "warning" : "danger"}>
                    {h.row.pct}%
                  </Badge>
                </div>
                <CardText>{h.test.subject}</CardText>
                <Progress value={h.row.pct} tone={h.row.pct >= 80 ? "success" : "primary"} />
                <div className="flex flex-wrap justify-between gap-2 text-sm text-hint">
                  <span>
                    {h.row.correct}/{h.row.total} to'g'ri · {fmtClock(h.row.seconds)}
                  </span>
                  <span>
                    {h.rank}-o'rin / {h.of}
                  </span>
                </div>
                {h.row.left > 0 && <Badge tone="warning">Telegramdan {h.row.left} marta chiqqan</Badge>}
              </Card>
            ))}
          </section>

          <Card className="space-y-3">
            <CardTitle className="text-base">Xato qilgan savollari ({weak.length})</CardTitle>
            {weak.length === 0 ? (
              <CardText>Savol rejimidagi testlarda xato topilmadi.</CardText>
            ) : (
              <div className="grid gap-2 md:grid-cols-2">
                {weak.slice(0, 8).map((w) => (
                  <div key={w.key} className="rounded-xl bg-surface p-3">
                    <p className="mb-1 text-xs font-semibold text-danger">
                      {w.testTitle} · {w.n}-savol
                    </p>
                    <Rich className="text-sm">{w.text}</Rich>
                  </div>
                ))}
              </div>
            )}
            {weak.length > 8 && <CardText>Yana {weak.length - 8} ta xato ko'rsatilmadi.</CardText>}
          </Card>
        </>
      )}
    </Screen>
  )
}