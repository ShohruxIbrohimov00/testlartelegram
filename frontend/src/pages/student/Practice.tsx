import { PromoRow } from "@/components/ui/card"
import { useEffect, useState } from "react"
import { celebrate } from "@/components/game/celebrateStore"
import { useNavigate, useParams, useSearchParams } from "react-router-dom"
import { CourseGainCard } from "@/pages/student/Course"
import { BookOpen, Lock, RotateCcw, SearchX, Send, Swords, Trophy } from "lucide-react"
import { ReviewCard } from "@/components/question/QuestionView"
import { ScoreRing } from "@/components/ScoreRing"
import { StateScreen } from "@/components/StateScreen"
import { useBack } from "@/components/Screen"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import * as api from "@/lib/api"
import { fmtClock } from "@/lib/exam"
import { toSafe } from "@/lib/questions"
import { haptic, shareToChat } from "@/lib/telegram"
import { toast } from "@/components/ui/toast"
import { useTests } from "@/store/tests"
import { RESULT_GRID, Runner } from "./TestPage"

/**
 * Guruh kutubxonasidagi testni mashq qilish: vaqt cheklanmaydi, urinishlar cheksiz,
 * to'g'ri javoblar darhol ko'rsatiladi, reytingga ta'sir qilmaydi.
 */
export function PracticePage() {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const applyPractice = useTests((s) => s.applyPractice)
  const mine = useTests((s) => s.tests.some((t) => t.id === id && t.mine))
  const [sp] = useSearchParams()
  const fromCourse = sp.get("course")
  const home = fromCourse ? `/course/${fromCourse}` : mine ? "/teacher/library" : "/student"

  const [resp, setResp] = useState<api.PracticeResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<api.PracticeResult | null>(null)
  // Qayta ishlashda Runner yangidan boshlanadi
  const [round, setRound] = useState(0)

  useEffect(() => {
    api
      .getPractice(id)
      .then(setResp)
      .catch((e) => setError(e?.message || "Xatolik"))
  }, [id])

  const back = (
    <Button size="lg" variant="quiet" onClick={() => navigate(home)}>
      {fromCourse ? "Kursga qaytish" : "Testlarga qaytish"}
    </Button>
  )

  if (error) return <StateScreen tone="red" icon={<SearchX size={34} />} title="Mashqni ochib bo'lmadi" text={error} action={back} />
  if (!resp)
    return (
      <div className="grid min-h-dvh place-items-center bg-paper text-pen">
        <Spinner size={28} />
      </div>
    )
  if (resp.state === "notfound")
    return <StateScreen icon={<SearchX size={34} />} title="Test topilmadi" text="Test o'chirilgan bo'lishi mumkin." action={back} />
  if (resp.state === "notmember")
    return (
      <StateScreen
        icon={<Lock size={34} />}
        title="Bu test boshqa guruh uchun"
        text="Mashq faqat guruh a'zolariga ochiq."
        action={back}
      />
    )
  if (resp.state === "locked")
    return (
      <StateScreen
        tone="amber"
        icon={<Lock size={34} />}
        title="Bu bosqich hali yopiq"
        text={resp.why || "Kursdagi oldingi topshiriqni bajaring."}
        action={
          <Button size="lg" onClick={() => navigate(`/course/${resp.courseId || fromCourse}`)}>
            Kurs yo'liga o'tish
          </Button>
        }
      />
    )
  if (resp.state === "nopractice")
    return (
      <StateScreen
        tone="amber"
        icon={<BookOpen size={34} />}
        title="Hozircha mashq qilib bo'lmaydi"
        text="Test mashq uchun ochilmagan yoki hozir rasmiy o'tkazilyapti. Test yopilgach mashq ochiladi."
        action={back}
      />
    )

  if (result)
    return (
      <PracticeResult
        testId={id}
        shareable={!!resp.test.shareable && !mine}
        title={resp.test.title}
        result={result}
        home={home}
        onRetry={() => {
          setResult(null)
          setRound((r) => r + 1)
          window.scrollTo({ top: 0 })
        }}
      />
    )

  return (
    <Runner
      key={round}
      practice
      resp={resp}
      submit={async (answers, _left, seconds) => {
        const r = await api.submitPractice(id, answers, seconds)
        if (r.stat) {
          applyPractice(r.stat)
          setResp((p) => (p ? { ...p, stat: r.stat } : p))
        }
        setResult(r)
        window.scrollTo({ top: 0 })
        celebrate(r.game)
        if (r.course?.game) celebrate(r.course.game)
      }}
    />
  )
}

function PracticeResult({
  testId,
  shareable,
  title,
  result,
  home,
  onRetry,
}: {
  testId: string
  shareable: boolean
  title: string
  result: api.PracticeResult
  home: string
  onRetry: () => void
}) {
  const navigate = useNavigate()
  useBack(home)
  const { pct, stat } = result
  const verdict = pct >= 90 ? "A'lo!" : pct >= 75 ? "Yaxshi" : pct >= 50 ? "Yomon emas" : "Yana mashq qiling"
  const record = stat && stat.attempts > 1 && pct >= stat.best

  return (
    <div className="min-h-dvh bg-paper pb-32">
      <div className={RESULT_GRID}>
        <div className="space-y-5 lg:sticky lg:top-8">
        <section className="flex flex-col items-center text-center">
          <p className="text-[13px] font-semibold text-hint">Mashq · {title}</p>
          <div className="mt-4">
            <ScoreRing value={pct} />
          </div>
          <h1 className="mt-4 text-[26px] font-bold leading-tight tracking-[-0.03em]">{verdict}</h1>
          <p className="tabular mt-1 text-[15px] text-hint">
            {result.correct} / {result.total} ball · {fmtClock(result.seconds)}
          </p>
          {stat && (
            <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
              {record ? (
                <Badge tone="success">
                  <Trophy size={12} /> Yangi rekord
                </Badge>
              ) : (
                <Badge tone="primary">Eng yaxshi natija: {stat.best}%</Badge>
              )}
              <Badge>{stat.attempts}-urinish</Badge>
            </div>
          )}
          <p className="mt-3 text-[13px] text-hint">Mashq reytingga ta'sir qilmaydi.</p>
        </section>

        {result.course && <CourseGainCard gain={result.course} />}

        {shareable && <ChallengeButton testId={testId} title={title} />}
        </div>

        <section className="min-w-0 space-y-3">
          <h2 className="px-1 text-[13px] font-semibold text-hint">Javoblar tahlili</h2>
          <div className="review-cols space-y-3">
            {result.bank.map((q, i) => (
              <ReviewCard key={q.id} q={q} index={i} answer={result.answers?.[q.id]} safe={toSafe(q)} />
            ))}
          </div>
        </section>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/90 backdrop-blur-xl">
        <div className="safe-bottom mx-auto flex max-w-[640px] gap-2 px-4 pt-3 md:max-w-[var(--page-w)] md:justify-end md:px-8 md:pb-3 md:[&>button]:min-w-[220px] md:[&>button]:w-auto md:[&>button]:flex-none">
          <Button size="lg" variant="quiet" className="flex-1" onClick={() => navigate(home)}>
            {home.startsWith("/course/") ? "Kurs" : "Testlar"}
          </Button>
          <Button size="lg" className="flex-1" disabled={result.course?.passed === false && result.course.triesLeft === 0} onClick={onRetry}>
            <RotateCcw size={18} /> Qayta ishlash
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Do'stni chaqirish: guruhdan tashqaridagi do'st ham shu testni ishlaydi va natijalar bellashadi */
function ChallengeButton({ testId, title }: { testId: string; title: string }) {
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true)
    try {
      const c = await api.createChallenge(testId)
      haptic.success()
      if (c.link) shareToChat(c.link, `Men «${title}»da ${c.pct}% oldim! Meni yenga olasanmi? ⚔️`)
      else toast.success("Chaqiruv tayyor", `Kod: ${c.code}`)
    } catch (e: any) {
      toast.error("Chaqiruv yaratilmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <PromoRow
      tone="red"
      onClick={go}
      disabled={busy}
      icon={busy ? <Spinner size={20} /> : <Swords size={21} />}
      title="Do'stni chaqirish"
      text="Guruhda bo'lmasa ham ishlay oladi — kim kuchli?"
      trailing={<Send size={17} className="shrink-0 text-hint" />}
    />
  )
}
