import { useEffect, useMemo, useRef, useState } from "react"
import { ChevronLeft, ChevronRight, Clock, Flag, Play, Volume2 } from "lucide-react"
import { Rich } from "@/components/Rich"
import { AnswerArea, EssayBox, QuestionPrompt } from "@/components/question/QuestionView"
import { Button } from "@/components/ui/button"
import { Sheet } from "@/components/ui/modal"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import type { ExamResponse } from "@/lib/api"
import { sectionRanges } from "@/lib/examFormats"
import { isAnswered } from "@/lib/questions"
import { haptic } from "@/lib/telegram"
import type { Answers, ExamSection, ExamSkill, SafeQuestion } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useTests } from "@/store/tests"
import { clock, isStub, useExamCore } from "./useExamCore"

/** O'qituvchi yozgan oddiy qator ko'chishlari ham saqlansin (markdown'da bitta \n birlashadi) */
const lines = (s: string) => s.replace(/([^\n])\n(?!\n)/g, "$1  \n")

const STAGES: ExamSkill[] = ["listening", "reading", "writing"]
const STAGE_NAME: Record<string, string> = { listening: "Listening", reading: "Reading", writing: "Writing", rw: "Reading and Writing", math: "Math" }

interface Stage {
  skill: ExamSkill
  /** SAT: 1 yoki 2 */
  module?: number
  parts: Part[]
  minutes: number
}

const stageName = (s: Stage) => (s.module ? `${STAGE_NAME[s.skill]} · Module ${s.module}` : STAGE_NAME[s.skill])

interface Part {
  sec: ExamSection
  from: number
  qs: SafeQuestion[]
}

/**
 * IELTS va CEFR Multilevel: kompyuterda topshiriladigan imtihon ko'rinishi.
 * Bo'limlar ketma-ket (Listening → Reading → Writing), har biriga o'z vaqti; o'tgan bo'limga qaytib bo'lmaydi.
 * Listening audiosi bir marta eshittiriladi. Reading — matn va savollar yonma-yon. Pastda — savollar navigatsiyasi.
 */
export function CdRunner({
  resp,
  submit,
}: {
  resp: ExamResponse
  submit: (answers: Answers, left: number, seconds: number) => Promise<void>
}) {
  const test = resp.test
  const meId = useTests((s) => s.meId)
  const sections = test.sections ?? []
  const bank: SafeQuestion[] = resp.safeBank ?? []
  const { answers, setAnswer, remaining, serverNow, finish, submitting } = useExamCore(resp, submit)
  const ielts = test.format === "ielts"
  const sat = test.format === "sat"

  const allStages = useMemo<Stage[]>(() => {
    const rs = sectionRanges(sections)
    if (sat) {
      // SAT: RW 1-modul -> RW 2-modul -> Math 1-modul -> Math 2-modul
      const out: Stage[] = []
      for (const sk of ["rw", "math"] as ExamSkill[]) {
        for (const mod of [1, 2]) {
          const parts: Part[] = sections
            .map((sec, i) => ({ sec, from: rs[i][0], qs: bank.slice(rs[i][0], rs[i][1]) }))
            .filter((p) => p.sec.skill === sk && (p.sec.module ?? 1) === mod && p.qs.length > 0)
          if (parts.length) out.push({ skill: sk, module: mod, parts, minutes: 0 })
        }
      }
      return out
    }
    return STAGES.map((sk) => {
      const parts: Part[] = sections
        .map((sec, i) => ({ sec, from: rs[i][0], qs: bank.slice(rs[i][0], rs[i][1]) }))
        .filter((p) => p.sec.skill === sk && p.qs.length > 0)
      return { skill: sk, parts, minutes: parts.reduce((s, p) => s + (p.sec.minutes || 0), 0) }
    }).filter((s) => s.parts.length > 0)
  }, [sections, bank, sat])

  // Bosqich holati qurilmada saqlanadi (qayta ochilsa davom etadi)
  const key = `exam-stage:${test.id}:${resp.session?.studentId || meId}`
  const [st, setSt] = useState<{ i: number; at: number; routes?: Record<string, string> }>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(key) || "")
      if (typeof v?.i === "number") return v
    } catch {
      /* yangi */
    }
    return { i: 0, at: serverNow }
  })
  useEffect(() => localStorage.setItem(key, JSON.stringify(st)), [key, st])

  // SAT 2-modul: faqat 1-modul natijasiga mos variant (easy/hard) ko'rsatiladi
  const stages = useMemo<Stage[]>(
    () =>
      allStages.map((s) => {
        const route = st.routes?.[s.skill] ?? ""
        let parts = s.module === 2 && route ? s.parts.filter((p) => !p.sec.route || p.sec.route === route) : s.parts
        if (sat) {
          // SAT: har modulda savollar 1 dan raqamlanadi (haqiqiy imtihondagidek)
          let n = 0
          parts = parts.map((p) => {
            const q = { ...p, from: n }
            n += p.qs.length
            return q
          })
        }
        return { ...s, parts, minutes: sat ? parts.reduce((n, p) => n + (p.sec.minutes || 0), 0) : s.minutes }
      }),
    [allStages, st.routes, sat],
  )
  const [routing, setRouting] = useState(false)

  const stage = stages[Math.min(st.i, stages.length - 1)]
  const last = st.i >= stages.length - 1
  const stageLeft = stage?.minutes ? Math.max(0, Math.ceil((st.at + stage.minutes * 60000 - serverNow) / 1000)) : remaining
  const shown = Math.min(stageLeft, remaining)
  const [part, setPart] = useState(0)
  const [flags, setFlags] = useState<Record<string, boolean>>({})
  const [confirm, setConfirm] = useState(false)
  const [pane, setPane] = useState<"passage" | "questions">("passage")
  const scroller = useRef<HTMLDivElement>(null)

  const advance = async (auto = false) => {
    setConfirm(false)
    if (last) {
      finish()
      return
    }
    if (routing) return
    let routes = st.routes
    const nextStage = stages[st.i + 1]
    // SAT: 1-modul tugadi — 2-modul variantini server aniqlaydi (to'g'ri javoblar brauzerda yo'q)
    if (sat && stage.module === 1 && nextStage?.module === 2 && nextStage.skill === stage.skill && nextStage.parts.some((p) => p.sec.route)) {
      setRouting(true)
      try {
        const r = await api.satRoute(test.id, stage.skill, answers)
        routes = { ...routes, [stage.skill]: r.route || "easy" }
      } catch (e: any) {
        toast.error("Keyingi modul yuklanmadi", e?.message || "Internetni tekshiring")
        setRouting(false)
        return
      }
      setRouting(false)
    }
    if (auto) toast.info(`${stageName(stage)} vaqti tugadi`, `${stageName(nextStage)} boshlanadi`)
    setSt({ i: st.i + 1, at: serverNow, routes })
    setPart(0)
    setPane("passage")
    scroller.current?.scrollTo(0, 0)
  }
  useEffect(() => {
    if (stage?.minutes && stageLeft === 0 && !last) void advance(true)
  }, [stageLeft]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!stage) return null
  const p = stage.parts[Math.min(part, stage.parts.length - 1)]
  const brand = ielts ? "IELTS" : sat ? "SAT" : "Multilevel"
  const minutesLeft = Math.ceil(shown / 60)
  const answeredIn = (pp: Part) => pp.qs.filter((q) => isAnswered(q, answers[q.id])).length
  const jump = (qid: string, pi: number) => {
    setPart(pi)
    setPane("questions")
    setTimeout(() => document.getElementById(`q-${qid}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 50)
  }

  return (
    <div className="flex h-dvh flex-col bg-white font-[Arial,Helvetica,sans-serif] text-[#1a1a1a] dark:bg-[#111] dark:text-[#eee]">
      {/* Sarlavha */}
      <header className="flex items-center gap-3 border-b border-[#d0d0d0] px-4 py-2 dark:border-white/15">
        <span className={cn("text-[20px] font-black tracking-tight", ielts ? "text-[#c8102e]" : sat ? "text-[#1d4ed8]" : "text-[#5b3cc4]")}>{brand}</span>
        <span className="min-w-0 truncate text-[13px] text-[#555] dark:text-[#aaa]">{test.title}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[15px] font-bold">
          <Clock size={16} />
          <span className={cn("tabular", shown < 300 && "text-[#c8102e]")}>
            {shown < 120 ? clock(shown) : `${minutesLeft} minutes left`}
          </span>
        </span>
        {stage.skill === "listening" && <Volume2 size={18} className="text-[#555]" />}
      </header>

      {/* Qism banneri */}
      <div className="border-b border-[#d0d0d0] bg-[#f1f2f4] px-4 py-2.5 dark:border-white/15 dark:bg-white/5">
        <div className="text-[15px] font-bold">{sat ? stageName(stage) : `${STAGE_NAME[stage.skill]} · ${p.sec.title}`}</div>
        <div className="text-[13px] text-[#444] dark:text-[#bbb]">
          {stage.skill === "writing"
            ? `You should spend about ${p.sec.minutes || 20} minutes on this task.`
            : `Questions ${p.from + 1}–${p.from + p.qs.length}`}
        </div>
      </div>

      {(stage.skill === "reading" || (sat && p.sec.passage)) && (
        <div className="flex border-b border-[#d0d0d0] md:hidden dark:border-white/15">
          {(["passage", "questions"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setPane(v)}
              className={cn("flex-1 py-2 text-[14px] font-bold capitalize", pane === v ? "border-b-2 border-[#1a1a1a] dark:border-white" : "text-[#777]")}
            >
              {v === "passage" ? "Passage" : "Questions"}
            </button>
          ))}
        </div>
      )}

      {/* Asosiy qism */}
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
        {stage.skill === "listening" && p.sec.audio && <OnceAudio key={p.sec.id} src={p.sec.audio} storeKey={`${key}:audio:${p.sec.id}`} />}
        {stage.skill === "reading" || (sat && p.sec.passage) ? (
          <div className="md:grid md:h-full md:grid-cols-2 md:divide-x md:divide-[#d0d0d0]">
            <div className={cn("p-4 md:block md:h-full md:overflow-y-auto", pane !== "passage" && "hidden")}>
              <Rich className="text-[16px] leading-[1.7]">{lines(p.sec.passage || "_Matn kitobchada._")}</Rich>
            </div>
            <div className={cn("md:block md:h-full md:overflow-y-auto", pane !== "questions" && "hidden")}>
              <Questions p={p} answers={answers} onAnswer={setAnswer} flags={flags} setFlags={setFlags} />
            </div>
          </div>
        ) : stage.skill === "writing" ? (
          <div className="space-y-4 p-4">
            {p.qs.map((q) => (
              <div key={q.id} id={`q-${q.id}`} className="space-y-3">
                <div className="whitespace-pre-line rounded border border-[#d0d0d0] bg-[#fafafa] p-3 text-[15px] leading-relaxed dark:border-white/15 dark:bg-white/5">
                  {q.text}
                  {q.words ? <div className="mt-2 font-bold">Write at least {q.words} words.</div> : null}
                </div>
                <EssayBox value={answers[q.id]?.t ?? ""} words={q.words} onChange={(t) => setAnswer(q.id, t ? { t } : undefined)} />
              </div>
            ))}
          </div>
        ) : (
          <Questions p={p} answers={answers} onAnswer={setAnswer} flags={flags} setFlags={setFlags} />
        )}
      </div>

      {/* Pastki navigatsiya */}
      <footer className="border-t border-[#bdbdbd] bg-[#f7f7f7] pb-[env(safe-area-inset-bottom)] dark:border-white/15 dark:bg-[#1a1a1a]">
        <div className="no-scrollbar flex items-stretch gap-1 overflow-x-auto px-2 pt-2">
          {stage.parts.map((pp, pi) => (
            <div key={pp.sec.id} className={cn("flex shrink-0 items-center gap-1 rounded border px-2 py-1", pi === part ? "border-[#1a1a1a] bg-white dark:border-white dark:bg-[#222]" : "border-transparent")}>
              <button onClick={() => setPart(pi)} className="whitespace-nowrap text-[13px] font-bold">
                {stage.parts.length > 1 ? `Part ${pi + 1}` : sat ? `Module ${stage.module}` : STAGE_NAME[stage.skill]}
                {pi !== part && <span className="ml-1 font-normal text-[#666] tabular">{answeredIn(pp)} of {pp.qs.length}</span>}
              </button>
              {pi === part &&
                pp.qs.map((q, k) => {
                  const done = isAnswered(q, answers[q.id])
                  return (
                    <button
                      key={q.id}
                      onClick={() => jump(q.id, pi)}
                      className={cn(
                        "relative h-7 min-w-7 rounded-sm border text-[12px] font-bold tabular",
                        done ? "border-[#1a1a1a] bg-[#1a1a1a] text-white dark:border-white dark:bg-white dark:text-black" : "border-[#999] bg-white dark:bg-transparent",
                        flags[q.id] && "ring-2 ring-[#f0a500]",
                      )}
                    >
                      {pp.from + k + 1}
                    </button>
                  )
                })}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2 px-3 py-2">
          <button
            className="grid h-10 w-10 place-items-center rounded bg-[#333] text-white disabled:opacity-30"
            disabled={part === 0}
            onClick={() => setPart(part - 1)}
            aria-label="Oldingi"
          >
            <ChevronLeft size={20} />
          </button>
          <button
            className="grid h-10 w-10 place-items-center rounded bg-[#333] text-white disabled:opacity-30"
            disabled={part >= stage.parts.length - 1}
            onClick={() => setPart(part + 1)}
            aria-label="Keyingi"
          >
            <ChevronRight size={20} />
          </button>
          <span className="flex-1 text-center text-[12px] text-[#666]">
            {st.i + 1}/{stages.length} · {stageName(stage)}
          </span>
          <Button onClick={() => setConfirm(true)} loading={submitting || routing} className="bg-[#1a1a1a] text-white dark:bg-white dark:text-black">
            {last ? "Submit test" : sat ? "Next module" : `Next: ${STAGE_NAME[stages[st.i + 1].skill]}`}
          </Button>
        </div>
      </footer>

      <Sheet
        open={confirm}
        onClose={() => setConfirm(false)}
        title={last ? "Imtihonni topshirasizmi?" : `${stageName(stage)} yakunlansinmi?`}
        description={
          last
            ? "Topshirgandan keyin javoblarni o'zgartirib bo'lmaydi."
            : `Keyingi bo'limga o'tgach ${stageName(stage)} javoblariga qaytib bo'lmaydi (haqiqiy imtihondagidek).${sat && stage.module === 1 ? " 2-modul shu modul natijasiga qarab tanlanadi." : ""}`
        }
        footer={
          <div className="grid grid-cols-2 gap-2">
            <Button variant="quiet" size="lg" onClick={() => setConfirm(false)}>
              Qaytish
            </Button>
            <Button size="lg" loading={submitting || routing} onClick={() => void advance()}>
              {last ? "Topshirish" : "Davom etish"}
            </Button>
          </div>
        }
      >
        <p className="pb-3 text-sm text-hint tabular">
          Javob berilgan: {stage.parts.reduce((s, pp) => s + answeredIn(pp), 0)} / {stage.parts.reduce((s, pp) => s + pp.qs.length, 0)}
        </p>
      </Sheet>
    </div>
  )
}

function Questions({
  p,
  answers,
  onAnswer,
  flags,
  setFlags,
}: {
  p: Part
  answers: Answers
  onAnswer: (id: string, a: any) => void
  flags: Record<string, boolean>
  setFlags: (f: Record<string, boolean>) => void
}) {
  return (
    <div className="space-y-1 p-4">
      {p.sec.intro && <Rich className="mb-3 text-[15px] leading-relaxed">{lines(p.sec.intro)}</Rich>}
      {p.qs.map((q, k) => {
        const n = p.from + k + 1
        const a = answers[q.id]
        const flag = (
          <button
            onClick={() => setFlags({ ...flags, [q.id]: !flags[q.id] })}
            className={cn("ml-auto shrink-0 p-1", flags[q.id] ? "text-[#f0a500]" : "text-[#bbb]")}
            aria-label="Review"
            title="Review"
          >
            <Flag size={15} fill={flags[q.id] ? "currentColor" : "none"} />
          </button>
        )
        if (!isStub(q.text))
          return (
            <div key={q.id} id={`q-${q.id}`} className="space-y-2 border-b border-[#eee] py-3 dark:border-white/10">
              <div className="flex items-start gap-2">
                <span className="mt-0.5 grid h-6 min-w-6 place-items-center rounded-sm border border-[#1a1a1a] px-1 text-[12px] font-bold dark:border-white">{n}</span>
                <QuestionPrompt q={q} className="text-[16px] font-normal" />
                {flag}
              </div>
              <AnswerArea q={q} value={a} onChange={(v) => onAnswer(q.id, v)} />
            </div>
          )
        if (q.type === "text")
          return (
            <div key={q.id} id={`q-${q.id}`} className="flex items-center gap-2 py-1.5">
              <input
                value={a?.t ?? ""}
                onChange={(e) => onAnswer(q.id, e.target.value ? { t: e.target.value } : undefined)}
                placeholder={String(n)}
                maxLength={300}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                className="h-9 w-full max-w-[260px] rounded-sm border border-[#888] bg-white px-2 text-center text-[15px] font-semibold outline-none placeholder:font-bold placeholder:text-[#1a1a1a] focus:border-[#1a5fb4] focus:ring-1 focus:ring-[#1a5fb4] dark:bg-transparent dark:placeholder:text-white"
              />
              {flag}
            </div>
          )
        return (
          <div key={q.id} id={`q-${q.id}`} className="flex items-center gap-2 py-1.5">
            <span className="grid h-6 min-w-6 place-items-center rounded-sm border border-[#1a1a1a] px-1 text-[12px] font-bold dark:border-white">{n}</span>
            <div className="flex flex-wrap gap-1.5">
              {(q.options ?? []).map((o, j) => {
                const on = a?.c === j
                return (
                  <button
                    key={j}
                    onClick={() => {
                      haptic.select()
                      onAnswer(q.id, on ? undefined : { c: j })
                    }}
                    className={cn(
                      "h-8 min-w-8 rounded-sm border px-2 text-[13px] font-bold",
                      on ? "border-[#1a5fb4] bg-[#1a5fb4] text-white" : "border-[#999] bg-white dark:bg-transparent",
                    )}
                  >
                    {o}
                  </button>
                )
              })}
            </div>
            {flag}
          </div>
        )
      })}
    </div>
  )
}

/** Audio bir marta: pauza va orqaga qaytarish yo'q; sahifa qayta ochilsa — to'xtagan joyidan davom etadi */
function OnceAudio({ src, storeKey }: { src: string; storeKey: string }) {
  const ref = useRef<HTMLAudioElement>(null)
  const [state, setState] = useState<"idle" | "playing" | "done">(() =>
    localStorage.getItem(storeKey + ":done") ? "done" : localStorage.getItem(storeKey) ? "idle" : "idle",
  )
  const [pos, setPos] = useState(0)
  const [dur, setDur] = useState(0)
  const resumeAt = Number(localStorage.getItem(storeKey) || 0)

  const start = async () => {
    const a = ref.current
    if (!a) return
    try {
      if (resumeAt) a.currentTime = resumeAt
      await a.play()
      setState("playing")
    } catch {
      toast.error("Audio ochilmadi", "Internetni tekshiring")
    }
  }

  return (
    <div className="border-b border-[#d0d0d0] bg-[#fafafa] px-4 py-3 dark:border-white/15 dark:bg-white/5">
      <audio
        ref={ref}
        src={src}
        preload="auto"
        onLoadedMetadata={(e) => setDur(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime
          setPos(t)
          if (Math.floor(t) % 3 === 0) localStorage.setItem(storeKey, String(t))
        }}
        onPause={(e) => {
          // Pauza qilib bo'lmaydi (tizim to'xtatsa — davom ettiramiz)
          if (state === "playing" && !e.currentTarget.ended) e.currentTarget.play().catch(() => {})
        }}
        onEnded={() => {
          setState("done")
          localStorage.setItem(storeKey + ":done", "1")
        }}
      />
      {state === "idle" ? (
        <button onClick={start} className="flex w-full items-center justify-center gap-2 rounded bg-[#1a1a1a] py-3 text-[15px] font-bold text-white">
          <Play size={18} fill="currentColor" /> {resumeAt ? "Continue the recording" : "Play — you will hear the recording ONCE only"}
        </button>
      ) : (
        <div className="flex items-center gap-3">
          <Volume2 size={18} className={state === "playing" ? "text-[#1a5fb4]" : "text-[#999]"} />
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#ddd]">
            <div className="h-full bg-[#1a5fb4]" style={{ width: `${state === "done" ? 100 : dur ? (pos / dur) * 100 : 0}%` }} />
          </div>
          <span className="text-[12px] text-[#666] tabular">{state === "done" ? "Finished" : clock(Math.floor(pos))}</span>
        </div>
      )}
    </div>
  )
}
