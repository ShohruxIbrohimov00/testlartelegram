import { useCallback, useEffect, useState } from "react"
import { useNavigate, useParams, useSearchParams } from "react-router-dom"
import { m as motion, useReducedMotion } from "motion/react"
import {
  BookOpen,
  Check,
  Clock,
  CreditCard,
  ExternalLink,
  FileText,
  GraduationCap,
  Image as ImageIcon,
  Play,
  Layers,
  ListChecks,
  Lock,
  NotebookPen,
  Route,
  SearchX,
  Star,
  Trophy,
  XCircle,
} from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { BookCard } from "@/components/book/BookKit"
import { CourseBadges, HomeworkRow, NextLessonLine, TagPill, WeekBoard, openHomework } from "@/components/course/HubKit"
import { celebrate } from "@/components/game/celebrateStore"
import { Rich } from "@/components/Rich"
import { Screen } from "@/components/Screen"
import { StateScreen } from "@/components/StateScreen"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Sheet } from "@/components/ui/modal"
import { Progress } from "@/components/ui/progress"
import { ChipTabs } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { dateText, priceText } from "@/lib/coursePay"
import { haptic, openLink, openTgLink } from "@/lib/telegram"
import type { CourseGain, CoursePay, CourseSection, CourseSummary, PayState, StepView } from "@/lib/types"
import { cn } from "@/lib/utils"
import { dayText, hhmm, nextLesson } from "@/lib/week"
import { useSession } from "@/store/session"

/** Bosqich qayerda ochiladi: savolli test — mashq, kartalar — kartalar sahifasi */
export function stepHref(courseId: string, s: { testId?: string; mode?: string }) {
  if (!s.testId) return ""
  return s.mode === "cards" ? `/test/${s.testId}?course=${courseId}` : `/practice/${s.testId}?course=${courseId}`
}

export function Stars({ n, size = 14, className }: { n: number; size?: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)} aria-label={`${n} yulduz`}>
      {[1, 2, 3].map((i) => (
        <Star key={i} size={size} className={i <= n ? "fill-amber-400 text-amber-400" : "text-hint/30"} />
      ))}
    </span>
  )
}

type CourseTab = "path" | "books" | "badges" | "top"

/** /course/:id — o'quvchining kursi: keyingi dars, uyga vazifa, dastur, kitoblar, nishonlar, peshqadamlar */
/** To'lov yoqilgan kursda bitta qator: holati va to'lov sahifasiga yo'l */
function CoursePayRow({ courseId, pay }: { courseId: string; pay: CoursePay }) {
  const navigate = useNavigate()
  const [st, setSt] = useState<PayState | null>(null)
  useEffect(() => {
    api
      .getMyCoursePay(courseId)
      .then((r) => setSt(r.state))
      .catch(() => {})
  }, [courseId])
  if (!st) return null
  return (
    <Section>
      <Row
        chevron
        onClick={() => navigate(`/course/${courseId}/pay`)}
        leading={<CreditCard size={20} className="text-hint" />}
        title="Kurs to'lovi"
        subtitle={st.wait ? "Chek tekshirilmoqda" : st.state === "paid" ? (st.until ? `${dateText(st.until)} gacha to'langan` : "To'langan") : priceText(pay)}
      />
    </Section>
  )
}

export function CoursePage() {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const role = useSession((s) => s.role)
  const [resp, setResp] = useState<api.CourseResp | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [lesson, setLesson] = useState<StepView | null>(null)
  const [params, setParams] = useSearchParams()

  const load = useCallback(() => {
    api
      .getCourse(id)
      .then((r) => {
        setResp(r)
        if (r.state === "ok" && r.gain) celebrate(r.gain.game)
        if (r.state === "ok" && r.hub.newBadges?.length) toast.success(r.hub.newBadges.length > 1 ? "Yangi nishonlar olindi" : "Yangi nishon olindi", r.hub.newBadges.join(", "))
      })
      .catch((e) => setError(e?.message || "Xatolik"))
  }, [id])
  useEffect(load, [load])

  const home = role === "teacher" ? "/teacher" : "/student"
  const back = (
    <Button size="lg" variant="quiet" onClick={() => navigate(home)}>
      Bosh sahifa
    </Button>
  )
  if (error) return <StateScreen tone="red" icon={<SearchX size={34} />} title="Kursni ochib bo'lmadi" text={error} action={back} />
  if (!resp)
    return (
      <Screen back={home} title="Kurs">
        <PageSkeleton />
      </Screen>
    )
  if (resp.state === "admin") {
    navigate(`/teacher/course/${id}`, { replace: true })
    return null
  }
  if (resp.state === "notmember")
    return (
      <StateScreen
        icon={<Lock size={34} />}
        title="Kurs guruh a'zolari uchun"
        text={`Bu kurs${resp.group ? ` «${resp.group}»` : ""} guruhi uchun. Guruhga qo'shilsangiz, kurs ochiladi.`}
        action={back}
      />
    )
  if (resp.state === "draft")
    return <StateScreen tone="amber" icon={<Clock size={34} />} title="Kurs hali tayyorlanmoqda" text="O'qituvchi kursni e'lon qilganda guruhga xabar keladi." action={back} />

  const { course: sum, steps, leaders, hub } = resp
  const homework = openHomework(hub.books)
  const got = hub.badges.filter((b) => b.at).length
  const tabs: CourseTab[] = ["path", ...(hub.books.length ? (["books"] as const) : []), ...(hub.badges.length ? (["badges"] as const) : []), ...(leaders.length ? (["top"] as const) : [])]
  const tab = tabs.find((t) => t === params.get("tab")) ?? "path"
  const tabItem = {
    path: { label: "Dastur", count: steps.length },
    books: { label: "Kitoblar", count: hub.books.length },
    badges: { label: "Nishonlar", count: got },
    top: { label: "Peshqadamlar", count: undefined },
  }
  const c = sum.course
  const pct = sum.total ? Math.round((sum.done / sum.total) * 100) : 0
  const current = steps.find((s) => s.state === "open")

  const openStep = (s: StepView) => {
    if (s.state === "locked" || s.state === "soon" || s.state === "blocked") {
      toast.warning(s.state === "blocked" ? "Urinishlar tugadi" : "Hali yopiq", s.why)
      return
    }
    if (s.kind === "lesson") {
      setLesson(s)
      return
    }
    navigate(s.kind === "book" ? `/book/${s.bookId}?page=${s.from ?? 1}` : stepHref(c.id, s))
  }

  return (
    <Screen
      back={home}
      title={c.title}
      subtitle={resp.group}
      asideFirst
      aside={
        <>
          {/* Bosh karta: progress va keyingi harakat */}
          <section className="rounded-card bg-card p-5 shadow-card">
            <div className="flex items-center gap-4">
              <span className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-2xl", sum.finished ? "bg-success/12 text-success" : "bg-pen-soft text-pen")}>
                {sum.finished ? <GraduationCap size={28} /> : <Route size={26} />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="tabular text-[26px] font-bold tracking-[-0.03em]">
                    {sum.done}
                    <span className="text-[17px] text-hint">/{sum.total}</span>
                  </span>
                  <span className="flex items-center gap-1 text-[15px] font-semibold text-amber-500">
                    <Star size={16} className="fill-amber-400 text-amber-400" /> {sum.stars}
                  </span>
                </div>
                <Progress value={pct} tone={sum.finished ? "success" : "primary"} className="mt-1.5 h-2" />
                <p className="mt-1.5 text-[13px] text-hint">
                  {sum.finished ? "Kurs tugatildi, tabriklaymiz! 🎓" : current ? `Navbatdagi: ${current.title}` : "Keyingi bosqich hali yopiq"}
                </p>
              </div>
            </div>
            {nextLesson(hub.lessons) && <NextLessonLine o={nextLesson(hub.lessons)} className="mt-3 text-[14px] font-semibold text-pen" />}
            {c.desc && <p className="mt-3 whitespace-pre-line text-[14px] leading-relaxed text-ink/80">{c.desc}</p>}
            {current && !sum.finished && (
              <Button size="lg" className="mt-4" onClick={() => openStep(current)}>
                {sum.done === 0 ? "Kursni boshlash" : "Davom etish"}
              </Button>
            )}
          </section>
          {!!c.pay?.price && <CoursePayRow courseId={c.id} pay={c.pay} />}
          {homework.length > 0 && (
            <Section title="Uyga vazifa">
              {homework.slice(0, 4).map((h) => (
                <HomeworkRow key={`${h.book.id}-${h.task.id}`} h={h} onClick={() => navigate(`/book/${h.book.id}?page=${h.task.from}`)} />
              ))}
            </Section>
          )}
          {hub.chats.some((x) => x.url) && (
            <Section title="Kurs Telegram'da" className="max-lg:hidden">
              {hub.chats
                .filter((x) => x.url)
                .map((x) => (
                  <Row key={x.id} chevron onClick={() => openTgLink(x.url!)} title={x.name} subtitle={x.kind === "channel" ? "Kanal: videodarslar" : "Guruh: savol-javob"} />
                ))}
            </Section>
          )}
        </>
      }
    >
      {hub.lessons.length > 0 && <WeekBoard lessons={hub.lessons} />}

      {tabs.length > 1 && (
        <ChipTabs value={tab} onChange={(t) => setParams(t === "path" ? {} : { tab: t }, { replace: true })} items={tabs.map((t) => ({ value: t, ...tabItem[t] }))} />
      )}

      {tab === "path" && <CoursePath steps={steps} sections={c.sections ?? []} onOpen={openStep} />}
      {tab === "books" && (
        <div className="grid gap-3 md:grid-cols-[repeat(auto-fill,minmax(330px,1fr))]">
          {hub.books.map((b) => (
            <BookCard key={b.id} b={b} onClick={() => navigate(`/book/${b.id}`)} />
          ))}
        </div>
      )}
      {tab === "badges" && <CourseBadges list={hub.badges} />}
      {tab === "top" && (
        <Section footer="Ko'proq bosqich, keyin ko'proq yulduz. Tugatganlar guruhda e'lon qilinadi.">
          {leaders.map((l) => (
            <Row
              key={l.studentId}
              highlight={l.me}
              leading={
                <span className="flex items-center gap-2">
                  <span className="tabular w-5 text-center text-[13px] font-bold text-hint">{l.rank <= 3 ? ["🥇", "🥈", "🥉"][l.rank - 1] : l.rank}</span>
                  <Avatar id={l.studentId} name={l.name} />
                </span>
              }
              title={l.me ? `${l.name} (siz)` : l.name}
              subtitle={l.finished ? "🎓 Tugatgan" : `${l.done}/${sum.total} bosqich`}
              trailing={
                <span className="flex items-center gap-1 font-semibold text-amber-500">
                  <Star size={14} className="fill-amber-400 text-amber-400" /> {l.stars}
                </span>
              }
            />
          ))}
        </Section>
      )}

      <LessonSheet
        courseId={c.id}
        step={lesson}
        onClose={() => setLesson(null)}
        onDone={(g) => {
          setLesson(null)
          if (g) {
            celebrate(g.game)
            if (g.finished) toast.success("Kurs tugatildi! 🎓", `${g.place}-bo'lib tugatdingiz`)
            else if (g.next) toast.success("Keyingi bosqich ochildi", g.next)
          }
          load()
        }}
      />
    </Screen>
  )
}

const NODE_ICON = {
  lesson: BookOpen,
  test: ListChecks,
  cards: Layers,
  book: NotebookPen,
}

/** Zigzag yo'l: har bosqich — tugun, holatiga qarab rang va belgi */
function CoursePath({ steps, sections, onOpen }: { steps: StepView[]; sections: CourseSection[]; onOpen: (s: StepView) => void }) {
  const reduce = useReducedMotion()
  if (steps.length === 0) return <EmptyState icon={<Route size={24} />} title="Kursda hali topshiriq yo'q" text="O'qituvchi topshiriq qo'shganda shu yerda paydo bo'ladi." />
  const offsets = [0, 38, 0, -38]
  return (
    <section className="relative rounded-card bg-card px-3 py-6 shadow-card">
      <div className="flex flex-col items-center gap-2">
        {steps.map((s, i) => {
          const Icon = s.state === "done" ? Check : s.state === "locked" ? Lock : s.state === "soon" ? Clock : s.state === "blocked" ? XCircle : NODE_ICON[s.kind !== "test" ? s.kind : s.mode === "cards" ? "cards" : "test"]
          const isCurrent = s.state === "open"
          const tone =
            s.state === "done"
              ? "bg-success text-white shadow-[0_5px_0_0_rgb(22_163_74/0.55)]"
              : isCurrent
                ? "bg-pen text-primary-fg shadow-[0_5px_0_0_rgb(67_56_202/0.55)]"
                : s.state === "blocked"
                  ? "bg-danger/15 text-danger shadow-[0_5px_0_0_rgb(220_38_38/0.18)]"
                  : "bg-raised text-hint shadow-[0_5px_0_0_rgb(0_0_0/0.08)]"
          const x = offsets[i % offsets.length]
          // Yangi bo'lim boshlandi: sarlavha va shu bo'limdagi natija
          const k = s.sectionId && s.sectionId !== steps[i - 1]?.sectionId ? sections.findIndex((z) => z.id === s.sectionId) : -1
          const own = k >= 0 ? steps.filter((z) => z.sectionId === s.sectionId) : []
          const ownDone = own.filter((z) => z.state === "done").length
          return (
            <div key={s.id} className="flex w-full flex-col items-center">
              {k >= 0 && (
                <div className={cn("mb-4 flex w-full items-center gap-3 rounded-2xl px-4 py-3", i > 0 && "mt-5", ownDone === own.length ? "bg-success/10" : "bg-raised/70")}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-semibold text-hint">{k + 1}-bo'lim</span>
                    <span className="block text-[16.5px] font-bold leading-snug">{sections[k].title}</span>
                  </span>
                  <span className={cn("tabular shrink-0 text-[14px] font-semibold", ownDone === own.length ? "text-success" : "text-hint")}>
                    {ownDone}/{own.length}
                  </span>
                </div>
              )}
              {i > 0 && k < 0 && (
                <div
                  className={cn("h-6 w-1 rounded-full", steps[i - 1].state === "done" ? "bg-success/50" : "bg-line")}
                  style={{ transform: `translateX(${(x + offsets[(i - 1) % offsets.length]) / 2}px)` }}
                />
              )}
              <div style={{ transform: `translateX(${x}px)` }}>
              <motion.button
                type="button"
                onClick={() => {
                  haptic.tap()
                  onOpen(s)
                }}
                initial={reduce ? false : { opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: Math.min(i * 0.04, 0.5), type: "spring", stiffness: 380, damping: 24 }}
                className="group flex flex-col items-center"
                aria-label={`${i + 1}. ${s.title}`}
              >
                <span className="relative">
                  {isCurrent && !reduce && <span className="absolute inset-0 animate-ping rounded-full bg-pen/25" />}
                  <span className={cn("relative grid h-[64px] w-[64px] place-items-center rounded-full transition-transform active:translate-y-1", tone)}>
                    <Icon size={26} strokeWidth={2.4} />
                  </span>
                </span>
                {s.state === "done" && s.kind !== "book" && <Stars n={s.stars} size={13} className="mt-1.5" />}
                <span className="mt-1 max-w-[220px] text-center text-[13px] font-semibold leading-tight">
                  <span className="text-hint">{i + 1}.</span> {s.title}
                </span>
                <TagPill tag={s.tag} className="mt-1" />
                <span className="mt-0.5 text-center text-[12px] text-hint">{stepHint(s)}</span>
              </motion.button>
              </div>
            </div>
          )
        })}
        <div className="mt-2 grid h-12 w-12 place-items-center rounded-full bg-amber-400/15 text-amber-500">
          <Trophy size={22} />
        </div>
      </div>
    </section>
  )
}

function stepHint(s: StepView): string {
  if (s.state === "soon" || s.state === "locked" || s.state === "blocked") return s.why ?? ""
  if (s.kind === "lesson") return s.state === "done" ? "O'qildi" : "Dars"
  if (s.kind === "book") {
    const pages = s.to && s.to !== s.from ? `${s.from}–${s.to}-betlar` : `${s.from}-bet`
    return s.state === "done" ? `${pages} · bajarildi` : s.due ? `${pages} · ${dayText(s.due)}, ${hhmm(s.due)} gacha` : pages
  }
  const kind = s.mode === "cards" ? `${s.questions ?? 0} ta karta` : `${s.questions ?? 0} ta savol`
  const need = s.passPct > 0 ? ` · kerak ${s.passPct}%` : ""
  if (s.state === "done") return `${kind} · ${s.best}%`
  const tries = s.triesLeft >= 0 ? ` · ${s.triesLeft} urinish qoldi` : ""
  const got = s.tries > 0 || s.best > 0 ? ` · sizda ${s.best}%` : ""
  return kind + need + got + tries
}

/** Dars: matn, havola va "O'qidim" */
function LessonSheet({
  courseId,
  step,
  onClose,
  onDone,
}: {
  courseId: string
  step: StepView | null
  onClose: () => void
  onDone: (g?: CourseGain) => void
}) {
  const [busy, setBusy] = useState(false)
  const done = step?.state === "done"
  const read = async () => {
    if (!step) return
    if (done) return onClose()
    setBusy(true)
    try {
      const r = await api.readCourseLesson(courseId, step.id)
      haptic.success()
      onDone(r.course)
    } catch (e: any) {
      toast.error("Belgilab bo'lmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={!!step}
      onClose={onClose}
      title={step?.title}
      footer={
        <div className="flex gap-2">
          {step?.link && !step.mediaUrl && (
            <Button size="lg" variant="quiet" className="flex-1" onClick={() => openLink(step.link!)}>
              <ExternalLink size={18} /> Ochish
            </Button>
          )}
          <Button size="lg" className="flex-1" loading={busy} onClick={read}>
            {done ? "Yopish" : (
              <>
                <Check size={18} /> O'qidim
              </>
            )}
          </Button>
        </div>
      }
    >
      {step?.mediaUrl && (
        <button
          type="button"
          onClick={() => {
            haptic.select()
            openTgLink(step.mediaUrl!)
          }}
          className="mb-4 flex w-full items-center gap-3 rounded-card bg-pen p-4 text-left text-white shadow-card active:scale-[0.99]"
        >
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/20">
            {step.media?.kind === "video" ? <Play size={22} fill="currentColor" /> : step.media?.kind === "photo" ? <ImageIcon size={22} /> : <FileText size={22} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">
              {step.media?.kind === "video" ? "Videodarsni ko'rish" : step.media?.kind === "photo" ? (step.media.count ?? 0) > 1 ? `${step.media.count} ta rasmni ko'rish` : "Rasmni ko'rish" : step.media?.kind === "audio" ? "Audioni tinglash" : "Materialni ochish"}
            </span>
            <span className="block truncate text-[13px] text-white/80">{step.media?.title || "Kurs kanalida ochiladi"}</span>
          </span>
          <ExternalLink size={18} className="shrink-0 opacity-80" />
        </button>
      )}
      {step?.body ? (
        <Rich className="text-[15px] leading-relaxed">{step.body}</Rich>
      ) : (
        !step?.mediaUrl && <p className="text-hint">Havolani ochib, materialni ko'rib chiqing.</p>
      )}
      {step?.link && step.mediaUrl && (
        <button type="button" onClick={() => openLink(step.link!)} className="mt-3 flex items-center gap-1.5 text-[14px] font-medium text-pen">
          <ExternalLink size={15} /> Qo'shimcha havola
        </button>
      )}
      {step?.link && !step.mediaUrl && <p className="mt-3 break-all text-[13px] text-pen">{step.link}</p>}
      {step?.mediaUrl && step.state !== "done" && <p className="mt-4 text-[13px] text-hint">Ko'rib bo'lgach, shu yerga qaytib «O'qidim» ni bosing.</p>}
    </Sheet>
  )
}

/** /courses — o'quvchining barcha kurslari */
export function CoursesPage() {
  const role = useSession((s) => s.role)
  const [list, setList] = useState<CourseSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    api
      .getMyCourses()
      .then((r) => setList(r.courses))
      .catch((e) => setError(e?.message || "Xatolik"))
  }, [])
  const home = role === "teacher" ? "/teacher" : "/student"
  return (
    <Screen back={home} title="Kurslarim">
      {error ? (
        <EmptyState icon={<SearchX size={24} />} title="Yuklab bo'lmadi" text={error} />
      ) : !list ? (
        <PageSkeleton />
      ) : list.length === 0 ? (
        <EmptyState icon={<Route size={24} />} title="Hozircha kurs yo'q" text="O'qituvchingiz kurs e'lon qilganda guruhga xabar keladi." />
      ) : (
        <CourseCards list={list} />
      )}
    </Screen>
  )
}

/** Kurslar kartochkalari (bosh sahifa va /courses) */
export function CourseCards({ list }: { list: CourseSummary[] }) {
  const navigate = useNavigate()
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-[repeat(auto-fill,minmax(330px,1fr))]">
      {list.map((s) => {
        const pct = s.total ? Math.round((s.done / s.total) * 100) : 0
        return (
          <button
            key={s.course.id}
            type="button"
            onClick={() => {
              haptic.select()
              navigate(`/course/${s.course.id}`)
            }}
            className="block w-full rounded-card bg-card p-4 text-left shadow-card transition active:scale-[0.99]"
          >
            <div className="flex items-center gap-3">
              <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-[14px]", s.finished ? "bg-success/12 text-success" : "bg-pen-soft text-pen")}>
                {s.finished ? <GraduationCap size={22} /> : <Route size={21} />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[16px] font-semibold tracking-[-0.01em]">{s.course.title}</div>
                <div className="truncate text-[13px] text-hint">
                  {s.finished ? "Tugatilgan 🎓" : s.next ? `Navbatdagi: ${s.next}` : `${s.total} ta bosqich`}
                </div>
              </div>
              {s.done === 0 && !s.finished ? (
                <Badge tone="primary">Yangi</Badge>
              ) : (
                <span className="flex items-center gap-1 text-[14px] font-semibold text-amber-500">
                  <Star size={14} className="fill-amber-400 text-amber-400" /> {s.stars}
                </span>
              )}
            </div>
            <div className="mt-3 flex items-center gap-2.5">
              <Progress value={pct} tone={s.finished ? "success" : "primary"} className="h-2" />
              <span className="tabular shrink-0 text-[13px] font-semibold text-hint">
                {s.done}/{s.total}
              </span>
            </div>
          </button>
        )
      })}
    </div>
  )
}

/** Mashq/kartalar natijasidagi kurs kartasi: o'tdimi, yulduzlar, keyingi bosqich */
export function CourseGainCard({ gain }: { gain: CourseGain }) {
  const navigate = useNavigate()
  const ok = gain.passed
  return (
    <section className={cn("rounded-card p-4 shadow-card", ok ? "bg-success/10" : "bg-card")}>
      <div className="flex items-start gap-3">
        <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-[14px]", ok ? "bg-success text-white" : "bg-warning/14 text-warning")}>
          {gain.finished ? <GraduationCap size={22} /> : ok ? <Check size={22} strokeWidth={2.6} /> : <Route size={21} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-hint">Kurs · {gain.title}</p>
          <p className="mt-0.5 text-[16px] font-bold leading-snug">
            {gain.finished
              ? `Kurs tugatildi! ${gain.place ? `${gain.place}-bo'lib 🎓` : "🎓"}`
              : ok
                ? "Bosqich o'tildi!"
                : `O'tish uchun ${gain.passPct}% kerak`}
          </p>
          {ok && gain.stars ? <Stars n={gain.stars} size={16} className="mt-1" /> : null}
          <p className="mt-1 text-[13px] text-hint">
            {gain.next
              ? `🔓 Ochildi: ${gain.next}`
              : !ok && gain.triesLeft >= 0
                ? gain.triesLeft > 0
                  ? `Yana ${gain.triesLeft} ta urinish qoldi — xatolarni ko'rib, qayta ishlang.`
                  : "Urinishlar tugadi. O'qituvchi qo'shimcha urinish berishi mumkin."
                : !ok
                  ? "Xatolarni ko'rib chiqing va qayta ishlang — urinishlar cheklanmagan."
                  : `${gain.done}/${gain.total} bosqich bajarildi`}
          </p>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant={ok ? "primary" : "quiet"} className="flex-1" onClick={() => navigate(`/course/${gain.courseId}`)}>
          <Route size={17} /> {gain.next ? "Keyingi bosqich" : "Kurs yo'li"}
        </Button>
      </div>
    </section>
  )
}
