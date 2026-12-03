import { useEffect, useRef, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { ClipboardPaste, FileImage, FileText, ScanLine, Sparkles, UploadCloud } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardText, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Tabs } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import * as api from "@/lib/api"
import { LETTERS } from "@/lib/exam"
import { makeSheetImage } from "@/lib/sheet"
import { parseKeys, parseQuiz } from "@/lib/parse"
import { cn } from "@/lib/utils"
import { planOf, useBilling } from "@/store/billing"
import { useDraft } from "@/store/draft"
import { useTests } from "@/store/tests"

type Tab = "ai" | "sheet" | "paste"

export function NewTest() {
  const draft = useDraft()
  const [tab, setTab] = useState<Tab>("ai")
  const subjects = useTests((s) => s.subjects)

  return (
    <Screen title="Test yaratish" subtitle="Uch xil yo'ldan birini tanlang">
      <Card className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <label className="text-sm font-semibold">Test nomi</label>
          <Input
            placeholder="Masalan: Kvadrat tenglamalar"
            value={draft.title}
            onChange={(e) => draft.set({ title: e.target.value })}
          />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-semibold">Fan</label>
          <div className="flex flex-wrap gap-2">
            {subjects.map((s) => (
              <button
                key={s}
                onClick={() => draft.set({ subject: s })}
                className={cn(
                  "rounded-full px-3 py-1.5 text-sm font-semibold transition",
                  draft.subject === s ? "bg-primary text-primary-fg" : "bg-hint/15 text-hint",
                )}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      </Card>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: "ai", label: "AI skaner", icon: <Sparkles size={16} /> },
          { value: "sheet", label: "Javoblar varag'i", icon: <FileImage size={16} /> },
          { value: "paste", label: "Matn (copy-paste)", icon: <ClipboardPaste size={16} /> },
        ]}
      />

      {tab === "ai" && <AiPanel />}
      {tab === "sheet" && <SheetPanel />}
      {tab === "paste" && <PastePanel />}
    </Screen>
  )
}

/* ---------------- AI skaner ---------------- */

const STEPS = ["Fayl yuklanmoqda", "Savollar o'qilmoqda", "Javoblar kaliti qidirilmoqda", "Kartochkalar tayyorlanmoqda"]

function AiPanel() {
  const navigate = useNavigate()
  const draft = useDraft()
  const plans = useBilling((s) => s.plans)
  const planId = useBilling((s) => s.plan)
  const used = useBilling((s) => s.aiUsed)
  const applyScan = useBilling((s) => s.applyScan)
  const canScan = useBilling((s) => s.canScan)

  const plan = planOf(plans, planId)
  const left = Math.max(0, plan.scans - used)
  const noQuota = left === 0

  const inputRef = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (progress === null) return
    if (progress >= 100) {
      // AI skaner yakunlandi — backend'dan savollarni olamiz
      api
        .aiScan()
        .then((res) => {
          applyScan(res.aiUsed)
          draft.set({
            mode: "questions",
            title: draft.title || files[0]?.name.replace(/\.[^.]+$/, "") || "Skanerlangan test",
            questions: res.questions,
          })
          navigate("/teacher/edit")
        })
        .catch((e) => {
          setError(e?.message || "AI skanerda xatolik")
          setProgress(null)
        })
      return
    }
    const t = setTimeout(() => setProgress((p) => (p ?? 0) + 5), 120)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress])

  const scanning = progress !== null

  const startScan = (sample = false) => {
    if (!sample && !canScan()) {
      setError("AI skaner limiti tugagan. Tarifni oshiring.")
      return
    }
    setError(null)
    setProgress(0)
  }

  return (
    <Card className="space-y-4">
      <div>
        <CardTitle>Rasm, PDF yoki Word faylidan</CardTitle>
        <CardText className="mt-1">
          Sun'iy intellekt 10-30 ta savol va variantlarni o'qiydi, kalit rasmda bo'lsa to'g'ri javoblarni ham belgilaydi.
          Keyin o'zingiz tekshirib, tahrirlaysiz.
        </CardText>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={noQuota ? "danger" : left <= 5 ? "warning" : "primary"}>
          <Sparkles size={12} className="mr-1" /> {left} / {plan.scans} skaner qoldi
        </Badge>
        {noQuota && (
          <Link to="/teacher/billing" className="text-sm font-semibold text-primary">
            Tarifni oshirish
          </Link>
        )}
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}

      <label
        className={cn(
          "flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-border p-8 text-center transition hover:border-primary",
          (scanning || noQuota) && "pointer-events-none opacity-60",
        )}
      >
        <UploadCloud className="text-primary" size={36} />
        <span className="font-semibold">Fayllarni tanlang</span>
        <span className="text-sm text-hint">PNG, JPG, PDF, DOCX</span>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/*,.pdf,.doc,.docx"
          className="hidden"
          onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
        />
      </label>

      {files.length > 0 && (
        <ul className="space-y-1.5">
          {files.map((f) => (
            <li key={f.name} className="flex items-center gap-2 rounded-xl bg-surface px-3 py-2 text-sm">
              <FileText size={16} className="text-primary" />
              <span className="flex-1 truncate">{f.name}</span>
              <span className="text-hint">{Math.max(1, Math.round(f.size / 1024))} KB</span>
            </li>
          ))}
        </ul>
      )}

      {scanning && (
        <div className="space-y-2">
          <Progress value={progress ?? 0} />
          <p className="text-sm text-hint">
            {STEPS[Math.min(STEPS.length - 1, Math.floor(((progress ?? 0) / 100) * STEPS.length))]}...
          </p>
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button disabled={scanning || files.length === 0 || noQuota} onClick={() => startScan(false)}>
          <ScanLine size={18} /> Skanerlash
        </Button>
        <Button variant="outline" disabled={scanning} onClick={() => startScan(true)}>
          Fayl yo'q, namuna bilan sinash (limit sarflanmaydi)
        </Button>
      </div>
    </Card>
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
    <Card className="space-y-4">
      <div>
        <CardTitle>Faqat javoblar varag'i</CardTitle>
        <CardText className="mt-1">
          Test kitobchasi rasmi yoki PDF'ini yuklang va kalitlarni yozing. O'quvchi tepada varaqni, pastda faqat A B C D
          tugmalarini ko'radi. Chizmali savollar uchun eng qulayi.
        </CardText>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-border p-6 text-center hover:border-primary">
            {image ? (
              <img src={image} alt="" className="max-h-48 rounded-lg object-contain" />
            ) : (
              <UploadCloud className="text-primary" size={34} />
            )}
            <span className="font-semibold">{fileName || "Rasm yoki PDF tanlang"}</span>
            <input
              type="file"
              accept="image/*,.pdf"
              className="hidden"
              onChange={(e) => onFile(e.target.files?.[0])}
            />
          </label>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setImage(makeSheetImage())
              setFileName("namuna-varaq.svg")
            }}
          >
            Namuna varaq bilan sinash
          </Button>
        </div>

        <div className="space-y-3">
          <div className="space-y-2">
            <label className="text-sm font-semibold">Savollar soni</label>
            <Input type="number" min={1} max={200} value={count} onChange={(e) => setCount(Number(e.target.value))} />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-semibold">Kalitlar</label>
              <button className="text-sm font-semibold text-primary" onClick={fillSample}>
                Namuna
              </button>
            </div>
            <Textarea placeholder="1-A, 2-C, 3-B, 4-D..." value={text} onChange={(e) => setText(e.target.value)} />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {keys.map((k, i) => (
          <span
            key={i}
            className={cn(
              "rounded-lg px-2 py-1 text-xs font-semibold",
              k === -1 ? "bg-danger/15 text-danger" : "bg-success/15 text-success",
            )}
          >
            {i + 1}-{k === -1 ? "?" : LETTERS[k]}
          </span>
        ))}
      </div>
      {missing.length > 0 && text.trim() && (
        <p className="text-sm text-danger">Kalit yetishmayapti: {missing.join(", ")}</p>
      )}
      {extra.length > 0 && (
        <p className="text-sm text-warning">
          Savollar sonidan katta raqamlar e'tiborga olinmadi: {extra.join(", ")}
        </p>
      )}

      <Badge tone="warning">Bu rejimda savol va variantlarni aralashtirib bo'lmaydi, anti-cheat o'chiq bo'ladi.</Badge>

      <Button disabled={!valid} onClick={save}>
        Saqlash va davom etish
      </Button>
    </Card>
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
  const parsed = parseQuiz(text)
  const noKey = parsed.filter((q) => q.correct < 0).length

  return (
    <Card className="space-y-4">
      <div>
        <CardTitle>Tayyor matnni tashlang</CardTitle>
        <CardText className="mt-1">
          Kompyuter yoki Telegramdagi matnni qo'ying. To'g'ri javobni variant oxiriga * qo'ying yoki savol ostiga
          &quot;Javob: B&quot; yozing. Formulalar uchun $...$ ishlatiladi.
        </CardText>
      </div>
      <Textarea
        className="min-h-64 font-mono text-sm"
        placeholder={EXAMPLE}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={parsed.length ? "success" : "neutral"}>{parsed.length} ta savol topildi</Badge>
        {noKey > 0 && <Badge tone="warning">{noKey} tasida to'g'ri javob belgilanmagan</Badge>}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          disabled={parsed.length === 0}
          onClick={() => {
            draft.set({ mode: "questions", questions: parsed, title: draft.title || "Matnli test" })
            navigate("/teacher/edit")
          }}
        >
          Savollarga aylantirish
        </Button>
        <Button variant="outline" onClick={() => setText(EXAMPLE)}>
          Namunani qo'yish
        </Button>
      </div>
    </Card>
  )
}