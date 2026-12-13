import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { celebrate } from "@/components/game/celebrateStore"
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom"
import { AnimatePresence, m as motion, useReducedMotion } from "motion/react"
import {
  AlertTriangle, Check, CheckCircle2, ChevronLeft, ChevronRight, Clock, Flag, Hourglass,
  Lock, Maximize2, Minus, Plus, SearchX,
} from "lucide-react"
import { AnswerArea, QuestionPrompt, ReviewCard, TypeBadge } from "@/components/question/QuestionView"
import { PassageText } from "@/components/question/Passage"
import { Flashcards } from "@/components/question/Flashcards"
import { CourseGainCard } from "@/pages/student/Course"
import { answeredParts, gradeQuestion, isAnswered, toSafe } from "@/lib/questions"
import { isStub } from "@/components/exam/useExamCore"
import { ShareResult } from "@/components/growth/ShareResult"
import { toneFor } from "@/lib/shareCard"
import { FORMATS, fmtScore } from "@/lib/examFormats"
import { useSession } from "@/store/session"
import { Badge } from "@/components/ui/badge"
import { Bubble } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Sheet } from "@/components/ui/modal"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { ScoreRing } from "@/components/ScoreRing"
import { StateScreen } from "@/components/StateScreen"
import { RankMark } from "@/components/RatingList"
import { Screen, useBack } from "@/components/Screen"
import * as api from "@/lib/api"
import type { ExamResponse as ApiExamResponse } from "@/lib/api"
import { buildExam, fmtClock, fmtDeadline, hashStr, SHEET_LETTERS, type ExamItem } from "@/lib/exam"
import type { CourseGain, Answer, Answers, Question, ResultRow, SafeQuestion, SafeSheetInfo, SheetInfo, Test } from "@/lib/types"
import { useTestExit } from "@/lib/nav"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"
import { useTests } from "@/store/tests"
import { CdRunner } from "@/components/exam/CdRunner"
import { ExamScoreCard, SpeakingSubmit } from "@/components/exam/ExamResult"
import { EssayReviewCard } from "@/components/exam/EssayReview"
import { OmrRunner } from "@/components/exam/OmrRunner"

/* ======================= Kirish ======================= */
export function TestPage() {
  const { id = "" } = useParams()
  const [sp] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { fromResults, exit } = useTestExit()

  const [resp, setResp] = useState<ApiExamResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  const forced = sp.get("state")
  // Muddatli test: shaxsiy taymer "Boshlash" bosilgandagina ishga tushadi
  const [begun, setBegun] = useState(false)

  useEffect(() => {
    api
      .getExam(id, { state: forced ?? undefined, enforceMembership: true, start: begun })
      .then(setResp)
      .catch((e) => setError(e?.message || "Xatolik"))
  }, [id, forced, begun])

  const back = (
    <Button size="lg" variant="quiet" onClick={exit}>
      {fromResults ? "Natijalarimga qaytish" : "Testlarga qaytish"}
    </Button>
  )

  if (error) return <StateScreen tone="red" icon={<SearchX size={34} />} title="Testni ochib bo'lmadi" text={error} action={back} />

  if (!resp)
    return (
      <div className="grid min-h-dvh place-items-center bg-paper text-pen">
        <Spinner size={28} />
      </div>
    )

  const { state } = resp

  if (state === "notfound")
    return (
      <StateScreen
        icon={<SearchX size={34} />}
        title="Test topilmadi"
        text="Havola noto'g'ri yoki test o'chirilgan. Guruhdagi oxirgi xabarni tekshiring."
        action={back}
      />
    )
  if (state === "notmember")
    return (
      <StateScreen
        icon={<Lock size={34} />}
        title="Bu test boshqa guruh uchun"
        text="Test faqat tanlangan guruhlar a'zolariga ochiq. Siz ularning birortasida a'zo emassiz."
        action={back}
      />
    )
  if (state === "closed")
    return (
      <StateScreen
        tone="amber"
        icon={<Clock size={34} />}
        title="Test yopilgan"
        text="Bu testning vaqti tugagan, endi javob topshirib bo'lmaydi."
        action={back}
      />
    )
  // Guruh admini testni ishlamaydi — jonli kuzatuvga o'tadi
  if (state === "admin") return <Navigate to={resp.test.live ? `/teacher/live/${id}` : `/teacher/radar/${id}`} replace />
  // Jonli musobaqa — alohida sahifa
  if (state === "live") return <Navigate to={`/live/${id}`} state={location.state} replace />

  if (state === "notstarted")
    return (
      <StateScreen
        icon={<Hourglass size={34} />}
        title="Test hali boshlanmagan"
        text="O'qituvchi testni boshlaganda guruhga xabar keladi."
        action={back}
      />
    )

  if (state === "ready") return <ReadyScreen test={resp.test} onStart={() => setBegun(true)} onBack={exit} />

  if (state === "locked")
    return (
      <StateScreen
        tone="amber"
        icon={<Lock size={34} />}
        title="Bu bosqich hali yopiq"
        text={resp.why || "Kursdagi oldingi topshiriqni bajaring."}
        action={
          <Button size="lg" onClick={() => navigate(`/course/${resp.courseId}`)}>
            Kurs yo'liga o'tish
          </Button>
        }
      />
    )

  if (state === "cards") return <CardsDeck resp={resp} />

  return <Exam resp={resp} />
}

/* ======================= Muddatli test: boshlashdan oldin ======================= */

function ReadyScreen({ test, onStart, onBack }: { test: Test; onStart: () => void; onBack: () => void }) {
  const [starting, setStarting] = useState(false)
  return (
    <StateScreen
      icon={<Hourglass size={34} />}
      title={test.title}
      text={`${test.questions} ta savol. Boshlaganingizdan keyin ${test.durationMin} daqiqa vaqtingiz bo'ladi — to'xtatib bo'lmaydi. Test ${test.deadlineAt ? fmtDeadline(test.deadlineAt) : ""} gacha ochiq.`}
      action={
        <div className="flex w-full flex-col gap-2">
          <Button
            size="lg"
            loading={starting}
            onClick={() => {
              haptic.tap()
              setStarting(true)
              onStart()
            }}
          >
            Boshlash
          </Button>
          <Button size="lg" variant="quiet" onClick={onBack}>
            Keyinroq
          </Button>
        </div>
      }
    />
  )
}

/* ======================= Flesh-kartalar ======================= */
function CardsDeck({ resp }: { resp: ApiExamResponse }) {
  const cards = useMemo(
    () => (resp.bank ?? []).map((q) => ({ id: q.id, front: q.text, back: q.back ?? "" })),
    [resp.bank],
  )
  // O'qituvchi o'z to'plamini ko'rayotgan bo'lsa — o'z bo'limiga qaytadi
  const mine = useTests((s) => s.tests.some((t) => t.id === resp.test.id && t.mine))
  const [sp] = useSearchParams()
  const fromCourse = sp.get("course")
  const back = fromCourse ? `/course/${fromCourse}` : mine ? "/teacher/library" : "/student"
  const [gain, setGain] = useState<CourseGain | null>(null)
  return (
    <Screen back={back} title={resp.test.title} subtitle={`${resp.test.subject} · ${cards.length} ta flesh-karta`}>
      {gain && <CourseGainCard gain={gain} />}
      <Flashcards
        cards={cards}
        storageKey={`cards:${resp.test.id}`}
        onProgress={(p) =>
          void api
            .sendCardsProgress(resp.test.id, p)
            .then((r) => {
              celebrate(r?.game)
              if (r?.course) {
                celebrate(r.course.game)
                // Faqat yangi o'tilgan bosqichda karta ko'rsatamiz (har varaqlashda emas)
                if (r.course.justDone?.length || r.course.finished) setGain(r.course)
              }
            })
            .catch(() => {})
        }
      />
    </Screen>
  )
}

/* ======================= Imtihon ======================= */
function Exam({ resp }: { resp: ApiExamResponse }) {
  const test = resp.test
  const navigate = useNavigate()
  const { fromResults, exit } = useTestExit()
  const [submitted, setSubmitted] = useState<{ result: api.SubmitResponse; answers: Answers } | null>(null)

  if (submitted) return <ResultView test={test} result={submitted.result} answers={submitted.answers} resp={resp} />

  const sess = resp.session
  if (sess?.finished) {
    // Test yopilgan bo'lsa — server javoblarni bergan, tahlilni ko'rsatamiz
    if (resp.bank || resp.sheet) {
      const result: api.SubmitResponse = {
        correct: sess.correct, total: sess.total, pct: sess.pct,
        seconds: sess.seconds, left: sess.left, rank: 0, of: 0, top3: [], exam: resp.exam,
      }
      return <ResultView test={test} result={result} answers={sess.answers ?? {}} resp={resp} />
    }
    return (
      <StateScreen
        tone="green"
        icon={<CheckCircle2 size={34} />}
        title="Siz allaqachon topshirgansiz"
        text="Bu testni bir marta ishlash mumkin. Xatolar tahlili test yopilgandan keyin ochiladi."
        action={
          <Button size="lg" onClick={() => (fromResults ? exit() : navigate("/student/results"))}>
            Natijalarim
          </Button>
        }
      />
    )
  }

  if (test.format && test.mode === "questions") {
    const sub = async (answers: Answers, left: number) => {
      const result = await api.submitExam(test.id, { answers, left })
      setSubmitted({ result, answers })
      celebrate(result.game)
    }
    return test.format === "ielts" || test.format === "cefr" || test.format === "sat" ? <CdRunner resp={resp} submit={sub} /> : <OmrRunner resp={resp} submit={sub} />
  }

  return (
    <Runner
      resp={resp}
      submit={async (answers, left) => {
        // Vaqtni server o'zi hisoblaydi — faqat javoblarni yuboramiz
        const result = await api.submitExam(test.id, { answers, left })
        setSubmitted({ result, answers })
        celebrate(result.game)
      }}
    />
  )
}

/* ======================= Ishlash ======================= */
/**
 * Savollarni ishlash ekrani. Rasmiy test: umumiy taymer, oraliq saqlash, chiqishlarni sanash.
 * Mashq (practice): vaqt cheklanmaydi, faqat o'tgan vaqt ko'rsatiladi, hech narsa oraliq saqlanmaydi.
 */
export function Runner({
  resp,
  submit,
  practice = false,
}: {
  resp: Pick<ApiExamResponse, "test" | "safeBank" | "safeSheet" | "session" | "serverNow" | "endsAt">
  /** Javoblarni yuborish; seconds — mashqda o'tgan vaqt */
  submit: (answers: Answers, left: number, seconds: number) => Promise<void>
  practice?: boolean
}) {
  const test = resp.test
  const reduce = useReducedMotion()

  const safeBank: SafeQuestion[] = useMemo(() => resp.safeBank ?? [], [resp.safeBank])
  const sheetInfo: SafeSheetInfo | null = resp.safeSheet ?? null
  const sheetImageUrl = resp.safeSheet?.imageUrl ?? ""

  // Aralashtirish har o'quvchiga o'ziniki (yonidagidan ko'chirib bo'lmasin), lekin qayta ochganda o'zgarmaydi
  const meId = useTests((s) => s.meId)
  const seedOwner = resp.session?.studentId || meId
  const items = useMemo<ExamItem[]>(
    () => (test.mode === "questions" ? buildExam(safeBank, hashStr(seedOwner + ":" + test.id), test.antiCheat) : []),
    [safeBank, seedOwner, test.id, test.antiCheat, test.mode],
  )

  const total = test.mode === "questions" ? items.length : (sheetInfo?.count ?? test.questions)

  // Mavjud session bo'lsa, shundan davom etamiz
  const session = resp.session
  const [answers, setAnswers] = useState<Answers>(session?.answers ?? {})
  const [left, setLeft] = useState(session?.left ?? 0)
  // Server soati bilan farq: telefon soati noto'g'ri bo'lsa ham taymer to'g'ri ishlaydi
  const [clockOffset] = useState(() => (resp.serverNow ? resp.serverNow - Date.now() : 0))

  const answersRef = useRef(answers)
  answersRef.current = answers
  const leftRef = useRef(left)
  leftRef.current = left
  const doneRef = useRef(false)

  const [cur, setCur] = useState(0)
  const [dir, setDir] = useState(1)
  const [confirm, setConfirm] = useState(false)
  const [zoom, setZoom] = useState(false)
  const [zoomLevel, setZoomLevel] = useState(1)
  const [now, setNow] = useState(Date.now())
  const [openedAt] = useState(() => Date.now())
  const [submitting, setSubmitting] = useState(false)

  // Test hamma uchun bir vaqtda yopiladi (server belgilaydi). Mashqda vaqt cheklanmaydi.
  const deadline = resp.endsAt || (test.startedAt ?? now) + test.durationMin * 60000
  const remaining = practice ? Infinity : Math.max(0, Math.ceil((deadline - (now + clockOffset)) / 1000))
  const elapsed = Math.max(0, Math.floor((now - openedAt) / 1000))

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [])

  // Progress ni saqlash (debounce)
  const progressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveProgress = useCallback(() => {
    if (doneRef.current || practice) return
    if (progressTimer.current) clearTimeout(progressTimer.current)
    progressTimer.current = setTimeout(() => {
      api.saveProgress(test.id, answersRef.current, leftRef.current).catch(() => {})
    }, 600)
  }, [test.id, practice])

  // Telegramdan chiqishni sanash
  useEffect(() => {
    const h = () => {
      if (document.hidden && !doneRef.current && !practice) setLeft((l: number) => l + 1)
    }
    document.addEventListener("visibilitychange", h)
    return () => document.removeEventListener("visibilitychange", h)
  }, [practice])

  // Left o'zgarsa, progress saqlash
  useEffect(() => {
    saveProgress()
  }, [left, saveProgress])

  const finish = useCallback(async () => {
    if (doneRef.current) return
    doneRef.current = true
    setSubmitting(true)
    try {
      await submit(answersRef.current, leftRef.current, Math.floor((Date.now() - openedAt) / 1000))
      haptic.success()
    } catch (e: any) {
      if (e instanceof api.ApiError && e.status === 409) {
        // Allaqachon topshirilgan yoki test yopilgan — holatni serverdan qayta olamiz
        toast.warning(e.message)
        setTimeout(() => window.location.reload(), 1200)
        return
      }
      doneRef.current = false
      setSubmitting(false)
      toast.error("Javoblar yuborilmadi", e?.message || "Internetni tekshirib, qayta urinib ko'ring")
    }
  }, [submit, openedAt])

  useEffect(() => {
    if (remaining === 0 && !doneRef.current) finish()
  }, [remaining, finish])

  const setAnswer = useCallback(
    (key: string, a: Answer | undefined) => {
      setAnswers((prev) => {
        const next = { ...prev }
        if (a === undefined) delete next[key]
        else next[key] = a
        return next
      })
      saveProgress()
    },
    [saveProgress],
  )

  // Varaq rejimi va klaviatura: bitta variantni tanlash / bekor qilish
  const choose = useCallback(
    (key: string, idx: number) => {
      haptic.select()
      setAnswer(key, answersRef.current[key]?.c === idx ? undefined : { c: idx })
    },
    [setAnswer],
  )

  const go = useCallback(
    (i: number) => {
      const next = Math.max(0, Math.min(items.length - 1, i))
      if (next === cur) return
      setDir(next > cur ? 1 : -1)
      setCur(next)
      // uzun savoldan (matn) keyin yangi savol tepadan boshlansin
      window.scrollTo({ top: 0 })
    },
    [cur, items.length],
  )

  // Bitta javobli savolga birinchi marta javob berilsa — qisqa pauzadan keyin keyingi savolga.
  // Javobni o'zgartirish yoki bekor qilishda o'tilmaydi; o'quvchi bu orada boshqa savolga o'tsa — bekor.
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current)
  }, [])
  useEffect(() => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current)
  }, [cur])
  const answerAndAdvance = useCallback(
    (key: string, a: Answer | undefined) => {
      const first = answersRef.current[key] === undefined
      setAnswer(key, a)
      if (advanceTimer.current) clearTimeout(advanceTimer.current)
      if (first && a !== undefined && cur < items.length - 1) {
        advanceTimer.current = setTimeout(() => go(cur + 1), 420)
      }
    },
    [setAnswer, go, cur, items.length],
  )

  // Joriy savol raqami har doim ko'rinib tursin
  const mapRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = mapRef.current?.querySelector<HTMLElement>(`[data-i="${cur}"]`)
    el?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", inline: "center", block: "nearest" })
  }, [cur, reduce])

  // Klaviatura
  useEffect(() => {
    if (test.mode !== "questions") return
    const h = (e: KeyboardEvent) => {
      if (confirm) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === "INPUT" || tag === "TEXTAREA") return
      if (e.key === "ArrowRight") go(cur + 1)
      else if (e.key === "ArrowLeft") go(cur - 1)
      else {
        const k = e.key.toLowerCase()
        const pos = "abcdefgh".indexOf(k) >= 0 ? "abcdefgh".indexOf(k) : "12345678".indexOf(k)
        const it = items[cur]
        if (pos < 0 || !it || pos >= it.order.length) return
        const orig = it.order[pos]
        if (it.q.type === "single") {
          haptic.select()
          answerAndAdvance(it.q.id, answersRef.current[it.q.id]?.c === orig ? undefined : { c: orig })
        }
        else if (it.q.type === "multi") {
          haptic.select()
          const m = answersRef.current[it.q.id]?.m ?? []
          const next = m.includes(orig) ? m.filter((x) => x !== orig) : [...m, orig].sort((a, b) => a - b)
          setAnswer(it.q.id, next.length ? { m: next } : undefined)
        }
      }
    }
    window.addEventListener("keydown", h)
    return () => window.removeEventListener("keydown", h)
  }, [test.mode, items, cur, confirm, answerAndAdvance, setAnswer, go])

  const answered =
    test.mode === "questions" ? items.filter((it) => isAnswered(it.q, answers[it.q.id])).length : Object.keys(answers).length
  const unanswered = Math.max(0, total - answered)
  const low = remaining < 60
  const warnTime = remaining < 300

  const allDone = total > 0 && answered >= total
  const header = (
    <header className={cn("sticky top-0 z-30 bg-paper/85 backdrop-blur-xl", test.mode === "questions" && "lg:hidden")}>
      <div className="mx-auto flex max-w-[640px] items-center gap-2 px-4 pb-2 pt-2.5 md:max-w-[var(--page-w-wide)] md:px-8">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold leading-tight">{test.title}</p>
          <p className="tabular text-[13px] text-hint">
            {answered} / {total} javob berildi
          </p>
        </div>
        {test.mode === "questions" && (
          <button
            type="button"
            onClick={() => {
              haptic.tap()
              setConfirm(true)
            }}
            className={cn(
              "flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition-colors active:scale-95",
              allDone ? "bg-pen text-primary-fg shadow-float" : "text-hint hover:bg-card",
            )}
          >
            <Flag size={14} strokeWidth={2.5} /> Yakunlash
          </button>
        )}
        {practice ? (
          <div
            role="timer"
            aria-label={`O'tgan vaqt ${fmtClock(elapsed)}`}
            className="tabular flex items-center gap-1.5 rounded-full bg-card px-3.5 py-2 text-[17px] font-bold text-hint shadow-card"
          >
            <Clock size={16} strokeWidth={2.5} />
            {fmtClock(elapsed)}
          </div>
        ) : (
          <div
            role="timer"
            aria-label={`Qolgan vaqt ${fmtClock(remaining)}`}
            className={cn(
              "tabular flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[17px] font-bold transition-colors",
              low ? "animate-pulse bg-danger text-white" : warnTime ? "bg-warning/15 text-warning" : "bg-card text-ink shadow-card",
            )}
          >
            <Clock size={16} strokeWidth={2.5} />
            {fmtClock(remaining)}
          </div>
        )}
      </div>
      <div className="mx-auto max-w-[640px] px-4 pb-2 md:max-w-[var(--page-w-wide)] md:px-8">
        <div className="h-1.5 overflow-hidden rounded-full bg-line">
          <motion.div
            className="h-full rounded-full bg-pen"
          initial={false}
            animate={{ width: `${total ? (answered / total) * 100 : 0}%` }}
            transition={{ type: "spring", stiffness: 140, damping: 24 }}
          />
        </div>
      </div>
    </header>
  )

  const warn = !practice && test.antiCheat && left > 0 && (
    <div className="flex items-center gap-2.5 rounded-2xl bg-warning/12 px-4 py-2.5 text-[13px] font-medium leading-snug text-warning">
      <AlertTriangle size={17} className="shrink-0" />
      Testdan {left} marta chiqdingiz. O'qituvchi buni ko'radi.
    </div>
  )

  const confirmSheet = (
    <Sheet
      open={confirm}
      onClose={() => !submitting && setConfirm(false)}
      title={practice ? "Mashqni tekshiramizmi?" : "Testni topshirasizmi?"}
      description={
        practice
          ? unanswered > 0
            ? `${unanswered} ta savolga javob belgilanmagan. To'g'ri javoblar darhol ko'rsatiladi.`
            : "To'g'ri javoblar darhol ko'rsatiladi. Mashq reytingga ta'sir qilmaydi."
          : unanswered > 0
            ? `${unanswered} ta savolga javob belgilanmagan. Topshirgandan keyin javoblarni o'zgartirib bo'lmaydi.`
            : "Hamma savolga javob berdingiz. Topshirgandan keyin javoblarni o'zgartirib bo'lmaydi."
      }
      footer={
        <>
          <Button size="lg" loading={submitting} onClick={finish}>
            {practice ? "Tekshirish" : "Topshirish"}
          </Button>
          <Button size="lg" variant="quiet" disabled={submitting} onClick={() => setConfirm(false)}>
            Testga qaytish
          </Button>
        </>
      }
    >
      {unanswered > 0 && test.mode === "questions" && (
        <div className="flex flex-wrap gap-1.5 pb-2">
          {items.map((it, i) =>
            !isAnswered(it.q, answers[it.q.id]) ? (
              <button
                key={it.q.id}
                type="button"
                onClick={() => {
                  setConfirm(false)
                  go(i)
                }}
                className="tabular h-9 min-w-9 rounded-full border-2 border-dashed border-hint/40 px-2 text-sm font-semibold text-hint"
              >
                {i + 1}
              </button>
            ) : null,
          )}
        </div>
      )}
    </Sheet>
  )

  /* ---------- Varaq rejimi ---------- */
  if (test.mode === "sheet") {
    return (
      <div className="min-h-dvh bg-paper pb-28">
        {header}
        <div className="mx-auto max-w-[640px] space-y-3 px-4 pt-3 md:max-w-[var(--page-w-wide)] md:px-8 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_600px] lg:items-start lg:gap-6 lg:space-y-0">
          {warn && <div className="lg:col-span-2">{warn}</div>}
          <div className="overflow-hidden rounded-card bg-card p-2 shadow-card lg:sticky lg:top-24">
            {sheetImageUrl ? (
              <button type="button" className="relative block w-full" onClick={() => setZoom(true)} aria-label="Varaqni kattalashtirish">
                <img src={sheetImageUrl} alt="Test varag'i" className="max-h-[42dvh] w-full lg:max-h-[calc(100dvh-220px)] rounded-2xl object-contain" />
                <span className="absolute bottom-2 right-2 flex items-center gap-1.5 rounded-full bg-ink/75 px-3 py-1.5 text-xs font-semibold text-paper backdrop-blur">
                  <Maximize2 size={13} /> Kattalashtirish
                </span>
              </button>
            ) : (
              <div className="grid h-48 place-items-center text-sm text-hint">Test varag'i yuklanmagan</div>
            )}
          </div>

          {/* Javoblar varag'i */}
          <div className="overflow-hidden rounded-card bg-card shadow-card xl:columns-2 xl:gap-0">
            {Array.from({ length: total }, (_, i) => {
              const key = String(i)
              const val = answers[key]?.c
              return (
                <div
                  key={key}
                  className={cn(
                    "flex break-inside-avoid items-center justify-between gap-3 border-b border-line px-4 py-2 last:border-0",
                    i % 5 === 4 && "border-b-2 border-hint/15",
                  )}
                >
                  <span className={cn("tabular w-8 text-[17px] font-bold", val === undefined && "text-hint/60")}>{i + 1}</span>
                  <div className="flex gap-2.5">
                    {SHEET_LETTERS.map((L, idx) => (
                      <button
                        key={L}
                        type="button"
                        aria-label={`${i + 1}-savol: ${L}`}
                        aria-pressed={val === idx}
                        onClick={() => choose(key, idx)}
                        className="rounded-full transition-transform active:scale-90"
                      >
                        <Bubble letter={L} state={val === idx ? "filled" : "idle"} size={42} />
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/90 backdrop-blur-xl">
          <div className="safe-bottom mx-auto flex max-w-[640px] flex-col px-4 pt-3 md:max-w-[var(--page-w-wide)] md:items-end md:px-8 md:pb-3 md:[&>button]:w-auto md:[&>button]:min-w-[280px]">
            <Button size="lg" onClick={() => setConfirm(true)}>
              Yakunlash va topshirish
            </Button>
          </div>
        </div>

        <Sheet open={zoom} onClose={() => setZoom(false)} wide title="Test varag'i">
          <div className="mb-3 flex items-center justify-center gap-2">
            <Button size="icon" variant="quiet" aria-label="Kichraytirish" onClick={() => setZoomLevel((z) => Math.max(1, z - 0.5))}>
              <Minus size={18} />
            </Button>
            <span className="tabular w-14 text-center font-semibold">{Math.round(zoomLevel * 100)}%</span>
            <Button size="icon" variant="quiet" aria-label="Kattalashtirish" onClick={() => setZoomLevel((z) => Math.min(4, z + 0.5))}>
              <Plus size={18} />
            </Button>
          </div>
          <div className="mb-4 max-h-[66dvh] overflow-auto rounded-2xl border border-line">
            <img src={sheetImageUrl} alt="" style={{ width: `${zoomLevel * 100}%`, maxWidth: "none" }} />
          </div>
        </Sheet>
        {confirmSheet}
      </div>
    )
  }

  /* ---------- Savollar rejimi ---------- */
  const item = items[cur]
  const isLast = cur === items.length - 1
  const wide = item?.q.type === "passage"
  const navigator = items.map((it, i) => {
      const [got, all] = answeredParts(it.q, answers[it.q.id])
      const done = got > 0 && got >= all
      const part = got > 0 && got < all
      return (
        <button
          key={it.q.id}
          type="button"
          aria-label={`${i + 1}-savol${done ? ", javob berilgan" : part ? `, ${got}/${all} qismi` : ""}`}
          aria-current={i === cur}
          data-i={i}
          onClick={() => {
            haptic.select()
            go(i)
          }}
          className={cn(
            "tabular relative grid h-9 min-w-9 shrink-0 snap-center place-items-center rounded-full px-1 text-sm font-semibold transition-all duration-200 active:scale-90 lg:h-11 lg:min-w-0",
            i === cur
              ? "scale-105 bg-ink text-paper shadow-float"
              : done
                ? "bg-pen text-primary-fg"
                : part
                  ? "bg-card text-pen shadow-card ring-2 ring-inset ring-pen/35"
                  : "bg-card text-hint shadow-card lg:bg-raised lg:shadow-none lg:hover:text-ink",
          )}
        >
          {i + 1}
        </button>
      )
  })
  const typing = item?.q.type === "single" || item?.q.type === "multi"
  const buttons = (
    <>
      <Button size="lg" variant="quiet" className="w-[52px] min-w-0 shrink-0 px-0 lg:w-auto lg:bg-card lg:px-6" aria-label="Oldingi savol" disabled={cur === 0} onClick={() => go(cur - 1)}>
        <ChevronLeft size={22} /> <span className="hidden lg:inline">Oldingi</span>
      </Button>
      {isLast ? (
        <Button size="lg" className="flex-1 lg:w-auto lg:min-w-[220px] lg:flex-none" onClick={() => setConfirm(true)}>
          <Check size={20} /> {practice ? "Tekshirish" : "Topshirish"}
        </Button>
      ) : (
        <Button size="lg" className="flex-1 lg:w-auto lg:min-w-[220px] lg:flex-none" onClick={() => go(cur + 1)}>
          {item && isAnswered(item.q, answers[item.q.id]) ? "Keyingi" : "O'tkazib yuborish"} <ChevronRight size={20} />
        </Button>
      )}
    </>
  )

  return (
    <div className="min-h-dvh bg-paper pb-32 lg:pb-0">
      {header}
      <div className="mx-auto max-w-[640px] px-4 pt-3 md:max-w-[var(--page-w-wide)] md:px-8 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-8 lg:pt-8 2xl:grid-cols-[minmax(0,1fr)_380px] 2xl:gap-10 2xl:px-10">
        <div className="min-w-0 space-y-4 lg:space-y-6 lg:pb-10">
          {warn}

          {/* Savollar xaritasi — varaqdagi raqamlar (kompyuterda o'ng ustunda) */}
          <div ref={mapRef} className="no-scrollbar -mx-4 flex snap-x gap-1.5 overflow-x-auto scroll-smooth px-4 py-1 lg:hidden">
            {navigator}
          </div>

          <AnimatePresence mode="wait" initial={false} custom={dir}>
            {item && (
              <motion.section
                key={item.q.id}
                custom={dir}
                initial={reduce ? { opacity: 0 } : { opacity: 0, x: dir * 28 }}
                animate={{ opacity: 1, x: 0 }}
                // chiqib ketayotgan savolga tasodifan bosilmasin
                exit={reduce ? { opacity: 0, pointerEvents: "none" } : { opacity: 0, x: dir * -28, pointerEvents: "none" }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                className={cn("space-y-4", item.q.type !== "cloze" && "xl:grid xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] xl:items-start xl:gap-6 xl:space-y-0")}
              >
                <div className="space-y-4">
                  <div className="space-y-3 rounded-[26px] bg-card p-5 shadow-card xl:p-7">
                    <p className="tabular flex flex-wrap items-center gap-2 text-[13px] font-semibold text-hint">
                      <span className="grid h-7 min-w-7 place-items-center rounded-full bg-pen-soft px-2 text-[13px] font-bold text-pen">
                        {cur + 1}
                      </span>
                      <span>{items.length} tadan</span>
                      <TypeBadge type={item.q.type} />
                      {item.q.points > 1 && <span className="font-medium">· {item.q.points} ball</span>}
                    </p>
                    {item.q.type === "cloze" ? (
                      <p className="text-[15px] font-medium text-hint">Bo'sh joylarni to'ldiring</p>
                    ) : (
                      <QuestionPrompt q={item.q} className={wide ? "text-[18px]" : "xl:text-[24px]"} />
                    )}
                  </div>
                  {wide && <PassageText text={item.q.passage ?? ""} wide />}
                </div>
                <AnswerArea
                  q={item.q}
                  order={item.order}
                  value={answers[item.q.id]}
                  onChange={(a) => (item.q.type === "single" ? answerAndAdvance(item.q.id, a) : setAnswer(item.q.id, a))}
                />
              </motion.section>
            )}
          </AnimatePresence>

          <div className="hidden justify-between gap-3 lg:flex">{buttons}</div>
        </div>

        <aside className="sticky top-8 hidden max-h-[calc(100dvh-64px)] flex-col gap-5 self-start rounded-card bg-card p-5 shadow-card lg:flex">
          <div>
            <p className="text-[17px] font-semibold leading-snug">{test.title}</p>
            <p
              role="timer"
              aria-label={practice ? `O'tgan vaqt ${fmtClock(elapsed)}` : `Qolgan vaqt ${fmtClock(remaining)}`}
              className={cn(
                "tabular mt-3 text-[44px] font-bold leading-none tracking-[-0.03em]",
                practice ? "text-hint" : low ? "animate-pulse text-danger" : warnTime ? "text-warning" : "text-ink",
              )}
            >
              {fmtClock(practice ? elapsed : remaining)}
            </p>
            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-line">
              <div className="h-full rounded-full bg-pen transition-[width] duration-300" style={{ width: `${total ? (answered / total) * 100 : 0}%` }} />
            </div>
            <p className="tabular mt-2 text-[14px] text-hint">
              {answered} / {total} javob berildi
            </p>
          </div>
          <div className="-m-1.5 grid min-h-0 grid-cols-5 gap-2 overflow-y-auto p-1.5 2xl:grid-cols-6">{navigator}</div>
          <Button size="lg" className="w-full shrink-0" variant={allDone ? "primary" : "secondary"} onClick={() => setConfirm(true)}>
            <Flag size={18} /> {practice ? "Mashqni yakunlash" : "Testni yakunlash"}
          </Button>
          {typing && (
            <p className="text-[13px] leading-snug text-hint">
              Klaviaturada: ← va → savollar orasida, A–{"ABCDEFGH"[Math.max(0, (item.q.options?.length ?? 4) - 1)]} javob tanlaydi.
            </p>
          )}
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/90 backdrop-blur-xl lg:hidden">
        <div className="safe-bottom mx-auto flex max-w-[640px] gap-2 px-4 pt-3 md:max-w-[var(--page-w-wide)] md:px-8">{buttons}</div>
      </div>

      {confirmSheet}
    </div>
  )
}

/* ======================= Natija ======================= */
/** Kompyuterda: chapda ball, o'ngda javoblar tahlili */
export const RESULT_GRID =
  "mx-auto max-w-[640px] space-y-5 px-4 pt-6 md:max-w-[var(--page-w-wide)] md:px-8 lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start lg:gap-8 lg:space-y-0 lg:pt-8 2xl:grid-cols-[440px_minmax(0,1fr)] 2xl:px-10"

function ResultView({
  test,
  result,
  answers,
  resp,
}: {
  test: Test
  result: api.SubmitResponse
  answers: Answers
  resp: ApiExamResponse
}) {
  const navigate = useNavigate()
  const studentName = useSession((s) => s.studentName)
  const botUsername = useTests((s) => s.botUsername)
  const { fromResults, home, exit } = useTestExit()
  const back = useBack(home)
  // To'g'ri javoblar faqat test yopilganda serverdan keladi
  const bank: Question[] | undefined = resp.bank
  const sheet: SheetInfo | undefined = resp.sheet
  const closed = !!(bank || sheet)

  const pct = result.total ? Math.round((result.correct / result.total) * 100) : 0
  const verdict =
    pct >= 90 ? "A'lo natija" : pct >= 75 ? "Yaxshi natija" : pct >= 50 ? "Yomon emas" : "Mashq qilish kerak"

  return (
    <div className="min-h-dvh bg-paper pb-32">
      {!back.native && (
        <div className="mx-auto max-w-[640px] px-4 pt-3 md:max-w-[var(--page-w-wide)] md:px-8 2xl:px-10">
          <button
            type="button"
            onClick={back.go}
            className="-ml-2 flex h-9 items-center gap-0.5 rounded-full pl-1 pr-3 text-[15px] font-medium text-pen transition hover:bg-pen-soft"
          >
            <ChevronLeft size={22} /> Orqaga
          </button>
        </div>
      )}
      <div className={RESULT_GRID}>
        <div className="space-y-5 lg:sticky lg:top-8">
        {(result.exam ?? resp.exam) && (
          <>
            <p className="text-center text-[13px] font-semibold text-hint">{test.title}</p>
            <ExamScoreCard es={(result.exam ?? resp.exam)!} />
            {resp.essayAi && <EssayReviewCard review={resp.essayAi} />}
            {(test.sections ?? []).some((x) => x.skill === "speaking") && (
              <SpeakingSubmit testId={test.id} bot={botUsername} done={(result.exam ?? resp.exam)?.manual?.speaking != null} />
            )}
          </>
        )}
        <section className={cn("flex flex-col items-center text-center", (result.exam ?? resp.exam) && "hidden")}>
          <p className="text-[13px] font-semibold text-hint">{test.title}</p>
          <div className="mt-4">
            <ScoreRing value={pct} />
          </div>
          <h1 className="mt-4 text-[26px] font-bold leading-tight tracking-[-0.03em]">{verdict}</h1>
          <p className="tabular mt-1 text-[15px] text-hint">
            {result.correct} / {result.total} ball · {fmtClock(result.seconds)}
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
            {result.of > 0 && (
              <Badge tone="solid">
                {result.rank}-o'rin, {result.of} kishidan
              </Badge>
            )}
            {result.left > 0 && <Badge tone="warning">Testdan {result.left} marta chiqdingiz</Badge>}
          </div>
        </section>

        <ShareResult {...shareData(test, result, resp, pct, verdict, studentName)} />

        {result.top3.length > 0 && (
          <section className="space-y-2">
            <h2 className="px-1 text-[13px] font-semibold text-hint">Hozircha eng yaxshi uchtalik</h2>
            <div className="overflow-hidden rounded-card bg-card shadow-card">
              {result.top3.map((r: ResultRow, i: number) => (
                <div key={r.student.id} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-0">
                  <RankMark n={i + 1} />
                  <span className="min-w-0 flex-1 truncate font-medium">{r.student.name}</span>
                  <span className="tabular font-bold">{r.pct}%</span>
                  <span className="tabular w-12 text-right text-xs text-hint">{fmtClock(r.seconds)}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        </div>
        <div className="min-w-0 space-y-5">
        {!closed ? (
          <div className="flex items-start gap-3 rounded-card bg-card p-4 shadow-card">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-raised text-hint">
              <Lock size={18} />
            </span>
            <div>
              <p className="font-semibold">Xatolar test yopilgandan keyin ochiladi</p>
              <p className="mt-0.5 text-sm text-hint">
                {test.deadlineAt
                  ? `Test ${fmtDeadline(test.deadlineAt)} da yopiladi. Keyin shu sahifani qayta oching.`
                  : test.closesAt
                    ? `Test ${test.closesAt} da yopiladi. Keyin shu sahifani qayta oching.`
                    : "Test yopilganda guruhga xabar keladi."}
              </p>
            </div>
          </div>
        ) : bank ? (
          <section className="space-y-3">
            <h2 className="px-1 text-[13px] font-semibold text-hint">Javoblar tahlili</h2>
            {test.format && bank.some((q) => isStub(q.text)) && (
              <div className="overflow-hidden rounded-card bg-card shadow-card xl:columns-2 xl:gap-0 2xl:columns-3">
                {bank.map((q, i) => (isStub(q.text) ? <StubReviewRow key={q.id} q={q} n={i + 1} answer={answers[q.id]} /> : null))}
              </div>
            )}
            <div className="review-cols space-y-3">
              {bank.map((q, i) =>
                test.format && isStub(q.text) ? null : (
                  <ReviewCard key={q.id} q={q} index={i} answer={answers[q.id]} safe={toSafe(q)} />
                ),
              )}
            </div>
          </section>
        ) : sheet ? (
          <section className="space-y-2">
            <h2 className="px-1 text-[13px] font-semibold text-hint">Javoblar tahlili</h2>
            <div className="overflow-hidden rounded-card bg-card shadow-card">
              {sheet.keys.map((k, i) => {
                const mine = answers[String(i)]?.c
                return (
                  <div key={i} className="flex items-center justify-between gap-3 border-b border-line px-4 py-2 last:border-0">
                    <span className="tabular w-8 text-[17px] font-bold">{i + 1}</span>
                    <div className="flex gap-2">
                      {SHEET_LETTERS.map((L, idx) => (
                        <Bubble
                          key={L}
                          letter={L}
                          size={36}
                          state={idx === k ? "correct" : idx === mine ? "wrong" : "idle"}
                        />
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        ) : null}
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/90 backdrop-blur-xl">
        <div className="safe-bottom mx-auto flex max-w-[640px] gap-2 px-4 pt-3 md:max-w-[var(--page-w-wide)] md:justify-end md:px-8 md:pb-3 md:[&>button]:min-w-[220px] md:[&>button]:w-auto md:[&>button]:flex-none">
          <Button size="lg" variant="quiet" className="flex-1" onClick={exit}>
            {fromResults ? "Natijalarim" : "Testlar"}
          </Button>
          <Button size="lg" className="flex-1" onClick={() => navigate("/student/rating")}>
            Reyting
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Kalit bilan yaratilgan (matni kitobchada) savol: raqam, sizning javobingiz, to'g'ri javob */
function StubReviewRow({ q, n, answer }: { q: Question; n: number; answer?: Answer }) {
  const g = gradeQuestion(q, answer)
  const ok = g.max > 0 && g.got === g.max
  const mine = q.type === "text" ? answer?.t : answer?.c !== undefined ? q.options?.[answer.c] : undefined
  const right = q.type === "text" ? q.accept?.join(" / ") : q.options?.[q.correct]
  return (
    <div className="flex items-center gap-3 border-b border-line px-4 py-2 last:border-0">
      <span className="tabular w-8 text-right text-[15px] font-bold">{n}</span>
      <span className={cn("min-w-0 flex-1 truncate text-[15px]", !mine && "text-hint", mine && !ok && "text-danger line-through")}>
        {mine || "—"}
      </span>
      {!ok && <span className="truncate text-[15px] font-semibold text-success">{right}</span>}
      <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-full text-[12px] font-bold text-white", ok ? "bg-success" : "bg-danger")}>
        {ok ? "✓" : "✗"}
      </span>
    </div>
  )
}

/** Natija kartasi ma'lumotlari va ulashish matni */
function shareData(test: Test, result: api.SubmitResponse, resp: ApiExamResponse, pct: number, verdict: string, name: string) {
  const es = result.exam ?? resp.exam
  const rank = result.of > 1 ? `${result.rank}-o'rin · ${result.of} kishidan` : undefined
  if (es && es.score != null) {
    const big = fmtScore(es)
    const grade = es.pending ? undefined : es.grade || undefined
    return {
      card: {
        name,
        title: test.title,
        big,
        unit: es.format === "ielts" ? "/ 9 band" : `/ ${es.max} ball`,
        grade,
        pct: Math.round((es.score / (es.max || 1)) * 100),
        caption: `${FORMATS[es.format].short} natijasi`,
        rank,
        tone: toneFor(0, es.format),
      },
      text: `Men «${test.title}» imtihonida ${big}${grade ? ` (${grade})` : ""} oldim! 🎯 Siz ham sinab ko'ring 👇`,
    }
  }
  return {
    card: {
      name,
      title: test.title,
      big: `${pct}%`,
      unit: `${result.correct} / ${result.total} to'g'ri`,
      pct,
      caption: verdict,
      rank,
      tone: toneFor(pct),
    },
    text: `Men «${test.title}» testidan ${pct}% oldim${result.of > 1 ? `, guruhda ${result.rank}-o'rin` : ""}! 🔥 Siz ham sinab ko'ring 👇`,
  }
}
