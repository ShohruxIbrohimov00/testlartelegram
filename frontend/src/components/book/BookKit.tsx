import { useEffect, useMemo, useRef, useState } from "react"
import { BookOpen, FileUp, ShieldCheck, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, Input } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { Progress } from "@/components/ui/progress"
import { Checkbox, Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { countPages, sourceFromFiles, suggestTitle, uploadBookPages, type BookSource } from "@/lib/bookUpload"
import { haptic } from "@/lib/telegram"
import type { BookColor, BookView, Group } from "@/lib/types"
import { cn } from "@/lib/utils"

export const MARK_COLORS: Record<BookColor, { fill: string; label: string }> = {
  yellow: { fill: "#facc15", label: "Sariq" },
  green: { fill: "#4ade80", label: "Yashil" },
  pink: { fill: "#f472b6", label: "Pushti" },
  blue: { fill: "#60a5fa", label: "Ko'k" },
  red: { fill: "#ef4444", label: "Qizil" },
}

export function pagesText(from: number, to: number) {
  return from === to ? `${from}-bet` : `${from}–${to}-betlar`
}

// Muqova ranglari: kitob ID'sidan barqaror tanlanadi
const COVERS = [
  ["#4338ca", "#7c3aed"],
  ["#0f766e", "#0891b2"],
  ["#b45309", "#dc2626"],
  ["#1d4ed8", "#0ea5e9"],
  ["#be185d", "#7c3aed"],
  ["#15803d", "#65a30d"],
  ["#334155", "#64748b"],
]
function coverOf(id: string) {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return COVERS[h % COVERS.length]
}

/** Kitob muqovasi: sahifa rasmisiz (har ochilishda suv belgili sahifa so'ramaslik uchun) */
export function BookCover({ b, className }: { b: Pick<BookView, "id" | "title" | "author" | "total">; className?: string }) {
  const [a, c] = coverOf(b.id)
  return (
    <div
      className={cn("relative aspect-[3/4] overflow-hidden rounded-[10px] text-white shadow-[0_6px_16px_-6px_rgba(15,23,42,0.45)]", className)}
      style={{ background: `linear-gradient(150deg, ${a}, ${c})` }}
    >
      <span className="absolute inset-y-0 left-0 w-[7%] bg-black/20" />
      <span className="absolute inset-y-0 left-[7%] w-px bg-white/25" />
      <div className="absolute inset-0 flex flex-col p-[12%] pl-[17%]">
        <BookOpen className="h-[13%] w-[13%] opacity-70" />
        <div className="mt-[10%] line-clamp-4 text-[clamp(10px,11cqw,17px)] font-bold leading-tight [container-type:inline-size]">
          {b.title}
        </div>
        {b.author && <div className="mt-auto line-clamp-2 text-[clamp(8px,8cqw,12px)] leading-snug opacity-80">{b.author}</div>}
      </div>
    </div>
  )
}

/** Kitob kartasi (ro'yxatlar uchun) */
export function BookCard({ b, onClick }: { b: BookView; onClick: () => void }) {
  const teacher = b.role !== "student"
  const unfinished = !b.ready
  const read = teacher ? b.readers ?? 0 : b.seen ?? 0
  const of = teacher ? b.members ?? 0 : b.total
  const pct = of ? Math.round((read / of) * 100) : 0
  const open = b.tasks.filter((t) => (teacher ? true : !t.done)).length
  return (
    <button
      type="button"
      onClick={() => {
        haptic.tap()
        onClick()
      }}
      className="group flex w-full gap-4 rounded-card bg-card p-3.5 text-left shadow-card transition-shadow hover:shadow-float"
    >
      <BookCover b={b} className="w-[74px] shrink-0 [container-type:inline-size]" />
      <div className="flex min-w-0 flex-1 flex-col py-0.5">
        <div className="line-clamp-2 text-[15.5px] font-bold leading-snug group-hover:text-pen">{b.title}</div>
        <div className="mt-0.5 truncate text-[13px] text-hint">
          {b.author ? `${b.author} · ` : ""}
          {b.total} bet
        </div>
        {unfinished ? (
          <div className="mt-auto pt-2 text-[13px] font-semibold text-warning">
            Yuklash tugallanmagan · {b.uploaded}/{b.total}
          </div>
        ) : (
          <div className="mt-auto space-y-1.5 pt-2">
            <div className="flex items-center justify-between gap-2 text-[12.5px] text-hint">
              <span>{teacher ? `${read}/${of} o'quvchi o'qiyapti` : read ? `${read}/${of} bet o'qildi` : "Hali ochilmagan"}</span>
              {open > 0 && (
                <span className={cn("shrink-0 font-semibold", teacher ? "text-hint" : "text-pen")}>
                  {open} {teacher ? "vazifa" : "ta vazifa"}
                </span>
              )}
            </div>
            <Progress value={pct} className="h-1" />
          </div>
        )}
      </div>
    </button>
  )
}

/** Yangi kitob: fayl -> nom va guruhlar -> huquq -> sahifalar yuklanadi */
export function BookUploadSheet({
  open,
  onClose,
  groups,
  onDone,
  resume,
}: {
  open: boolean
  onClose: () => void
  groups: Group[]
  onDone: (b: BookView) => void
  /** Yarim qolgan yuklashni davom ettirish */
  resume?: BookView | null
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [src, setSrc] = useState<BookSource | null>(null)
  const [pages, setPages] = useState(0)
  const [reading, setReading] = useState(false)
  const [title, setTitle] = useState("")
  const [author, setAuthor] = useState("")
  const [picked, setPicked] = useState<string[]>([])
  const [rights, setRights] = useState(false)
  const [notify, setNotify] = useState(true)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => {
    if (!open) return
    setSrc(null)
    setPages(0)
    setTitle(resume?.title ?? "")
    setAuthor(resume?.author ?? "")
    setPicked(resume ? resume.groups.map((g) => g.id) : groups.length === 1 ? [groups[0].id] : [])
    setRights(!!resume)
    setNotify(true)
    setProgress(null)
  }, [open, resume, groups])

  const pick = async (files: File[]) => {
    const s = sourceFromFiles(files)
    if (typeof s === "string") {
      toast.error(s)
      return
    }
    setReading(true)
    try {
      const n = await countPages(s)
      if (n > 1500) throw new Error("Kitob 1500 betdan oshmasin")
      if (resume && n !== resume.total) throw new Error(`Bu fayl ${n} bet, kitob esa ${resume.total} bet — o'sha faylni tanlang`)
      setSrc(s)
      setPages(n)
      if (!title) setTitle(suggestTitle(s))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setReading(false)
    }
  }

  const busy = progress !== null
  const canStart = !!src && pages > 0 && title.trim() && picked.length > 0 && rights && !busy

  const start = async () => {
    if (!src || !canStart) return
    const ctl = new AbortController()
    abort.current = ctl
    setProgress({ done: 0, total: pages })
    try {
      const book = resume ?? (await api.createBook({ title: title.trim(), author: author.trim(), groups: picked, total: pages, rights }))
      const skip = new Set<number>()
      ;(resume?.pages ?? []).forEach((p, i) => p.w > 0 && skip.add(i + 1))
      await uploadBookPages(book.id, src, { skip, signal: ctl.signal, onProgress: (done, total) => setProgress({ done, total }) })
      const ready = await api.finishBook(book.id, notify)
      haptic.success()
      toast.success("Kitob o'quvchilarga ochildi")
      onDone(ready)
    } catch (e) {
      if ((e as Error).name === "AbortError") toast.warning("Yuklash to'xtatildi", "Keyin shu joydan davom ettirasiz")
      else toast.error("Yuklash to'xtadi", (e as Error).message)
      setProgress(null)
    }
  }

  const pct = progress ? Math.round((progress.done / Math.max(1, progress.total)) * 100) : 0

  return (
    <Sheet
      open={open}
      onClose={() => {
        if (busy) return
        onClose()
      }}
      title={resume ? "Yuklashni davom ettirish" : "Kitob yuklash"}
      description={busy ? undefined : "PDF yoki sahifa rasmlari. Fayl shu qurilmada sahifa-rasmga aylantiriladi — asl PDF o'quvchilarga berilmaydi."}
      footer={
        busy ? (
          <Button variant="quiet" className="w-full" onClick={() => abort.current?.abort()}>
            To'xtatish
          </Button>
        ) : (
          <Button size="lg" className="w-full" disabled={!canStart} onClick={start}>
            <Upload size={18} /> {pages ? `${pages} betni yuklash` : "Yuklash"}
          </Button>
        )
      }
    >
      {busy ? (
        <div className="space-y-4 py-6 text-center">
          <div className="text-[44px] font-bold tabular-nums tracking-tight">{pct}%</div>
          <Progress value={pct} className="h-2.5" />
          <p className="text-[14px] text-hint">
            {progress!.done} / {progress!.total} bet yuklandi. Oynani yopmang — telefon uxlab qolsa, keyin shu joydan davom ettirasiz.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <input
            ref={fileRef}
            type="file"
            hidden
            multiple
            accept="application/pdf,.pdf,image/jpeg,image/png,image/webp"
            onChange={(e) => {
              void pick(Array.from(e.target.files ?? []))
              e.target.value = ""
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={reading}
            className={cn(
              "flex w-full items-center gap-3.5 rounded-2xl border-2 border-dashed p-4 text-left transition-colors",
              src ? "border-pen/40 bg-pen-soft/60" : "border-line hover:border-pen/40 hover:bg-raised",
            )}
          >
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-pen-soft text-pen">
              <FileUp size={21} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">
                {reading ? "Fayl o'qilmoqda…" : src ? (src.kind === "pdf" ? src.file.name : `${src.files.length} ta rasm`) : "Faylni tanlang"}
              </span>
              <span className="block text-[13px] text-hint">
                {src ? `${pages} bet · boshqasini tanlash uchun bosing` : "PDF (1500 betgacha) yoki sahifalar rasmi"}
              </span>
            </span>
          </button>

          {!resume && (
            <>
              <Field label="Kitob nomi">
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Masalan: Algebra 9-sinf" maxLength={120} />
              </Field>
              <Field label="Muallif" hint="Ixtiyoriy">
                <Input value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={120} />
              </Field>
              <Field label="Kimlar o'qiydi" hint="Kitob shu guruh va kanallarning a'zolariga ochiladi">
                <div className="flex flex-wrap gap-2">
                  {groups.map((g) => {
                    const on = picked.includes(g.id)
                    return (
                      <button
                        key={g.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setPicked((p) => (on ? p.filter((x) => x !== g.id) : [...p, g.id]))}
                        className={cn(
                          "rounded-full px-3.5 py-2 text-[13.5px] font-semibold transition-colors",
                          on ? "bg-pen text-primary-fg" : "bg-raised text-ink/80 hover:bg-line",
                        )}
                      >
                        {g.name}
                      </button>
                    )
                  })}
                </div>
              </Field>
              <button type="button" onClick={() => setRights(!rights)} className="flex w-full items-start gap-3 rounded-2xl bg-raised p-3.5 text-left">
                <Checkbox checked={rights} className="mt-0.5" />
                <span className="text-[13.5px] leading-snug">
                  Bu kitobni o'quvchilarimga berish huquqim bor (o'zim yozganman, nashriyot ruxsat bergan yoki erkin litsenziyada).
                </span>
              </button>
            </>
          )}
          <div className="flex items-center justify-between gap-3 px-1">
            <span className="text-[14px]">Tayyor bo'lgach guruhlarga e'lon qilish</span>
            <Switch checked={notify} onChange={setNotify} label="Guruhlarga e'lon" />
          </div>
          <p className="flex gap-2 px-1 text-[12.5px] leading-snug text-hint">
            <ShieldCheck size={16} className="mt-px shrink-0 text-pen" />
            Har o'quvchi sahifani o'z ismi va ID'si yozilgan holda ko'radi. Skrinshotni butunlay to'sib bo'lmaydi, lekin tarqalsa — kimdan
            chiqqani ko'rinadi.
          </p>
        </div>
      )}
    </Sheet>
  )
}

/** Kitobdan vazifa berish */
export function BookTaskSheet({
  open,
  onClose,
  book,
  defaultPage,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  book: BookView
  defaultPage?: number
  onSaved: (b: BookView) => void
}) {
  const [title, setTitle] = useState("")
  const [text, setText] = useState("")
  const [from, setFrom] = useState(1)
  const [to, setTo] = useState(1)
  const [days, setDays] = useState<number>(0)
  const [notify, setNotify] = useState(true)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    const p = Math.min(Math.max(1, defaultPage ?? 1), book.total)
    setTitle("")
    setText("")
    setFrom(p)
    setTo(p)
    setDays(0)
    setNotify(book.ready)
  }, [open, defaultPage, book.total, book.ready])

  const valid = title.trim() && from >= 1 && to >= from && to <= book.total
  const dueOptions = useMemo(
    () => [
      { v: 0, l: "Muddatsiz" },
      { v: 1, l: "Ertaga" },
      { v: 3, l: "3 kun" },
      { v: 7, l: "1 hafta" },
    ],
    [],
  )
  const save = async () => {
    if (!valid) return
    setBusy(true)
    try {
      let due: number | undefined
      if (days) {
        const d = new Date()
        d.setDate(d.getDate() + days)
        d.setHours(20, 0, 0, 0)
        due = d.getTime()
      }
      const b = await api.addBookTask(book.id, { title: title.trim(), text: text.trim(), from, to, due, notify })
      haptic.success()
      toast.success(notify ? "Vazifa berildi va guruhga e'lon qilindi" : "Vazifa berildi")
      onSaved(b)
    } catch (e) {
      toast.error("Saqlanmadi", (e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const num = (v: string) => Math.max(1, Math.min(book.total, Number(v.replace(/\D/g, "")) || 1))
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Kitobdan vazifa"
      footer={
        <Button size="lg" className="w-full" disabled={!valid} loading={busy} onClick={save}>
          Vazifa berish
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label="Vazifa">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Masalan: Kvadrat tenglamalarni o'qing" maxLength={120} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Qaysi betdan">
            <Input inputMode="numeric" value={from} onChange={(e) => setFrom(num(e.target.value))} />
          </Field>
          <Field label="Qaysi betgacha">
            <Input inputMode="numeric" value={to} onChange={(e) => setTo(num(e.target.value))} />
          </Field>
        </div>
        {to < from && <p className="-mt-2 px-1 text-[13px] text-danger">Oxirgi bet birinchisidan kichik</p>}
        <Field label="Izoh" hint="Ixtiyoriy: qaysi mashqlar, nimaga e'tibor berish">
          <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} className="min-h-20" />
        </Field>
        <Field label="Muddat">
          <div className="flex flex-wrap gap-2">
            {dueOptions.map((o) => (
              <button
                key={o.v}
                type="button"
                onClick={() => setDays(o.v)}
                className={cn(
                  "rounded-full px-3.5 py-2 text-[13.5px] font-semibold transition-colors",
                  days === o.v ? "bg-pen text-primary-fg" : "bg-raised text-ink/80 hover:bg-line",
                )}
              >
                {o.l}
              </button>
            ))}
          </div>
        </Field>
        {book.ready && (
          <div className="flex items-center justify-between gap-3 px-1">
            <span className="text-[14px]">Guruhlarga e'lon qilish</span>
            <Switch checked={notify} onChange={setNotify} label="Guruhlarga e'lon" />
          </div>
        )}
      </div>
    </Sheet>
  )
}

export function dueText(due?: number) {
  if (!due) return ""
  const d = new Date(due)
  const late = due < Date.now()
  const s = d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" })
  return late ? `muddati o'tgan (${s})` : `${s} gacha`
}
