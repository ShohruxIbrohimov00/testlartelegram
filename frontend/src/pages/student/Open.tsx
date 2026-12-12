import { useCallback, useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { ArrowRight, Atom, BookA, Calculator, FlaskConical, Globe2, Landmark, Languages, Leaf, RotateCcw, SearchX, Send, type LucideIcon } from "lucide-react"
import { celebrate } from "@/components/game/celebrateStore"
import { ReviewCard } from "@/components/question/QuestionView"
import { ScoreRing } from "@/components/ScoreRing"
import { Screen } from "@/components/Screen"
import { StateScreen } from "@/components/StateScreen"
import { Button } from "@/components/ui/button"
import { PromoRow } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { fmtClock } from "@/lib/exam"
import { toSafe } from "@/lib/questions"
import { haptic, shareToChat } from "@/lib/telegram"
import type { SafeQuestion, Test } from "@/lib/types"
import { Runner } from "./TestPage"

const LOOK: Record<string, { icon: LucideIcon; tint: string }> = {
  matematika: { icon: Calculator, tint: "bg-indigo-500/12 text-indigo-600 dark:text-indigo-300" },
  onatili: { icon: BookA, tint: "bg-rose-500/12 text-rose-600 dark:text-rose-300" },
  tarix: { icon: Landmark, tint: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  ingliztili: { icon: Languages, tint: "bg-sky-500/12 text-sky-700 dark:text-sky-300" },
  biologiya: { icon: Leaf, tint: "bg-green-500/12 text-green-700 dark:text-green-300" },
  kimyo: { icon: FlaskConical, tint: "bg-purple-500/12 text-purple-600 dark:text-purple-300" },
  fizika: { icon: Atom, tint: "bg-cyan-500/12 text-cyan-700 dark:text-cyan-300" },
  geografiya: { icon: Globe2, tint: "bg-teal-500/12 text-teal-700 dark:text-teal-300" },
}

/** Hammaga ochiq mashq: fan tanlanadi, har safar 10 ta boshqa savol */
export function OpenSubjects() {
  const navigate = useNavigate()
  const [list, setList] = useState<api.OpenSubject[]>([])
  useEffect(() => {
    api.getOpenSubjects().then((r) => setList(r.subjects)).catch(() => {})
  }, [])
  if (!list.length) return null
  return (
    <section className="space-y-2">
      <h2 className="px-1 text-[13px] font-semibold text-hint">Fan bo'yicha mashq</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {list.map((s) => {
          const { icon: Icon, tint } = LOOK[s.code] ?? LOOK.matematika
          return (
            <button
              key={s.code}
              type="button"
              onClick={() => {
                haptic.tap()
                navigate(`/open/${s.code}`)
              }}
              className="flex min-w-0 flex-col items-start gap-3 rounded-card bg-card p-4 text-left shadow-card transition hover:brightness-[0.98] active:scale-[0.98]"
            >
              <span className={`grid h-11 w-11 place-items-center rounded-2xl ${tint}`}>
                <Icon size={21} />
              </span>
              <span className="min-w-0">
                <span className="block text-[16px] font-bold leading-tight">{s.name}</span>
                <span className="mt-0.5 block text-[13px] text-hint">{s.attempts ? `Eng yaxshisi ${s.best}%` : `${s.count} ta savol`}</span>
              </span>
            </button>
          )
        })}
      </div>
      <p className="px-1 text-[13px] leading-snug text-hint">Har safar 10 ta savol. To'g'ri javoblar darrov chiqadi, XP beriladi.</p>
    </section>
  )
}

/** /open — bot yoki reklamadan kelgan odam uchun birinchi sahifa */
export function OpenPage() {
  return (
    <Screen back="/student" title="Qaysi fandan mashq qilamiz?">
      <OpenSubjects />
    </Screen>
  )
}

/** /open/:code — 10 savollik mashq va natijasi */
export function OpenRound() {
  const { code = "" } = useParams()
  const navigate = useNavigate()
  const [round, setRound] = useState<{ subject: string; questions: SafeQuestion[] } | null>(null)
  const [result, setResult] = useState<api.PracticeResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    setError(null)
    setResult(null)
    setRound(null)
    api
      .getOpenRound(code)
      .then(setRound)
      .catch((e) => setError(e?.message || "Xatolik"))
    window.scrollTo({ top: 0 })
  }, [code])
  useEffect(load, [load])

  const other = () => navigate("/open", { replace: true })
  if (error || round?.questions.length === 0)
    return (
      <StateScreen
        icon={<SearchX size={34} />}
        title="Mashqni ochib bo'lmadi"
        text={error || "Bu fandan savollar hozircha band. Boshqa fanni tanlang."}
        action={
          <Button size="lg" onClick={other}>
            Boshqa fan
          </Button>
        }
      />
    )
  if (!round)
    return (
      <div className="grid min-h-dvh place-items-center bg-paper text-pen">
        <Spinner size={28} />
      </div>
    )

  if (result) return <OpenResult subject={round.subject} result={result} onNext={load} onOther={other} />

  return (
    <Runner
      key={round.questions.map((q) => q.id).join()}
      practice
      resp={{
        test: { id: `open-${code}`, title: `${round.subject}: mashq`, mode: "questions", antiCheat: true, questions: round.questions.length, durationMin: 0, subject: round.subject, groupIds: [], status: "active", submitted: 0, total: 0 } as Test,
        safeBank: round.questions,
      }}
      submit={async (answers, _left, seconds) => {
        const r = await api.checkOpenRound(code, round.questions.map((q) => q.id), answers, seconds)
        setResult(r)
        window.scrollTo({ top: 0 })
        celebrate(r.game)
      }}
    />
  )
}

function OpenResult({ subject, result, onNext, onOther }: { subject: string; result: api.PracticeResult; onNext: () => void; onOther: () => void }) {
  const [busy, setBusy] = useState(false)
  const { pct } = result
  // Do'sti shu odamning taklif havolasi bilan keladi — ikkalasiga ham XP
  const share = async () => {
    setBusy(true)
    try {
      const v = await api.getReferral()
      const link = v.botLink || v.appLink
      if (link) shareToChat(link, `Men TestAI'da ${subject} fanidan ${pct}% natija oldim. Siz ham sinab ko'ring 👇`)
    } catch (e: any) {
      toast.error("Havola ochilmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Screen
      back="/open"
      title={pct >= 90 ? "A'lo!" : pct >= 70 ? "Yaxshi natija" : pct >= 50 ? "Yomon emas" : "Yana mashq qilamiz"}
      bottom={
        <div className="flex gap-2">
          <Button size="lg" variant="quiet" className="flex-1" onClick={onOther}>
            Boshqa fan
          </Button>
          <Button size="lg" className="flex-1" onClick={onNext}>
            Yana 10 ta <ArrowRight size={18} />
          </Button>
        </div>
      }
    >
      <section className="flex flex-col items-center rounded-card bg-card p-5 text-center shadow-card">
        <ScoreRing value={pct} />
        <p className="tabular mt-3 text-[15px] text-hint">
          {subject}, {result.correct} / {result.total} to'g'ri, {fmtClock(result.seconds)}
        </p>
        {pct < 100 && (
          <p className="mt-1 flex items-center gap-1.5 text-[13px] text-hint">
            <RotateCcw size={13} /> Xato savollar «Testlar» bo'limida saqlandi
          </p>
        )}
      </section>
      <PromoRow tone="green" onClick={share} disabled={busy} icon={busy ? <Spinner size={20} /> : <Send size={20} />} title="Do'stingizga yuboring" text="U ham sinab ko'rsin, sizga XP beriladi" />
      <h2 className="px-1 text-[13px] font-semibold text-hint">To'g'ri javoblar</h2>
      {result.bank.map((q, i) => (
        <ReviewCard key={q.id} q={q} index={i} answer={result.answers?.[q.id]} safe={toSafe(q)} />
      ))}
    </Screen>
  )
}
