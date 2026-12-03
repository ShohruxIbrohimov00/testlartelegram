import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom"
import {
  AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Clock, Hourglass,
  Lock, Maximize2, Minus, Plus, Trophy,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardText, CardTitle } from "@/components/ui/card"
import { Modal } from "@/components/ui/modal"
import { Progress } from "@/components/ui/progress"
import { Rich } from "@/components/Rich"
import { ScoreRing } from "@/components/ScoreRing"
import { StateScreen } from "@/components/StateScreen"
import * as api from "@/lib/api"
import type { ExamResponse as ApiExamResponse } from "@/lib/api"
import { buildExam, fmtClock, hashStr, LETTERS, type ExamItem } from "@/lib/exam"
import type { Question, ResultRow, SafeQuestion, SafeSheetInfo, SheetInfo, Test } from "@/lib/types"
import { cn } from "@/lib/utils"

/* ======================= Kirish ======================= */
export function TestPage() {
  const { id = "" } = useParams()
  const [sp] = useSearchParams()
  const navigate = useNavigate()

  const [resp, setResp] = useState<ApiExamResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  const forced = sp.get("state")

  useEffect(() => {
    api
      .getExam(id, { state: forced ?? undefined, enforceMembership: true })
      .then(setResp)
      .catch((e) => setError(e?.message || "Xatolik"))
  }, [id, forced])

  const back = (
    <Button variant="outline" onClick={() => navigate("/student")}>
      Testlarga qaytish
    </Button>
  )

  if (error)
    return (
      <StateScreen
        icon={<Lock size={30} />}
        title="Xatolik"
        text={error}
        action={back}
      />
    )

  if (!resp)
    return <div className="grid min-h-dvh place-items-center text-hint">Yuklanmoqda…</div>

  const { state } = resp

  if (state === "notfound")
    return (
      <StateScreen
        icon={<Lock size={30} />}
        title="Test topilmadi"
        text="Havola noto'g'ri yoki test o'chirilgan."
        action={back}
      />
    )
  if (state === "notmember")
    return (
      <StateScreen
        icon={<Lock size={30} />}
        title="Bu test faqat guruh a'zolari uchun"
        text="Siz tanlangan guruhlarning birortasida a'zo emassiz."
        action={back}
      />
    )
  if (state === "closed")
    return (
      <StateScreen
        icon={<Clock size={30} />}
        title="Test yopilgan"
        text="Bu testning vaqti tugagan, endi javob topshirib bo'lmaydi."
        action={back}
      />
    )
  // Guruh admini testni ishlamaydi — jonli kuzatuvga o'tadi
  if (state === "admin") return <Navigate to={`/teacher/radar/${id}`} replace />

  if (state === "notstarted")
    return (
      <StateScreen
        icon={<Hourglass size={30} />}
        title="Test hali boshlanmagan"
        text="O'qituvchi testni boshlaganda guruhga xabar keladi."
        action={back}
      />
    )

  return <Exam resp={resp} />
}

/* ======================= Imtihon ======================= */
function Exam({ resp }: { resp: ApiExamResponse }) {
  const test = resp.test

  const navigate = useNavigate()
  const [submitted, setSubmitted] = useState<{ result: api.SubmitResponse; answers: Record<string, number> } | null>(null)

  if (submitted)
    return <ResultView test={test} result={submitted.result} answers={submitted.answers} resp={resp} />

  const sess = resp.session
  if (sess?.finished) {
    // Test yopilgan bo'lsa — server javoblarni bergan, tahlilni ko'rsatamiz
    if (resp.bank || resp.sheet) {
      const result: api.SubmitResponse = {
        correct: sess.correct, total: sess.total, pct: sess.pct,
        seconds: sess.seconds, left: sess.left, rank: 0, of: 0, top3: [],
      }
      return <ResultView test={test} result={result} answers={sess.answers ?? {}} resp={resp} />
    }
    return (
      <StateScreen
        icon={<CheckCircle2 size={30} />}
        title="Siz allaqachon topshirgansiz"
        text="Bu testni faqat bir marta ishlash mumkin. Xatolar test yopilgandan keyin ochiladi."
        action={<Button onClick={() => navigate("/student/results")}>Natijalarim</Button>}
      />
    )
  }

  return (
    <Runner
      resp={resp}
      onSubmitted={(result, answers) => setSubmitted({ result, answers })}
    />
  )
}

/* ======================= Ishlash ======================= */
function Runner({
  resp,
  onSubmitted,
}: {
  resp: ApiExamResponse
  onSubmitted: (r: api.SubmitResponse, answers: Record<string, number>) => void
}) {
  const test = resp.test

  const safeBank: SafeQuestion[] = useMemo(() => resp.safeBank ?? [], [resp.safeBank])
  const sheetInfo: SafeSheetInfo | null = resp.safeSheet ?? null
  const sheetImageUrl = resp.safeSheet?.imageUrl ?? ""

  const items = useMemo<ExamItem[]>(
    () => (test.mode === "questions" ? buildExam(safeBank, hashStr("me:" + test.id), test.antiCheat) : []),
    [safeBank, test.id, test.antiCheat, test.mode],
  )

  const total = test.mode === "questions" ? items.length : (sheetInfo?.count ?? test.questions)

  // Mavjud session bo'lsa, shundan davom etamiz
  const session = resp.session
  const [answers, setAnswers] = useState<Record<string, number>>(session?.answers ?? {})
  const [left, setLeft] = useState(session?.left ?? 0)
  // Server soati bilan farq: telefon soati noto'g'ri bo'lsa ham taymer to'g'ri ishlaydi
  const [clockOffset] = useState(() => (resp.serverNow ? resp.serverNow - Date.now() : 0))

  const answersRef = useRef(answers)
  answersRef.current = answers
  const leftRef = useRef(left)
  leftRef.current = left
  const doneRef = useRef(false)

  const [cur, setCur] = useState(0)
  const [confirm, setConfirm] = useState(false)
  const [zoom, setZoom] = useState(false)
  const [zoomLevel, setZoomLevel] = useState(1)
  const [now, setNow] = useState(Date.now())
  const [submitting, setSubmitting] = useState(false)

  // Test hamma uchun bir vaqtda yopiladi (server belgilaydi)
  const deadline = resp.endsAt || (test.startedAt ?? now) + test.durationMin * 60000
  const remaining = Math.max(0, Math.ceil((deadline - (now + clockOffset)) / 1000))

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [])

  // Progress ni saqlash (debounce)
  const progressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveProgress = useCallback(() => {
    if (doneRef.current) return
    if (progressTimer.current) clearTimeout(progressTimer.current)
    progressTimer.current = setTimeout(() => {
      api.saveProgress(test.id, answersRef.current, leftRef.current).catch(() => {})
    }, 600)
  }, [test.id])

  // Telegramdan chiqishni sanash
  useEffect(() => {
    const h = () => {
      if (document.hidden && !doneRef.current) {
        setLeft((l: number) => l + 1)
      }
    }
    document.addEventListener("visibilitychange", h)
    return () => document.removeEventListener("visibilitychange", h)
  }, [])

  // Left o'zgarsa, progress saqlash
  useEffect(() => {
    saveProgress()
  }, [left, saveProgress])

  const finish = useCallback(async () => {
    if (doneRef.current) return
    doneRef.current = true
    setSubmitting(true)
    try {
      // Vaqtni server o'zi hisoblaydi — faqat javoblarni yuboramiz
      const res = await api.submitExam(test.id, { answers: answersRef.current, left: leftRef.current })
      onSubmitted(res, answersRef.current)
    } catch (e: any) {
      if (e instanceof api.ApiError && e.status === 409) {
        // Allaqachon topshirilgan yoki test yopilgan — holatni serverdan qayta olamiz
        alert(e.message)
        window.location.reload()
        return
      }
      doneRef.current = false
      setSubmitting(false)
      alert(e?.message || "Topshirishda xatolik")
    }
  }, [test.id, onSubmitted])

  useEffect(() => {
    if (remaining === 0 && !doneRef.current) finish()
  }, [remaining, finish])

  const choose = useCallback(
    (key: string, idx: number) => {
      setAnswers((prev) => {
        const next = { ...prev }
        if (next[key] === idx) delete next[key]
        else next[key] = idx
        return next
      })
      saveProgress()
    },
    [saveProgress],
  )

  // Klaviatura
  useEffect(() => {
    if (test.mode !== "questions") return
    const h = (e: KeyboardEvent) => {
      if (confirm) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === "INPUT" || tag === "TEXTAREA") return
      if (e.key === "ArrowRight") setCur((c) => Math.min(items.length - 1, c + 1))
      else if (e.key === "ArrowLeft") setCur((c) => Math.max(0, c - 1))
      else {
        const k = e.key.toLowerCase()
        const pos = "abcd".indexOf(k) >= 0 ? "abcd".indexOf(k) : "1234".indexOf(k)
        const it = items[cur]
        if (pos >= 0 && it && pos < it.order.length) choose(it.q.id, it.order[pos])
      }
    }
    window.addEventListener("keydown", h)
    return () => window.removeEventListener("keydown", h)
  }, [test.mode, items, cur, confirm, choose])

  const answered = Object.keys(answers).length
  const unanswered = Math.max(0, total - answered)
  const low = remaining < 60

  const header = (
    <header className="sticky top-0 z-30 border-b border-border bg-bg">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate font-bold">{test.title}</p>
          <p className="text-xs text-hint">
            {answered}/{total} belgilandi
          </p>
        </div>
        <div
          className={cn(
            "flex items-center gap-2 rounded-xl px-3 py-2 text-lg font-bold tabular-nums",
            low ? "animate-pulse bg-danger/15 text-danger" : "bg-primary/10 text-primary",
          )}
        >
          <Clock size={18} />
          {fmtClock(remaining)}
        </div>
      </div>
      <Progress value={total ? (answered / total) * 100 : 0} className="h-1 rounded-none" />
    </header>
  )

  const warn = test.antiCheat && left > 0 && (
    <div className="flex items-center gap-2 rounded-xl bg-warning/15 px-4 py-2 text-sm font-medium text-warning">
      <AlertTriangle size={18} /> Siz testdan {left} marta chiqdingiz. O'qituvchi buni ko'radi.
    </div>
  )

  const confirmModal = (
    <Modal open={confirm} onClose={() => setConfirm(false)} title="Testni topshirasizmi?">
      <p className="text-hint">
        {unanswered > 0
          ? `${unanswered} ta savolga javob belgilanmagan. Topshirgandan keyin o'zgartirib bo'lmaydi.`
          : "Hamma savolga javob berdingiz. Topshirgandan keyin o'zgartirib bo'lmaydi."}
      </p>
      <div className="mt-5 flex flex-col gap-2">
        <Button size="lg" disabled={submitting} onClick={finish}>
          {submitting ? "Yuborilmoqda…" : "Topshirish"}
        </Button>
        <Button variant="outline" onClick={() => setConfirm(false)}>
          Davom etish
        </Button>
      </div>
    </Modal>
  )

  /* ---------- Varaq rejimi ---------- */
  if (test.mode === "sheet") {
    return (
      <div className="min-h-dvh bg-surface">
        {header}
        <div className="mx-auto grid max-w-6xl gap-4 p-4 lg:grid-cols-2">
          <div className="space-y-3 lg:sticky lg:top-24 lg:self-start">
            {warn}
            <Card className="p-3">
              {sheetImageUrl ? (
                <>
                  <img
                    src={sheetImageUrl}
                    alt="Test varag'i"
                    className="max-h-72 w-full cursor-zoom-in rounded-xl object-contain lg:max-h-[72dvh]"
                    onClick={() => setZoom(true)}
                  />
                  <Button variant="secondary" size="sm" className="mt-3 w-full" onClick={() => setZoom(true)}>
                    <Maximize2 size={16} /> Kattalashtirish
                  </Button>
                </>
              ) : (
                <div className="grid h-48 place-items-center text-hint">Test varag'i yuklanmagan</div>
              )}
            </Card>
          </div>
          <div className="space-y-3">
            <Card className="divide-y divide-border p-0">
              {Array.from({ length: total }, (_, i) => {
                const key = String(i)
                return (
                  <div key={key} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span className={cn("w-10 text-lg font-bold", answers[key] === undefined && "text-hint")}>
                      {i + 1}
                    </span>
                    <div className="flex gap-2">
                      {LETTERS.map((L, idx) => (
                        <button
                          key={L}
                          onClick={() => choose(key, idx)}
                          className={cn(
                            "h-11 w-11 rounded-full border text-base font-semibold transition active:scale-95",
                            answers[key] === idx
                              ? "border-primary bg-primary text-primary-fg"
                              : "border-border bg-bg",
                          )}
                        >
                          {L}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
            </Card>
            <Button size="lg" onClick={() => setConfirm(true)}>
              Yakunlash
            </Button>
          </div>
        </div>
        <Modal open={zoom} onClose={() => setZoom(false)} wide title="Test varag'i">
          <div className="mb-3 flex items-center gap-2">
            <Button size="icon" variant="outline" onClick={() => setZoomLevel((z) => Math.max(1, z - 0.5))}>
              <Minus size={18} />
            </Button>
            <span className="w-14 text-center font-semibold">{Math.round(zoomLevel * 100)}%</span>
            <Button size="icon" variant="outline" onClick={() => setZoomLevel((z) => Math.min(4, z + 0.5))}>
              <Plus size={18} />
            </Button>
          </div>
          <div className="max-h-[68dvh] overflow-auto rounded-xl border border-border">
            <img src={sheetImageUrl} alt="" style={{ width: `${zoomLevel * 100}%`, maxWidth: "none" }} />
          </div>
        </Modal>
        {confirmModal}
      </div>
    )
  }

  /* ---------- Savollar rejimi ---------- */
  const item = items[cur]
  const isLast = cur === items.length - 1

  return (
    <div className="min-h-dvh bg-surface">
      {header}
      <div className="mx-auto grid max-w-6xl gap-4 p-4 lg:grid-cols-[1fr_300px]">
        <div className="space-y-3">
          {warn}
          <div className="flex gap-2 overflow-x-auto pb-1 lg:hidden">
            {items.map((it, i) => (
              <button
                key={it.q.id}
                onClick={() => setCur(i)}
                className={cn(
                  "h-10 w-10 shrink-0 rounded-xl text-sm font-semibold",
                  i === cur
                    ? "bg-primary text-primary-fg"
                    : answers[it.q.id] !== undefined
                      ? "bg-primary/20 text-primary"
                      : "bg-bg",
                )}
              >
                {i + 1}
              </button>
            ))}
          </div>
          {item && (
            <Card className="space-y-5 p-5 md:p-7">
              <div className="flex items-center justify-between">
                <Badge tone="primary">
                  Savol {cur + 1} / {items.length}
                </Badge>
              </div>
              <Rich className="text-xl font-semibold md:text-2xl">{item.q.text}</Rich>
              <div className="grid gap-3">
                {item.order.map((orig, pos) => {
                  const selected = answers[item.q.id] === orig
                  return (
                    <button
                      key={orig}
                      onClick={() => choose(item.q.id, orig)}
                      className={cn(
                        "flex items-center gap-3 rounded-2xl border-2 p-4 text-left transition active:scale-[0.99]",
                        selected ? "border-primary bg-primary/10" : "border-border bg-bg hover:border-primary/40",
                      )}
                    >
                      <span
                        className={cn(
                          "grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold",
                          selected ? "bg-primary text-primary-fg" : "bg-hint/15",
                        )}
                      >
                        {LETTERS[pos]}
                      </span>
                      <Rich className="text-lg">{item.q.options[orig]}</Rich>
                    </button>
                  )
                })}
              </div>
            </Card>
          )}
          <div className="flex gap-3">
            <Button variant="outline" className="flex-1" disabled={cur === 0} onClick={() => setCur(cur - 1)}>
              <ArrowLeft size={18} /> Oldingi
            </Button>
            {isLast ? (
              <Button className="flex-1" onClick={() => setConfirm(true)}>
                Yakunlash
              </Button>
            ) : (
              <Button className="flex-1" onClick={() => setCur(cur + 1)}>
                Keyingi <ArrowRight size={18} />
              </Button>
            )}
          </div>
        </div>
        <aside className="hidden lg:block">
          <Card className="sticky top-24 space-y-4">
            <CardTitle className="text-base">Savollar xaritasi</CardTitle>
            <div className="grid grid-cols-5 gap-2">
              {items.map((it, i) => (
                <button
                  key={it.q.id}
                  onClick={() => setCur(i)}
                  className={cn(
                    "h-10 rounded-xl text-sm font-semibold transition",
                    i === cur
                      ? "bg-primary text-primary-fg"
                      : answers[it.q.id] !== undefined
                        ? "bg-primary/20 text-primary"
                        : "bg-surface",
                  )}
                >
                  {i + 1}
                </button>
              ))}
            </div>
            <p className="text-xs text-hint">Klaviatura: ← → savollar, A-D yoki 1-4 javob</p>
            <Button className="w-full" variant="secondary" onClick={() => setConfirm(true)}>
              Yakunlash
            </Button>
          </Card>
        </aside>
      </div>
      {confirmModal}
    </div>
  )
}

/* ======================= Natija ======================= */
function ResultView({
  test,
  result,
  answers,
  resp,
}: {
  test: Test
  result: api.SubmitResponse
  answers: Record<string, number>
  resp: ApiExamResponse
}) {
  const navigate = useNavigate()
  // To'g'ri javoblar faqat test yopilganda serverdan keladi
  const bank: Question[] | undefined = resp.bank
  const sheet: SheetInfo | undefined = resp.sheet
  const closed = !!(bank || sheet)

  const pct = result.total ? Math.round((result.correct / result.total) * 100) : 0

  return (
    <div className="min-h-dvh bg-surface">
      <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
        <Card className="flex flex-col items-center gap-5 p-6 text-center">
          <p className="text-sm text-hint">{test.title}</p>
          <ScoreRing value={pct} />
          <p className="text-xl font-bold">
            {result.correct} / {result.total} to'g'ri
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {result.of > 0 && (
              <Badge tone="primary">
                <Trophy size={12} className="mr-1" /> {result.rank}-o'rin / {result.of}
              </Badge>
            )}
            <Badge>Vaqt: {fmtClock(result.seconds)}</Badge>
            {result.left > 0 && <Badge tone="warning">Telegramdan {result.left} marta chiqdingiz</Badge>}
          </div>
        </Card>

        {result.top3.length > 0 && (
          <Card className="space-y-3">
            <CardTitle className="text-base">Hozirgi TOP-3</CardTitle>
            {result.top3.map((r: ResultRow, i: number) => (
              <div key={r.student.id} className="flex items-center gap-3">
                <span className="w-7 text-center text-lg">{["🥇", "🥈", "🥉"][i]}</span>
                <span className="flex-1 truncate font-medium">{r.student.name}</span>
                <span className="font-bold">{r.pct}%</span>
                <span className="w-14 text-right text-xs text-hint">{fmtClock(r.seconds)}</span>
              </div>
            ))}
          </Card>
        )}

        {!closed ? (
          <Card className="space-y-3 text-center">
            <Lock className="mx-auto text-hint" />
            <CardTitle className="text-base">Xatolar test yopilgandan keyin ochiladi</CardTitle>
            <CardText>
              {test.closesAt ? `Test ${test.closesAt} da yopiladi.` : "Test yopilganda xabar beramiz."}
            </CardText>
          </Card>
        ) : bank ? (
          <div className="space-y-3">
            <h2 className="px-1 text-lg font-bold">Xatolar tahlili</h2>
            {bank.map((q, i) => {
              const mine = answers[q.id]
              return (
                <Card key={q.id} className="space-y-3">
                  <p className="text-xs text-hint">Savol {i + 1}</p>
                  <Rich className="font-semibold">{q.text}</Rich>
                  <div className="grid gap-2">
                    {q.options.map((opt, oi) => (
                      <div
                        key={oi}
                        className={cn(
                          "flex items-center gap-2 rounded-xl border px-3 py-2",
                          oi === q.correct
                            ? "border-success bg-success/10"
                            : oi === mine
                              ? "border-danger bg-danger/10"
                              : "border-border",
                        )}
                      >
                        <span className="w-5 font-bold">{LETTERS[oi]}</span>
                        <Rich className="flex-1">{opt}</Rich>
                        {oi === mine && <span className="text-xs text-hint">sizning javobingiz</span>}
                      </div>
                    ))}
                    {mine === undefined && <p className="text-sm text-warning">Javob belgilanmagan</p>}
                  </div>
                </Card>
              )
            })}
          </div>
        ) : sheet ? (
          <Card className="divide-y divide-border p-0">
            {sheet.keys.map((k, i) => {
              const mine = answers[String(i)]
              return (
                <div key={i} className="flex items-center justify-between px-4 py-2.5">
                  <span className="font-bold">{i + 1}</span>
                  <span className={cn(mine === k ? "text-success" : "text-danger")}>
                    Siz: {mine === undefined ? "—" : LETTERS[mine]}
                  </span>
                  <span className="text-success">To'g'ri: {LETTERS[k]}</span>
                </div>
              )
            })}
          </Card>
        ) : null}

        <div className="flex flex-col gap-2 pb-6 sm:flex-row">
          <Button className="flex-1" onClick={() => navigate("/student/rating")}>
            Reytingni ko'rish
          </Button>
          <Button className="flex-1" variant="outline" onClick={() => navigate("/student")}>
            Testlarga qaytish
          </Button>
        </div>
      </div>
    </div>
  )
}
