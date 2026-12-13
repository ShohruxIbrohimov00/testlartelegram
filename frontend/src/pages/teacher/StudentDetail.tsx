import { useEffect, useMemo, useState } from "react"
import { StudentGameStrip } from "@/components/game/StudentGameStrip"
import { useParams } from "react-router-dom"
import { AlertTriangle } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { ParentsSection } from "@/components/ParentsSection"
import { Rich } from "@/components/Rich"
import { Screen } from "@/components/Screen"
import { TrendBars } from "@/components/TrendBars"
import { Badge } from "@/components/ui/badge"
import { Section, StatStrip } from "@/components/ui/card"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Progress, toneOf } from "@/components/ui/progress"
import * as api from "@/lib/api"
import { fmtClock } from "@/lib/exam"
import { groupName } from "@/lib/names"
import type { GameProfile, ResultRow, Test } from "@/lib/types"

interface HistoryEntry {
  test: Test
  row: ResultRow
  rank: number
  of: number
}

export function StudentDetail() {
  const { id = "" } = useParams()

  const [detail, setDetail] = useState<api.StudentDetail | null>(null)
  const [rating, setRating] = useState<api.RatingResponse | null>(null)
  const [game, setGame] = useState<GameProfile | null>(null)
  const [parents, setParents] = useState<api.ParentView | undefined>()
  const [banks, setBanks] = useState<Record<string, any[]>>({})
  const [showAll, setShowAll] = useState(false)
  const [error, setError] = useState("")

  // Hammasi yig'ilgach birdan chiziladi: bo'limlar bittadan qo'shilib, sahifa joyidan siljimasin
  useEffect(() => {
    let live = true
    setDetail(null)
    setError("")
    const load = async () => {
      const d = await api.getStudentDetail(id)
      const gid = d.student.groupId || d.groups[0]
      const recent = (d.history as any[]).filter((h) => h.test.mode === "questions").slice(0, 12)
      const ok = <T,>(p: Promise<T>) => p.catch(() => undefined)
      const [r, g, par, res] = await Promise.all([
        gid ? ok(api.getRating("all", gid)) : undefined,
        ok(api.getStudentGame(id)),
        ok(api.getParents(id)),
        Promise.all(recent.map((h) => ok(api.getTestResults(h.test.id)))),
      ])
      if (!live) return
      const map: Record<string, any[]> = {}
      res.forEach((x, i) => {
        if (x) map[recent[i].test.id] = x.bank
      })
      setRating(r ?? null)
      setGame(g ?? null)
      setParents(par)
      setBanks(map)
      setDetail(d)
    }
    load().catch((e) => live && setError((e as Error).message))
    return () => {
      live = false
    }
  }, [id])

  const history: HistoryEntry[] = useMemo(() => {
    if (!detail) return []
    return (detail.history as any[]).map((h) => ({ test: h.test, row: h.row, rank: h.rank, of: h.of }))
  }, [detail])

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

  if (error)
    return (
      <Screen back>
        <EmptyState title="O'quvchi ochilmadi" text={error} />
      </Screen>
    )
  if (!detail)
    return (
      <Screen back>
        <PageSkeleton />
      </Screen>
    )

  const student = detail.student
  const rank = rating?.rows.find((r) => r.student.id === id)
  const avg = history.length ? Math.round(history.reduce((s, h) => s + h.row.pct, 0) / history.length) : 0
  const lefts = history.reduce((s, h) => s + h.row.left, 0)
  const chrono = [...history].reverse()

  return (
    <Screen board back>
      <div className="span-all flex flex-col items-center pt-2 text-center">
        <Avatar id={student.id} name={student.name} size={76} />
        <h1 className="mt-3 text-[24px] font-bold leading-tight tracking-[-0.025em]">{student.name}</h1>
        <div className="mt-2 flex flex-wrap justify-center gap-1.5">
          {detail.groups.map((g) => (
            <Badge key={g} tone="primary">
              {groupName(g)}
            </Badge>
          ))}
        </div>
      </div>

      <StatStrip
        className="span-all"
        items={[
          { label: "Testlar", value: history.length },
          { label: "O'rtacha", value: `${avg}%` },
          { label: "Guruhda o'rni", value: rank ? rank.rank : "—" },
          { label: "Chiqqan", value: lefts, tone: lefts > 0 ? "amber" : undefined },
        ]}
      />

      <StudentGameStrip p={game} />

      {history.length === 0 ? (
        <EmptyState title="Hali test ishlamagan" text="Bu o'quvchi ishlagan testlar shu yerda ko'rinadi." />
      ) : (
        <>
          {chrono.length > 1 && (
            <Section title="Rivojlanish">
              <div className="p-4">
                <TrendBars values={chrono.map((h) => h.row.pct)} labels={chrono.map((h) => h.test.title)} />
              </div>
            </Section>
          )}

          <Section title="Testlar">
            {history.map((h) => (
              <div
                key={h.test.id}
                className="relative space-y-2 px-4 py-3.5 [&:not(:last-child)]:after:absolute [&:not(:last-child)]:after:bottom-0 [&:not(:last-child)]:after:left-4 [&:not(:last-child)]:after:right-0 [&:not(:last-child)]:after:h-px [&:not(:last-child)]:after:bg-line"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{h.test.title}</p>
                    <p className="tabular text-[13px] text-hint">
                      {h.row.correct}/{h.row.total} to'g'ri · {fmtClock(h.row.seconds)} · {h.rank}-o'rin / {h.of}
                    </p>
                  </div>
                  <span className="tabular text-lg font-bold">{h.row.pct}%</span>
                </div>
                <Progress value={h.row.pct} tone={toneOf(h.row.pct)} />
                {h.row.left > 0 && (
                  <p className="flex items-center gap-1 text-xs font-semibold text-warning">
                    <AlertTriangle size={12} /> Testdan {h.row.left} marta chiqqan
                  </p>
                )}
              </div>
            ))}
          </Section>

          <Section title={`Xato qilgan savollari · ${weak.length}`}>
            {weak.length === 0 ? (
              <p className="p-4 text-sm text-hint">Savol rejimidagi testlarda xato topilmadi.</p>
            ) : (
              <div className="space-y-2 p-3">
                {(showAll ? weak : weak.slice(0, 6)).map((w) => (
                  <div key={w.key} className="rounded-2xl bg-raised p-3.5">
                    <p className="mb-1 text-xs font-semibold text-danger">
                      {w.testTitle} · {w.n}-savol
                    </p>
                    <Rich className="text-[15px]">{w.text}</Rich>
                  </div>
                ))}
                {weak.length > 6 && !showAll && (
                  <button
                    type="button"
                    onClick={() => setShowAll(true)}
                    className="w-full rounded-2xl py-3 text-sm font-semibold text-pen active:bg-raised"
                  >
                    Yana {weak.length - 6} tasini ko'rsatish
                  </button>
                )}
              </div>
            )}
          </Section>
        </>
      )}

      {parents && <ParentsSection key={student.id} initial={parents} studentId={student.id} studentName={student.name} />}
    </Screen>
  )
}
