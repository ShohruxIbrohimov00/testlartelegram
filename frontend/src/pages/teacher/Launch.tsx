import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { AlertTriangle, BookOpen, CalendarClock, Gift, GraduationCap, Library, Rocket, Route, Save, Zap } from "lucide-react"
import * as api from "@/lib/api"
import { Screen } from "@/components/Screen"
import { SubjectSheet } from "@/components/SubjectPicker"
import { Avatar } from "@/components/Avatar"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { Callout, EmptyState } from "@/components/ui/feedback"
import { Field, Input } from "@/components/ui/input"
import { Checkbox, Switch } from "@/components/ui/switch"
import { ChoiceChips, Tabs } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { fmtDateTime, fmtDeadline, hhmm, toLocalInput } from "@/lib/exam"
import { LIVE_SECONDS, liveCompatible } from "@/lib/live"
import type { Group, Test } from "@/lib/types"
import { cn } from "@/lib/utils"
import { FORMATS } from "@/lib/examFormats"
import { haptic } from "@/lib/telegram"
import { useDraft } from "@/store/draft"
import { useMyGroups } from "@/store/teacherData"
import { useTests } from "@/store/tests"
import { useBilling } from "@/store/billing"
import { courseChats, useMyCourses } from "@/components/course/CourseScope"

const DURATIONS = [10, 15, 20, 30, 45, 60, 90]
const DEADLINE_MAX_MS = 60 * 24 * 3600 * 1000

/** Standart muddat: ertaga 20:00 */
function defaultDeadline(): number {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  d.setHours(20, 0, 0, 0)
  return d.getTime()
}

export function Launch() {
  const course = useDraft((s) => s.course)
  return course && course.kind !== "exam" ? <CourseLaunch /> : <LaunchTest />
}

const PASS_CHOICES = [0, 50, 60, 70, 80, 90, 100]
const TRIES_CHOICES = [0, 1, 2, 3, 5]

/** Kurs topshirig'i: test kutubxonaga tushadi va kurs oxiriga qo'shiladi (o'tish foizi, urinishlar bilan) */
function CourseLaunch() {
  const navigate = useNavigate()
  const draft = useDraft()
  const course = draft.course!
  const isCards = draft.mode === "cards"
  const qCount = draft.questions.length
  const [pass, setPass] = useState(isCards ? 80 : 70)
  const [tries, setTries] = useState(0)
  const [busy, setBusy] = useState(false)
  const back = `/teacher/course/${course.id}`
  const bad = draft.mode === "sheet" || !!draft.format

  const save = async () => {
    setBusy(true)
    try {
      const t = {
        id: "",
        title: draft.title || (isCards ? "Flashcard" : "Test"),
        subject: "",
        groupIds: [course.groupId],
        questions: qCount,
        durationMin: 30,
        status: "draft",
        submitted: 0,
        total: 0,
        mode: draft.mode,
        antiCheat: false,
        library: true,
      } as Test
      const created = await api.createTest({ test: t, bank: draft.questions, draftId: draft.draftId ?? undefined, courseId: course.id, passPct: pass, maxTries: tries })
      useTests.setState((s) => ({
        tests: [{ ...created, mine: true }, ...s.tests.filter((x) => x.id !== created.id && x.id !== draft.draftId)],
        banks: { ...s.banks, [created.id]: draft.questions },
      }))
      toast.success("Kursga qo'shildi", t.title)
      navigate(back)
      setTimeout(draft.reset, 0)
    } catch (e: any) {
      toast.error("Qo'shib bo'lmadi", e?.message)
      setBusy(false)
    }
  }

  return (
    <Screen
      back="/teacher/edit"
      title="Kursga qo'shish"
      subtitle={`${draft.title || "Nomsiz"} · ${qCount} ta ${isCards ? "karta" : "savol"}`}
      bottom={
        <Button size="lg" disabled={bad || qCount === 0} loading={busy} onClick={save}>
          <Route size={19} /> «{course.title}» kursiga qo'shish
        </Button>
      }
    >
      {bad && <Callout tone="warning" icon={<AlertTriangle size={18} />}>Dasturga faqat savolli test yoki flashcard qo'shiladi. Imtihon uchun kursdagi «+ Imtihon» tugmasini bosing.</Callout>}
      <Field label="O'tish chegarasi" hint={isCards ? "O'rganilgan kartalar ulushi shunga yetsa, keyingi bosqich ochiladi." : "Eng yaxshi natija shu foizga yetsa, keyingi bosqich ochiladi. 0 — bir marta ishlash kifoya."}>
        <ChoiceChips options={PASS_CHOICES} value={pass} onChange={setPass} render={(v) => (v === 0 ? "Shartsiz" : `${v}%`)} />
      </Field>
      {!isCards && (
        <Field label="Urinishlar" hint="Tugasa, o'quvchi sizdan qo'shimcha urinish so'raydi (kurs sahifasida beriladi).">
          <ChoiceChips options={TRIES_CHOICES} value={tries} onChange={setTries} render={(v) => (v === 0 ? "Cheksiz" : String(v))} />
        </Field>
      )}
      <Callout icon={<BookOpen size={18} />}>O'quvchi uni faqat kursdagi navbati kelganda ochadi. Alohida xabar yuborilmaydi.</Callout>
    </Screen>
  )
}

function LaunchTest() {
  const navigate = useNavigate()
  const draft = useDraft()
  const groups = useMyGroups()
  const { loading: coursesLoading, courses, free } = useMyCourses()
  const billing = useBilling((s) => s.view)
  const addTest = useTests((s) => s.addTest)
  const bot = useTests((s) => s.botUsername)

  const isSheet = draft.mode === "sheet"
  const isCards = draft.mode === "cards"
  const qCount = isSheet ? draft.sheetKeys.length : draft.questions.length
  const exam = draft.mode === "questions" ? draft.format : null

  // Imtihon bitta kursga chiqariladi. Kurs ichidan kelinsa — o'sha kurs, ro'yxat ko'rsatilmaydi.
  const fixed = draft.course
  const [picked, setPicked] = useState(fixed?.id ?? "")
  const [duration, setDuration] = useState(exam && draft.examMinutes ? draft.examMinutes : 30)
  const [custom, setCustom] = useState(!!exam && !DURATIONS.includes(draft.examMinutes))
  const [antiCheat, setAntiCheat] = useState(!isSheet)
  // library — rasmiy o'tkazilmaydi, faqat guruh kutubxonasiga (mashq uchun)
  const [when, setWhen] = useState<"now" | "later" | "library">("now")
  // Jonli musobaqa: savollar hamma uchun bir vaqtda, har savolga taymer
  const [kind, setKind] = useState<"normal" | "live">("normal")
  const [liveSec, setLiveSec] = useState(20)
  const [liveNext, setLiveNext] = useState(false)
  const [liveRevealSec, setLiveRevealSec] = useState(6)
  const [liveInstant, setLiveInstant] = useState(true)
  const [liveAtOn, setLiveAtOn] = useState(false)
  const [liveAtLocal, setLiveAtLocal] = useState(() => toLocalInput(Date.now() + 10 * 60000))
  const [library, setLibrary] = useState(false)
  const [pickSubject, setPickSubject] = useState<Group | null>(null)
  const [local, setLocal] = useState(() => toLocalInput(Date.now() + 60 * 60000))
  // Oddiy test qanday yopiladi: hamma uchun bir vaqtda yoki muddatgacha (har kim o'zi boshlaydi)
  const [limit, setLimit] = useState<"together" | "deadline">("together")
  const [deadlineLocal, setDeadlineLocal] = useState(() => toLocalInput(defaultDeadline()))
  const [loading, setLoading] = useState<"start" | "draft" | null>(null)

  if (qCount === 0)
    return (
      <Screen back="/teacher">
        <EmptyState
          title="Avval test yarating"
          text="Hali savollar yo'q."
          action={<Button onClick={() => navigate("/teacher/new")}>Test yaratish</Button>}
        />
      </Screen>
    )

  const targets = [
    ...courses.map((s) => ({ id: s.course.id, title: s.course.title, chats: courseChats(s), course: true })),
    // Kursi hali ochilmagan guruhda ham test o'tkazish to'xtab qolmasin
    ...(fixed ? [] : free.map((g) => ({ id: g.id, title: g.name, chats: [g.id], course: false }))),
  ]
  const target = targets.find((t) => t.id === picked) ?? (!fixed && targets.length === 1 ? targets[0] : undefined)
  const main = groups.find((g) => g.id === target?.chats[0])
  const subject = main?.subject ?? ""
  // Ulangan kanal: fani bir xil va obunaga kirgan bo'lsa qo'shiladi, aks holda imtihon chiqishini to'xtatib qo'ymasin
  const covered = (id: string) => !billing || billing.groups.some((g) => g.id === id && (g.mine || g.byOther))
  const chosen = main ? [main, ...groups.filter((g) => g.id !== main.id && target!.chats.includes(g.id) && g.subject === subject && covered(g.id))] : []
  const selected = subject ? chosen.map((g) => g.id) : []
  const skipped = groups.filter((g) => target?.chats.includes(g.id) && !chosen.includes(g))
  const pick = (id: string) => {
    haptic.select()
    setPicked(id)
    const g = groups.find((x) => x.id === targets.find((t) => t.id === id)?.chats[0])
    if (g && !g.subject) setPickSubject(g)
  }
  const home = target?.course ? `/teacher/course/${target.id}` : "/teacher"
  const canLive = draft.mode === "questions" && !exam
  const isLive = canLive && kind === "live"
  // Jonli musobaqaga kirmaydigan birinchi savol (yozma, juftlash va h.k.)
  const badLive = isLive ? draft.questions.findIndex((q) => !liveCompatible(q)) : -1
  const canLibrary = !isSheet && !exam
  const onlyLibrary = when === "library" && !isLive
  const totalStudents = chosen.reduce((s, g) => s + g.students, 0)
  const safeDuration = Math.max(5, Math.min(exam ? 300 : 180, Number.isFinite(duration) ? duration : 30))

  const liveAtMs = new Date(liveAtLocal).getTime()
  const liveAtOk = !isLive || !liveAtOn || (Number.isFinite(liveAtMs) && liveAtMs > Date.now() + 60000)
  const scheduledMs = new Date(local).getTime()
  const laterOk = Number.isFinite(scheduledMs) && scheduledMs > Date.now()
  const startMs = when === "later" ? scheduledMs : Date.now()
  const useDeadline = !isCards && !isLive && !onlyLibrary && limit === "deadline"
  const deadlineMs = new Date(deadlineLocal).getTime()
  const deadlineErr = !useDeadline
    ? null
    : !Number.isFinite(deadlineMs) || deadlineMs < startMs + safeDuration * 60000
      ? `Muddat boshlanishdan kamida ${safeDuration} daqiqa keyin bo'lishi kerak.`
      : deadlineMs > startMs + DEADLINE_MAX_MS
        ? "Muddat ko'pi bilan 60 kun."
        : null
  const closes = useDeadline
    ? Number.isFinite(deadlineMs)
      ? fmtDeadline(deadlineMs)
      : "—"
    : Number.isFinite(startMs)
      ? hhmm(new Date(startMs + safeDuration * 60000))
      : "—"

  const base = (): Omit<Test, "id"> => ({
    title: draft.title || "Nomsiz test",
    // Server fanni guruhlardan oladi
    subject,
    groupIds: selected,
    questions: qCount,
    durationMin: safeDuration,
    status: "draft",
    submitted: 0,
    total: totalStudents,
    mode: draft.mode,
    antiCheat: isSheet || isCards ? false : antiCheat,
    library: canLibrary && (onlyLibrary || library),
    live: isLive,
    liveSec: isLive ? liveSec : undefined,
    liveNext: isLive ? liveNext : undefined,
    liveRevealSec: isLive && liveNext ? liveRevealSec : undefined,
    liveInstant: isLive ? liveInstant : undefined,
    liveStartAt: isLive && liveAtOn ? liveAtMs : undefined,
    deadlineAt: useDeadline ? deadlineMs : undefined,
    format: exam ?? undefined,
    sections: exam ? draft.sections : undefined,
    track: exam === "ielts" && draft.track ? draft.track : undefined,
    catalogId: draft.catalogId ?? undefined,
    booklet: exam && draft.booklet.length ? draft.booklet : undefined,
  })

  const payload = () => ({
    bank: isSheet ? undefined : draft.questions,
    sheet: isSheet ? { imageUrl: draft.sheetImage, keys: draft.sheetKeys } : undefined,
  })

  const finishUp = (to: string) => {
    navigate(to)
    setTimeout(draft.reset, 0)
  }

  const saveDraft = async () => {
    setLoading("draft")
    try {
      const { bank, sheet } = payload()
      await addTest({ ...base(), id: "" } as Test, bank, sheet, draft.draftId ?? undefined)
      toast.success("Qoralamaga saqlandi")
      finishUp(target?.course ? `${home}?tab=library` : home)
    } catch (e: any) {
      toast.error("Saqlab bo'lmadi", e?.message)
      setLoading(null)
    }
  }

  const start = async () => {
    if (onlyLibrary) return addToLibrary()
    setLoading("start")
    try {
      const { bank, sheet } = payload()
      const t: Test = {
        ...base(),
        id: "",
        status: when === "now" || (isLive && liveAtOn) ? "active" : "scheduled",
        startedAt: when === "now" || (isLive && liveAtOn) ? Date.now() : undefined,
        scheduledAt: when === "later" && !(isLive && liveAtOn) ? scheduledMs : undefined,
        closesAt: useDeadline ? undefined : closes,
      } as Test
      const created = await addTest(t, bank, sheet, draft.draftId ?? undefined)
      if (isLive && liveAtOn) toast.success("Musobaqa ochildi", `O'quvchilar kirib turadi, ${fmtDateTime(liveAtMs)} da o'zi boshlanadi`)
      else if (when === "now" && isLive) toast.success("Musobaqa ochildi", "O'quvchilar kirib turibdi — tayyor bo'lsangiz boshlang")
      else if (when === "now") toast.success("Test boshlandi", "O'quvchilarga xabar yuborildi")
      else toast.success("Test rejalashtirildi", fmtDateTime(scheduledMs))
      finishUp(when !== "now" && !(isLive && liveAtOn) ? (target?.course ? `${home}?tab=exams` : home) : isLive ? `/teacher/live/${created.id}` : `/teacher/radar/${created.id}`)
    } catch (e: any) {
      toast.error("Testni boshlab bo'lmadi", e?.message)
      setLoading(null)
    }
  }

  // Faqat kutubxonaga: qoralama + library, guruhga "mashq qiling" xabari boradi
  const addToLibrary = async () => {
    setLoading("start")
    try {
      const { bank, sheet } = payload()
      await addTest({ ...base(), id: "", library: true } as Test, bank, sheet, draft.draftId ?? undefined)
      toast.success("Mashq uchun ochildi", "O'quvchilar istalgan vaqtda mashq qila oladi")
      finishUp(target?.course ? `${home}?tab=library` : home)
    } catch (e: any) {
      toast.error("Mashq uchun ochilmadi", e?.message)
      setLoading(null)
    }
  }

  const canStart = selected.length > 0 && (when !== "later" || laterOk || (isLive && liveAtOn)) && liveAtOk && badLive < 0 && !deadlineErr && !loading

  return (
    <Screen
      board
      back={draft.origin || (exam ? `/teacher/exam/${exam}` : "/teacher/edit")}
      title={fixed && !isCards ? "Imtihon o'tkazish" : "Boshlash"}
      subtitle={`${draft.title || "Nomsiz test"} · ${qCount} ta ${isCards ? "karta" : "savol"}`}
      bottom={
        <div className="flex gap-2">
          <Button
            size="lg"
            variant="quiet"
            className="w-auto shrink-0 px-4"
            aria-label="Qoralamaga saqlash"
            loading={loading === "draft"}
            disabled={!!loading}
            onClick={saveDraft}
          >
            <Save size={18} />
          </Button>
          <Button size="lg" className="flex-1" disabled={!canStart} loading={loading === "start"} onClick={start}>
            {onlyLibrary ? (
              <>
                <Library size={19} /> Mashq uchun ochish
              </>
            ) : when === "now" ? (
              <>
                {isLive ? <Zap size={19} /> : <Rocket size={19} />}{" "}
                {isCards ? "O'quvchilarga yuborish" : isLive ? "Musobaqani ochish" : "Testni boshlash"}
              </>
            ) : (
              <>
                <CalendarClock size={19} /> Rejalashtirish
              </>
            )}
          </Button>
        </div>
      }
    >
      {exam && (
        <div className={cn("rounded-card bg-gradient-to-br p-4 text-white shadow-card", FORMATS[exam].tone)}>
          <div className="text-[12px] font-semibold uppercase tracking-wider opacity-80">Imtihon formati</div>
          <div className="text-[18px] font-bold">{FORMATS[exam].name}</div>
          <div className="mt-1 text-[13px] opacity-90">
            {draft.sections.map((s) => `${s.title}${s.count ? ` (${s.count})` : ""}`).join(" · ")}
          </div>
        </div>
      )}

      {fixed ? (
        <Callout icon={<GraduationCap size={18} />}>
          «{fixed.title}» kursi{chosen.length ? `: ${totalStudents} ta o'quvchi` : ""}
          {main && !subject && (
            <button type="button" className="ml-1 font-semibold text-pen" onClick={() => setPickSubject(main)}>
              Avval fanni tanlang
            </button>
          )}
        </Callout>
      ) : (
        <Section title="Qaysi kursga?" footer={target && subject ? `${subject} · ${totalStudents} ta o'quvchi` : "Bitta kursni tanlang. Test fani kurs fanidan olinadi."}>
          {coursesLoading ? (
            <p className="p-4 text-sm text-hint">Yuklanmoqda...</p>
          ) : targets.length === 0 ? (
            <div className="p-5 text-center">
              <p className="text-sm text-hint">Hali kurs yo'q. Avval botni guruhingizga qo'shib, kurs oching.</p>
              <Link to="/teacher" className="mt-2 inline-block text-sm font-semibold text-pen">
                Kurs ochish
              </Link>
            </div>
          ) : (
            targets.map((t) => {
              const g = groups.find((x) => x.id === t.chats[0])
              return (
                <Row
                  key={t.id}
                  onClick={() => pick(t.id)}
                  highlight={target?.id === t.id}
                  leading={<Checkbox checked={target?.id === t.id} />}
                  title={t.title}
                  subtitle={!g?.subject ? <span className="font-medium text-warning">Fan tanlanmagan, bosib tanlang</span> : t.course ? g.subject : `${g.subject} · hali kurs ochilmagan`}
                />
              )
            })
          )}
        </Section>
      )}
      {skipped.length > 0 && subject && (
        <p className="px-1 text-[13px] leading-snug text-hint">{skipped.map((g) => `«${g.name}»`).join(", ")}ga yuborilmaydi: fani boshqa yoki obunaga kirmagan.</p>
      )}

      <SubNotice selected={selected} />

      {canLive && (
        <Section
          title="Test turi"
          footer={
            isLive
              ? "Savollar hammaga bir vaqtda chiqadi. Har savoldan keyin kim qaysi javobni tanlagani va top-5 ko'rinadi. Tez va to'g'ri javob — ko'proq ball."
              : "Har kim o'z tezligida ishlaydi: hamma birga yoki o'ziga qulay paytda, muddatgacha."
          }
        >
          <div className="space-y-3 p-3">
            <Tabs
              value={kind}
              onChange={(k) => {
                setKind(k)
                if (k === "live" && when === "library") setWhen("now")
              }}
              items={[
                { value: "normal", label: "Vaqtli test" },
                { value: "live", label: "Jonli musobaqa" },
              ]}
            />
            {isLive && (
              <Field label="Har savolga">
                <ChoiceChips options={LIVE_SECONDS} value={liveSec} onChange={setLiveSec} render={(s) => `${s} soniya`} />
              </Field>
            )}
            {isLive && (
              <div className="divide-y divide-line overflow-hidden rounded-2xl bg-raised">
                <div className="flex items-center justify-between gap-4 px-4 py-3">
                  <span className="text-[15px] font-medium">Keyingi savolga o'zi o'tsin</span>
                  <Switch checked={liveNext} onChange={setLiveNext} label="Keyingi savolga o'zi o'tsin" />
                </div>
                {liveNext && (
                  <div className="space-y-2 px-4 py-3">
                    <p className="text-[13px] text-hint">Natija necha soniya ko'rsatilsin</p>
                    <ChoiceChips options={[3, 5, 8, 12, 20]} value={liveRevealSec} onChange={setLiveRevealSec} render={(s) => `${s} s`} />
                  </div>
                )}
                <div className="flex items-center justify-between gap-4 px-4 py-3">
                  <span className="text-[15px] font-medium">To'g'ri/noto'g'ri darrov ko'rinsin</span>
                  <Switch checked={liveInstant} onChange={setLiveInstant} label="To'g'ri/noto'g'ri darrov ko'rinsin" />
                </div>
                <div className="flex items-center justify-between gap-4 px-4 py-3">
                  <span className="text-[15px] font-medium">Aniq soatda o'zi boshlansin</span>
                  <Switch checked={liveAtOn} onChange={setLiveAtOn} label="Aniq soatda o'zi boshlansin" />
                </div>
                {liveAtOn && (
                  <div className="px-4 py-3">
                    <Field
                      error={!liveAtOk ? "Vaqt kamida 1 daqiqa keyin bo'lishi kerak." : undefined}
                      hint="Kutish zali hozir ochiladi, o'quvchilar kirib turadi. Vaqti kelganda musobaqa o'zi boshlanadi."
                    >
                      <Input type="datetime-local" value={liveAtLocal} onChange={(e) => setLiveAtLocal(e.target.value)} aria-invalid={!liveAtOk} />
                    </Field>
                  </div>
                )}
              </div>
            )}
            {badLive >= 0 && (
              <Callout tone="warning" icon={<AlertTriangle size={18} />}>
                {badLive + 1}-savol jonli musobaqaga mos emas. Musobaqada faqat bitta yoki bir nechta javobli savollar bo'ladi.
              </Callout>
            )}
          </div>
        </Section>
      )}

      {!(isLive && liveAtOn) && (
      <Section title="Qachon?">
        <div className="space-y-3 p-3">
          <Tabs
            value={when}
            onChange={setWhen}
            items={[
              { value: "now", label: "Hozir" },
              { value: "later", label: "Keyinroq" },
              ...(canLibrary && !isLive && !fixed ? [{ value: "library" as const, label: "Faqat mashq" }] : []),
            ]}
          />
          {onlyLibrary && (
            <p className="px-1 text-[13px] leading-snug text-hint">
              Test rasmiy o'tkazilmaydi: o'quvchilar uni istalgan vaqtda mashq qiladi. Reytingga
              ta'sir qilmaydi.
            </p>
          )}
          {when === "later" && (
            <Field
              error={!laterOk ? "Boshlanish vaqti kelajakda bo'lishi kerak." : undefined}
              hint="Vaqti kelganda bot xabarni o'zi yuboradi."
            >
              <Input type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} aria-invalid={!laterOk} />
            </Field>
          )}
        </div>
      </Section>
      )}

      {canLibrary && !onlyLibrary && (
        <Section footer="Test yopilgach o'quvchilar uni istalgan vaqtda mashq qila oladi. Mashq natijasi reytingga ta'sir qilmaydi.">
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="flex items-center gap-2.5 font-medium">
              <BookOpen size={18} className="text-hint" /> Keyin mashq uchun ochiq qolsin
            </span>
            <Switch checked={library} onChange={setLibrary} label="Keyin mashq uchun ochiq qolsin" />
          </div>
        </Section>
      )}

      {!isCards && !onlyLibrary && !isLive && (
      <Section
        title="Qancha vaqt?"
        footer={
          useDeadline
            ? `O'quvchi ${closes} gacha o'ziga qulay paytda boshlaydi, boshlagach ${safeDuration} daqiqa vaqti bo'ladi. Muddatga 1 soat qolganda bot guruhga eslatadi.`
            : `Test ${closes} da hamma uchun bir vaqtda yopiladi.`
        }
      >
        <div className="space-y-3 p-3">
          <Tabs
            value={limit}
            onChange={setLimit}
            items={[
              { value: "together", label: "Hamma birga" },
              { value: "deadline", label: "Muddat bilan" },
            ]}
          />
          {useDeadline && (
            <Field label="Qachongacha?" error={deadlineErr ?? undefined}>
              <Input
                type="datetime-local"
                value={deadlineLocal}
                onChange={(e) => setDeadlineLocal(e.target.value)}
                aria-invalid={!!deadlineErr}
              />
            </Field>
          )}
          {useDeadline && <p className="px-1 text-[13px] font-semibold text-hint">Har kimga</p>}
          <ChoiceChips
            options={[...DURATIONS, -1]}
            value={custom ? -1 : safeDuration}
            onChange={(d) => {
              if (d === -1) setCustom(true)
              else {
                setCustom(false)
                setDuration(d)
              }
            }}
            render={(d) => (d === -1 ? "Boshqa" : `${d} daq`)}
          />
          {custom && (
            <Field hint={`5 dan ${exam ? 300 : 180} daqiqagacha`}>
              <Input
                type="number"
                inputMode="numeric"
                min={5}
                max={exam ? 300 : 180}
                autoFocus
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
              />
            </Field>
          )}
        </div>
      </Section>
      )}

      {!isCards && !onlyLibrary && !isLive && !exam && (
      <Section
        footer={
          isSheet
            ? "Javoblar varag'i rejimida savollar rasmda, shuning uchun aralashtirib bo'lmaydi."
            : "Har bir o'quvchida savol va variantlar tartibi har xil bo'ladi. Telegramdan chiqib ketish sanaladi."
        }
      >
        <div className="flex items-center justify-between gap-4 px-4 py-3">
          <span className="font-medium">Anti-cheat</span>
          <Switch checked={antiCheat && !isSheet} disabled={isSheet} onChange={setAntiCheat} label="Anti-cheat" />
        </div>
      </Section>
      )}

      {/* Guruhga tushadigan post — Telegram xabari ko'rinishida */}
      <section className="space-y-2">
        <h2 className="px-1 text-[13px] font-semibold text-hint">O'quvchilarga shunday xabar boradi</h2>
        <div className="rounded-card bg-[#a9c3d8] p-3 dark:bg-[#0f1a24]" style={{ backgroundImage: "radial-gradient(rgba(255,255,255,.12) 1px, transparent 1px)", backgroundSize: "14px 14px" }}>
          <div className="flex items-end gap-2">
            <Avatar name={bot || "Bot"} size={32} />
            <div className="max-w-[86%] rounded-[18px] rounded-bl-md bg-card px-3.5 pb-2 pt-2.5 text-[15px] leading-snug shadow-sm">
              <p className="text-[13px] font-semibold text-pen">{bot || "TestAI bot"}</p>
              <p className="mt-0.5 font-semibold">
                {onlyLibrary
                  ? `📚 Guruh kutubxonasiga yangi test: ${draft.title || "Nomsiz test"}`
                  : isLive
                    ? `⚡ Jonli musobaqa: ${draft.title || "Nomsiz test"}`
                    : isCards
                    ? `🃏 "${draft.title || "Flesh-kartalar"}": yangi kartalar to'plami`
                    : `🔥 "${draft.title || "Nomsiz test"}" bo'yicha test boshlandi!`}
              </p>
              <p className="mt-1.5">👥 {chosen.length ? chosen.map((g) => g.name).join(", ") : "Kurs tanlanmagan"}</p>
              {when === "later" && laterOk && <p>🗓 Boshlanish: {fmtDateTime(scheduledMs)}</p>}
              {useDeadline && <p>📅 Muddat: {closes} gacha</p>}
              {useDeadline && <p>⏳ Boshlagach {safeDuration} daqiqa vaqt beriladi</p>}
              {!isCards && !onlyLibrary && !isLive && !useDeadline && (
                <p>
                  ⏳ {safeDuration} daqiqa, {closes} da yopiladi
                </p>
              )}
              {isLive && <p>⏱ Har savolga {liveSec} soniya. Tez va to'g'ri javob — ko'proq ball</p>}
              {onlyLibrary && <p>Istalgan vaqtda mashq qiling — reytingga ta'sir qilmaydi</p>}
              <p>{isCards ? `🃏 ${qCount} ta karta` : `📝 ${qCount} ta savol`}</p>
              <p className="mt-1 text-right text-[11px] text-hint">{hhmm(new Date(startMs || Date.now()))}</p>
            </div>
          </div>
          <div className="ml-10 mt-1 max-w-[86%] rounded-xl bg-card/70 py-2 text-center text-sm font-semibold text-pen backdrop-blur">
            {onlyLibrary ? "Mashq qilish" : isLive ? "Musobaqaga kirish" : isCards ? "Kartalarni ochish" : "Testga kirish"}
          </div>
        </div>
      </section>

      <SubjectSheet group={pickSubject} open={!!pickSubject} onClose={() => setPickSubject(null)} />
    </Screen>
  )
}

/** Tanlangan guruh obunaga kirmagan bo'lsa ogohlantiradi (qoralama bepul) */
function SubNotice({ selected }: { selected: string[] }) {
  const view = useBilling((s) => s.view)
  if (!view) return null
  const off = view.groups.filter((g) => selected.includes(g.id) && !g.mine && !g.byOther)
  if (off.length === 0) return null
  // Guruh va uning kanali — bitta kurs
  const trial = off.every((g) => g.trialOpen) && new Set(off.map((g) => g.main)).size === 1
  if (trial)
    return (
      <Callout tone="success" icon={<Gift size={18} />}>
        Shu test bilan bir haftalik bepul muddat boshlanadi. Hech narsa to'lanmaydi.
      </Callout>
    )
  return (
    <Callout
      tone="warning"
      icon={<AlertTriangle size={18} />}
      action={
        <Link to="/teacher/billing" className="text-sm font-semibold">
          Obuna
        </Link>
      }
    >
      {off.map((g) => `«${g.name}»`).join(", ")} obunaga kirmagan, test o'tkazib bo'lmaydi. Qoralamaga saqlash mumkin.
    </Callout>
  )
}
