import { useEffect, useState } from "react"
import { Mic, RefreshCw, Sigma, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Section } from "@/components/ui/card"
import { Sheet } from "@/components/ui/modal"
import { ChoiceChips } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { FORMATS } from "@/lib/examFormats"
import { haptic } from "@/lib/telegram"
import type { EssayReview, EssayView, ExamReport, ExamScore, ResultRow, Test } from "@/lib/types"
import { cn } from "@/lib/utils"
import { ExamScoreCard } from "./ExamResult"
import { EssayReviewCard } from "./EssayReview"

const ORDER: Record<string, string[]> = {
  cert: ["A+", "A", "B+", "B", "C+", "C", "—"],
  cefr: ["C1", "B2", "B1", "B1 dan past"],
  sat: ["1400+", "1200–1390", "1000–1190", "1000 dan past", "700+", "600–690", "500–590", "500 dan past"],
}

/** O'qituvchi: imtihon hisoboti — o'rtacha, daraja taqsimoti, bo'limlar, savollar qiyinligi (Rasch) */
export function ExamReportPanel({ test, onChanged }: { test: Test; onChanged: () => void }) {
  const [r, setR] = useState<ExamReport | null>(null)
  const [busy, setBusy] = useState(false)
  const load = () => api.getExamReport(test.id).then(setR).catch(() => {})
  useEffect(() => {
    load()
  }, [test.id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!r || !test.format) return null
  const meta = FORMATS[test.format]
  const grades = ORDER[test.format] ?? Object.keys(r.grades).sort((a, b) => Number(b) - Number(a))
  const maxG = Math.max(1, ...Object.values(r.grades))
  const hardest = r.items
    .map((it, i) => ({ ...it, i }))
    .filter((it) => it.n > 0)
    .sort((a, b) => (a.b != null && b.b != null ? b.b - a.b : a.correct - b.correct))
    .slice(0, 5)

  const recal = async () => {
    setBusy(true)
    try {
      const x = await api.recalibrate(test.id)
      haptic.success()
      toast.success("Rasch qayta hisoblandi", `${x.persons} ta natija asosida`)
      load()
      onChanged()
    } catch (e: any) {
      toast.error("Hisoblab bo'lmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <section className={cn("rounded-card bg-gradient-to-br p-5 text-white shadow-card", meta.tone)}>
        <div className="text-[12px] font-semibold uppercase tracking-wider opacity-85">{meta.name} · o'rtacha</div>
        <div className="mt-1 text-[40px] font-black leading-none tabular">
          {r.avg != null ? (test.format === "ielts" ? r.avg.toFixed(1) : r.avg) : "—"}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] opacity-90">
          <span>{r.n} ta natija</span>
          {(test.format === "cert" || test.format === "sat") && (
            <span>{r.rasch ? `Rasch: ${r.rasch} ishtirokchi` : `Rasch hali kalibrlanmagan (${test.format === "sat" ? 10 : 5}+ kerak)`}</span>
          )}
          {r.pending > 0 && <span>{r.pending} ta ish baholanmagan</span>}
        </div>
        {(test.format === "cert" || test.format === "sat") && (
          <Button size="sm" variant="secondary" className="mt-3 bg-white/20 text-white" loading={busy} onClick={recal}>
            <RefreshCw size={14} /> Rasch'ni qayta hisoblash
          </Button>
        )}
      </section>

      {Object.keys(r.grades).length > 0 && (
        <Section title={test.format === "ielts" ? "Band taqsimoti" : "Darajalar"}>
          <div className="space-y-2 p-4">
            {grades
              .filter((g) => r.grades[g] !== undefined || (ORDER[test.format!] && test.format !== "sat"))
              .map((g) => (
                <div key={g} className="flex items-center gap-3">
                  <span className="w-20 text-[13px] font-bold">{g}</span>
                  <div className="h-5 flex-1 overflow-hidden rounded-md bg-raised">
                    <div className="h-full rounded-md bg-pen/80" style={{ width: `${((r.grades[g] ?? 0) / maxG) * 100}%` }} />
                  </div>
                  <span className="w-6 text-right text-sm font-semibold tabular">{r.grades[g] ?? 0}</span>
                </div>
              ))}
          </div>
        </Section>
      )}

      {hardest.length > 0 && (
        <Section
          title="Eng qiyin savollar"
          footer={
            (test.format === "cert" || test.format === "sat") && r.rasch
              ? "b — Rasch qiyinligi (logit): 0 — o'rtacha, musbat — qiyin. Hisobot natijalar asosida."
              : "To'g'ri javob berganlar ulushi bo'yicha."
          }
        >
          {hardest.map((it) => (
            <div key={it.i} className="flex items-center gap-3 px-4 py-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-full bg-danger/10 text-[13px] font-bold text-danger tabular">{it.i + 1}</span>
              <span className="min-w-0 flex-1 truncate text-[14px] text-hint">{it.section}</span>
              {it.b != null && (
                <span className="flex items-center gap-1 text-[13px] tabular text-hint">
                  <Sigma size={13} /> b={it.b.toFixed(2)}
                </span>
              )}
              <span className="w-12 text-right font-semibold tabular">{it.correct}%</span>
            </div>
          ))}
        </Section>
      )}
    </>
  )
}

/** IELTS/CEFR: o'quvchi inshosini o'qib, Writing va Speaking bahosini qo'yish */
export function GradeSheet({
  test,
  row,
  onClose,
  onSaved,
}: {
  test: Test
  row: ResultRow | null
  onClose: () => void
  onSaved: (r: ResultRow) => void
}) {
  const ielts = test.format === "ielts"
  const [essays, setEssays] = useState<EssayView[] | null>(null)
  const [voice, setVoice] = useState<{ count: number; seconds: number } | null>(null)
  const [sending, setSending] = useState(false)
  const [ai, setAi] = useState<EssayReview | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [w, setW] = useState<number | null>(null)
  const [s, setS] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const hasSpeaking = (test.sections ?? []).some((x) => x.skill === "speaking")
  const hasWriting = (test.sections ?? []).some((x) => x.skill === "writing")

  useEffect(() => {
    if (!row) return
    setEssays(null)
    setAi(null)
    setW(row.exam?.manual?.writing ?? null)
    setS(row.exam?.manual?.speaking ?? null)
    api
      .getEssays(test.id, row.student.id)
      .then((x) => {
        setEssays(x.essays)
        setVoice(x.speaking ?? null)
        setAi(x.ai ?? null)
      })
      .catch(() => setEssays([]))
  }, [row, test.id])

  const bands = ielts ? Array.from({ length: 19 }, (_, i) => i / 2).reverse().slice(0, 13) : []
  const save = async () => {
    if (!row) return
    setBusy(true)
    try {
      const scores: Record<string, number | null> = {}
      if (hasWriting) scores.writing = w
      if (hasSpeaking) scores.speaking = s
      const r = await api.gradeExam(test.id, row.student.id, scores)
      haptic.success()
      toast.success("Baho saqlandi", r.exam?.grade ? `Yakuniy: ${r.exam.grade}` : undefined)
      onSaved(r)
      onClose()
    } catch (e: any) {
      toast.error("Saqlab bo'lmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }

  const scoreInput = (value: number | null, onChange: (v: number | null) => void) =>
    ielts ? (
      <ChoiceChips options={bands} value={value ?? -1} onChange={(v) => onChange(v)} render={(v) => v.toFixed(1)} />
    ) : (
      <input
        inputMode="numeric"
        value={value ?? ""}
        onChange={(e) => {
          const v = e.target.value.replace(/[^\d.]/g, "")
          onChange(v === "" ? null : Math.min(75, Number(v)))
        }}
        placeholder="0–75"
        className="h-11 w-28 rounded-xl border border-line bg-card px-3 text-lg font-bold tabular outline-none focus:border-pen"
      />
    )

  return (
    <Sheet
      open={!!row}
      onClose={() => !busy && onClose()}
      title={row?.student.name ?? ""}
      description={ielts ? "Writing va Speaking — band 0–9" : "Writing va Speaking — 0–75 ball"}
      footer={
        <Button size="lg" loading={busy} onClick={save}>
          Saqlash
        </Button>
      }
    >
      <div className="space-y-4 pb-3">
        {row?.exam && <ExamScoreCard es={row.exam as ExamScore} compact />}
        {hasWriting && (
          <div className="space-y-2">
            <h3 className="text-[13px] font-semibold text-hint">Writing</h3>
            {essays === null ? (
              <p className="text-sm text-hint">Yuklanmoqda…</p>
            ) : (
              essays.map((e, i) => (
                <div key={i} className="space-y-1.5 rounded-2xl border border-line p-3">
                  <div className="text-[12px] font-semibold text-hint">
                    {e.section} · {e.count} so'z{e.words ? ` (kamida ${e.words})` : ""}
                  </div>
                  <p className="line-clamp-3 text-[13px] text-hint">{e.prompt}</p>
                  <p className={cn("whitespace-pre-wrap text-[15px] leading-relaxed", !e.text && "italic text-hint")}>
                    {e.text || "Javob yozilmagan"}
                  </p>
                </div>
              ))
            )}
            {ai ? (
              <EssayReviewCard review={ai} teacher />
            ) : (
              essays?.some((e) => e.text) && (
                <Button
                  variant="secondary"
                  className="w-full"
                  loading={aiBusy}
                  onClick={async () => {
                    if (!row) return
                    setAiBusy(true)
                    try {
                      const r = await api.essayAI(test.id, row.student.id)
                      setAi(r)
                      // Taklif faqat baho hali qo'yilmagan bo'lsa to'ldiriladi
                      setW((old) => old ?? r.score)
                    } catch (e: any) {
                      toast.error("AI tahlil bo'lmadi", e?.message)
                    } finally {
                      setAiBusy(false)
                    }
                  }}
                >
                  <Sparkles size={17} /> AI bilan tekshirish (limitdan 1 ta)
                </Button>
              )
            )}
            {scoreInput(w, setW)}
          </div>
        )}
        {hasSpeaking && (
          <div className="space-y-2">
            <h3 className="text-[13px] font-semibold text-hint">Speaking</h3>
            {voice && voice.count > 0 ? (
              <Button
                variant="quiet"
                loading={sending}
                onClick={async () => {
                  if (!row) return
                  setSending(true)
                  try {
                    const r = await api.sendSpeaking(test.id, row.student.id)
                    toast.success(`${r.sent} ta ovozli javob yuborildi`, "Bot chatida tinglang")
                  } catch (e: any) {
                    toast.error("Yuborilmadi", e?.message)
                  } finally {
                    setSending(false)
                  }
                }}
              >
                <Mic size={17} /> {voice.count} ta ovozli javob ({Math.floor(voice.seconds / 60)}:{String(voice.seconds % 60).padStart(2, "0")}) — Telegram'da tinglash
              </Button>
            ) : (
              <p className="text-[13px] text-hint">Ovozli javob yo'q — suhbatdan keyin bahoni kiriting yoki o'quvchi botga yuborishini kuting.</p>
            )}
            {scoreInput(s, setS)}
          </div>
        )}
      </div>
    </Sheet>
  )
}
