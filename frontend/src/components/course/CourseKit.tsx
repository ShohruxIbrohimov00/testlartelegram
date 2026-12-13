import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { m as motion } from "motion/react"
import { BookOpen, CalendarDays, Check, ChevronLeft, GraduationCap, Library, ListChecks, Lock, Radio, Route, Sparkles, Unlock, Users } from "lucide-react"
import { DayPicker } from "@/components/course/DayPicker"
import { NextLessonLine } from "@/components/course/HubKit"
import { Button } from "@/components/ui/button"
import { Field, Input } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { ChoiceChips } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { TimeInput } from "@/components/ui/datetime"
import * as api from "@/lib/api"
import { haptic } from "@/lib/telegram"
import type { CourseSummary, Group } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useBilling } from "@/store/billing"
import { nextLesson } from "@/lib/week"

/** Kurs muqovasi rangi: kurs ID sidan doimiy tanlanadi */
const TONES = [
  "from-indigo-500 via-violet-500 to-fuchsia-500",
  "from-sky-500 via-blue-600 to-indigo-600",
  "from-emerald-500 via-teal-500 to-cyan-600",
  "from-amber-500 via-orange-500 to-rose-500",
  "from-rose-500 via-pink-500 to-purple-600",
  "from-slate-600 via-slate-700 to-indigo-800",
]

export function courseTone(id: string) {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return TONES[h % TONES.length]
}

/** Kurs kartasi: muqova, holat, bosqichlar tarkibi va natijalar */
export function CourseCard({
  s,
  group,
  onClick,
  onTab,
}: {
  s: CourseSummary
  group?: string
  onClick: () => void
  /** Kurs ichidagi bo'limga to'g'ridan-to'g'ri o'tish (bosh sahifa) */
  onTab?: (tab: "schedule" | "books" | "exams" | "students") => void
}) {
  const c = s.course
  const steps = c.steps ?? []
  const lessons = steps.filter((x) => x.kind === "lesson").length
  const tasks = steps.length - lessons
  const next = nextLesson(s.lessons)
  const card = (
    <motion.button
      type="button"
      whileTap={{ scale: 0.985 }}
      onClick={() => {
        haptic.tap()
        onClick()
      }}
      className={cn("flex w-full flex-1 flex-col overflow-hidden bg-card text-left", !onTab && "rounded-card shadow-card transition-shadow hover:shadow-float")}
    >
      <div className={cn("relative h-[92px] w-full bg-gradient-to-br p-4 text-white", courseTone(c.id))}>
        <Route size={86} strokeWidth={1.2} className="absolute -right-3 -top-2 opacity-20" />
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide backdrop-blur",
            c.published ? "bg-white/25" : "bg-black/25",
          )}
        >
          {c.published ? (
            <>
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" /> E'lon qilingan
            </>
          ) : (
            "Qoralama"
          )}
        </span>
        <div className="mt-2 line-clamp-1 text-[19px] font-bold leading-tight">{c.title}</div>
      </div>
      <div className="flex w-full flex-1 flex-col gap-2.5 p-4 [&>:last-child]:mt-auto">
        {(group || c.desc) && <p className="line-clamp-1 text-[13px] text-hint">{group ?? c.desc}</p>}
        <div className="flex flex-wrap gap-1.5 text-[12px] font-semibold">
          <Chip icon={<BookOpen size={13} />}>{lessons} dars</Chip>
          <Chip icon={<ListChecks size={13} />}>{tasks} test</Chip>
          <Chip icon={c.sequential ? <Lock size={12} /> : <Unlock size={12} />}>{c.sequential ? "Bosqichma-bosqich" : "Erkin"}</Chip>
          {(c.linked?.length ?? 0) > 0 && <Chip icon={<Radio size={13} />}>Guruh + kanal</Chip>}
          {(s.books ?? 0) > 0 && <Chip icon={<Library size={13} />}>{s.books} kitob</Chip>}
        </div>
        {next && <NextLessonLine o={next} className="text-[14px] font-semibold text-pen" />}
        {!c.published && (
          <p className="border-t border-line pt-2.5 text-[13px] font-semibold text-pen">
            {steps.length === 0 ? "Keyingi qadam: birinchi bosqichni qo'shing" : "Tayyor bo'lsa — ochib, e'lon qiling"}
          </p>
        )}
        {c.published && (
          <div className="flex items-center gap-4 border-t border-line pt-2.5 text-[13px] text-hint">
            <span className="flex items-center gap-1">
              <Users size={14} /> <b className="text-ink tabular">{s.started ?? 0}</b> boshlagan
            </span>
            <span className="flex items-center gap-1">
              <GraduationCap size={14} /> <b className="text-ink tabular">{s.finishers ?? 0}</b> tugatgan
            </span>
            <span className="ml-auto tabular">o'rtacha {s.avgPct ?? 0}%</span>
          </div>
        )}
      </div>
    </motion.button>
  )
  if (!onTab) return card
  const quick = [
    { tab: "schedule", icon: CalendarDays, label: "Jadval", n: 0 },
    { tab: "books", icon: BookOpen, label: "Vazifa", n: s.homework ?? 0 },
    { tab: "exams", icon: ListChecks, label: "Imtihon", n: 0 },
    { tab: "students", icon: Users, label: "O'quvchi", n: s.pending ?? 0 },
  ] as const
  return (
    <div className="flex flex-col overflow-hidden rounded-card bg-card shadow-card">
      {card}
      <div className="grid grid-cols-4 border-t border-line">
        {quick.map(({ tab, icon: Icon, label, n }) => (
          <button
            key={tab}
            type="button"
            onClick={() => {
              haptic.tap()
              onTab(tab)
            }}
            className="flex flex-col items-center gap-1 py-2.5 text-[12px] font-semibold text-hint transition-colors hover:bg-raised hover:text-pen"
          >
            <span className="relative">
              <Icon size={19} />
              {n > 0 && <span className="tabular absolute -right-3 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-pen px-1 text-[10px] font-bold text-primary-fg">{n}</span>}
            </span>
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

function Chip({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-raised px-2.5 py-1 text-ink/80">
      {icon}
      {children}
    </span>
  )
}

type Start = "empty" | "sample"

/**
 * Yangi kurs: 1) guruh va/yoki kanal  2) nomi va tartibi  3) dars kunlari  4) qanday boshlash.
 * groups — faqat hali kursi yo'q chatlar: bitta guruh va kanal — bitta kurs.
 */
export function CreateCourseSheet({
  open,
  groups,
  groupId,
  onClose,
}: {
  open: boolean
  groups: Group[]
  groupId?: string
  onClose: () => void
}) {
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [group, setGroup] = useState("")
  const [channel, setChannel] = useState("")
  const [title, setTitle] = useState("")
  const [desc, setDesc] = useState("")
  const [seq, setSeq] = useState(true)
  const [days, setDays] = useState<number[]>([])
  const [time, setTime] = useState("14:00")
  const [dur, setDur] = useState(90)
  const [start, setStart] = useState<Start>("empty")
  const [busy, setBusy] = useState(false)
  // Obunada joy bor-yo'qligi boshidan aytiladi: hammasini to'ldirib bo'lgach rad javob chiqmasin
  const billing = useBilling((s) => s.view)
  const loadBilling = useBilling((s) => s.load)
  const full = (gid: string) => billing?.groups.find((g) => g.id === gid)?.canCourse === false
  const ok = (g: Group) => !!g.subject && !full(g.id)
  const blocked = groups.length > 0 && groups.every((g) => full(g.id))
  const chats = groups.filter((g) => g.kind !== "channel")
  const channels = groups.filter((g) => g.kind === "channel")

  useEffect(() => {
    if (!open) return
    void loadBilling()
    const pre = groups.find((g) => g.id === groupId && ok(g))
    const only = (list: Group[]) => (list.length === 1 && ok(list[0]) ? list[0].id : "")
    setGroup(pre ? (pre.kind === "channel" ? "" : pre.id) : only(chats))
    setChannel(pre?.kind === "channel" ? pre.id : "")
    setStep(0)
    setTitle("")
    setDesc("")
    setSeq(true)
    setDays([])
    setTime("14:00")
    setDur(90)
    setStart("empty")
    setBusy(false)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const gid = group || channel
  const g = groups.find((x) => x.id === gid)
  const ch = groups.find((x) => x.id === channel)

  const create = async () => {
    setBusy(true)
    try {
      const linked = group && channel ? [channel] : undefined
      const sample = start === "sample"
      const s = sample ? await api.createSampleCourse(gid) : await api.createCourse(gid, { title: title.trim(), desc: desc.trim(), sequential: seq, linked })
      const id = s.course.id
      // Kurs ochildi: quyidagilar o'tmay qolsa ham kurs sahifasida qo'lda to'g'rilanadi
      try {
        if (sample) await api.saveCourse(id, { title: title.trim() || undefined, desc: desc.trim() || undefined, sequential: seq, linked })
        if (days.length) await api.saveCourseSchedule(id, { lessons: [{ id: "", days, start: time, durationMin: dur }], remindMin: 30, notify: false })
        toast.success("Kurs yaratildi", sample ? "Namunani ko'rib chiqing va moslang" : "Endi bo'lim va darslarni qo'shing")
      } catch (e) {
        toast.warning("Kurs yaratildi, lekin sozlamalarning bir qismi saqlanmadi", (e as Error).message)
      }
      haptic.success()
      onClose()
      navigate(`/teacher/course/${id}`)
    } catch (e) {
      toast.error("Kurs yaratilmadi", (e as Error).message)
      setBusy(false)
    }
  }

  const titles = ["Kurs qayerda o'tadi?", "Kurs haqida", "Dars kunlari", "Qanday boshlaymiz?"]
  const last = titles.length - 1
  const canNext = step === 0 ? !!gid && !full(gid) : step === 1 ? title.trim().length > 0 : step === 2 ? !days.length || !!time : true

  const pick = (list: Group[], value: string, set: (v: string) => void) =>
    list.map((x) => {
      const on = x.id === value
      return (
        <button
          key={x.id}
          type="button"
          aria-pressed={on}
          disabled={!ok(x)}
          onClick={() => {
            haptic.select()
            set(on ? "" : x.id)
          }}
          className={cn("flex w-full items-center gap-3 rounded-2xl border-2 p-3 text-left transition", on ? "border-pen bg-pen-soft" : "border-line bg-card", !ok(x) && "opacity-50")}
        >
          <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", on ? "bg-pen text-white" : "bg-raised text-hint")}>{x.kind === "channel" ? <Radio size={19} /> : <Users size={19} />}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{x.name}</span>
            <span className="block text-[13px] text-hint">
              {x.kind === "channel" ? "Kanal" : `${x.students} o'quvchi`} · {full(x.id) ? "obunada joy yo'q" : x.subject || "avval fanini tanlang"}
            </span>
          </span>
          {on && <Check size={20} className="text-pen" />}
        </button>
      )
    })

  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      title={blocked ? "Obunada yangi kursga joy yo'q" : titles[step]}
      description={g && step > 0 ? [g.name, ch && ch !== g ? ch.name : ""].filter(Boolean).join(" + ") : undefined}
      footer={
        blocked ? (
          <Button
            size="lg"
            onClick={() => {
              onClose()
              navigate("/teacher/billing")
            }}
          >
            Tariflarni ko'rish
          </Button>
        ) : (
        <div className="flex gap-2">
          {step > 0 && (
            <Button size="lg" variant="quiet" className="w-auto px-4" aria-label="Orqaga" disabled={busy} onClick={() => setStep(step - 1)}>
              <ChevronLeft size={20} />
            </Button>
          )}
          {step < last ? (
            <Button size="lg" className="flex-1" disabled={!canNext} onClick={() => setStep(step + 1)}>
              {step === 2 && !days.length ? "Keyinroq belgilayman" : "Davom etish"}
            </Button>
          ) : (
            <Button size="lg" className="flex-1" loading={busy} onClick={create}>
              <Sparkles size={18} /> Kursni yaratish
            </Button>
          )}
        </div>
        )
      }
    >
      {blocked && (
        <p className="pb-2 text-[15px] leading-snug text-hint">
          {billing?.courseMax ? `Obunangiz ${billing.courseMax} ta kurs uchun, ${billing.courseUsed} tasi ochilgan. Yana kurs ochish uchun kattaroq tarif tanlang.` : "Kurs ochish uchun avval tarif tanlang. Oldingi kurs va natijalar joyida turadi."}
        </p>
      )}
      {!blocked && <Dots n={titles.length} i={step} />}
      {!blocked && step === 0 && (
        <div className="mt-3 space-y-5">
          {!!billing?.courseMax && (
            <p className="rounded-2xl bg-pen-soft px-4 py-3 text-[14px] font-medium text-pen">{`Obunangizda ${billing.courseMax} ta kurs, yana ${Math.max(0, billing.courseMax - billing.courseUsed)} ta ochishingiz mumkin.`}</p>
          )}
          {groups.length === 0 && <p className="text-[14px] text-hint">Hamma guruh va kanallaringizda kurs bor. Yangi kurs uchun botni boshqa guruhga admin qilib qo'shing.</p>}
          {chats.length > 0 && (
            <div className="space-y-2">
              <h3 className="px-1 text-[13px] font-semibold text-hint">Guruh: savol-javob, muhokama, e'lonlar</h3>
              {pick(chats, group, setGroup)}
            </div>
          )}
          {channels.length > 0 && (
            <div className="space-y-2">
              <h3 className="px-1 text-[13px] font-semibold text-hint">Kanal: videodarslar va materiallar</h3>
              {pick(channels, channel, setChannel)}
            </div>
          )}
          {channels.length === 0 && groups.length > 0 && <p className="px-1 text-[13px] leading-snug text-hint">Videodarslar kanalingiz bo'lsa, botni unga ham admin qiling: kursga keyin ulab qo'yasiz.</p>}
        </div>
      )}
      {step === 1 && (
        <div className="mt-3 space-y-4">
          <Field label="Kurs nomi">
            <Input autoFocus value={title} maxLength={120} placeholder={`Masalan: ${g?.subject || "Fizika"} 0 dan boshlab`} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Tavsif (ixtiyoriy)">
            <Textarea rows={3} maxLength={1000} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Kurs kim uchun va nimani o'rgatadi" />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Choice on={seq} onClick={() => setSeq(true)} icon={<Lock size={19} />} title="Bosqichma-bosqich" text="Oldingisini o'tmaguncha keyingisi qulf" />
            <Choice on={!seq} onClick={() => setSeq(false)} icon={<Unlock size={19} />} title="Erkin" text="Hamma bosqich birdan ochiq" />
          </div>
        </div>
      )}
      {step === 2 && (
        <div className="mt-3 space-y-5">
          <p className="px-1 text-[14px] leading-snug text-hint">Uyga vazifa muddati shu jadvaldagi keyingi dars kuniga o'zi qo'yiladi.</p>
          <DayPicker value={days} onChange={setDays} />
          {days.length > 0 && (
            <>
              <Field label="Boshlanishi">
                <TimeInput value={time} onChange={setTime} />
              </Field>
              <Field label="Davomiyligi">
                <ChoiceChips options={[45, 60, 90, 120]} value={dur} onChange={setDur} render={(v) => `${v} daq`} />
              </Field>
            </>
          )}
        </div>
      )}
      {step === 3 && (
        <div className="mt-3 space-y-2">
          <Choice wide on={start === "empty"} onClick={() => setStart("empty")} icon={<Route size={20} />} title="Bo'sh kurs" text="Bo'lim, dars, test va kartalarni o'zingiz qo'shasiz" />
          <Choice
            wide
            on={start === "sample"}
            onClick={() => setStart("sample")}
            icon={<Sparkles size={20} />}
            title="Namunaviy kurs bilan"
            text="Tayyor 7 bosqich: 3 dars, kartalar, 3 test (7 xil savol turi). Keyin o'zingizga moslaysiz"
          />
        </div>
      )}
    </Sheet>
  )
}

function Dots({ n, i }: { n: number; i: number }) {
  if (n <= 1) return null
  return (
    <div className="flex gap-1.5">
      {Array.from({ length: n }, (_, k) => (
        <span key={k} className={cn("h-1.5 rounded-full transition-all", k === i ? "w-6 bg-pen" : k < i ? "w-3 bg-pen/50" : "w-3 bg-line")} />
      ))}
    </div>
  )
}

function Choice({
  on,
  onClick,
  icon,
  title,
  text,
  wide,
}: {
  on: boolean
  onClick: () => void
  icon: React.ReactNode
  title: string
  text: string
  wide?: boolean
}) {
  return (
    <button
      type="button"
      onClick={() => {
        haptic.select()
        onClick()
      }}
      className={cn(
        "rounded-2xl border-2 p-3 text-left transition",
        wide && "flex w-full items-center gap-3",
        on ? "border-pen bg-pen-soft" : "border-line bg-card",
      )}
    >
      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", on ? "bg-pen text-white" : "bg-raised text-hint", !wide && "mb-2")}>{icon}</span>
      <span className="block min-w-0">
        <span className="block text-[15px] font-semibold">{title}</span>
        <span className="block text-[12.5px] leading-snug text-hint">{text}</span>
      </span>
    </button>
  )
}
