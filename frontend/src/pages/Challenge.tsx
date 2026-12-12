import { useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { Gift, Lock, RotateCcw, SearchX, Send, Swords, Timer, Trophy } from "lucide-react"
import { celebrate } from "@/components/game/celebrateStore"
import { ReviewCard } from "@/components/question/QuestionView"
import { ScoreRing } from "@/components/ScoreRing"
import { StateScreen } from "@/components/StateScreen"
import { useBack } from "@/components/Screen"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import * as api from "@/lib/api"
import { fmtClock } from "@/lib/exam"
import { toSafe } from "@/lib/questions"
import { haptic, shareToChat } from "@/lib/telegram"
import type { ChallengeTry, ChallengeView } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useSession } from "@/store/session"
import { RESULT_GRID, Runner } from "./student/TestPage"

const MEDAL = ["🥇", "🥈", "🥉"]

/** Chaqiruv havolasi (startapp=ch_KOD): guruhsiz ham ishlanadi, natijalar jadvali bilan */
export function ChallengePage() {
  const { code = "" } = useParams()
  const navigate = useNavigate()
  const role = useSession((s) => s.role)
  const home = role === "teacher" ? "/teacher" : "/student"
  const [v, setV] = useState<ChallengeView | null>(null)
  const [error, setError] = useState("")
  const [stage, setStage] = useState<"intro" | "run" | "result">("intro")
  const [result, setResult] = useState<api.ChallengeResult | null>(null)
  const [round, setRound] = useState(0)

  useEffect(() => {
    api
      .getChallenge(code)
      .then(setV)
      .catch((e) => setError(e?.message || "Xatolik"))
  }, [code])

  const back = (
    <Button size="lg" variant="quiet" onClick={() => navigate(home)}>
      Bosh sahifa
    </Button>
  )
  if (error) return <StateScreen tone="red" icon={<SearchX size={34} />} title="Chaqiruv topilmadi" text={error} action={back} />
  if (!v)
    return (
      <div className="grid min-h-dvh place-items-center bg-paper text-pen">
        <Spinner size={28} />
      </div>
    )
  if (!v.open)
    return (
      <StateScreen
        tone="amber"
        icon={<Lock size={34} />}
        title="Chaqiruv yopilgan"
        text="O'qituvchi bu testni endi chaqiruvlar uchun ochiq qoldirmagan."
        action={back}
      />
    )

  if (stage === "run")
    return (
      <Runner
        key={round}
        practice
        resp={{ test: v.test, safeBank: v.safeBank, serverNow: v.serverNow }}
        submit={async (answers, _left, seconds) => {
          const r = await api.submitChallenge(code, answers, seconds)
          setResult(r)
          setV((p) => (p ? { ...r.challenge, safeBank: p.safeBank } : p))
          setStage("result")
          window.scrollTo({ top: 0 })
          celebrate(r.game)
        }}
      />
    )

  if (stage === "result" && result)
    return (
      <ResultView
        v={v}
        r={result}
        home={home}
        onRetry={() => {
          setRound((x) => x + 1)
          setStage("run")
        }}
      />
    )

  return <Intro v={v} home={home} onStart={() => setStage("run")} />
}

function Intro({ v, home, onStart }: { v: ChallengeView; home: string; onStart: () => void }) {
  const navigate = useNavigate()
  useBack(home)
  return (
    <div className="min-h-dvh bg-paper pb-32">
      <div className="mx-auto max-w-[640px] space-y-5 px-4 pt-6 lg:grid lg:max-w-[1440px] lg:grid-cols-2 lg:items-start lg:gap-8 lg:space-y-0 lg:px-8 lg:pt-12">
        <section className="overflow-hidden rounded-card bg-gradient-to-br from-hero to-hero-2 p-6 text-white shadow-card">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/20">
            <Swords size={24} />
          </span>
          <p className="mt-4 text-[14px] font-semibold opacity-90">{v.mine ? "Sizning chaqiruvingiz" : `${v.byName} sizni chaqirdi`}</p>
          <h1 className="mt-1 text-[26px] font-black leading-tight tracking-[-0.02em]">{v.test.title}</h1>
          <div className="mt-4 flex flex-wrap gap-2 text-[13px] font-semibold">
            <span className="rounded-full bg-white/20 px-3 py-1">{v.test.questions} ta savol</span>
            {v.test.subject && <span className="rounded-full bg-white/20 px-3 py-1">{v.test.subject}</span>}
            <span className="rounded-full bg-white px-3 py-1 text-rose-600">
              {v.mine ? "Sizning natijangiz" : `${v.byName.split(" ")[0]} natijasi`}: {v.byPct}%
            </span>
          </div>
          {!v.mine && <p className="mt-4 text-[15px] leading-snug opacity-95">Undan yaxshiroq ishlay olasanmi? 💪</p>}
        </section>

        <Board v={v} />

        {v.me && (
          <p className="px-1 text-center text-[13px] text-hint lg:col-span-2">
            Sizning eng yaxshi natijangiz: {v.me.pct}% · {v.me.attempts}-urinish. Qayta ishlasangiz, eng yaxshisi saqlanadi.
          </p>
        )}
      </div>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/90 backdrop-blur-xl">
        <div className="safe-bottom mx-auto flex max-w-[640px] gap-2 px-4 pt-3 md:max-w-[var(--page-w)] md:justify-end md:px-8 md:pb-3 md:[&>button]:min-w-[220px] md:[&>button]:w-auto md:[&>button]:flex-none">
          <Button size="lg" variant="quiet" className="flex-1" onClick={() => navigate(home)}>
            Orqaga
          </Button>
          <Button
            size="lg"
            className="flex-[2]"
            onClick={() => {
              haptic.tap()
              onStart()
            }}
          >
            <Swords size={18} /> {v.mine ? "Qayta ishlash" : v.me ? "Yana urinib ko'rish" : "Qabul qilaman"}
          </Button>
        </div>
      </div>
    </div>
  )
}

function Board({ v, highlight }: { v: ChallengeView; highlight?: string }) {
  type BoardRow = ChallengeTry & { owner?: boolean }
  const owner: BoardRow = { studentId: "_owner", name: v.mine ? "Siz (chaqiruvchi)" : `${v.byName} (chaqiruvchi)`, pct: v.byPct, seconds: 0, attempts: 0, at: 0, owner: true }
  const rows: BoardRow[] = [owner, ...(v.tries as BoardRow[])].sort((a, b) => b.pct - a.pct || (a.owner ? -1 : b.owner ? 1 : a.seconds - b.seconds))
  if (rows.length === 1)
    return <p className="px-1 text-center text-[14px] text-hint">Hali hech kim qabul qilmagan — birinchi bo'ling!</p>
  return (
    <section className="space-y-2">
      <h2 className="flex items-center gap-1.5 px-1 text-[13px] font-semibold text-hint">
        <Trophy size={14} /> Chaqiruv jadvali
      </h2>
      <div className="overflow-hidden rounded-card bg-card shadow-card">
        {rows.map((r, i) => {
          const me = highlight ? r.studentId === highlight : false
          return (
            <div
              key={r.studentId + i}
              className={cn("flex items-center gap-3 border-b border-line px-4 py-3 last:border-0", (me || (r.owner && v.mine)) && "bg-pen-soft")}
            >
              <span className="w-7 text-center text-[16px] font-bold tabular">{i < 3 ? MEDAL[i] : i + 1}</span>
              <span className="min-w-0 flex-1 truncate font-medium">
                {r.name}
                {me && " (siz)"}
              </span>
              {!r.owner && r.seconds > 0 && (
                <span className="flex items-center gap-0.5 text-xs text-hint tabular">
                  <Timer size={12} /> {fmtClock(r.seconds)}
                </span>
              )}
              <span className="w-12 text-right font-bold tabular">{r.pct}%</span>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function ResultView({ v, r, home, onRetry }: { v: ChallengeView; r: api.ChallengeResult; home: string; onRetry: () => void }) {
  const navigate = useNavigate()
  useBack(home)
  const canTeach = useSession((s) => s.canTeach)
  const win = !v.mine && r.pct > v.byPct
  const draw = !v.mine && r.pct === v.byPct
  const title = v.mine ? (r.pct >= v.byPct ? "Yangi rekord! 🏆" : `Rekordingiz — ${v.byPct}%`) : win ? "Siz yutdingiz! 🏆" : draw ? "Durang! 🤝" : "Bu safar u oldinda"
  const link = v.link ?? ""

  return (
    <div className="min-h-dvh bg-paper pb-32">
      <div className={RESULT_GRID}>
        <div className="space-y-5 lg:sticky lg:top-8">
        <section className="flex flex-col items-center text-center">
          <p className="text-[13px] font-semibold text-hint">Chaqiruv · {v.test.title}</p>
          <div className="mt-4">
            <ScoreRing value={r.pct} />
          </div>
          <h1 className="mt-4 text-[26px] font-bold leading-tight tracking-[-0.03em]">{title}</h1>
          <p className="tabular mt-1 text-[15px] text-hint">
            {r.correct} / {r.total} ball · {fmtClock(r.seconds)}
            {!v.mine && ` · ${v.byName.split(" ")[0]}: ${v.byPct}%`}
          </p>
        </section>

        <Board v={v} highlight={v.me?.studentId} />

        <div className="space-y-2">
          {link && (
            <Button
              size="lg"
              variant="secondary"
              onClick={() =>
                shareToChat(link, `Men «${v.test.title}»da ${r.pct}% oldim! Meni yenga olasanmi? ⚔️`)
              }
            >
              <Send size={18} /> Boshqa do'stni chaqirish
            </Button>
          )}
          {!canTeach && (
            <Button size="lg" variant="ghost" onClick={() => navigate("/invite")}>
              <Gift size={18} /> O'qituvchimga TestAI'ni tavsiya qilish
            </Button>
          )}
        </div>
        </div>

        <section className="min-w-0 space-y-3">
          <h2 className="px-1 text-[13px] font-semibold text-hint">Javoblar tahlili</h2>
          <div className="review-cols space-y-3">
            {r.bank.map((q, i) => (
              <ReviewCard key={q.id} q={q} index={i} answer={r.answers?.[q.id]} safe={toSafe(q)} />
            ))}
          </div>
        </section>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/90 backdrop-blur-xl">
        <div className="safe-bottom mx-auto flex max-w-[640px] gap-2 px-4 pt-3 md:max-w-[var(--page-w)] md:justify-end md:px-8 md:pb-3 md:[&>button]:min-w-[220px] md:[&>button]:w-auto md:[&>button]:flex-none">
          <Button size="lg" variant="quiet" className="flex-1" onClick={() => navigate(home)}>
            Bosh sahifa
          </Button>
          <Button size="lg" className="flex-1" onClick={onRetry}>
            <RotateCcw size={18} /> Qayta
          </Button>
        </div>
      </div>
    </div>
  )
}
