import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { ChevronRight, Route, ClipboardPaste, FileImage, FileText, Layers, Library, PencilRuler, ScanLine, Sparkles, UploadCloud, X } from "lucide-react"
import { TypePicker } from "@/components/question/QuestionEditor"
import { emptyQuestion, newId } from "@/lib/questions"
import type { ExamFormat, Question } from "@/lib/types"
import { FORMATS } from "@/lib/examFormats"
import { Screen } from "@/components/Screen"
import { Rich } from "@/components/Rich"
import { Bubble } from "@/components/ui/bubble"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/feedback"
import { Field, Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { ChipTabs } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { LETTERS } from "@/lib/exam"
import { makeSheetImage } from "@/lib/sheet"
import { parseKeys, parseQuiz } from "@/lib/parse"
import { cn } from "@/lib/utils"
import { currentPlan, useBilling } from "@/store/billing"
import { useDraft } from "@/store/draft"

type Tab = "manual" | "ai" | "sheet" | "paste" | "cards"

export function NewTest() {
  const draft = useDraft()
  const [sp] = useSearchParams()
  const m = sp.get("m")
  // Bosh sahifadagi tezkor tugmadan kelsa — shu usul darhol ochiq
  const [tab, setTab] = useState<Tab>(draft.course?.kind === "cards" ? "cards" : m === "ai" || m === "paste" || m === "cards" || m === "sheet" ? m : "paste")
  // Oddiy test yaratilayotganda oldingi imtihon formati qolib ketmasin
  useEffect(() => {
    if (draft.format || draft.origin) draft.set({ format: null, sections: [], booklet: [], examMinutes: 0, origin: null })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const course = draft.course
  const kind = course?.kind
  // Imtihon va kurssiz test: tayyor formatlar (DTM, SAT, IELTS...) ham taklif qilinadi
  const formats = !course || kind === "exam"

  return (
    <Screen
      back={course ? `/teacher/course/${course.id}` : "/teacher"}
      title={kind === "exam" ? "Yangi imtihon" : kind === "cards" ? "Yangi flashcard" : "Yangi test"}
      aside={!formats ? undefined : <div className="hidden flex-col gap-4 lg:flex"><Shortcuts /></div>}
    >
      {course && (
        <Callout
          icon={<Route size={18} />}
          action={
            <Button size="sm" variant="ghost" onClick={() => draft.set({ course: null })}>
              Bekor
            </Button>
          }
        >
          {kind === "exam"
            ? `«${course.title}» kursi uchun. Vaqtini yoki jonli musobaqa ekanini keyingi qadamda belgilaysiz.`
            : `«${course.title}» kursi dasturiga qo'shiladi.`}
        </Callout>
      )}
      <div className="space-y-4 rounded-card bg-card p-4 shadow-card">
        <Field label="Test nomi">
          <Input
            placeholder="Masalan: Kvadrat tenglamalar"
            value={draft.title}
            onChange={(e) => draft.set({ title: e.target.value })}
          />
        </Field>
      </div>

      {formats && (
        <div className="flex flex-col gap-5 lg:hidden">
          <Shortcuts />
        </div>
      )}

      <div className="space-y-3">
        {kind !== "cards" && <h2 className="px-1 text-[13px] font-semibold text-hint">Savollar qayerdan olinadi?</h2>}
        {kind !== "cards" && <ChipTabs
          value={tab}
          onChange={setTab}
          items={[
            { value: "paste", label: "Matndan", icon: <ClipboardPaste size={15} /> },
            { value: "ai", label: "Fayldan", icon: <Sparkles size={15} /> },
            { value: "manual", label: "Qo'lda", icon: <PencilRuler size={15} /> },
            ...(!formats ? [] : [{ value: "sheet" as const, label: "Varaq", icon: <FileImage size={15} /> }]),
            ...(course ? [] : [{ value: "cards" as const, label: "Flashcard", icon: <Layers size={15} /> }]),
          ]}
        />}
        {tab === "manual" && <ManualPanel />}
        {tab === "cards" && <CardsPanel />}
        {tab === "ai" && <AiPanel />}
        {tab === "sheet" && <SheetPanel />}
        {tab === "paste" && <PastePanel />}
      </div>
    </Screen>
  )
}

/** Tayyor testlar va imtihon formatlari: telefonda — sahifa ostida, kompyuterda — o'ng ustunda */
function Shortcuts() {
  const navigate = useNavigate()
  return (
    <>
      <button
        type="button"
        onClick={() => navigate("/teacher/catalog")}
        className="group flex w-full items-center gap-3.5 rounded-card bg-card p-4 text-left shadow-card transition hover:bg-raised/60 active:scale-[0.985]"
      >
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-warning/12 text-warning">
          <Library size={22} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-semibold leading-tight">Tayyor testlar</span>
          <span className="block text-[13px] opacity-90">DTM, sertifikat, SAT, IELTS, CEFR va maktab fanlari — bir bosishda</span>
        </span>
        <ChevronRight size={20} className="shrink-0 opacity-90 transition-transform group-hover:translate-x-0.5" />
      </button>

      <div className="space-y-2">
        <h2 className="px-1 text-[13px] font-semibold text-hint">Imtihon formatida (asliga o'xshash)</h2>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
          {(Object.keys(FORMATS) as ExamFormat[]).map((f) => (
            <button
              key={f}
              onClick={() => navigate(`/teacher/exam/${f}`)}
              className={cn("rounded-card bg-gradient-to-br p-3.5 text-left text-white shadow-card transition hover:brightness-110 active:scale-[0.98]", FORMATS[f].tone)}
            >
              <div className="text-[17px] font-bold">{FORMATS[f].short}</div>
              <div className="mt-0.5 line-clamp-2 text-[12px] leading-snug opacity-90">{FORMATS[f].sub}</div>
            </button>
          ))}
        </div>
      </div>

    </>
  )
}

function Panel({ title, text, children }: { title: string; text: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-4 rounded-card bg-card p-4 shadow-card">
      <div>
        <h3 className="text-[17px] font-semibold tracking-[-0.01em]">{title}</h3>
        <p className="mt-1 text-sm leading-relaxed text-hint">{text}</p>
      </div>
      {children}
    </div>
  )
}

function DropZone({
  label,
  sub,
  accept,
  multiple,
  disabled,
  preview,
  onFiles,
}: {
  label: string
  sub?: string
  accept: string
  multiple?: boolean
  disabled?: boolean
  preview?: ReactNode
  onFiles: (f: File[]) => void
}) {
  const [over, setOver] = useState(false)
  return (
    <label
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        onFiles(Array.from(e.dataTransfer.files))
      }}
      className={cn(
        "flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-4 py-7 text-center transition-colors",
        over ? "border-pen bg-pen-soft" : "border-hint/25 bg-raised hover:border-pen/50",
        disabled && "pointer-events-none opacity-50",
      )}
    >
      {preview ?? (
        <span className="grid h-12 w-12 place-items-center rounded-full bg-card text-pen shadow-card">
          <UploadCloud size={24} />
        </span>
      )}
      <span className="font-semibold">{label}</span>
      {sub && <span className="text-[13px] text-hint">{sub}</span>}
      <input
        type="file"
        multiple={multiple}
        accept={accept}
        className="sr-only"
        onChange={(e) => onFiles(Array.from(e.target.files ?? []))}
      />
    </label>
  )
}

/* ---------------- AI skaner ---------------- */

const STEPS = ["Fayl yuklanmoqda", "Savollar o'qilmoqda", "Javoblar kaliti qidirilmoqda", "Kartochkalar tayyorlanmoqda"]

function AiPanel() {
  const navigate = useNavigate()
  const draft = useDraft()
  const view = useBilling((s) => s.view)
  const applyScan = useBilling((s) => s.applyScan)
  const canScan = useBilling((s) => s.canScan)

  const plan = (view?.active && currentPlan(view)) || { scans: 0 }
  const left = Math.max(0, plan.scans - (view?.usedScans ?? 0))
  const noQuota = left === 0

  const filesRef = useRef<File[]>([])
  const [files, setFiles] = useState<File[]>([])
  filesRef.current = files
  const [progress, setProgress] = useState<number | null>(null)

  // Haqiqiy skanerlash davomida qadamlar vaqt bo'yicha almashib turadi (server tugatguncha 95% gacha)
  useEffect(() => {
    if (progress === null || progress >= 95) return
    const t = setTimeout(() => setProgress((p) => Math.min(95, (p ?? 0) + 1)), 600)
    return () => clearTimeout(t)
  }, [progress])

  const run = (sample: boolean) => {
    setProgress(0)
    api
      .aiScan(filesRef.current, sample)
      .then((res) => {
        if (!sample) applyScan(res.aiUsed)
        draft.set({
          mode: "questions",
          title: draft.title || filesRef.current[0]?.name.replace(/\.[^.]+$/, "") || "Skanerlangan test",
          questions: res.questions,
        })
        toast.success(
          `${res.questions.length} ta savol topildi`,
          res.keyUnknown ? `${res.keyUnknown} ta savolda javob kaliti topilmadi — to'g'ri javobni tekshiring` : "Tekshirib, kerak joyini tuzating",
        )
        navigate("/teacher/edit")
      })
      .catch((e) => {
        toast.error("Skanerlab bo'lmadi", e?.message)
        setProgress(null)
      })
  }

  const scanning = progress !== null

  const startScan = (sample = false) => {
    if (!sample && !canScan()) {
      toast.error("AI skaner limiti tugagan", "Tarifni oshiring yoki keyingi oyni kuting")
      return
    }
    run(sample)
  }

  return (
    <Panel
      title="Rasm, PDF yoki Word faylidan"
      text="Sun'iy intellekt savol va variantlarni o'qiydi. Kalit faylda bo'lsa, to'g'ri javoblarni ham belgilaydi. Keyin o'zingiz tekshirasiz."
    >
      <div className="flex items-center justify-between gap-2">
        <Badge tone={noQuota ? "danger" : left <= 5 ? "warning" : "primary"}>
          <Sparkles size={12} /> {left} / {plan.scans} skaner qoldi
        </Badge>
        {noQuota && (
          <Link to="/teacher/billing" className="text-sm font-semibold text-pen">
            Obuna
          </Link>
        )}
      </div>

      {scanning ? (
        <div className="space-y-3 rounded-2xl bg-raised px-4 py-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-pen text-primary-fg">
              <ScanLine size={20} className="animate-pulse" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                {STEPS[Math.min(STEPS.length - 1, Math.floor(((progress ?? 0) / 100) * STEPS.length))]}…
              </p>
              <p className="tabular text-[13px] text-hint">{Math.min(100, progress ?? 0)}%</p>
            </div>
          </div>
          <Progress value={progress ?? 0} />
        </div>
      ) : (
        <DropZone
          label="Fayllarni tanlang"
          sub="PNG, JPG, PDF yoki DOCX"
          accept="image/*,.pdf,.doc,.docx"
          multiple
          disabled={noQuota}
          onFiles={setFiles}
        />
      )}

      {files.length > 0 && !scanning && (
        <ul className="space-y-1.5">
          {files.map((f) => (
            <li key={f.name} className="flex items-center gap-3 rounded-2xl bg-raised py-2 pl-3 pr-1.5 text-sm">
              <FileText size={18} className="shrink-0 text-pen" />
              <span className="min-w-0 flex-1 truncate font-medium">{f.name}</span>
              <span className="tabular text-[13px] text-hint">{Math.max(1, Math.round(f.size / 1024))} KB</span>
              <button
                type="button"
                aria-label="Olib tashlash"
                onClick={() => setFiles(files.filter((x) => x !== f))}
                className="grid h-8 w-8 place-items-center rounded-full text-hint hover:bg-card"
              >
                <X size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-2">
        <Button size="lg" disabled={scanning || files.length === 0 || noQuota} onClick={() => startScan(false)}>
          <ScanLine size={18} /> Skanerlash
        </Button>
        <Button size="lg" variant="ghost" disabled={scanning} onClick={() => startScan(true)}>
          Namuna fayl bilan sinash
        </Button>
        <p className="text-center text-[13px] text-hint">Namuna bilan sinash limitni sarflamaydi.</p>
      </div>
    </Panel>
  )
}

/* ---------------- Javoblar varag'i ---------------- */

function SheetPanel() {
  const navigate = useNavigate()
  const draft = useDraft()
  const [image, setImage] = useState<string>("")
  const [fileName, setFileName] = useState("")
  const [count, setCount] = useState(20)
  const [text, setText] = useState("")

  const onFile = (f?: File) => {
    if (!f) return
    setFileName(f.name)
    if (f.type.startsWith("image/")) {
      const reader = new FileReader()
      reader.onload = () => setImage(String(reader.result))
      reader.readAsDataURL(f)
    } else {
      setImage("")
    }
  }

  const parsed = parseKeys(text)
  const safeCount = Number.isFinite(count) ? Math.max(1, Math.min(200, count)) : 1
  const keys = Array.from({ length: safeCount }, (_, i) => parsed[i + 1] ?? -1)
  const missing = keys.map((k, i) => (k === -1 ? i + 1 : 0)).filter(Boolean)
  const extra = Object.keys(parsed).map(Number).filter((n) => n > safeCount)
  const hasFile = !!fileName || !!image
  const valid = hasFile && missing.length === 0

  const fillSample = () => setText(keys.map((_, i) => `${i + 1}-${LETTERS[(i * 3 + 1) % 4]}`).join(", "))

  const save = () => {
    draft.set({
      mode: "sheet",
      sheetImage: image || makeSheetImage(),
      sheetCount: safeCount,
      sheetKeys: keys,
      questions: [],
      title: draft.title || fileName.replace(/\.[^.]+$/, "") || "Javoblar varag'i testi",
    })
    navigate("/teacher/edit")
  }

  return (
    <Panel
      title="Faqat javoblar varag'i"
      text="Test kitobchasi rasmini yuklang va kalitlarni yozing. O'quvchi tepada varaqni, pastda A B C D doirachalarini ko'radi. Chizmali savollar uchun eng qulay yo'l."
    >
      <DropZone
        label={fileName || "Rasm yoki PDF tanlang"}
        sub={fileName ? "Boshqasini tanlash uchun bosing" : undefined}
        accept="image/*,.pdf"
        preview={image ? <img src={image} alt="" className="max-h-44 rounded-xl object-contain" /> : undefined}
        onFiles={(f) => onFile(f[0])}
      />
      {!hasFile && (
        <button
          type="button"
          onClick={() => {
            setImage(makeSheetImage())
            setFileName("namuna-varaq.svg")
          }}
          className="-mt-1 text-sm font-semibold text-pen"
        >
          Namuna varaq bilan sinash
        </button>
      )}

      <Field label="Savollar soni" hint="1 dan 200 gacha">
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          max={200}
          value={count}
          onChange={(e) => setCount(Number(e.target.value))}
        />
      </Field>

      <Field
        label="Kalitlar"
        action={
          <button type="button" className="text-[13px] font-semibold text-pen" onClick={fillSample}>
            Namuna kalit
          </button>
        }
        error={missing.length > 0 && text.trim() ? `Kalit yetishmayapti: ${missing.slice(0, 12).join(", ")}${missing.length > 12 ? "…" : ""}` : undefined}
        hint="Masalan: 1-A, 2-C, 3-B yoki 1A 2C 3B"
      >
        <Textarea placeholder="1-A, 2-C, 3-B, 4-D…" value={text} onChange={(e) => setText(e.target.value)} />
      </Field>

      {/* Kalitlar xaritasi — varaqdagi doirachalar kabi */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(52px,1fr))] gap-1.5">
        {keys.map((k, i) => (
          <span
            key={i}
            className={cn(
              "tabular flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-semibold",
              k === -1 ? "bg-danger/10 text-danger" : "bg-success/12 text-success",
            )}
          >
            {i + 1}
            <span className="opacity-60">·</span>
            {k === -1 ? "?" : LETTERS[k]}
          </span>
        ))}
      </div>
      {extra.length > 0 && (
        <p className="text-[13px] text-warning">Savollar sonidan katta raqamlar hisobga olinmadi: {extra.join(", ")}</p>
      )}

      <Callout tone="warning">Bu rejimda savollarni aralashtirib bo'lmaydi, shuning uchun anti-cheat o'chiq bo'ladi.</Callout>

      <Button size="lg" disabled={!valid} onClick={save}>
        Davom etish
      </Button>
    </Panel>
  )
}

/* ---------------- Copy-paste ---------------- */

const EXAMPLE = `1. $x^2 - 5x + 6 = 0$ tenglamaning ildizlarini toping.
A) $x=1, x=6$
B) $x=2, x=3$ *
C) $x=-2, x=-3$
D) $x=5, x=1$

2. 7 * 8 = ?
A) 54
B) 56
C) 63
D) 48
Javob: B`

function PastePanel() {
  const navigate = useNavigate()
  const draft = useDraft()
  const [text, setText] = useState("")
  const parsed = useMemo(() => parseQuiz(text), [text])
  const noKey = parsed.filter((q) => q.correct < 0).length
  const go = () => {
    draft.set({ mode: "questions", questions: parsed, title: draft.title || "Matnli test" })
    navigate("/teacher/edit")
  }

  return (
    <Panel
      title="Tayyor matndan"
      text={
        <>
          Telegram yoki Word'dagi matnni qo'ying. To'g'ri javob oxiriga <b className="text-ink">*</b> qo'ying yoki savol
          ostiga <b className="text-ink">Javob: B</b> deb yozing. Formulalar uchun <b className="text-ink">$...$</b>.
        </>
      }
    >
      <div className="grid gap-4 xl:grid-cols-2">
        <Textarea
          className="min-h-64 font-mono text-[14px] xl:h-[min(62dvh,640px)] xl:resize-none"
          placeholder={EXAMPLE}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && parsed.length) {
              e.preventDefault()
              go()
            }
          }}
        />
        <QuizPreview questions={parsed} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={parsed.length ? "success" : "neutral"}>{parsed.length} ta savol topildi</Badge>
        {noKey > 0 && <Badge tone="warning">{noKey} tasida javob belgilanmagan</Badge>}
        {!text && (
          <button type="button" className="ml-auto text-sm font-semibold text-pen" onClick={() => setText(EXAMPLE)}>
            Namunani qo'yish
          </button>
        )}
      </div>
      <Button size="lg" disabled={parsed.length === 0} onClick={go} className="md:ml-auto md:flex md:w-auto md:min-w-[280px]">
        Savollarga aylantirish
        <kbd className="ml-1 hidden rounded-md bg-white/15 px-1.5 py-0.5 text-[11px] font-medium lg:inline">Ctrl + Enter</kbd>
      </Button>
    </Panel>
  )
}

/** Kompyuterda: matn yozilayotganda savollar qanday chiqishi darhol ko'rinadi */
function QuizPreview({ questions }: { questions: Question[] }) {
  return (
    <div className="hidden flex-col overflow-hidden rounded-2xl border border-line bg-paper xl:flex xl:h-[min(62dvh,640px)]">
      <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-2.5">
        <span className="text-[13px] font-semibold text-hint">Ko'rinishi</span>
        <span className="text-[12px] text-hint">{questions.length} ta savol</span>
      </div>
      {questions.length === 0 ? (
        <div className="grid flex-1 place-items-center p-6 text-center text-sm text-hint">
          Chap tomonga matn qo'ying — savollar shu yerda paydo bo'ladi.
        </div>
      ) : (
        <ol className="flex-1 space-y-3 overflow-y-auto p-3">
          {questions.map((q, i) => (
            <li key={q.id} className={cn("rounded-2xl bg-card p-3.5 shadow-card", q.correct < 0 && "ring-1 ring-warning/50")}>
              <div className="flex gap-2 text-[14.5px] font-medium">
                <span className="tabular shrink-0 text-hint">{i + 1}.</span>
                <Rich className="min-w-0 flex-1">{q.text || "—"}</Rich>
              </div>
              <div className="mt-2.5 grid gap-1.5 pl-5">
                {(q.options ?? []).map((o, k) => (
                  <div key={k} className={cn("flex items-center gap-2 rounded-xl px-1.5 py-1 text-[13.5px]", k === q.correct && "bg-success/10")}>
                    <Bubble letter={LETTERS[k] ?? String(k + 1)} state={k === q.correct ? "correct" : "idle"} size={24} />
                    <Rich className="min-w-0 flex-1">{o}</Rich>
                  </div>
                ))}
              </div>
              {q.correct < 0 && <p className="mt-2 pl-5 text-[12px] font-medium text-warning">To'g'ri javob belgilanmagan</p>}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function ManualPanel() {
  const draft = useDraft()
  const navigate = useNavigate()
  return (
    <Panel
      title="Qo'lda yaratish"
      text="Birinchi savol turini tanlang. Keyin har bir savolga boshqa tur berish mumkin: bitta yoki bir nechta javob, yozma, to'ldirish, matn, juftlik."
    >
      <TypePicker
        onPick={(t) => {
          draft.set({ mode: "questions", questions: [emptyQuestion(t)], title: draft.title || "Yangi test" })
          navigate("/teacher/edit")
        }}
      />
    </Panel>
  )
}

/** "so'z — tarjima" qatorlarini kartalarga aylantiradi */
function parseCards(text: string): Question[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const m = /^(.+?)\s*(?:\t|—|–| - |=|:)\s*(.+)$/.exec(l)
      return m ? { id: newId("c"), type: "card" as const, text: m[1].trim(), back: m[2].trim(), correct: -1 } : null
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
}

function CardsPanel() {
  const draft = useDraft()
  const navigate = useNavigate()
  const [text, setText] = useState("")
  const cards = parseCards(text)
  const go = (qs: Question[]) => {
    draft.set({ mode: "cards", questions: qs, title: draft.title || "Flesh-kartalar" })
    navigate("/teacher/edit")
  }
  return (
    <Panel
      title="Flesh-kartalar"
      text="So'z yodlash, ta'riflar, formulalar uchun. O'quvchi kartani aylantirib o'zini tekshiradi. Baholanmaydi va serverni yuklamaydi."
    >
      <Textarea
        className="min-h-40 font-mono text-[15px]"
        placeholder={"apple — olma\nbook — kitob\nriver — daryo"}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <p className="text-xs text-hint">Har qatorda: old tomoni — orqa tomoni. Ajratuvchi: tire, "=", ":" yoki Tab (Excel'dan nusxa).</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button size="lg" className="flex-1" disabled={cards.length === 0} onClick={() => go(cards)}>
          {cards.length ? `${cards.length} ta kartani tekshirish` : "Kartalar topilmadi"}
        </Button>
        <Button size="lg" variant="quiet" className="sm:w-auto" onClick={() => go([emptyQuestion("card")])}>
          Bo'shdan boshlash
        </Button>
      </div>
    </Panel>
  )
}
