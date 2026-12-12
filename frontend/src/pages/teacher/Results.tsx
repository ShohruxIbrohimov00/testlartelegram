import { useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { AlertTriangle, Download, FileQuestion, Inbox } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Rich } from "@/components/Rich"
import { Avatar } from "@/components/Avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { SearchInput } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { toast } from "@/components/ui/toast"
import { useSession } from "@/store/session"
import * as api from "@/lib/api"
import type { TestResultsResponse } from "@/lib/api"
import { fmtClock } from "@/lib/exam"
import { groupName } from "@/lib/names"
import { cn } from "@/lib/utils"
import { ExamPill } from "@/components/exam/ExamResult"
import { ExamReportPanel, GradeSheet } from "@/components/exam/ExamTeacher"
import type { ResultRow } from "@/lib/types"

export function TeacherResults() {
  const { id = "" } = useParams()
  const navigate = useNavigate()

  const [data, setData] = useState<TestResultsResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState("")
  const [gid, setGid] = useState("all")
  const [csv, setCsv] = useState(false)

  const [grade, setGrade] = useState<ResultRow | null>(null)
  const reload = () =>
    api
      .getTestResults(id)
      .then(setData)
      .catch((e) => setError(e?.message || "Xatolik"))
  useEffect(() => {
    reload()
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (error)
    return (
      <Screen back="/teacher/results">
        <EmptyState
          icon={<FileQuestion size={26} />}
          title="Natijalarni ochib bo'lmadi"
          text={error}
          action={<Button onClick={() => navigate("/teacher/results")}>Natijalarga qaytish</Button>}
        />
      </Screen>
    )

  if (!data)
    return (
      <Screen back="/teacher/results" title="Natijalar">
        <PageSkeleton />
      </Screen>
    )

  const { test, rows, bank, avg, best, avgSec, wrongPct } = data

  if (rows.length === 0)
    return (
      <Screen back="/teacher/results" title={test.title}>
        <EmptyState
          icon={<Inbox size={26} />}
          title="Hali hech kim topshirmagan"
          text="Birinchi o'quvchi topshirishi bilan tahlil shu yerda paydo bo'ladi."
        />
      </Screen>
    )

  const n = rows.length
  const hard = wrongPct
    .map((p, i) => ({ p, i }))
    .filter((x) => x.p >= 60)
    .sort((a, b) => b.p - a.p)
  const focus = hard.length
    ? hard
    : wrongPct
        .map((p, i) => ({ p, i }))
        .filter((x) => x.p > 0)
        .sort((a, b) => b.p - a.p)
        .slice(0, 3)
  const hardAvg = hard.length ? Math.round(hard.reduce((s, x) => s + x.p, 0) / hard.length) : 0
  const qList = (xs: { i: number }[]) => xs.map((x) => x.i + 1).join(", ")

  const bins = [
    { label: "90–100", test: (p: number) => p >= 90 },
    { label: "80–89", test: (p: number) => p >= 80 && p < 90 },
    { label: "70–79", test: (p: number) => p >= 70 && p < 80 },
    { label: "60–69", test: (p: number) => p >= 60 && p < 70 },
    { label: "50–59", test: (p: number) => p >= 50 && p < 60 },
    { label: "0–49", test: (p: number) => p < 50 },
  ].map((b) => ({ label: b.label, count: rows.filter((r) => b.test(r.pct)).length }))
  const maxBin = Math.max(1, ...bins.map((b) => b.count))

  const filtered = rows.filter(
    (r) =>
      (gid === "all" || r.student.groupId === gid) && r.student.name.toLowerCase().includes(q.trim().toLowerCase()),
  )

  const downloadCsv = async () => {
    setCsv(true)
    try {
      if (useSession.getState().isMock) {
        await api.downloadResultsCsv(id)
        toast.success("Jadval yuklab olindi")
      } else {
        await api.sendResultsCsv(id)
        toast.success("Jadval botga yuborildi", "Bot bilan chatni oching — fayl o'sha yerda")
      }
    } catch (e: any) {
      toast.error("Jadvalni yuklab bo'lmadi", e?.message)
    } finally {
      setCsv(false)
    }
  }

  return (
    <Screen
      back="/teacher/results"
      title={test.title}
      subtitle={test.status === "active" ? "Test hali davom etmoqda: bu oraliq natija." : `${test.subject} · ${test.questions} savol`}
      actions={
        <Button size="icon" variant="secondary" aria-label="Jadvalni yuklab olish (botga yuboriladi)" loading={csv} onClick={downloadCsv}>
          <Download size={18} />
        </Button>
      }
    >
      <StatStrip
        items={[
          { label: "Topshirdi", value: `${n}/${test.total}` },
          { label: "O'rtacha", value: `${avg}%` },
          { label: "Eng yuqori", value: `${best}%`, tone: "green" },
          { label: "Vaqt", value: fmtClock(avgSec) },
        ]}
      />

      {/* Kompyuterda: chapda tahlil, o'ngda o'quvchilar ro'yxati */}
      <div className="flex flex-col gap-5 xl:grid xl:grid-cols-2 xl:items-start">
      <div className="flex min-w-0 flex-col gap-5">
      {test.format && <ExamReportPanel test={test} onChanged={reload} />}
      {(test.format === "ielts" || test.format === "cefr") && (
        <p className="px-1 text-[13px] text-hint">Writing/Speaking bahosini qo'yish uchun o'quvchini bosing.</p>
      )}

      {/* Rentgen: qaysi savollarni darsda qayta tushuntirish kerak */}
      <section className="overflow-hidden rounded-card bg-card shadow-card">
        <div className="p-5 pb-4">
          <h2 className="text-[13px] font-semibold text-hint">Rentgen tahlili</h2>
          <p className="mt-2 text-[19px] font-semibold leading-snug tracking-[-0.015em] text-balance">
            {hard.length > 0 ? (
              <>
                O'quvchilarning <span className="marker">{hardAvg}%</span> i{" "}
                <span className="marker">{qList(hard)}-savol</span>da xato qildi. Darsda shularni yechib bering.
              </>
            ) : focus.length > 0 ? (
              <>
                Eng ko'p xato <span className="marker">{qList(focus)}-savol</span>larda. Ko'pchilik qolganini yaxshi bajardi.
              </>
            ) : (
              <>Hech kim xato qilmadi: barcha savollarga to'g'ri javob berildi.</>
            )}
          </p>
        </div>

        <div className="no-scrollbar overflow-x-auto px-5">
          <div className="flex h-32 min-w-full items-end gap-1" style={{ width: Math.max(100, wrongPct.length * 22) }}>
            {wrongPct.map((p, i) => (
              <div key={i} className="flex h-full min-w-[16px] flex-1 flex-col items-center justify-end gap-1">
                <div
                  className={cn(
                    "w-full rounded-t-[5px]",
                    p >= 60 ? "bg-danger" : p >= 35 ? "bg-warning/70" : "bg-line",
                  )}
                  style={{ height: `${Math.max(4, p)}%` }}
                  title={`${i + 1}-savol: ${p}% xato`}
                />
                <span className={cn("tabular text-[10px]", p >= 60 ? "font-bold text-danger" : "text-hint")}>{i + 1}</span>
              </div>
            ))}
          </div>
        </div>
        <p className="px-5 pb-4 pt-2 text-xs text-hint">Har bir ustun: shu savolda xato qilganlar ulushi. Qizil — 60% dan ko'p.</p>

        {bank.length > 0 && focus.length > 0 && (
          <div className="space-y-2 border-t border-line p-4">
            {focus.map((x) => (
              <div key={x.i} className="rounded-2xl bg-raised p-3.5">
                <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-danger">
                  <AlertTriangle size={13} /> {x.i + 1}-savol · {x.p}% xato
                </p>
                <Rich className="text-[15px]">{bank[x.i]?.text ?? ""}</Rich>
              </div>
            ))}
          </div>
        )}
      </section>

      <Section title="Ballar taqsimoti">
        <div className="space-y-2.5 p-4">
          {bins.map((b) => (
            <div key={b.label} className="flex items-center gap-3">
              <span className="tabular w-14 text-[13px] text-hint">{b.label}</span>
              <div className="h-6 flex-1 overflow-hidden rounded-lg bg-raised">
                <div
                  className="h-full rounded-lg bg-pen/80"
                  style={{ width: `${(b.count / maxBin) * 100}%` }}
                />
              </div>
              <span className="tabular w-6 text-right text-sm font-semibold">{b.count}</span>
            </div>
          ))}
        </div>
      </Section>

      </div>
      <section className="min-w-0 space-y-3 xl:sticky xl:top-6">
        <h2 className="px-1 text-[13px] font-semibold text-hint">O'quvchilar · {filtered.length}</h2>
        <div className="flex flex-col gap-2 sm:flex-row">
          <SearchInput className="flex-1" value={q} onChange={setQ} placeholder="Ism bo'yicha qidirish" />
          {test.groupIds.length > 1 && (
            <Select
              className="h-11 sm:w-52"
              title="Guruh bo'yicha"
              value={gid}
              onChange={setGid}
              options={[{ value: "all", label: "Barcha guruhlar" }, ...test.groupIds.map((g) => ({ value: g, label: groupName(g) }))]}
            />
          )}
        </div>
        <div className="overflow-hidden rounded-card bg-card shadow-card xl:max-h-[calc(100dvh-150px)] xl:overflow-y-auto">
          {filtered.map((r, idx) => (
            <Row
              key={r.student.id}
              onClick={() =>
                test.format === "ielts" || test.format === "cefr" ? setGrade(r) : navigate(`/teacher/students/${r.student.id}`)
              }
              leading={
                <div className="flex items-center gap-2">
                  <span className="tabular w-5 text-right text-[13px] text-hint">{idx + 1}</span>
                  <Avatar id={r.student.id} name={r.student.name} size={36} />
                </div>
              }
              title={r.student.name}
              subtitle={
                <span className="flex items-center gap-1.5">
                  {fmtClock(r.seconds)}{test.groupIds.length > 1 && ` · ${groupName(r.student.groupId)}`}
                  {r.left > 0 && (
                    <Badge tone="warning" className="py-0.5">
                      {r.left}× chiqdi
                    </Badge>
                  )}
                </span>
              }
              trailing={
                r.exam ? (
                  <div className="text-right">
                    <ExamPill es={r.exam} />
                    <p className="tabular mt-0.5 text-xs text-hint">
                      {r.correct}/{r.total} to'g'ri
                    </p>
                  </div>
                ) : (
                <div>
                  <p
                    className={cn(
                      "tabular font-bold",
                      r.pct >= 80 ? "text-success" : r.pct >= 60 ? "text-ink" : r.pct >= 40 ? "text-warning" : "text-danger",
                    )}
                  >
                    {r.pct}%
                  </p>
                  <p className="tabular text-xs text-hint">
                    {r.correct}/{r.total} ball
                  </p>
                </div>
                )
              }
            />
          ))}
          {filtered.length === 0 && <p className="p-6 text-center text-sm text-hint">Hech kim topilmadi.</p>}
        </div>
      </section>
      </div>
      <GradeSheet test={test} row={grade} onClose={() => setGrade(null)} onSaved={() => reload()} />
    </Screen>
  )
}
