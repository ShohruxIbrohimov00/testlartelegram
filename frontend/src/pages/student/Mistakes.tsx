import { useCallback, useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { ArrowRight, CheckCircle2, RotateCcw, Target, TrendingUp } from "lucide-react"
import { Screen } from "@/components/Screen"
import { StateScreen } from "@/components/StateScreen"
import { ReviewCard } from "@/components/question/QuestionView"
import { celebrate } from "@/components/game/celebrateStore"
import { Button } from "@/components/ui/button"
import { PromoRow, Row, Section } from "@/components/ui/card"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import * as api from "@/lib/api"
import { FORMATS } from "@/lib/examFormats"
import { toSafe } from "@/lib/questions"
import type { Forecast, SafeQuestion, Test } from "@/lib/types"
import { Runner } from "./TestPage"

/** /student/mistakes — xatolar ustida ishlash va ball prognozi */
export function MistakesPage() {
  const navigate = useNavigate()
  const [view, setView] = useState<api.MistakesView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [batch, setBatch] = useState<{ subject?: string; questions: SafeQuestion[] } | null>(null)
  const [result, setResult] = useState<api.MistakesResult | null>(null)
  const [subject, setSubject] = useState<string | undefined>()
  const [loading, setLoading] = useState(false)

  const load = useCallback(() => {
    api.getMistakes().then(setView).catch((e) => setError(e?.message || "Xatolik"))
  }, [])
  useEffect(load, [load])

  const start = async (sub?: string) => {
    setLoading(true)
    setSubject(sub)
    try {
      const r = await api.nextMistakes(sub)
      setResult(null)
      setBatch(r.questions.length ? { subject: sub, questions: r.questions } : null)
      if (!r.questions.length) load()
      window.scrollTo({ top: 0 })
    } catch (e: any) {
      setError(e?.message || "Xatolik")
    } finally {
      setLoading(false)
    }
  }

  if (error)
    return (
      <StateScreen
        tone="red"
        icon={<RotateCcw size={34} />}
        title="Ochib bo'lmadi"
        text={error}
        action={
          <Button size="lg" onClick={() => (setError(null), load())}>
            Qayta urinish
          </Button>
        }
      />
    )

  if (result)
    return (
      <Screen
        title={`${result.right} / ${result.total} to'g'ri`}
        subtitle={result.learned ? `${result.learned} ta savol o'rganildi — ro'yxatdan chiqdi` : "Savol ketma-ket 2 marta to'g'ri yechilsa, ro'yxatdan chiqadi"}
        bottom={
          <div className="flex gap-2">
            <Button
              size="lg"
              variant="quiet"
              className="flex-1"
              onClick={() => {
                setResult(null)
                load()
              }}
            >
              Tugatish
            </Button>
            {result.left > 0 && (
              <Button size="lg" className="flex-1" loading={loading} onClick={() => start(subject)}>
                Davom etish <ArrowRight size={18} />
              </Button>
            )}
          </div>
        }
      >
        {result.bank.map((q, i) => (
          <ReviewCard key={q.id} q={q} index={i} answer={result.answers[q.id]} safe={toSafe(q)} />
        ))}
      </Screen>
    )

  if (batch)
    return (
      <Runner
        key={batch.questions.map((q) => q.id).join()}
        practice
        resp={{
          test: { id: "mistakes", title: "Xatolar ustida ishlash", mode: "questions", antiCheat: true, questions: batch.questions.length, durationMin: 0, subject: batch.subject ?? "", groupIds: [], status: "active", submitted: 0, total: 0 } as Test,
          safeBank: batch.questions,
        }}
        submit={async (answers) => {
          const r = await api.checkMistakes(batch.questions.map((q) => q.id), answers)
          setBatch(null)
          setResult(r)
          window.scrollTo({ top: 0 })
          celebrate(r.game)
        }}
      />
    )

  if (!view)
    return (
      <Screen back="/student" title="Xatolar ustida ishlash">
        <PageSkeleton />
      </Screen>
    )

  return (
    <Screen back="/student" title="Xatolar ustida ishlash" subtitle="Testlarda xato qilgan savollaringiz shu yerda yig'iladi.">
      {view.total > 0 ? (
        <section className="rounded-card bg-card p-5 text-center shadow-card">
          <div className="tabular text-[44px] font-black leading-none text-pen">{view.total}</div>
          <p className="mt-1 text-[15px] text-hint">ta savolni qayta ishlash kerak</p>
          {view.learned > 0 && (
            <p className="mt-2 flex items-center justify-center gap-1.5 text-[14px] font-semibold text-success">
              <CheckCircle2 size={16} /> {view.learned} tasi o'rganildi
            </p>
          )}
          <Button size="lg" className="mt-4" loading={loading} onClick={() => start()}>
            Boshlash — {Math.min(10, view.total)} ta savol
          </Button>
        </section>
      ) : (
        <EmptyState
          icon={<CheckCircle2 size={26} />}
          title={view.learned ? "Barcha xatolar o'rganildi" : "Hozircha xato yo'q"}
          text={view.learned ? `${view.learned} ta savolni o'zlashtirdingiz. Yangi testlardan keyin qaytib keling.` : "Test yopilgandan keyin xato javoblaringiz shu yerda chiqadi."}
          action={<Button onClick={() => navigate("/student/tests")}>Testlarga o'tish</Button>}
        />
      )}

      {view.subjects.length > 1 && (
        <Section title="Fan bo'yicha">
          {view.subjects.map((s) => (
            <Row key={s.subject} chevron onClick={() => start(s.subject)} title={s.subject || "Boshqa"} trailing={<span className="tabular font-semibold">{s.count}</span>} />
          ))}
        </Section>
      )}

      {view.forecasts.length > 0 && (
        <Section title="Ball prognozi" footer="Oxirgi imtihonlaringiz asosidagi taxmin, yangi natijalar ko'proq hisobga olinadi. Rasmiy imtihon bali boshqacha bo'lishi mumkin.">
          {view.forecasts.map((f) => (
            <ForecastRow key={f.format + f.subject} f={f} />
          ))}
        </Section>
      )}
    </Screen>
  )
}

function ForecastRow({ f }: { f: Forecast }) {
  const pos = (x: number) => `${Math.min(100, Math.max(0, (x / f.max) * 100))}%`
  return (
    <div className="border-b border-line p-4 last:border-b-0">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate font-semibold">{FORMATS[f.format]?.short ?? f.format}</div>
          <div className="truncate text-[13px] text-hint">
            {f.subject} · {f.count} ta imtihon
          </div>
        </div>
        <div className="shrink-0 text-right">
          <span className="tabular text-[24px] font-bold leading-none">{f.score}</span>
          {f.grade && f.grade !== "—" && <span className="ml-1.5 text-[15px] font-bold text-pen">{f.grade}</span>}
        </div>
      </div>
      <div className="relative mt-3 h-2 rounded-full bg-line">
        <div className="absolute inset-y-0 rounded-full bg-pen/35" style={{ left: pos(f.low), right: `calc(100% - ${pos(f.high)})` }} />
        <div className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-card bg-pen shadow" style={{ left: pos(f.score) }} />
      </div>
      <div className="tabular mt-1.5 text-[12px] text-hint">
        Ehtimoliy oraliq: {f.low} – {f.high} (maks. {f.max})
      </div>
    </div>
  )
}

/** Bosh sahifadagi qator: xato bo'lsa yoki prognoz bor bo'lsa ko'rinadi */
export function MistakesBanner() {
  const navigate = useNavigate()
  const [v, setV] = useState<api.MistakesView | null>(null)
  useEffect(() => {
    api.getMistakes().then(setV).catch(() => {})
  }, [])
  if (!v || (v.total === 0 && v.forecasts.length === 0)) return null
  const f = v.forecasts[0]
  return (
    <PromoRow
      tone="red"
      onClick={() => navigate("/student/mistakes")}
      icon={v.total ? <Target size={21} /> : <TrendingUp size={21} />}
      title={v.total ? `${v.total} ta xatoni tuzating` : "Ball prognozi"}
      text={f ? `${FORMATS[f.format]?.short} prognozi: ${f.score}${f.grade && f.grade !== "—" ? ` (${f.grade})` : ""}` : "Xato savollarni qayta ishlang"}
    />
  )
}

