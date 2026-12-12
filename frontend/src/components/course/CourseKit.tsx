import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { m as motion } from "motion/react"
import { BookOpen, Check, ChevronLeft, GraduationCap, ListChecks, Lock, Radio, Route, Sparkles, Unlock, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, Input } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { haptic } from "@/lib/telegram"
import type { CourseSummary, Group } from "@/lib/types"
import { cn } from "@/lib/utils"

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
export function CourseCard({ s, group, onClick }: { s: CourseSummary; group?: string; onClick: () => void }) {
  const c = s.course
  const steps = c.steps ?? []
  const lessons = steps.filter((x) => x.kind === "lesson").length
  const tasks = steps.length - lessons
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.985 }}
      onClick={() => {
        haptic.tap()
        onClick()
      }}
      className="flex w-full flex-col overflow-hidden rounded-card bg-card text-left shadow-card transition-shadow hover:shadow-float"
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
          <Chip icon={<ListChecks size={13} />}>{tasks} topshiriq</Chip>
          <Chip icon={c.sequential ? <Lock size={12} /> : <Unlock size={12} />}>{c.sequential ? "Bosqichma-bosqich" : "Erkin"}</Chip>
          {(c.linked?.length ?? 0) > 0 && <Chip icon={<Radio size={13} />}>+{c.linked!.length} kanal</Chip>}
        </div>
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
 * Yangi kurs: 1) guruh yoki kanal  2) nomi va tartibi  3) qanday boshlash (bo'sh yoki namunaviy).
 * groups bitta bo'lsa — 1-qadam o'tkazib yuboriladi.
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
  const usable = groups.filter((g) => g.subject)
  const [step, setStep] = useState(0)
  const [gid, setGid] = useState("")
  const [title, setTitle] = useState("")
  const [desc, setDesc] = useState("")
  const [seq, setSeq] = useState(true)
  const [start, setStart] = useState<Start>("empty")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    const pre = groupId ?? (usable.length === 1 ? usable[0].id : "")
    setGid(pre)
    setStep(pre ? 1 : 0)
    setTitle("")
    setDesc("")
    setSeq(true)
    setStart("empty")
    setBusy(false)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const g = groups.find((x) => x.id === gid)
  const first = groupId || usable.length === 1 ? 1 : 0

  const create = async () => {
    setBusy(true)
    try {
      const s = start === "sample" ? await api.createSampleCourse(gid) : await api.createCourse(gid, { title: title.trim(), desc: desc.trim(), sequential: seq })
      if (start === "sample" && title.trim()) {
        await api.saveCourse(s.course.id, { title: title.trim(), desc: desc.trim() || undefined, sequential: seq }).catch(() => {})
      }
      haptic.success()
      toast.success("Kurs yaratildi", start === "sample" ? "Namunani ko'rib chiqing va moslang" : "Endi bosqichlarni qo'shing")
      onClose()
      navigate(`/teacher/course/${s.course.id}`)
    } catch (e: any) {
      toast.error("Kurs yaratilmadi", e?.message)
      setBusy(false)
    }
  }

  const titles = ["Qaysi guruh yoki kanal uchun?", "Kurs haqida", "Qanday boshlaymiz?"]
  const canNext = step === 0 ? !!gid : step === 1 ? title.trim().length > 0 || start === "sample" : true

  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      title={titles[step]}
      description={g && step > 0 ? `${g.kind === "channel" ? "Kanal" : "Guruh"}: ${g.name} · ${g.subject}` : undefined}
      footer={
        <div className="flex gap-2">
          {step > first && (
            <Button size="lg" variant="quiet" className="w-auto px-4" aria-label="Orqaga" disabled={busy} onClick={() => setStep(step - 1)}>
              <ChevronLeft size={20} />
            </Button>
          )}
          {step < 2 ? (
            <Button size="lg" className="flex-1" disabled={!canNext} onClick={() => setStep(step + 1)}>
              Davom etish
            </Button>
          ) : (
            <Button size="lg" className="flex-1" disabled={start === "empty" && !title.trim()} loading={busy} onClick={create}>
              <Sparkles size={18} /> Kursni yaratish
            </Button>
          )}
        </div>
      }
    >
      <Dots n={3 - first} i={step - first} />
      {step === 0 && (
        <div className="mt-3 space-y-2">
          {groups.length === 0 && <p className="text-[14px] text-hint">Avval botni Telegram guruhingiz yoki kanalingizga admin qilib qo'shing.</p>}
          {groups.map((x) => {
            const on = x.id === gid
            return (
              <button
                key={x.id}
                type="button"
                disabled={!x.subject}
                onClick={() => {
                  haptic.select()
                  setGid(x.id)
                }}
                className={cn(
                  "flex w-full items-center gap-3 rounded-2xl border-2 p-3 text-left transition",
                  on ? "border-pen bg-pen-soft" : "border-line bg-card",
                  !x.subject && "opacity-50",
                )}
              >
                <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", on ? "bg-pen text-white" : "bg-raised text-hint")}>
                  {x.kind === "channel" ? <Radio size={19} /> : <Users size={19} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{x.name}</span>
                  <span className="block text-[13px] text-hint">
                    {x.kind === "channel" ? "Kanal" : `${x.students} o'quvchi`} · {x.subject || "avval fanini tanlang"}
                  </span>
                </span>
                {on && <Check size={20} className="text-pen" />}
              </button>
            )
          })}
        </div>
      )}
      {step === 1 && (
        <div className="mt-3 space-y-4">
          <Field label="Kurs nomi">
            <Input autoFocus value={title} maxLength={120} placeholder={`Masalan: ${g?.subject || "Fizika"} — 0 dan boshlab`} onChange={(e) => setTitle(e.target.value)} />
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
        <div className="mt-3 space-y-2">
          <Choice
            wide
            on={start === "empty"}
            onClick={() => setStart("empty")}
            icon={<Route size={20} />}
            title="Bo'sh kurs"
            text="Darslar, testlar va kartalarni o'zingiz qo'shasiz"
          />
          <Choice
            wide
            on={start === "sample"}
            onClick={() => setStart("sample")}
            icon={<Sparkles size={20} />}
            title="Namunaviy kurs bilan"
            text="Tayyor 7 bosqich: 3 dars, kartalar, 3 test (7 xil savol turi). Keyin o'zingizga moslaysiz"
          />
          {start === "empty" && !title.trim() && <p className="px-1 text-[13px] text-warning">Orqaga qaytib kurs nomini yozing.</p>}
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
