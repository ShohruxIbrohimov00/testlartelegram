import { useEffect, useMemo, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { create } from "zustand"
import { ChevronDown, FileAudio, ImagePlus, Mic, Plus, Trash2, X } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Button } from "@/components/ui/button"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Field, Input } from "@/components/ui/input"
import { ChoiceChips } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { FORMATS, SKILL_LABEL, examMax } from "@/lib/examFormats"
import { newId } from "@/lib/questions"
import { haptic } from "@/lib/telegram"
import type { ExamFormat, ExamSection, ExamSkill, Question } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useDraft } from "@/store/draft"

/** Javob turi (bo'lim bo'yicha) */
type KeyKind = "abcd" | "abcde" | "letters8" | "tfng" | "ynng" | "text"

const KIND_LABEL: Record<KeyKind, string> = {
  abcd: "A–D",
  abcde: "A–E",
  letters8: "A–H",
  tfng: "T / F / NG",
  ynng: "Y / N / NG",
  text: "Yozma",
}
const KIND_OPTS: Record<Exclude<KeyKind, "text">, string[]> = {
  abcd: ["A", "B", "C", "D"],
  abcde: ["A", "B", "C", "D", "E"],
  letters8: ["A", "B", "C", "D", "E", "F", "G", "H"],
  tfng: ["TRUE", "FALSE", "NOT GIVEN"],
  ynng: ["YES", "NO", "NOT GIVEN"],
}
const SHORT: Record<string, string> = { TRUE: "T", FALSE: "F", "NOT GIVEN": "NG", YES: "Y", NO: "N" }

interface BSection extends ExamSection {
  kind: KeyKind
  /** har savol: tanlov indeksi (string) yoki yozma javob (variantlar "/" bilan) */
  keys: string[]
  /** writing: topshiriqlar */
  tasks: { prompt: string; words: number }[]
}

interface Build {
  format: ExamFormat | null
  /** IELTS: "" — Academic, "general" — General Training */
  track: string
  title: string
  minutes: number
  booklet: string[]
  sections: BSection[]
  set: (p: Partial<Omit<Build, "set">>) => void
}

/** Quruvchi holati (Launch'dan orqaga qaytganda saqlanib qoladi) */
const useBuild = create<Build>((set) => ({ format: null, track: "", title: "", minutes: 0, booklet: [], sections: [], set: (p) => set(p) }))

function defaultKind(f: ExamFormat, s: ExamSection): KeyKind {
  if (s.skill === "listening") return "text"
  if (s.skill === "reading") return f === "ielts" ? "tfng" : "abcd"
  if (s.skill === "math" && s.module === 2) return "abcd"
  if (f === "cert" && /ochiq/i.test(s.title)) return "text"
  return "abcd"
}

function toBuild(f: ExamFormat, s: ExamSection): BSection {
  const tasks =
    s.skill === "writing"
      ? Array.from({ length: s.count || 1 }, (_, i) => ({ prompt: "", words: f === "ielts" ? (/1/.test(s.title) && i === 0 ? 150 : 250) : 150 }))
      : []
  return { ...s, kind: defaultKind(f, s), keys: Array(s.count).fill(""), tasks }
}

export function ExamBuilder() {
  const { format = "dtm" } = useParams() as { format: ExamFormat }
  const navigate = useNavigate()
  const b = useBuild()
  const draft = useDraft()
  const meta = FORMATS[format]
  const [loading, setLoading] = useState(b.format !== format)
  const [open, setOpen] = useState<string | null>(null)

  const loadTemplate = (track: string) =>
    api
      .getExamTemplates()
      .then((ts) => {
        const t = ts.find((x) => x.format === format && (x.track ?? "") === track) ?? ts.find((x) => x.format === format)
        if (!t) return
        b.set({ format, track, title: t.title, minutes: t.minutes, booklet: [], sections: t.sections.map((s) => toBuild(format, s)) })
        setOpen(t.sections[0]?.id ?? null)
      })
      .catch((e) => toast.error("Shablon yuklanmadi", e?.message))
      .finally(() => setLoading(false))
  useEffect(() => {
    if (b.format === format) return
    void loadTemplate("")
  }, [format]) // eslint-disable-line react-hooks/exhaustive-deps

  const problems = useMemo(() => sectionProblems(b.sections), [b.sections])

  if (!meta) return <EmptyState title="Noma'lum format" />
  if (loading)
    return (
      <Screen back="/teacher/new" title={meta.name}>
        <PageSkeleton />
      </Screen>
    )

  const upd = (i: number, p: Partial<BSection>) => b.set({ sections: b.sections.map((s, k) => (k === i ? { ...s, ...p } : s)) })
  const total = b.sections.reduce((s, x) => s + (x.skill === "writing" ? x.tasks.length : x.count), 0)
  const timed = format === "ielts" || format === "cefr" || format === "sat"
  // SAT: o'quvchi 2-modulning bitta variantini ishlaydi — qiyin variant vaqti qo'shilmaydi
  const sumMinutes = b.sections.reduce((s, x) => s + (x.route === "hard" && b.sections.some((y) => y.skill === x.skill && y.route === "easy") ? 0 : x.minutes || 0), 0)

  const next = () => {
    if (problems.length) {
      toast.error("Tekshiring", problems[0])
      setOpen(b.sections[problems.length ? b.sections.findIndex((s) => sectionProblems([s]).length > 0) : 0]?.id ?? null)
      return
    }
    const questions: Question[] = []
    const sections: ExamSection[] = []
    let num = 1
    for (const s of b.sections) {
      const { kind, keys, tasks, ...sec } = s
      if (s.skill === "writing") {
        tasks.forEach((t) => questions.push({ id: newId("w"), type: "essay", text: t.prompt.trim(), words: t.words, correct: -1 }))
        sections.push({ ...sec, count: tasks.length })
        num += tasks.length
        continue
      }
      if (s.skill === "speaking") {
        sections.push({ ...sec, count: 0 })
        continue
      }
      keys.slice(0, s.count).forEach((k) => {
        const text = `${num}-savol`
        if (kind === "text") {
          questions.push({
            id: newId("q"),
            type: "text",
            text,
            accept: k.split("/").map((x) => x.trim()).filter(Boolean),
            hint: "Javobni yozing",
            correct: -1,
          })
        } else {
          questions.push({ id: newId("q"), type: "single", text, options: KIND_OPTS[kind], correct: Number(k) })
        }
        num++
      })
      sections.push(sec)
    }
    haptic.success()
    draft.set({
      mode: "questions",
      title: b.title.trim() || meta.name,
      questions,
      format,
      sections,
      booklet: b.booklet,
      examMinutes: timed && sumMinutes ? sumMinutes : b.minutes,
      track: format === "ielts" ? b.track : "",
      catalogId: null,
      draftId: null,
      origin: null,
    })
    navigate("/teacher/launch")
  }

  return (
    <Screen back="/teacher/new" title={meta.name} subtitle={meta.scale}>
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start lg:gap-6 2xl:grid-cols-[460px_minmax(0,1fr)]">
      <div className="space-y-5 lg:sticky lg:top-6">
      <div className={cn("rounded-card bg-gradient-to-br p-5 text-white shadow-card", meta.tone)}>
        <div className="text-[13px] font-semibold opacity-80">Imtihon formati</div>
        <div className="mt-1 text-[22px] font-bold">{meta.name}</div>
        <div className="mt-1 text-sm opacity-90">{meta.sub}</div>
        <div className="mt-3 flex gap-4 text-sm tabular">
          <span>
            <b>{total}</b> savol
          </span>
          {(format === "dtm" || format === "cert") && (
            <span>
              Maks: <b>{format === "cert" ? 75 : examMax(b.sections)}</b> ball
            </span>
          )}
          <span>
            <b>{timed && sumMinutes ? sumMinutes : b.minutes}</b> daqiqa
          </span>
        </div>
      </div>

      <div className="space-y-4 rounded-card bg-card p-4 shadow-card">
        {format === "ielts" && (
          <Field label="IELTS turi" hint="General Training'da Reading jadvali boshqacha (bir xil band uchun ko'proq to'g'ri javob kerak)">
            <ChoiceChips
              options={["", "general"]}
              value={b.track}
              onChange={(t) => {
                if (t !== b.track) void loadTemplate(t)
              }}
              render={(t) => (t ? "General Training" : "Academic")}
            />
          </Field>
        )}
        {format === "sat" && (
          <p className="rounded-2xl bg-raised p-3 text-[13px] leading-snug text-hint">
            2-modul moslashuvchan: 1-modulda 60%+ to'g'ri — qiyin variant, aks holda — oson. O'quvchi faqat bittasini ishlaydi. Moslashuvsiz kerak bo'lsa,
            oson yoki qiyin bo'limdan birini o'chiring. Ball har bo'limda 200–800 (taxminiy, Rasch).
          </p>
        )}
        <Field label="Imtihon nomi">
          <Input value={b.title} onChange={(e) => b.set({ title: e.target.value })} maxLength={200} />
        </Field>
        {!timed && (
          <Field label="Vaqt (daqiqa)">
            <Input
              inputMode="numeric"
              value={b.minutes || ""}
              onChange={(e) => b.set({ minutes: Math.min(600, Number(e.target.value.replace(/\D/g, "")) || 0) })}
            />
          </Field>
        )}
        {!timed && <BookletEditor value={b.booklet} onChange={(booklet) => b.set({ booklet })} />}
      </div>
      </div>

      <div className="flex min-w-0 flex-col gap-5">
      <div className="space-y-2">
        <h2 className="px-1 text-[13px] font-semibold text-hint">Bo'limlar va javoblar kaliti</h2>
        {b.sections.map((s, i) => (
          <SectionCard
            key={s.id}
            offset={b.sections.slice(0, i).reduce((n, x) => n + (x.skill === "writing" ? x.tasks.length : x.skill === "speaking" ? 0 : x.count), 0)}
            format={format}
            s={s}
            open={open === s.id}
            onToggle={() => setOpen(open === s.id ? null : s.id)}
            onChange={(p) => upd(i, p)}
            onRemove={b.sections.length > 1 ? () => b.set({ sections: b.sections.filter((_, k) => k !== i) }) : undefined}
            problem={sectionProblems([s])[0]}
          />
        ))}
        <Button
          variant="quiet"
          className="w-full"
          onClick={() => {
            const skill: ExamSkill = format === "dtm" || format === "cert" ? "block" : format === "sat" ? "math" : "reading"
            const s = toBuild(format, { id: newId("s"), title: `${b.sections.length + 1}-bo'lim`, skill, count: 10, weight: 1 })
            b.set({ sections: [...b.sections, s] })
            setOpen(s.id)
          }}
        >
          <Plus size={17} /> Bo'lim qo'shish
        </Button>
      </div>

      <Button size="lg" onClick={next}>
        Davom etish — guruh va vaqt
      </Button>
      {problems.length > 0 && <p className="px-1 text-center text-[13px] text-hint">{problems.length} ta bo'limda kalit to'liq emas</p>}
      </div>
      </div>
    </Screen>
  )
}

function sectionProblems(ss: BSection[]): string[] {
  const out: string[] = []
  for (const s of ss) {
    if (s.skill === "speaking") continue
    if (s.skill === "writing") {
      if (!s.tasks.length || s.tasks.some((t) => !t.prompt.trim())) out.push(`«${s.title}»: topshiriq matnini yozing`)
      continue
    }
    if (s.count < 1) out.push(`«${s.title}»: savollar soni 0`)
    else if (s.keys.slice(0, s.count).some((k) => k === "")) out.push(`«${s.title}»: javoblar kaliti to'liq emas`)
  }
  return out
}

function SectionCard({
  offset,
  format,
  s,
  open,
  onToggle,
  onChange,
  onRemove,
  problem,
}: {
  offset: number
  format: ExamFormat
  s: BSection
  open: boolean
  onToggle: () => void
  onChange: (p: Partial<BSection>) => void
  onRemove?: () => void
  problem?: string
}) {
  const filled = s.skill === "writing" ? s.tasks.filter((t) => t.prompt.trim()).length : s.keys.slice(0, s.count).filter((k) => k !== "").length
  const of = s.skill === "writing" ? s.tasks.length : s.count
  const weighted = format === "dtm" || format === "cert"
  const timed = format === "ielts" || format === "cefr" || format === "sat"
  const setCount = (n: number) => {
    const c = Math.max(0, Math.min(200, n))
    const keys = s.keys.slice(0, c)
    while (keys.length < c) keys.push("")
    onChange({ count: c, keys })
  }
  return (
    <section className="overflow-hidden rounded-card bg-card shadow-card">
      <button className="flex w-full items-center gap-3 p-4 text-left" onClick={onToggle}>
        <span
          className={cn(
            "grid h-10 w-10 shrink-0 place-items-center rounded-full text-[13px] font-bold",
            problem ? "bg-raised text-hint" : "bg-success/15 text-success",
          )}
        >
          {s.skill === "speaking" ? <Mic size={17} /> : `${filled}/${of}`}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{s.title}</span>
          <span className="block text-[13px] text-hint">
            {SKILL_LABEL[s.skill]}
            {s.skill !== "writing" && s.skill !== "speaking" && ` · ${s.count} savol · ${KIND_LABEL[s.kind]}`}
            {weighted && s.weight ? ` · ${s.weight} ball` : ""}
            {timed && s.minutes ? ` · ${s.minutes} daq` : ""}
          </span>
        </span>
        <ChevronDown size={18} className={cn("shrink-0 text-hint transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-4 border-t border-line p-4">
          <Field label="Bo'lim nomi">
            <Input value={s.title} onChange={(e) => onChange({ title: e.target.value })} maxLength={80} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            {s.skill !== "writing" && s.skill !== "speaking" && (
              <Field label="Savollar soni">
                <Input inputMode="numeric" value={s.count || ""} onChange={(e) => setCount(Number(e.target.value.replace(/\D/g, "")) || 0)} />
              </Field>
            )}
            {weighted && (
              <Field label="Bir savol bali">
                <Input
                  inputMode="decimal"
                  value={s.weight ?? ""}
                  onChange={(e) => onChange({ weight: Number(e.target.value.replace(",", ".")) || 0 })}
                />
              </Field>
            )}
            {timed && (
              <Field label="Vaqt (daqiqa)">
                <Input
                  inputMode="numeric"
                  value={s.minutes || ""}
                  onChange={(e) => onChange({ minutes: Math.min(240, Number(e.target.value.replace(/\D/g, "")) || 0) })}
                />
              </Field>
            )}
          </div>

          {s.skill === "listening" && <AudioField value={s.audio} onChange={(audio) => onChange({ audio })} />}
          {(s.skill === "reading" || s.skill === "rw" || s.skill === "math") && (
            <Field label={s.skill === "reading" ? "Matn (passage)" : "Savollar matni (ixtiyoriy)"} hint="O'quvchi ekranining chap tomonida ko'rinadi">
              <Textarea rows={6} value={s.passage ?? ""} onChange={(e) => onChange({ passage: e.target.value })} placeholder="Reading matnini shu yerga joylang" />
            </Field>
          )}
          {s.skill !== "writing" && s.skill !== "speaking" && (
            <Field label="Topshiriq va savollar matni (ixtiyoriy)" hint="Masalan: «Questions 1–10. Complete the form. Write NO MORE THAN TWO WORDS.»">
              <Textarea rows={3} value={s.intro ?? ""} onChange={(e) => onChange({ intro: e.target.value })} />
            </Field>
          )}

          {s.skill === "writing" && <TasksEditor s={s} onChange={onChange} />}
          {s.skill === "speaking" && (
            <>
              <Field label="Speaking savollari" hint="O'quvchi imtihondan keyin botga ovozli javob yuboradi — bot shu savollarni ko'rsatadi">
                <Textarea
                  rows={4}
                  value={s.intro ?? ""}
                  onChange={(e) => onChange({ intro: e.target.value })}
                  placeholder={"Part 1: Tell me about your hometown.\nPart 2: Describe a book you enjoyed...\nPart 3: ..."}
                />
              </Field>
              <p className="rounded-2xl bg-raised p-3 text-sm text-hint">
                Ovozli javoblar Telegram'da qoladi. Natijalar sahifasida «Telegram'da tinglash» — bot ularni sizga yuboradi, keyin bahoni kiritasiz.
              </p>
            </>
          )}
          {s.skill !== "writing" && s.skill !== "speaking" && s.count > 0 && <KeyEditor s={s} offset={offset} onChange={onChange} />}

          {onRemove && (
            <Button variant="danger-soft" size="sm" onClick={onRemove}>
              <Trash2 size={15} /> Bo'limni o'chirish
            </Button>
          )}
        </div>
      )}
    </section>
  )
}

function KeyEditor({ s, offset, onChange }: { s: BSection; offset: number; onChange: (p: Partial<BSection>) => void }) {
  const [quick, setQuick] = useState("")
  const opts = s.kind === "text" ? [] : KIND_OPTS[s.kind]
  const setKey = (i: number, v: string) => onChange({ keys: s.keys.map((k, j) => (j === i ? v : k)) })
  const applyQuick = () => {
    // "ABCDA..." yoki "1A 2B ..." yoki "T F NG"
    const toks = quick.toUpperCase().match(/NOT GIVEN|NG|TRUE|FALSE|YES|NO|[A-H]/g) ?? []
    const keys = [...s.keys]
    toks.slice(0, s.count).forEach((t, i) => {
      const full = t === "NG" ? "NOT GIVEN" : t === "T" ? "TRUE" : t === "F" ? "FALSE" : t === "Y" ? "YES" : t === "N" ? "NO" : t
      let idx = opts.indexOf(full)
      if (idx < 0) idx = opts.findIndex((o) => SHORT[o] === t || o === t)
      if (idx >= 0) keys[i] = String(idx)
    })
    onChange({ keys })
    setQuick("")
    haptic.success()
  }
  return (
    <div className="space-y-3">
      <Field label="Javob turi">
        <ChoiceChips
          options={(["abcd", "abcde", "letters8", "tfng", "ynng", "text"] as KeyKind[])}
          value={s.kind}
          onChange={(kind) => onChange({ kind, keys: Array(s.count).fill("") })}
          render={(k) => KIND_LABEL[k]}
        />
      </Field>
      {s.kind !== "text" && (
        <div className="flex gap-2">
          <Input
            value={quick}
            onChange={(e) => setQuick(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && quick.trim() && (e.preventDefault(), applyQuick())}
            placeholder={s.kind === "tfng" ? "Tez kiritish: T F NG T ..." : "Tez kiritish: ABCDABCD..."}
            className="flex-1 font-mono uppercase"
          />
          <Button variant="secondary" disabled={!quick.trim()} onClick={applyQuick}>
            Qo'yish
          </Button>
        </div>
      )}
      <div className="divide-y divide-line rounded-2xl border border-line md:grid md:grid-cols-2 md:divide-y-0 md:gap-x-2 md:p-1.5 xl:grid-cols-3">
        {s.keys.slice(0, s.count).map((k, i) => (
          <div key={i} className="flex items-center gap-2 px-2.5 py-1.5">
            <span className="w-7 shrink-0 text-right text-[13px] font-semibold text-hint tabular">{offset + i + 1}</span>
            {s.kind === "text" ? (
              <input
                value={k}
                onChange={(e) => setKey(i, e.target.value)}
                placeholder="javob (bir nechta: 12 / twelve)"
                className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-card px-2 text-[15px] outline-none focus:border-pen"
              />
            ) : (
              <div className="flex flex-1 flex-wrap gap-1">
                {opts.map((o, j) => (
                  <button
                    key={o}
                    type="button"
                    onClick={() => setKey(i, k === String(j) ? "" : String(j))}
                    className={cn(
                      "h-8 min-w-8 rounded-full border px-2 text-[13px] font-bold transition-colors",
                      k === String(j) ? "border-ink bg-ink text-paper" : "border-line text-hint hover:border-pen/50 hover:text-pen",
                    )}
                  >
                    {SHORT[o] ?? o}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

function TasksEditor({ s, onChange }: { s: BSection; onChange: (p: Partial<BSection>) => void }) {
  const set = (i: number, p: Partial<{ prompt: string; words: number }>) => onChange({ tasks: s.tasks.map((t, j) => (j === i ? { ...t, ...p } : t)) })
  return (
    <div className="space-y-3">
      {s.tasks.map((t, i) => (
        <div key={i} className="space-y-2 rounded-2xl border border-line p-3">
          <div className="flex items-center justify-between text-[13px] font-semibold text-hint">
            <span>{s.tasks.length > 1 ? `${i + 1}-topshiriq` : "Topshiriq"}</span>
            {s.tasks.length > 1 && (
              <button onClick={() => onChange({ tasks: s.tasks.filter((_, j) => j !== i) })} aria-label="O'chirish">
                <X size={16} />
              </button>
            )}
          </div>
          <Textarea
            rows={4}
            value={t.prompt}
            onChange={(e) => set(i, { prompt: e.target.value })}
            placeholder="Masalan: The chart below shows... Summarise the information... Write at least 150 words."
          />
          <div className="flex items-center gap-2 text-sm">
            <span className="text-hint">Kamida so'z:</span>
            <ChoiceChips options={[100, 150, 200, 250]} value={t.words} onChange={(words) => set(i, { words })} />
          </div>
        </div>
      ))}
      <p className="text-[12px] text-hint">Inshoni o'qituvchi natijalar sahifasida baholaydi (IELTS — band, CEFR — 0–75).</p>
    </div>
  )
}

function AudioField({ value, onChange }: { value?: string; onChange: (v: string) => void }) {
  const [busy, setBusy] = useState(false)
  const up = async (f?: File) => {
    if (!f) return
    setBusy(true)
    try {
      const url = await api.uploadMedia(f)
      onChange(url)
      haptic.success()
    } catch (e: any) {
      toast.error("Audio yuklanmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Field label="Audio (bir marta eshittiriladi)">
      {value ? (
        <div className="space-y-2">
          <audio src={value} controls className="w-full" />
          <Button variant="quiet" size="sm" onClick={() => onChange("")}>
            <X size={15} /> Olib tashlash
          </Button>
        </div>
      ) : (
        <label
          className={cn(
            "flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line py-5 text-sm font-semibold text-pen",
            busy && "pointer-events-none opacity-60",
          )}
        >
          <FileAudio size={18} /> {busy ? "Yuklanmoqda..." : "MP3 / M4A yuklash (40 MB gacha)"}
          <input type="file" accept="audio/*" className="sr-only" onChange={(e) => up(e.target.files?.[0])} />
        </label>
      )}
    </Field>
  )
}

function BookletEditor({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [busy, setBusy] = useState(0)
  const up = async (files: File[]) => {
    setBusy(files.length)
    const out = [...value]
    for (const f of files) {
      try {
        out.push(await api.uploadMedia(f))
      } catch (e: any) {
        toast.error(`${f.name} yuklanmadi`, e?.message)
      }
      setBusy((n) => n - 1)
    }
    onChange(out)
  }
  return (
    <Field label="Savollar kitobchasi (rasmlar, ixtiyoriy)" hint="Test sahifalarini rasmga oling — o'quvchi kitobchani ko'rib, javoblar varaqasini to'ldiradi">
      <div className="flex flex-wrap gap-2">
        {value.map((u, i) => (
          <div key={u} className="relative h-24 w-[72px] overflow-hidden rounded-lg border border-line">
            <img src={u} alt="" className="h-full w-full object-cover" />
            <span className="absolute bottom-0 left-0 rounded-tr bg-ink/70 px-1 text-[11px] text-paper">{i + 1}</span>
            <button
              className="absolute right-0.5 top-0.5 grid h-5 w-5 place-items-center rounded-full bg-ink/70 text-paper"
              onClick={() => onChange(value.filter((x) => x !== u))}
              aria-label="O'chirish"
            >
              <X size={12} />
            </button>
          </div>
        ))}
        <label className="grid h-24 w-[72px] cursor-pointer place-items-center rounded-lg border-2 border-dashed border-line text-pen">
          {busy ? <span className="text-xs">{busy}…</span> : <ImagePlus size={20} />}
          <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => up(Array.from(e.target.files ?? []))} />
        </label>
      </div>
    </Field>
  )
}
