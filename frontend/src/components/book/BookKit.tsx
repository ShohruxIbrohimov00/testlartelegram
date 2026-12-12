import { useEffect, useRef, useState } from "react"
import { BookOpen, FileUp, Plus, ShieldCheck, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, Input } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { Progress } from "@/components/ui/progress"
import { Checkbox, Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { DuePicker, defaultDue } from "@/components/book/DuePicker"
import { Wheel } from "@/components/ui/wheel"
import * as api from "@/lib/api"
import { countPages, sourceFromFiles, suggestTitle, uploadBookPages, type BookSource } from "@/lib/bookUpload"
import { haptic, openLink, openTgLink } from "@/lib/telegram"
import { dayText, hhmm } from "@/lib/week"
import type { BookColor, BookTask, BookView, Group } from "@/lib/types"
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

/** Kitob muqovasi: sahifa rasmisiz (har ochilishda sahifa so'ramaslik uchun) */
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
  preset,
}: {
  open: boolean
  onClose: () => void
  groups: Group[]
  onDone: (b: BookView) => void
  /** Yarim qolgan yuklashni davom ettirish */
  resume?: BookView | null
  /** Oldindan belgilangan guruhlar (kurs ichidan yuklanganda) */
  preset?: Group[]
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
    setPicked((resume?.groups ?? preset ?? (groups.length === 1 ? groups : [])).map((g) => g.id))
    setRights(!!resume)
    setNotify(true)
    setProgress(null)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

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
            O'quvchi faylni yuklab ololmaydi: kitob faqat shu ilovada, guruh a'zolariga ochiladi. Telefon skrinshotini esa dastur to'sa olmaydi.
          </p>
        </div>
      )}
    </Sheet>
  )
}

/** Kitobdan vazifa berish yoki berilganini tahrirlash */
export function BookTaskSheet({
  open,
  onClose,
  book,
  defaultPage,
  task,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  book: BookView
  defaultPage?: number
  /** Berilsa — shu vazifa tahrirlanadi */
  task?: BookTask | null
  onSaved: (b: BookView) => void
}) {
  const [title, setTitle] = useState("")
  const [text, setText] = useState("")
  const [solution, setSolution] = useState("")
  const [more, setMore] = useState(false)
  const [from, setFrom] = useState(1)
  const [to, setTo] = useState(1)
  const [due, setDue] = useState<number | undefined>()
  const [notify, setNotify] = useState(true)
  const [busy, setBusy] = useState(false)
  // Faqat ochilganda to'ldiriladi: ochiq turganda sahifa o'zgarsa ham yozilganlar yo'qolmaydi
  useEffect(() => {
    if (!open) return
    const p = Math.min(Math.max(1, defaultPage ?? 1), book.total)
    setTitle(task?.title ?? "")
    setText(task?.text ?? "")
    setSolution(task?.solution ?? "")
    setMore(!!(task?.text || task?.solution))
    setFrom(task?.from ?? p)
    setTo(task?.to ?? p)
    setDue(task ? task.due || undefined : defaultDue(book.lessons))
    setNotify(book.ready)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const pages = to - from + 1
  const save = async () => {
    setBusy(true)
    const body = { title: title.trim(), text: text.trim(), solution: solution.trim(), from, to, due }
    try {
      const b = task ? await api.editBookTask(book.id, task.id, body) : await api.addBookTask(book.id, { ...body, notify })
      haptic.success()
      toast.success(task ? "Vazifa yangilandi" : notify ? "Vazifa berildi va guruhga e'lon qilindi" : "Vazifa berildi")
      onSaved(b)
    } catch (e) {
      toast.error("Saqlanmadi", (e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={task ? "Vazifani tahrirlash" : "Kitobdan vazifa"}
      footer={
        <Button size="lg" className="w-full" loading={busy} onClick={save}>
          {task ? "Saqlash" : `${pagesText(from, to)} · vazifa berish`}
        </Button>
      }
    >
      <div className="space-y-5 pb-2">
        <div>
          <div className="mb-1.5 grid grid-cols-2 gap-3 px-1 text-center text-[13px] font-semibold text-hint">
            <span>Qaysi betdan</span>
            <span>Qaysi betgacha</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Wheel
              label="Qaysi betdan"
              min={1}
              max={book.total}
              value={from}
              onChange={(v) => {
                // Oraliq uzunligi saqlanadi: boshini sursa, oxiri ham birga suriladi
                setFrom(v)
                setTo(Math.min(book.total, v + (to - from)))
              }}
            />
            <Wheel label="Qaysi betgacha" min={from} max={book.total} value={to} onChange={setTo} />
          </div>
          <p className="mt-1.5 text-center text-[13px] text-hint">{pages} bet</p>
        </div>

        <div className="space-y-2">
          <h3 className="px-1 text-[13px] font-semibold text-hint">Qachongacha</h3>
          <DuePicker value={due} onChange={setDue} lessons={book.lessons} />
        </div>

        <Field label="Vazifa nomi" hint="Bo'sh qoldirsangiz — betlar raqami yoziladi">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Masalan: 3–5-mashqlar" maxLength={120} />
        </Field>
        {more ? (
          <>
            <Field label="Izoh" hint="Qaysi mashqlar, nimaga e'tibor berish">
              <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} className="min-h-20" />
            </Field>
            <Field label="Yechim" hint="Matn yoki videodars havolasi. O'quvchi vazifani bajargach yoki muddat o'tgach ko'radi">
              <Textarea value={solution} onChange={(e) => setSolution(e.target.value)} maxLength={4000} className="min-h-20" />
            </Field>
          </>
        ) : (
          <Button variant="quiet" size="sm" onClick={() => setMore(true)}>
            <Plus size={16} /> Izoh va yechim qo'shish
          </Button>
        )}
        {book.ready && !task && (
          <div className="flex items-center justify-between gap-3 px-1">
            <span className="text-[14px]">Guruhlarga e'lon qilish</span>
            <Switch checked={notify} onChange={setNotify} label="Guruhlarga e'lon" />
          </div>
        )}
      </div>
    </Sheet>
  )
}

/** Yechim matni: havolalar bosiladigan bo'lib chiqadi */
export function SolutionText({ text }: { text: string }) {
  return (
    <span className="whitespace-pre-wrap break-words">
      {text.split(/(https?:\/\/\S+)/g).map((x, i) =>
        /^https?:\/\//.test(x) ? (
          <button key={i} type="button" onClick={() => (/^https:\/\/t\.me\//.test(x) ? openTgLink(x) : openLink(x))} className="break-all text-left font-semibold text-pen underline">
            {x}
          </button>
        ) : (
          x
        ),
      )}
    </span>
  )
}

export function dueText(due?: number) {
  if (!due) return ""
  return due < Date.now() ? `muddati o'tgan (${dayText(due)})` : `${dayText(due)} ${hhmm(due)} gacha`
}
