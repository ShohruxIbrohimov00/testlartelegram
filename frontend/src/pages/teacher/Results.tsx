import { useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { Download, ScanSearch } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Rich } from "@/components/Rich"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardText, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import * as api from "@/lib/api"
import type { TestResultsResponse } from "@/lib/api"
import { fmtClock } from "@/lib/exam"
import { groupName } from "@/lib/names"
import type { ResultRow } from "@/lib/types"
import { cn } from "@/lib/utils"

export function TeacherResults() {
  const { id = "" } = useParams()
  const navigate = useNavigate()

  const [data, setData] = useState<TestResultsResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState("")
  const [gid, setGid] = useState("all")

  useEffect(() => {
    api
      .getTestResults(id)
      .then(setData)
      .catch((e) => setError(e?.message || "Xatolik"))
  }, [id])

  if (error)
    return (
      <Screen title="Natijalar">
        <Card className="py-10 text-center">
          <CardTitle>{error}</CardTitle>
          <div className="mt-4">
            <Button onClick={() => navigate("/teacher")}>Testlarga qaytish</Button>
          </div>
        </Card>
      </Screen>
    )

  if (!data)
    return (
      <Screen title="Natijalar">
        <div className="grid place-items-center py-20 text-hint">Yuklanmoqda…</div>
      </Screen>
    )

  const { test, rows, bank, avg, best, avgSec, wrongPct } = data

  if (rows.length === 0)
    return (
      <Screen title={test.title} subtitle="Natijalar va tahlil">
        <Card className="space-y-2 py-10 text-center">
          <CardTitle>Hali hech kim topshirmagan</CardTitle>
          <CardText>Natijalar paydo bo'lganda tahlil shu yerda chiqadi.</CardText>
        </Card>
      </Screen>
    )

  const n = rows.length

  const hard = wrongPct
    .map((p, i) => ({ p, i }))
    .filter((x) => x.p >= 60)
    .sort((a, b) => b.p - a.p)
  const top3 = hard.length ? hard : wrongPct.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p).slice(0, 3)

  const bins = [
    { label: "90-100%", test: (p: number) => p >= 90 },
    { label: "80-89%", test: (p: number) => p >= 80 && p < 90 },
    { label: "70-79%", test: (p: number) => p >= 70 && p < 80 },
    { label: "60-69%", test: (p: number) => p >= 60 && p < 70 },
    { label: "50-59%", test: (p: number) => p >= 50 && p < 60 },
    { label: "0-49%", test: (p: number) => p < 50 },
  ].map((b) => ({ label: b.label, count: rows.filter((r) => b.test(r.pct)).length }))
  const maxBin = Math.max(1, ...bins.map((b) => b.count))

  const filtered = rows.filter(
    (r) =>
      (gid === "all" || r.student.groupId === gid) &&
      r.student.name.toLowerCase().includes(q.trim().toLowerCase()),
  )

  const stats = [
    { label: "Topshirdi", value: `${n}/${test.total}` },
    { label: "O'rtacha", value: `${avg}%` },
    { label: "Eng yuqori", value: `${best}%` },
    { label: "O'rtacha vaqt", value: fmtClock(avgSec) },
  ]

  const downloadCsv = () => {
    api.downloadResultsCsv(id).catch((e) => alert(e?.message || "CSV yuklab bo'lmadi"))
  }

  return (
    <Screen
      title={test.title}
      subtitle="Natijalar va tahlil"
      actions={
        <div className="flex items-center gap-2">
          {test.status === "active" && <Badge tone="warning">Oraliq natija</Badge>}
          <Button variant="outline" onClick={downloadCsv}>
            <Download size={18} /> CSV
          </Button>
        </div>
      }
    >
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label}>
            <CardText>{s.label}</CardText>
            <p className="mt-1 text-3xl font-bold">{s.value}</p>
          </Card>
        ))}
      </section>

      <Card className="space-y-4 border-2 border-primary/30">
        <div className="flex items-center gap-2">
          <ScanSearch className="text-primary" />
          <CardTitle>Rentgen tahlili</CardTitle>
        </div>
        <p className="text-base">
          Ustoz, o'quvchilaringizning{" "}
          {hard.length > 0 ? (
            <>
              <b>{Math.round(hard.reduce((s, x) => s + x.p, 0) / hard.length)}%</b> i{" "}
              <b>{hard.map((x) => `${x.i + 1}-`).join(", ")}savol</b>da xato qildi.
            </>
          ) : (
            <>
              eng ko'p xato qilgani <b>{top3.map((x) => `${x.i + 1}-`).join(", ")}savol</b>lar.
            </>
          )}{" "}
          Darsda faqat shularni doskada yechib bering.
        </p>

        <div className="flex h-36 items-end gap-1">
          {wrongPct.map((p, i) => (
            <div key={i} className="flex flex-1 flex-col items-center gap-1">
              <span className="hidden text-[10px] text-hint md:block">{p}</span>
              <div
                className={cn("w-full rounded-t-md", p >= 60 ? "bg-danger" : p >= 35 ? "bg-warning" : "bg-primary/60")}
                style={{ height: `${Math.max(4, p) * 1.1}px` }}
              />
              <span className="text-[10px] text-hint">{i + 1}</span>
            </div>
          ))}
        </div>
        <p className="text-xs text-hint">Ustunlar: har bir savolda xato qilganlar foizi. Qizil: 60% dan yuqori.</p>

        {bank.length > 0 && (
          <div className="grid gap-2 md:grid-cols-2">
            {top3.map((x) => (
              <div key={x.i} className="rounded-xl bg-surface p-3">
                <p className="mb-1 text-xs font-semibold text-danger">
                  {x.i + 1}-savol · {x.p}% xato
                </p>
                <Rich className="text-sm">{bank[x.i]?.text ?? ""}</Rich>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="space-y-3">
        <CardTitle className="text-base">Ballar taqsimoti</CardTitle>
        {bins.map((b) => (
          <div key={b.label} className="flex items-center gap-3">
            <span className="w-20 text-sm text-hint">{b.label}</span>
            <div className="h-5 flex-1 overflow-hidden rounded-full bg-hint/15">
              <div className="h-full rounded-full bg-primary" style={{ width: `${(b.count / maxBin) * 100}%` }} />
            </div>
            <span className="w-8 text-right text-sm font-semibold">{b.count}</span>
          </div>
        ))}
      </Card>

      <Card className="space-y-3 p-0">
        <div className="flex flex-col gap-2 p-4 md:flex-row md:items-center md:justify-between">
          <CardTitle className="text-base">O'quvchilar ({filtered.length})</CardTitle>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input className="h-10 sm:w-56" placeholder="Ism bo'yicha qidirish" value={q} onChange={(e) => setQ(e.target.value)} />
            <select
              value={gid}
              onChange={(e) => setGid(e.target.value)}
              className="h-10 rounded-xl border border-border bg-bg px-3 text-sm"
            >
              <option value="all">Barcha guruhlar</option>
              {test.groupIds.map((g) => (
                <option key={g} value={g}>
                  {groupName(g)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-y border-border text-hint">
              <tr>
                <th className="px-4 py-2">#</th>
                <th className="px-4 py-2">Ism</th>
                <th className="px-4 py-2">Guruh</th>
                <th className="px-4 py-2">Natija</th>
                <th className="px-4 py-2">Vaqt</th>
                <th className="px-4 py-2">Chiqib ketgan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((r: ResultRow, idx: number) => (
                <tr key={r.student.id}>
                  <td className="px-4 py-2.5 text-hint">{idx + 1}</td>
                  <td className="px-4 py-2.5 font-medium">
                    <button
                      className="text-left text-primary hover:underline"
                      onClick={() => navigate(`/teacher/students/${r.student.id}`)}
                    >
                      {r.student.name}
                    </button>
                  </td>
                  <td className="px-4 py-2.5 text-hint">{groupName(r.student.groupId)}</td>
                  <td className="px-4 py-2.5">
                    <Badge tone={r.pct >= 80 ? "success" : r.pct >= 60 ? "primary" : r.pct >= 40 ? "warning" : "danger"}>
                      {r.correct}/{r.total} · {r.pct}%
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5 tabular-nums">{fmtClock(r.seconds)}</td>
                  <td className="px-4 py-2.5">{r.left > 0 ? <Badge tone="warning">{r.left} marta</Badge> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </Screen>
  )
}