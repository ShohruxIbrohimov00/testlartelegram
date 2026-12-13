import { useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { AnimatePresence, m as motion } from "motion/react"
import { CheckCircle2, Clock, Lock, SearchX, Trophy, XCircle, Zap } from "lucide-react"
import { ChoiceList } from "@/components/question/ChoiceList"
import { QuestionPrompt } from "@/components/question/QuestionView"
import { AutoCountdown, LiveDistribution, LiveLobby, LiveOffline, LiveTimer, LiveTopList } from "@/components/live/LiveParts"
import { StateScreen } from "@/components/StateScreen"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { useTestExit } from "@/lib/nav"
import * as api from "@/lib/api"
import { useCountdown, useLive } from "@/lib/live"
import { haptic } from "@/lib/telegram"
import type { Answer, LiveMe, LiveState } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useTests } from "@/store/tests"

/** O'quvchi: jonli musobaqa. Savollar hammaga bir vaqtda, javob bir marta. */
export function LiveRoom() {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const { fromResults, exit } = useTestExit()
  const { state, me, offset, connected, error } = useLive(id)
  const meId = useTests((s) => s.meId)

  if (error)
    return error.status === 409 ? (
      <StateScreen
        tone="amber"
        icon={<Clock size={34} />}
        title="Musobaqa tugagan"
        text={`Natijangiz va o'rningiz "Natijalarim" bo'limida.`}
        action={
          <Button size="lg" onClick={() => (fromResults ? exit() : navigate("/student/results"))}>
            Natijalarim
          </Button>
        }
      />
    ) : (
      <StateScreen
        tone="red"
        icon={error.status === 403 ? <Lock size={34} /> : <SearchX size={34} />}
        title="Musobaqaga kirib bo'lmadi"
        text={error.message}
        action={
          <Button size="lg" variant="quiet" onClick={exit}>
            Testlarga qaytish
          </Button>
        }
      />
    )

  if (!state)
    return (
      <div className="grid min-h-dvh place-items-center bg-paper text-pen">
        <Spinner size={28} />
      </div>
    )

  return (
    <div className="min-h-dvh bg-paper pb-28">
      <header className="sticky top-0 z-30 bg-paper/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[640px] items-center gap-3 px-4 py-2.5 md:max-w-[1440px] 2xl:max-w-[1760px] md:px-8">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 truncate text-[15px] font-semibold leading-tight">
              <Zap size={15} className="shrink-0 text-warning" /> {state.title}
            </p>
            <p className="tabular text-[13px] text-hint">
              {state.phase === "lobby"
                ? "Kutish zali"
                : state.phase === "done"
                  ? "Musobaqa tugadi"
                  : `${state.index + 1}-savol, ${state.total} tadan`}
            </p>
          </div>
          {me?.joined && state.phase !== "lobby" && (
            <div className="tabular rounded-full bg-card px-3.5 py-2 text-[15px] font-bold shadow-card">
              {me.score} <span className="text-[12px] font-semibold text-hint">ball</span>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-[640px] space-y-4 px-4 pt-2 md:max-w-[1440px] 2xl:max-w-[1760px] md:px-8 lg:pt-6">
        {!connected && <LiveOffline />}
        {state.phase === "lobby" && (
          <>
            <LiveLobby players={state.players} names={state.joined ?? []} />
            <div className="flex items-center justify-center gap-2 text-sm text-hint">
              <Spinner size={16} />
              {state.startsAt ? (
                <AutoCountdown at={state.startsAt} offset={offset} label="Musobaqa boshlanishiga" />
              ) : (
                "O'qituvchi boshlashini kuting. Savollar hammaga birdan chiqadi."
              )}
            </div>
          </>
        )}
        {state.phase === "question" && <QuestionPhase key={state.index} id={id} state={state} me={me} offset={offset} />}
        {state.phase === "reveal" && <RevealPhase state={state} me={me} meId={meId} offset={offset} />}
        {state.phase === "done" && <DonePhase state={state} me={me} meId={meId} />}
      </main>

      {state.phase === "done" && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/90 backdrop-blur-xl">
          <div className="safe-bottom mx-auto flex max-w-[640px] gap-2 px-4 pt-3 md:max-w-[var(--page-w)] md:justify-end md:px-8 md:pb-3 md:[&>button]:min-w-[220px] md:[&>button]:w-auto md:[&>button]:flex-none">
            <Button size="lg" variant="quiet" className="flex-1" onClick={exit}>
              {fromResults ? "Natijalarim" : "Testlar"}
            </Button>
            <Button size="lg" className="flex-1" onClick={() => navigate("/student/rating")}>
              Reyting
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

function chosenOf(a?: Answer): number[] {
  if (!a) return []
  return a.c !== undefined ? [a.c] : (a.m ?? [])
}

function QuestionPhase({ id, state, me, offset }: { id: string; state: LiveState; me: LiveMe | null; offset: number }) {
  const left = useCountdown(state.deadline, offset)
  const q = state.question!
  const multi = q.type === "multi"
  // Server tasdiqlaguncha ham javob darhol ko'rinsin
  const [sent, setSent] = useState<Answer | null>(null)
  const [picked, setPicked] = useState<number[]>([])
  const [sending, setSending] = useState(false)
  const answer = me?.answer ?? sent ?? undefined
  const locked = !!answer || left <= 0

  const send = async (a: Answer) => {
    if (sending || answer) return
    setSending(true)
    setSent(a)
    haptic.tap()
    try {
      await api.liveAnswer(id, state.index, a)
    } catch (e: any) {
      setSent(null)
      toast.error("Javob qabul qilinmadi", e?.message)
    } finally {
      setSending(false)
    }
  }

  const toggle = (orig: number) => {
    if (locked) return
    if (!multi) return send({ c: orig })
    haptic.select()
    setPicked((p) => (p.includes(orig) ? p.filter((x) => x !== orig) : [...p, orig].sort((a, b) => a - b)))
  }

  return (
    <div className="space-y-4">
      <LiveTimer left={left} total={state.sec} />
      <div className="space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-8 lg:space-y-0 lg:py-4">
      <div className="px-1">
        <QuestionPrompt q={q} className="lg:text-[28px]" />
        {multi && <p className="mt-1 text-[13px] text-hint">Bir nechta to'g'ri javob bor — hammasini belgilang.</p>}
      </div>
      <div className={cn(locked && "pointer-events-none")}>
        <ChoiceList options={q.options ?? []} multi={multi} selected={answer ? chosenOf(answer) : picked} onToggle={toggle} />
      </div>
      </div>
      <AnimatePresence>
        {answer ? (
          <motion.p
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-center justify-center gap-2 rounded-2xl bg-pen-soft px-4 py-3 text-sm font-semibold text-pen"
          >
            {me?.correct === undefined || me?.correct === null ? (
              <><CheckCircle2 size={17} /> Javobingiz qabul qilindi. Natijani kuting…</>
            ) : me.correct ? (
              <span className="flex items-center gap-2 text-success"><CheckCircle2 size={17} /> To'g'ri! +{me.gain} ball</span>
            ) : (
              <span className="flex items-center gap-2 text-danger"><XCircle size={17} /> Noto'g'ri</span>
            )}
          </motion.p>
        ) : left <= 0 ? (
          <p className="text-center text-sm font-semibold text-hint">Vaqt tugadi</p>
        ) : multi ? (
          <Button size="lg" disabled={picked.length === 0} loading={sending} onClick={() => send({ m: picked })}>
            Javob berish
          </Button>
        ) : null}
      </AnimatePresence>
      <p className="tabular text-center text-[13px] text-hint">
        {state.answered} / {state.players} kishi javob berdi
      </p>
    </div>
  )
}

function RevealPhase({ state, me, meId, offset }: { state: LiveState; me: LiveMe | null; meId: string; offset: number }) {
  const q = state.question!
  const mine = chosenOf(me?.answer)
  const tone = !me?.answer ? "none" : me.correct ? "ok" : "bad"
  return (
    <div className="space-y-4">
      <motion.div
        initial={{ scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className={cn(
          "flex items-center gap-3 rounded-card px-4 py-3.5",
          tone === "ok" ? "bg-success/12 text-success" : tone === "bad" ? "bg-danger/10 text-danger" : "bg-raised text-hint",
        )}
      >
        {tone === "ok" ? <CheckCircle2 size={26} /> : <XCircle size={26} />}
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-bold">
            {tone === "ok" ? "To'g'ri!" : tone === "bad" ? "Noto'g'ri" : "Javob bermadingiz"}
          </p>
          {me?.joined && (
            <p className="tabular text-[13px] font-medium opacity-80">
              {me.rank}-o'rin · {me.score} ball
            </p>
          )}
        </div>
        {tone === "ok" && <span className="tabular text-[22px] font-bold">+{me!.gain}</span>}
      </motion.div>
      <div className="space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-8 lg:space-y-0">
      <div className="space-y-4">
      <div className="px-1">
        <QuestionPrompt q={q} className="lg:text-[24px]" />
      </div>
      {state.dist && <LiveDistribution options={q.options ?? []} dist={state.dist} correct={state.correct} mine={mine} />}
      </div>
      <LiveTopList top={state.top ?? []} meId={meId} />
      </div>
      <p className="text-center text-[13px] text-hint">
        {state.nextAt ? (
          <AutoCountdown
            at={state.nextAt}
            offset={offset}
            label={state.index + 1 >= state.total ? "Yakuniy natijagacha" : "Keyingi savolgacha"}
          />
        ) : (
          "Keyingi savolni o'qituvchi ochadi"
        )}
      </p>
    </div>
  )
}

function DonePhase({ state, me, meId }: { state: LiveState; me: LiveMe | null; meId: string }) {
  return (
    <div className="space-y-5 lg:mx-auto lg:max-w-[820px]">
      <section className="flex flex-col items-center pt-4 text-center">
        <span className="grid h-20 w-20 place-items-center rounded-full bg-warning/15 text-warning">
          <Trophy size={36} />
        </span>
        {me?.joined ? (
          <>
            <h1 className="mt-4 text-[30px] font-bold leading-tight tracking-[-0.03em]">{me.rank}-o'rin</h1>
            <p className="tabular mt-1 text-[15px] text-hint">
              {me.score} ball · {me.correctN} / {state.total} to'g'ri · {state.players} kishidan
            </p>
          </>
        ) : (
          <h1 className="mt-4 text-[24px] font-bold">Musobaqa tugadi</h1>
        )}
      </section>
      <LiveTopList top={state.top ?? []} meId={meId} title="G'oliblar" />
    </div>
  )
}
