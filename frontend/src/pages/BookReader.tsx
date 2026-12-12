import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type RefObject } from "react"
import { useNavigate, useParams, useSearchParams } from "react-router-dom"
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  Circle,
  Eraser,
  Highlighter,
  Lightbulb,
  ListChecks,
  ListPlus,
  Lock,
  Minus,
  MousePointer2,
  PenLine,
  Pencil,
  Plus,
  Redo2,
  RotateCw,
  SearchX,
  Slash,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  X,
} from "lucide-react"
import { useBack } from "@/components/Screen"
import { BookTaskSheet, MARK_COLORS, SolutionText, dueText, pagesText } from "@/components/book/BookKit"
import { GripDot, MarkActions, MarkFrame, fontOf, scaleMark, useMarkDrag } from "@/components/book/markEdit"
import { Button } from "@/components/ui/button"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Sheet } from "@/components/ui/modal"
import { Checkbox } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { Wheel } from "@/components/ui/wheel"
import * as api from "@/lib/api"
import { haptic } from "@/lib/telegram"
import type { BookColor, BookMark, BookTask, BookView } from "@/lib/types"
import { cn } from "@/lib/utils"

type Tool = "hand" | "erase" | BookMark["kind"]
type NewMark = Omit<BookMark, "id" | "at" | "by">

const TOOLS: { t: Tool; icon: typeof Type; label: string }[] = [
  { t: "hand", icon: MousePointer2, label: "Tanlash" },
  { t: "hl", icon: Highlighter, label: "Marker" },
  { t: "pen", icon: PenLine, label: "Qalam" },
  { t: "line", icon: Slash, label: "Chiziq" },
  { t: "arrow", icon: ArrowUpRight, label: "Strelka" },
  { t: "box", icon: Square, label: "Ramka" },
  { t: "oval", icon: Circle, label: "Doira" },
  { t: "text", icon: Type, label: "Yozuv" },
  { t: "note", icon: StickyNote, label: "Izoh" },
  { t: "erase", icon: Eraser, label: "O'chirish" },
]
const SIZED: Tool[] = ["pen", "line", "arrow", "box", "oval", "text"]
/** Chiziq qalinligi: sahifa kengligi 1000 birlik deb olingan */
const STROKE = [3, 5, 10]

const GAP = 8
const PAD = 6
const ZOOM_MIN = 0.6
const ZOOM_MAX = 4
const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z))

/** Vazifa betlarining ramka rangi: yonma-yon vazifalar bir-biridan ajralib tursin */
const FRAMES = ["#f59e0b", "#6366f1", "#10b981", "#ec4899", "#0ea5e9"]
type TaskFrame = { task: BookTask; color: string }

/** Hali dolzarb vazifalar: o'quvchida — bajarilmagani, o'qituvchida — muddati o'tmagan va hamma tugatmagani */
function openFrames(book: BookView): TaskFrame[] {
  const teacher = book.role !== "student"
  const now = Date.now()
  return book.tasks
    .map((task, i) => ({ task, color: FRAMES[i % FRAMES.length] }))
    .filter(({ task: t }) => (teacher ? (!t.due || t.due > now) && !(book.members && (t.doneCount ?? 0) >= book.members) : !t.done))
}

// ---------- Sahifa rasmlari keshi (qayta so'ramaslik: server daqiqasiga sahifa sonini cheklaydi) ----------
const bitmaps = new Map<string, ImageBitmap>()
const inflight = new Map<string, Promise<ImageBitmap>>()
const CACHE_MAX = 12

function loadBitmap(bookId: string, n: number): Promise<ImageBitmap> {
  const key = `${bookId}:${n}`
  const hit = bitmaps.get(key)
  if (hit) {
    bitmaps.delete(key)
    bitmaps.set(key, hit)
    return Promise.resolve(hit)
  }
  let p = inflight.get(key)
  if (!p) {
    p = api
      .getBookPage(bookId, n)
      .then((blob) => createImageBitmap(blob))
      .then((bmp) => {
        bitmaps.set(key, bmp)
        while (bitmaps.size > CACHE_MAX) {
          const [k, old] = bitmaps.entries().next().value as [string, ImageBitmap]
          bitmaps.delete(k)
          old.close()
        }
        return bmp
      })
      .finally(() => inflight.delete(key))
    inflight.set(key, p)
  }
  return p
}

function clearBitmaps() {
  bitmaps.forEach((b) => b.close())
  bitmaps.clear()
}

// ---------- Chizilgan belgi (marker, qalam, shakllar) ----------
function MarkShape({ m, h, onErase }: { m: Pick<BookMark, "kind" | "color" | "x" | "y" | "w" | "h" | "pts" | "s">; h: number; onErase?: (e: RPointerEvent | React.MouseEvent) => void }) {
  const fill = MARK_COLORS[m.color].fill
  const sw = STROKE[(m.s || 2) - 1]
  const line = { fill: "none", stroke: fill, strokeWidth: sw, strokeLinecap: "round", strokeLinejoin: "round" } as const
  const p = m.pts ?? []
  const x = m.x * 1000
  const y = m.y * h
  const w = (m.w ?? 0) * 1000
  const ht = (m.h ?? 0) * h
  const shape = (extra: object) => {
    switch (m.kind) {
      case "hl":
        return <rect x={x} y={y} width={w} height={ht} rx={4} fill={fill} fillOpacity={0.38} />
      case "box":
        return <rect x={x} y={y} width={w} height={ht} rx={8} {...line} {...extra} />
      case "oval":
        return <ellipse cx={x + w / 2} cy={y + ht / 2} rx={w / 2} ry={ht / 2} {...line} {...extra} />
      case "pen":
      case "line":
      case "arrow": {
        const out: string[] = []
        for (let i = 0; i + 1 < p.length; i += 2) out.push(`${p[i] * 1000},${p[i + 1] * h}`)
        let head: string | null = null
        if (m.kind === "arrow" && p.length >= 4) {
          const [x1, y1, x2, y2] = [p[0] * 1000, p[1] * h, p[2] * 1000, p[3] * h]
          const a = Math.atan2(y2 - y1, x2 - x1)
          const r = 14 + sw * 3
          const at = (d: number) => `${x2 - r * Math.cos(a + d)},${y2 - r * Math.sin(a + d)}`
          head = `${at(0.5)} ${x2},${y2} ${at(-0.5)}`
        }
        return (
          <>
            <polyline points={out.join(" ")} {...line} {...extra} />
            {head && <polyline points={head} {...line} {...extra} />}
          </>
        )
      }
      default:
        return null
    }
  }
  if (!onErase) return shape({})
  return (
    <g onClick={onErase} className="cursor-pointer" style={{ pointerEvents: "all" }}>
      {m.kind !== "hl" && shape({ stroke: "transparent", strokeWidth: 34 })}
      {shape({})}
    </g>
  )
}

// ---------- Bitta sahifa ----------
function PageView({
  book,
  n,
  width,
  renderWidth,
  marks,
  frame,
  tool,
  color,
  size,
  pinching,
  openNote,
  setOpenNote,
  onAdd,
  onDelete,
  onWriteAt,
  editable,
  selected,
  onSelect,
  onChange,
}: {
  book: BookView
  n: number
  width: number
  /** Kattalashtirish tugagach o'rnashgan kenglik: rasm har kadrda qayta chizilmaydi */
  renderWidth: number
  marks: BookMark[]
  frame?: string
  tool: Tool
  color: BookColor
  size: number
  /** Ikki barmoq ekranda: chizish to'xtaydi */
  pinching: RefObject<boolean>
  openNote: string | null
  setOpenNote: (id: string | null) => void
  onAdd: (m: NewMark) => void
  onDelete: (m: BookMark) => void
  onWriteAt: (kind: "note" | "text", page: number, x: number, y: number) => void
  /** «Tanlash» asbobi: belgini bosib tanlash, surish, o'lchamini o'zgartirish */
  editable: boolean
  selected: string | null
  onSelect: (id: string) => void
  onChange: (from: BookMark, to: BookMark) => void
}) {
  const p = book.pages![n - 1]
  const ratio = p.h / Math.max(1, p.w)
  const H = 1000 * ratio
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<"idle" | "ok" | "error" | "rate">("idle")
  const [retry, setRetry] = useState(0)
  const [draft, setDraft] = useState<NewMark | null>(null)
  const start = useRef<[number, number]>([0, 0])
  const layerRef = useRef<HTMLDivElement>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const { live, begin } = useMarkDrag(pageRef, pinching, onChange)
  const shown = live ? marks.map((m) => (m.id === live.id ? live : m)) : marks
  const chosen = editable ? shown.find((m) => m.id === selected) : undefined
  /** Belgi bosildi: sichqonchada darrov suriladi, barmoqda avval tanlanadi (varaqlashga xalaqit bermasin) */
  const press = (m: BookMark) => (e: RPointerEvent) => {
    if (m.id === selected || e.pointerType === "mouse") {
      onSelect(m.id)
      begin(e, marks.find((x) => x.id === m.id) ?? m, "move")
    }
  }
  const grab = editable ? (m: BookMark) => ({ onPointerDown: press(m), onClick: () => onSelect(m.id) }) : () => ({})

  useEffect(() => {
    const cv = canvasRef.current
    if (!cv) return
    let off = false
    loadBitmap(book.id, n)
      .then((bmp) => {
        if (off) return
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5)
        const w = Math.min(bmp.width, Math.round(renderWidth * dpr))
        if (cv.width !== w) {
          cv.width = w
          cv.height = Math.round((w * bmp.height) / bmp.width)
          const ctx = cv.getContext("2d")
          if (ctx) {
            ctx.imageSmoothingQuality = "high"
            ctx.drawImage(bmp, 0, 0, cv.width, cv.height)
          }
        }
        setState("ok")
      })
      .catch((e) => {
        if (off) return
        setState((e as api.ApiError)?.status === 429 ? "rate" : "error")
      })
    return () => {
      off = true
    }
  }, [book.id, n, renderWidth, retry])
  useEffect(() => {
    const cv = canvasRef.current
    return () => {
      if (cv) cv.width = cv.height = 0 // xotira bo'shasin
    }
  }, [])

  // Tez varaqlash cheklovi — biroz kutib o'zi qayta urinadi
  useEffect(() => {
    if (state !== "rate") return
    const t = setTimeout(() => setRetry((r) => r + 1), 20_000)
    return () => clearTimeout(t)
  }, [state])

  const rel = (e: RPointerEvent): [number, number] => {
    const r = layerRef.current!.getBoundingClientRect()
    const f = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000
    return [f((e.clientX - r.left) / r.width), f((e.clientY - r.top) / r.height)]
  }
  const writing = tool === "note" || tool === "text"
  const drawing = tool !== "hand" && tool !== "erase"
  const down = (e: RPointerEvent) => {
    if (pinching.current || !e.isPrimary || writing) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const [x, y] = rel(e)
    start.current = [x, y]
    const base = { page: n, kind: tool as BookMark["kind"], color, s: size }
    setDraft(tool === "pen" || tool === "line" || tool === "arrow" ? { ...base, x: 0, y: 0, pts: [x, y, x, y] } : { ...base, x, y, w: 0, h: 0 })
  }
  const move = (e: RPointerEvent) => {
    if (!draft || !e.isPrimary) return
    if (pinching.current) return setDraft(null)
    const [x, y] = rel(e)
    const [x0, y0] = start.current
    if (draft.kind === "pen") {
      const a = draft.pts!
      if (Math.hypot(x - a[a.length - 2], (y - a[a.length - 1]) * ratio) > 0.004) setDraft({ ...draft, pts: [...a, x, y] })
    } else if (draft.pts) setDraft({ ...draft, pts: [x0, y0, x, y] })
    else setDraft({ ...draft, x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) })
  }
  const up = (e: RPointerEvent) => {
    if (pinching.current || !e.isPrimary) return setDraft(null)
    if (writing) {
      const [x, y] = rel(e)
      onWriteAt(tool, n, x, y)
      return
    }
    if (!draft) return
    setDraft(null)
    const a = draft.pts
    const big = a
      ? draft.kind === "pen"
        ? a.length >= 6
        : Math.hypot(a[2] - a[0], (a[3] - a[1]) * ratio) > 0.015
      : (draft.w ?? 0) > 0.01 && (draft.h ?? 0) > 0.006
    if (big) onAdd(draft)
  }

  const erase = tool === "erase"
  return (
    <div
      ref={pageRef}
      className="relative mx-auto bg-white"
      style={{ width, height: Math.round(width * ratio), boxShadow: frame ? `0 0 0 4px ${frame}` : "0 1px 4px rgba(15,23,42,0.16)" }}
      data-page={n}
      data-task={frame ? "" : undefined}
    >
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
      {state !== "ok" && (
        <div className="absolute inset-0 grid place-items-center text-center text-[13px] text-slate-400">
          {state === "rate" ? (
            <span className="px-6">Juda tez varaqlayapsiz — sahifa biroz kutib o'zi ochiladi</span>
          ) : state === "error" ? (
            <button type="button" onClick={() => setRetry((r) => r + 1)} className="flex items-center gap-1.5 font-semibold text-slate-500">
              <RotateCw size={15} /> Qayta yuklash
            </button>
          ) : (
            <span className="tabular-nums text-[28px] font-bold text-slate-200">{n}</span>
          )}
        </div>
      )}

      {/* Marker, qalam va shakllar */}
      <svg className="pointer-events-none absolute inset-0 h-full w-full mix-blend-multiply" viewBox={`0 0 1000 ${H}`} preserveAspectRatio="none">
        {shown.map((m) =>
          m.kind === "note" || m.kind === "text" ? null : (
            <g key={m.id} data-mark={m.id} {...grab(m)} style={m.id === chosen?.id ? { touchAction: "none" } : undefined}>
              <MarkShape m={m} h={H} onErase={erase ? () => onDelete(m) : editable ? () => onSelect(m.id) : undefined} />
            </g>
          ),
        )}
        {draft && <MarkShape m={draft} h={H} />}
      </svg>

      {/* Sahifadagi yozuvlar */}
      {shown
        .filter((m) => m.kind === "text")
        .map((m) => (
          <div
            key={m.id}
            data-mark={m.id}
            onClick={erase ? () => onDelete(m) : undefined}
            {...grab(m)}
            className={cn(
              "absolute whitespace-pre-wrap break-words font-semibold leading-[1.2]",
              erase ? "cursor-pointer rounded outline-2 outline-dashed outline-red-400" : editable ? "cursor-pointer" : "pointer-events-none",
              m.id === chosen?.id && "z-[15] cursor-move touch-none rounded outline-2 outline-offset-4 outline-dashed outline-[#4f46e5]",
            )}
            style={{
              left: `${m.x * 100}%`,
              top: `${m.y * 100}%`,
              maxWidth: `${(1 - m.x) * 100}%`,
              fontSize: (fontOf(m) * width) / 1000,
              color: MARK_COLORS[m.color].fill,
            }}
          >
            {m.text}
            {m.id === chosen?.id && <GripDot style={{ left: "calc(100% + 4px)", top: "calc(100% + 4px)", cursor: "nwse-resize" }} onPointerDown={(e) => begin(e, marks.find((x) => x.id === m.id) ?? m, "br")} />}
          </div>
        ))}
      {chosen && <MarkFrame m={chosen} onGrip={(e, g) => begin(e, marks.find((x) => x.id === chosen.id) ?? chosen, g)} />}

      {/* Chizish qatlami */}
      <div
        ref={layerRef}
        className={cn("absolute inset-0", drawing ? "touch-none" : "pointer-events-none", writing ? "cursor-copy" : drawing && "cursor-crosshair")}
        onPointerDown={drawing ? down : undefined}
        onPointerMove={drawing ? move : undefined}
        onPointerUp={drawing ? up : undefined}
        onPointerCancel={() => setDraft(null)}
      />

      {/* Izoh belgilari */}
      {shown
        .filter((m) => m.kind === "note")
        .map((m) => {
          const open = openNote === m.id
          const right = m.x > 0.55
          return (
            <div key={m.id} data-mark={m.id} onPointerDown={editable ? press(m) : undefined} className={cn("absolute", m.id === chosen?.id && "touch-none")} style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%`, zIndex: open ? 20 : 10 }}>
              <button
                type="button"
                aria-label="Izoh"
                onClick={() => (erase ? onDelete(m) : editable ? onSelect(m.id) : setOpenNote(open ? null : m.id))}
                className={cn(m.id === chosen?.id && "outline-2 outline-offset-2 outline-dashed outline-[#4f46e5]", "grid h-8 w-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white text-white shadow-[0_3px_8px_rgba(0,0,0,0.3)] transition-transform hover:scale-110")}
                style={{ background: MARK_COLORS[m.color].fill }}
              >
                {erase ? <Trash2 size={14} /> : <StickyNote size={14} />}
              </button>
              {open && (
                <div
                  className={cn(
                    "absolute top-5 w-[min(260px,70vw)] rounded-2xl bg-white p-3.5 text-left text-[13.5px] leading-snug text-slate-800 shadow-[0_10px_30px_-6px_rgba(15,23,42,0.35)]",
                    right ? "right-0" : "-left-4",
                  )}
                >
                  <div className="whitespace-pre-wrap">{m.text}</div>
                  <div className="mt-2 flex items-center justify-between text-[11.5px] text-slate-400">
                    <span>{m.by}</span>
                    <button type="button" onClick={() => setOpenNote(null)} aria-label="Yopish" className="text-slate-400">
                      <X size={15} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
    </div>
  )
}

// ---------- Panel: vazifalar va shu betdagi izohlar ----------
function ReaderPanel({
  book,
  page,
  onGo,
  onToggleTask,
  onNewTask,
  onEditTask,
  onDeleteTask,
}: {
  book: BookView
  page: number
  onGo: (n: number) => void
  onToggleTask: (t: BookTask) => void
  onNewTask: () => void
  onEditTask: (t: BookTask) => void
  onDeleteTask: (t: BookTask) => void
}) {
  const teacher = book.role !== "student"
  const colors = new Map(openFrames(book).map((f) => [f.task.id, f.color]))
  const notes = (book.marks ?? []).filter((m) => m.kind === "note" && m.page === page)
  return (
    <div className="space-y-5">
      <section>
        <div className="mb-2 flex items-center justify-between px-1">
          <h3 className="text-[12px] font-bold uppercase tracking-[0.06em] text-hint">Vazifalar</h3>
          {teacher && (
            <Button size="sm" variant="quiet" onClick={onNewTask}>
              <Plus size={15} /> Vazifa
            </Button>
          )}
        </div>
        {book.tasks.length === 0 ? (
          <p className="rounded-2xl bg-raised px-4 py-3.5 text-[13.5px] text-hint">
            {teacher ? "Betlarni belgilab vazifa bering — o'quvchilar bajarganini shu yerda ko'rasiz." : "Hozircha vazifa yo'q."}
          </p>
        ) : (
          <div className="space-y-2">
            {book.tasks.map((t) => {
              const here = page >= t.from && page <= t.to
              const late = !!t.due && t.due < Date.now() && !t.done
              return (
                <div
                  key={t.id}
                  className={cn("rounded-2xl border-l-4 border-transparent bg-card p-3.5 shadow-card", here && "ring-2 ring-pen/40")}
                  style={{ borderLeftColor: colors.get(t.id) }}
                >
                  <div className="flex items-start gap-3">
                    {!teacher && (
                      <button type="button" aria-label="Bajardim" onClick={() => onToggleTask(t)} className="mt-0.5">
                        <Checkbox checked={!!t.done} />
                      </button>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className={cn("font-semibold leading-snug", t.done && "text-hint line-through")}>{t.title}</div>
                      <div className="mt-0.5 text-[12.5px] text-hint">
                        <button type="button" onClick={() => onGo(t.from)} className="font-semibold text-pen hover:underline">
                          {pagesText(t.from, t.to)}
                        </button>
                        {t.due ? <span className={cn(late && "text-danger")}> · {dueText(t.due)}</span> : null}
                      </div>
                      {t.text && <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-snug text-ink/80">{t.text}</p>}
                      {t.solution && (
                        <details className="mt-2 rounded-xl bg-success/10 px-3 py-2 text-[13px] leading-snug">
                          <summary className="cursor-pointer font-semibold text-success">Yechim</summary>
                          <div className="mt-1.5">
                            <SolutionText text={t.solution} />
                          </div>
                        </details>
                      )}
                      {t.solutionLocked && (
                        <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-hint">
                          <Lightbulb size={14} /> Yechim vazifani bajargach ochiladi
                        </p>
                      )}
                      {teacher && (
                        <div className="mt-2 flex items-center justify-between gap-2 text-[12.5px] text-hint">
                          <span>
                            Bajardi: <b className="text-ink">{t.doneCount ?? 0}</b>
                            {book.members ? ` / ${book.members}` : ""}
                          </span>
                          <span className="-my-1.5 -mr-2 flex">
                            <button type="button" onClick={() => onEditTask(t)} className="grid h-9 w-9 place-items-center hover:text-pen" aria-label="Vazifani tahrirlash">
                              <Pencil size={15} />
                            </button>
                            <button type="button" onClick={() => onDeleteTask(t)} className="grid h-9 w-9 place-items-center hover:text-danger" aria-label="Vazifani o'chirish">
                              <Trash2 size={15} />
                            </button>
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
      <section>
        <h3 className="mb-2 px-1 text-[12px] font-bold uppercase tracking-[0.06em] text-hint">{page}-betdagi izohlar</h3>
        {notes.length === 0 ? (
          <p className="px-1 text-[13px] text-hint">{teacher ? "«Izoh» asbobi bilan sahifaning istalgan joyiga yozing." : "Bu betda o'qituvchi izohi yo'q."}</p>
        ) : (
          <div className="space-y-2">
            {notes.map((m) => (
              <div key={m.id} className="flex gap-2.5 rounded-2xl bg-card p-3 shadow-card">
                <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: MARK_COLORS[m.color].fill }} />
                <div className="min-w-0 whitespace-pre-wrap text-[13.5px] leading-snug">{m.text}</div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

// ---------- O'qish oynasi ----------
/** edit: mark — oldingi holat, next — keyingisi */
type Step = { op: "add" | "del" | "edit"; mark: BookMark; next?: BookMark }

export function BookReader() {
  const { id = "" } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [book, setBook] = useState<BookView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const backTo = book && book.role !== "student" ? `/teacher/books/${id}` : "/student"
  const back = useBack(backTo)

  const scrollRef = useRef<HTMLDivElement>(null)
  const [boxW, setBoxW] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [page, setPage] = useState(1)
  const [tool, setTool] = useState<Tool>("hand")
  const [color, setColor] = useState<BookColor>("yellow")
  const [editing, setEditing] = useState(false)
  const [openNote, setOpenNote] = useState<string | null>(null)
  const [size, setSize] = useState(2)
  const [noteAt, setNoteAt] = useState<{ kind: "note" | "text"; page: number; x: number; y: number } | null>(null)
  const [noteText, setNoteText] = useState("")
  const [noteEdit, setNoteEdit] = useState<BookMark | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const onMark = useRef(false)
  const [panel, setPanel] = useState(false)
  const [taskSheet, setTaskSheet] = useState<BookTask | "new" | null>(null)
  const [jump, setJump] = useState(false)
  const [jumpTo, setJumpTo] = useState(1)
  const [shield, setShield] = useState(false)
  // Bekor qilish / qaytarish tarixi
  const past = useRef<Step[]>([])
  const future = useRef<Step[]>([])
  const [, bump] = useState(0)

  useEffect(() => {
    api
      .getBook(id)
      .then(setBook)
      .catch((e) => setError((e as Error).message || "Xatolik"))
    return clearBitmaps
  }, [id])

  // Konteyner kengligi
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth))
    ro.observe(el)
    setBoxW(el.clientWidth)
    return () => ro.disconnect()
  }, [book])

  const teacher = !!book && book.role !== "student"
  const pages = useMemo(() => book?.pages ?? [], [book])
  const pageW = Math.max(200, Math.round(Math.min(boxW - (boxW < 640 ? PAD * 2 : 48), 880) * zoom))
  const contentW = Math.max(boxW, pageW + PAD * 2)
  // Sahifalar balandligi oldindan ma'lum: qaysi bet ko'rinayotganini scroll'dan hisoblaymiz
  const offsets = useMemo(() => {
    const out: number[] = []
    let y = PAD
    for (const p of pages) {
      out.push(y)
      y += Math.round(pageW * (p.h / Math.max(1, p.w))) + GAP
    }
    out.push(y)
    return out
  }, [pages, pageW])
  const [renderW, setRenderW] = useState(0)
  useEffect(() => {
    if (!renderW) return setRenderW(pageW)
    const t = setTimeout(() => setRenderW(pageW), 180)
    return () => clearTimeout(t)
  }, [pageW]) // eslint-disable-line react-hooks/exhaustive-deps

  // Kattalashtirish: barmoq (yoki sichqoncha) ostidagi nuqta joyida qoladi.
  // Faqat sahifalar o'lchami o'zgaradi — yuqori va pastki panel bunga umuman qo'shilmaydi.
  type Anchor = { i: number; fy: number; fx: number; cx: number; cy: number }
  const geo = useRef({ offsets, pageW, contentW, zoom })
  const anchor = useRef<Anchor | null>(null)
  const pinching = useRef(false)
  const pageAt = (off: number[], y: number) => {
    let lo = 0
    let hi = Math.max(0, off.length - 2)
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (off[mid] <= y) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  const grab = useCallback((cx: number, cy: number): Anchor | null => {
    const el = scrollRef.current
    const g = geo.current
    if (!el || g.offsets.length < 2) return null
    const i = pageAt(g.offsets, el.scrollTop + cy)
    return {
      i,
      fy: (el.scrollTop + cy - g.offsets[i]) / (g.offsets[i + 1] - g.offsets[i]),
      fx: (el.scrollLeft + cx - (g.contentW - g.pageW) / 2) / g.pageW,
      cx,
      cy,
    }
  }, [])
  const place = useCallback((a: Anchor) => {
    const el = scrollRef.current
    const g = geo.current
    if (!el || a.i + 1 >= g.offsets.length) return
    el.scrollTop = g.offsets[a.i] + a.fy * (g.offsets[a.i + 1] - g.offsets[a.i]) - a.cy
    el.scrollLeft = (g.contentW - g.pageW) / 2 + a.fx * g.pageW - a.cx
  }, [])
  // Ekrandagi oxirgi joy: oyna o'lchami o'zgarganda (telefon burilganda) o'sha bet qoladi
  const seen = useRef<Anchor | null>(null)
  useLayoutEffect(() => {
    geo.current = { offsets, pageW, contentW, zoom }
    const a = anchor.current ?? seen.current
    if (!pinching.current) anchor.current = null
    if (a) place(a)
  }, [offsets, pageW, contentW, zoom, place])

  const zoomTo = useCallback(
    (z: number, at?: { x: number; y: number }) => {
      const el = scrollRef.current
      if (!el) return
      anchor.current = grab(at?.x ?? el.clientWidth / 2, at?.y ?? el.clientHeight / 2)
      const next = clampZoom(z)
      if (next === geo.current.zoom) anchor.current = null
      setZoom(next)
    },
    [grab],
  )

  // Imo-ishoralar: ikki barmoq, Ctrl+g'ildirak. Brauzerning o'z kattalashtirishi bu ekranda o'chiriladi —
  // aks holda u panellarni ham surib, kattalashtirib yuboradi.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
    const old = meta?.content
    if (meta) meta.content = "width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover"

    let d0 = 0
    let z0 = 1
    const mid = (t: TouchList) => {
      const r = el.getBoundingClientRect()
      return { x: (t[0].clientX + t[1].clientX) / 2 - r.left, y: (t[0].clientY + t[1].clientY) / 2 - r.top }
    }
    const dist = (t: TouchList) => Math.max(1, Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY))
    const tStart = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !el.contains(e.target as Node)) return
      pinching.current = true
      d0 = dist(e.touches)
      z0 = geo.current.zoom
      const m = mid(e.touches)
      anchor.current = grab(m.x, m.y)
    }
    const tMove = (e: TouchEvent) => {
      if (e.touches.length < 2) return
      if (e.cancelable) e.preventDefault()
      if (!pinching.current || !anchor.current) return
      const m = mid(e.touches)
      anchor.current = { ...anchor.current, cx: m.x, cy: m.y }
      const z = clampZoom((z0 * dist(e.touches)) / d0)
      if (Math.abs(z - geo.current.zoom) < 0.004) place(anchor.current)
      else setZoom(z)
    }
    const tEnd = (e: TouchEvent) => {
      if (e.touches.length >= 2) return
      anchor.current = null
      if (e.touches.length === 0) pinching.current = false
    }
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      if (!el.contains(e.target as Node)) return
      const r = el.getBoundingClientRect()
      zoomTo(geo.current.zoom * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.008), { x: e.clientX - r.left, y: e.clientY - r.top })
    }
    const stop = (e: Event) => e.preventDefault()
    const opt = { passive: false } as const
    document.addEventListener("touchstart", tStart, { passive: true })
    document.addEventListener("touchmove", tMove, opt)
    document.addEventListener("touchend", tEnd)
    document.addEventListener("touchcancel", tEnd)
    window.addEventListener("wheel", wheel, opt)
    for (const g of ["gesturestart", "gesturechange"]) document.addEventListener(g, stop, opt)
    return () => {
      if (meta && old) meta.content = old
      document.removeEventListener("touchstart", tStart)
      document.removeEventListener("touchmove", tMove)
      document.removeEventListener("touchend", tEnd)
      document.removeEventListener("touchcancel", tEnd)
      window.removeEventListener("wheel", wheel)
      for (const g of ["gesturestart", "gesturechange"]) document.removeEventListener(g, stop)
    }
  }, [book?.id, grab, place, zoomTo])

  const onScroll = useCallback(() => {
    const el = scrollRef.current
    const off = geo.current.offsets
    if (!el || off.length < 2) return
    seen.current = grab(el.clientWidth / 2, 0)
    setPage(pageAt(off, el.scrollTop + el.clientHeight * 0.35) + 1)
  }, [grab])

  const goTo = useCallback((n: number, smooth = true) => {
    const el = scrollRef.current
    const off = geo.current.offsets
    if (!el || off.length < 2) return
    const k = Math.min(Math.max(1, n), off.length - 1)
    // Uzoq betga sakralganda oradagi sahifalar so'ralmaydi
    const near = Math.abs(el.scrollTop - off[k - 1]) < el.clientHeight * 3
    el.scrollTo({ top: off[k - 1] - PAD, behavior: smooth && near ? "smooth" : "auto" })
    setPage(k)
  }, [])

  // Ochilganda: ?page= yoki o'quvchi to'xtagan bet
  const opened = useRef(false)
  useEffect(() => {
    if (!book || opened.current || !boxW || offsets.length < 2) return
    opened.current = true
    const start = Number(params.get("page")) || (book.role === "student" ? book.last ?? 1 : 1)
    if (start > 1) requestAnimationFrame(() => goTo(start, false))
  }, [book, boxW, offsets, params, goTo])

  // O'quvchi: bet 1.5 soniya ko'rinsa — o'qildi
  useEffect(() => {
    if (!book || book.role !== "student") return
    const t = setTimeout(() => {
      api.bookProgress(book.id, page).catch(() => {})
    }, 1500)
    return () => clearTimeout(t)
  }, [book, page])

  // Himoya: oyna fokusdan chiqsa — sahifalar yashiriladi; skrinshot/chop etish tugmalari to'siladi
  useEffect(() => {
    const hide = () => setShield(true)
    const vis = () => {
      if (document.visibilityState === "hidden") setShield(true)
    }
    const key = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase()
      const tag = (e.target as HTMLElement)?.tagName
      const typing = tag === "INPUT" || tag === "TEXTAREA"
      const combo = (e.ctrlKey || e.metaKey) && (k === "p" || k === "s" || (k === "c" && !typing))
      const mac = e.metaKey && e.shiftKey && ["3", "4", "5", "s"].includes(k)
      if (k === "printscreen" || combo || mac) {
        e.preventDefault()
        setShield(true)
        void navigator.clipboard?.writeText("").catch(() => {})
        toast.warning("Kitob himoyalangan", "Nusxa olish, saqlash va chop etish o'chirilgan")
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !typing) {
        if (k === "arrowright" || k === "pagedown") {
          e.preventDefault()
          goTo(page + 1)
        } else if (k === "arrowleft" || k === "pageup") {
          e.preventDefault()
          goTo(page - 1)
        }
      }
    }
    window.addEventListener("blur", hide)
    document.addEventListener("visibilitychange", vis)
    window.addEventListener("keydown", key)
    const block = (e: Event) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag !== "INPUT" && tag !== "TEXTAREA") e.preventDefault()
    }
    document.addEventListener("copy", block)
    return () => {
      window.removeEventListener("blur", hide)
      document.removeEventListener("visibilitychange", vis)
      window.removeEventListener("keydown", key)
      document.removeEventListener("copy", block)
    }
  }, [goTo, page])

  const setMarks = (f: (m: BookMark[]) => BookMark[]) => setBook((b) => (b ? { ...b, marks: f(b.marks ?? []) } : b))
  // Belgi darrov ko'rinadi, server javobi kelgach haqiqiy ID oladi
  const putMark = async (m: NewMark): Promise<BookMark | null> => {
    if (!book) return null
    const tmp: BookMark = { ...m, id: `tmp${Math.random().toString(36).slice(2)}`, at: Date.now() }
    setMarks((list) => [...list, tmp])
    try {
      const saved = await api.addBookMark(book.id, m)
      setMarks((list) => list.map((x) => (x.id === tmp.id ? saved : x)))
      return saved
    } catch (e) {
      setMarks((list) => list.filter((x) => x.id !== tmp.id))
      toast.error("Belgi saqlanmadi", (e as Error).message)
      return null
    }
  }
  const dropMark = async (m: BookMark) => {
    if (!book || m.id.startsWith("tmp")) return false
    setMarks((list) => list.filter((x) => x.id !== m.id))
    try {
      await api.deleteBookMark(book.id, m.id)
      return true
    } catch (e) {
      setMarks((list) => [...list, m])
      toast.error("O'chirilmadi", (e as Error).message)
      return false
    }
  }
  const record = (s: Step) => {
    past.current.push(s)
    future.current = []
    bump((v) => v + 1)
  }
  const addMark = async (m: NewMark) => {
    haptic.tap()
    const saved = await putMark(m)
    if (saved) record({ op: "add", mark: saved })
    return saved
  }
  const delMark = async (m: BookMark) => {
    haptic.tap()
    if (await dropMark(m)) record({ op: "del", mark: m })
  }
  // Surish, o'lcham, rang, matn: darrov ko'rinadi, xato bo'lsa qaytadi
  const putEdit = async (from: BookMark, to: BookMark) => {
    if (!book) return false
    setMarks((list) => list.map((x) => (x.id === to.id ? to : x)))
    try {
      await api.updateBookMark(book.id, to)
      return true
    } catch (e) {
      setMarks((list) => list.map((x) => (x.id === from.id ? from : x)))
      toast.error("O'zgarish saqlanmadi", (e as Error).message)
      return false
    }
  }
  const editMark = async (from: BookMark, to: BookMark) => {
    if (from.id.startsWith("tmp") || JSON.stringify(from) === JSON.stringify(to)) return
    if (await putEdit(from, to)) record({ op: "edit", mark: from, next: to })
  }
  const picked = editing && tool === "hand" ? (book?.marks ?? []).find((m) => m.id === sel) : undefined
  useEffect(() => {
    if (!picked) return
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === "INPUT" || tag === "TEXTAREA") return
      if (e.key === "Delete" || e.key === "Backspace") void delMark(picked)
      else if (e.key === "Escape") setSel(null)
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  })
  const histBusy = useRef(false)
  /** dir = -1: bekor qilish, 1: qaytarish */
  const travel = async (dir: -1 | 1) => {
    const [src, dst] = dir < 0 ? [past.current, future.current] : [future.current, past.current]
    const s = src[src.length - 1]
    if (!s || histBusy.current) return
    histBusy.current = true
    haptic.select()
    if (s.op === "edit") {
      const [a, b] = dir < 0 ? [s.next!, s.mark] : [s.mark, s.next!]
      if (await putEdit(a, b)) {
        src.pop()
        dst.push(s)
      }
      histBusy.current = false
      bump((v) => v + 1)
      return
    }
    const put = (s.op === "add") === dir > 0
    let mark: BookMark | null = s.mark
    if (put) {
      const { page, kind, color, x, y, w, h, pts, s: size, f, text } = s.mark
      mark = await putMark({ page, kind, color, x, y, w, h, pts, s: size, f, text })
      // Qayta qo'yilgan belgi yangi ID oladi: tarixdagi eski ID ham yangilanadi
      const was = s.mark.id
      if (mark)
        for (const x of [...src, ...dst]) {
          if (x === s) continue
          if (x.mark.id === was) x.mark = x.op === "edit" ? { ...x.mark, id: mark.id } : mark
          if (x.next?.id === was) x.next = { ...x.next, id: mark.id }
        }
    } else if (!(await dropMark(s.mark))) mark = null
    if (mark) {
      src.pop()
      dst.push({ op: s.op, mark })
    }
    histBusy.current = false
    bump((v) => v + 1)
  }
  const toggleTask = async (t: BookTask) => {
    if (!book) return
    const done = !t.done
    setBook((b) => (b ? { ...b, tasks: b.tasks.map((x) => (x.id === t.id ? { ...x, done } : x)) } : b))
    try {
      await api.bookTaskDone(book.id, t.id, done)
      if (done) {
        haptic.success()
        toast.success("Barakalla!", "Vazifa bajarildi deb belgilandi")
      }
    } catch (e) {
      setBook((b) => (b ? { ...b, tasks: b.tasks.map((x) => (x.id === t.id ? { ...x, done: !done } : x)) } : b))
      toast.error("Saqlanmadi", (e as Error).message)
    }
  }
  const deleteTask = async (t: BookTask) => {
    if (!book) return
    try {
      setBook(await api.deleteBookTask(book.id, t.id))
    } catch (e) {
      toast.error("O'chirilmadi", (e as Error).message)
    }
  }
  const saveNote = async () => {
    if (noteEdit && noteText.trim()) {
      const m = noteEdit
      setNoteEdit(null)
      await editMark(m, { ...m, text: noteText.trim() })
      return
    }
    if (!noteAt || !noteText.trim()) return
    const m = { page: noteAt.page, kind: noteAt.kind, color, s: size, x: noteAt.x, y: noteAt.y, text: noteText.trim() }
    setNoteAt(null)
    setNoteText("")
    const saved = await addMark(m)
    // Yozuv qo'yilgach darrov surish va kattalashtirish mumkin bo'lsin
    if (saved && saved.kind === "text") {
      setTool("hand")
      setSel(saved.id)
    }
  }

  if (error)
    return (
      <div className="grid min-h-[70vh] place-items-center p-4">
        <EmptyState
          icon={<SearchX size={26} />}
          title="Kitob ochilmadi"
          text={error}
          action={<Button onClick={() => navigate("/")}>Bosh sahifa</Button>}
        />
      </div>
    )
  if (!book)
    return (
      <div className="p-4">
        <PageSkeleton />
      </div>
    )
  if (!book.ready && book.role === "student")
    return (
      <div className="grid min-h-[70vh] place-items-center p-4">
        <EmptyState icon={<Lock size={24} />} title="Kitob hali tayyor emas" text="O'qituvchi yuklashni tugatgach ochiladi." />
      </div>
    )

  const frames = openFrames(book)
  const here = frames.filter((f) => page >= f.task.from && page <= f.task.to)
  // Shu betdagi vazifa, bo'lmasa — eng yaqin muddatlisi (bir bosishda o'sha betga o'tiladi)
  const strip = here[0] ?? [...frames].sort((a, b) => (a.task.due || Infinity) - (b.task.due || Infinity))[0]
  const first = Math.max(1, page - 2)
  const visible = pages.slice(first - 1, page + 3).map((_, i) => first + i)
  const draw = editing ? tool : "hand"
  const panelEl = (
    <ReaderPanel
      book={book}
      page={page}
      onGo={(n) => {
        setPanel(false)
        goTo(n)
      }}
      onToggleTask={toggleTask}
      onNewTask={() => setTaskSheet("new")}
      onEditTask={setTaskSheet}
      onDeleteTask={deleteTask}
    />
  )

  return (
    <div className="book-reader fixed inset-0 z-40 flex touch-pan-x touch-pan-y select-none flex-col overflow-hidden bg-[#e8e6e1] dark:bg-[#17171b]" onContextMenu={(e) => e.preventDefault()}>
      <style>{"@media print{.book-reader{display:none!important}}"}</style>
      {/* Yuqori qator */}
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-black/5 bg-card/95 px-2 backdrop-blur-xl sm:px-4">
        {!back.native && (
          <Button size="icon" variant="ghost" aria-label="Orqaga" onClick={back.go}>
            <ChevronLeft size={22} />
          </Button>
        )}
        <div className="min-w-0 flex-1 pl-1">
          <div className="truncate text-[15px] font-bold leading-tight">{book.title}</div>
          <button type="button" onClick={() => {
            setJumpTo(page)
            setJump(true)
          }} className="text-[12.5px] font-medium tabular-nums text-hint hover:text-pen">
            {page} / {book.total} bet
            {Math.abs(zoom - 1) > 0.02 && <span className="sm:hidden"> · {Math.round(zoom * 100)}%</span>}
          </button>
        </div>
        <div className="hidden items-center rounded-full bg-raised sm:flex">
          <Button size="icon-sm" variant="ghost" aria-label="Kichraytirish" onClick={() => zoomTo(zoom - 0.2)}>
            <Minus size={16} />
          </Button>
          <button type="button" title="Asl o'lcham" onClick={() => zoomTo(1)} className="w-11 text-center text-[12.5px] font-semibold tabular-nums">
            {Math.round(zoom * 100)}%
          </button>
          <Button size="icon-sm" variant="ghost" aria-label="Kattalashtirish" onClick={() => zoomTo(zoom + 0.2)}>
            <Plus size={16} />
          </Button>
        </div>
        {teacher && (
          <Button
            size="sm"
            variant={editing ? "primary" : "secondary"}
            aria-label="Chizish"
            aria-pressed={editing}
            onClick={() => {
              setEditing(!editing)
              setSel(null)
              setTool(editing ? "hand" : "hl")
            }}
          >
            <PenLine size={16} /> <span className="hidden sm:inline">Chizish</span>
          </Button>
        )}
        {teacher && (
          <Button size="sm" variant="secondary" onClick={() => setTaskSheet("new")} aria-label="Vazifa berish">
            <ListPlus size={17} /> <span className="hidden sm:inline">Vazifa</span>
          </Button>
        )}
        <Button size="sm" variant="secondary" className="relative lg:hidden" onClick={() => setPanel(true)} aria-label="Vazifalar">
          <ListChecks size={17} />
          {frames.length > 0 && (
            <span className="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-danger px-1 text-[10.5px] font-bold text-white">
              {frames.length}
            </span>
          )}
        </Button>
      </header>

      {/* Vazifa qatori: sahifa ustiga hech narsa yopishtirilmaydi */}
      {strip && (
        <div className="flex h-11 shrink-0 items-center gap-2.5 border-b border-black/5 bg-card px-3 sm:px-4">
          <span className="h-5 w-1.5 shrink-0 rounded-full" style={{ background: strip.color }} />
          <button type="button" onClick={() => (here.length ? setPanel(true) : goTo(strip.task.from))} className="min-w-0 flex-1 text-left leading-tight">
            <span className="block truncate text-[13.5px] font-semibold">
              {strip.task.title}
              {here.length > 1 && <span className="text-hint"> +{here.length - 1}</span>}
            </span>
            <span className="block truncate text-[12px] text-hint">
              {pagesText(strip.task.from, strip.task.to)}
              {strip.task.due ? ` · ${dueText(strip.task.due)}` : ""}
            </span>
          </button>
          {here.length === 0 ? (
            <Button size="sm" variant="quiet" onClick={() => goTo(strip.task.from)}>
              O'tish
            </Button>
          ) : teacher ? (
            <span className="shrink-0 text-[12.5px] tabular-nums text-hint">
              Bajardi: <b className="text-ink">{strip.task.doneCount ?? 0}</b>
              {book.members ? `/${book.members}` : ""}
            </span>
          ) : (
            <Button size="sm" onClick={() => toggleTask(strip.task)}>
              <Check size={15} /> Bajardim
            </Button>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
        {/* Sahifalar */}
        <div
          ref={scrollRef}
          onScroll={onScroll}
          className={cn("relative min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain transition-[filter] duration-150", shield && "blur-2xl")}
          style={{ WebkitTouchCallout: "none" } as React.CSSProperties}
          onDragStart={(e) => e.preventDefault()}
          // Belgi bosilganda ustida ramka paydo bo'ladi va "click" sahifaga tushadi — shuning uchun bosilgan joy eslab qolinadi
          onPointerDownCapture={(e) => {
            onMark.current = !!(e.target as HTMLElement).closest("[data-mark],[data-grip],.cursor-move")
          }}
          onClick={(e) => {
            if (openNote && !(e.target as HTMLElement).closest("button")) setOpenNote(null)
            if (sel && !onMark.current) setSel(null)
          }}
          onDoubleClick={(e) => {
            if (draw !== "hand" || (e.target as HTMLElement).closest("button,[data-mark],[data-grip],.cursor-move")) return
            const r = e.currentTarget.getBoundingClientRect()
            zoomTo(zoom > 1.3 ? 1 : 2, { x: e.clientX - r.left, y: e.clientY - r.top })
          }}
        >
          <div className="relative" style={{ height: offsets[offsets.length - 1] + PAD, width: contentW }}>
            {visible.map((n) => (
              <div key={n} className="absolute inset-x-0" style={{ top: offsets[n - 1] }}>
                <PageView
                  book={book}
                  n={n}
                  width={pageW}
                  renderWidth={renderW || pageW}
                  marks={(book.marks ?? []).filter((m) => m.page === n)}
                  frame={frames.find((f) => n >= f.task.from && n <= f.task.to)?.color}
                  tool={draw}
                  color={color}
                  size={size}
                  pinching={pinching}
                  openNote={openNote}
                  setOpenNote={setOpenNote}
                  onAdd={addMark}
                  onDelete={delMark}
                  editable={editing && tool === "hand"}
                  selected={sel}
                  onSelect={(mid) => {
                    if (mid === sel) return
                    haptic.select()
                    setSel(mid)
                    setOpenNote(null)
                  }}
                  onChange={editMark}
                  onWriteAt={(kind, p, x, y) => {
                    setNoteText("")
                    setNoteAt({ kind, page: p, x, y })
                  }}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Chizish paneli: oynaning qotirilgan qismi — kitob kattalashsa ham joyi va o'lchami o'zgarmaydi */}
        {teacher && editing && (
          <div className="book-dock relative z-10 shrink-0 border-t border-black/5 bg-[#1f1f26] px-2 pb-[max(8px,env(safe-area-inset-bottom))] pt-2 text-white">
            {picked && (
              <MarkActions
                m={picked}
                onScale={(k) => editMark(picked, scaleMark(picked, k))}
                onText={() => {
                  setNoteText(picked.text ?? "")
                  setNoteEdit(picked)
                }}
                onCopy={async () => {
                  const { page, kind, color, x, y, w, h, pts, s, f, text } = picked
                  const d = 0.03
                  const c = (v: number) => Math.min(0.97, v + d)
                  const saved = await addMark({ page, kind, color, x: pts ? x : c(x), y: pts ? y : c(y), w, h, pts: pts?.map(c), s, f, text })
                  if (saved) setSel(saved.id)
                }}
                onDelete={() => void delMark(picked)}
                onDone={() => setSel(null)}
              />
            )}
            <div className="mx-auto flex max-w-[860px] flex-col gap-1.5 xl:flex-row xl:items-center xl:justify-center xl:gap-3">
              <div className="grid grid-cols-10 gap-0.5 xl:flex">
                {TOOLS.map(({ t, icon: Icon, label }) => (
                  <button
                    key={t}
                    type="button"
                    title={label}
                    aria-label={label}
                    aria-pressed={tool === t}
                    onClick={() => {
                      haptic.select()
                      setTool(t)
                    }}
                    className={cn("flex h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl transition-colors xl:w-[52px]", tool === t ? "bg-white text-[#1f1f26]" : "text-white/85 hover:bg-white/10")}
                  >
                    <Icon size={18} />
                    <span className="max-w-full truncate text-[9px] font-semibold leading-none max-[430px]:hidden">{label}</span>
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between gap-1 xl:justify-start">
                <div className="flex">
                  {(Object.keys(MARK_COLORS) as BookColor[]).map((c) => (
                    <button key={c} type="button" aria-label={MARK_COLORS[c].label} aria-pressed={(picked?.color ?? color) === c} onClick={() => {
                      setColor(c)
                      if (picked) void editMark(picked, { ...picked, color: c })
                    }} className="grid h-10 w-8 place-items-center">
                      <span className={cn("h-[22px] w-[22px] rounded-full", (picked?.color ?? color) === c && "ring-2 ring-white ring-offset-2 ring-offset-[#1f1f26]")} style={{ background: MARK_COLORS[c].fill }} />
                    </button>
                  ))}
                </div>
                <div className={cn("flex rounded-xl bg-white/8 transition-opacity", !SIZED.includes(picked?.kind ?? tool) && "pointer-events-none opacity-35")}>
                  {[1, 2, 3].map((v) => (
                    <button key={v} type="button" aria-label={`Qalinlik ${v}`} aria-pressed={(picked?.s ?? size) === v} onClick={() => {
                      setSize(v)
                      if (picked) void editMark(picked, { ...picked, s: v, f: undefined })
                    }} className={cn("grid h-10 w-8 place-items-center rounded-xl", (picked?.s ?? size) === v && "bg-white/20")}>
                      <span className="rounded-full bg-white" style={{ width: 3 + v * 4, height: 3 + v * 4 }} />
                    </button>
                  ))}
                </div>
                <div className="flex">
                  <button type="button" title="Bekor qilish" aria-label="Bekor qilish" disabled={!past.current.length} onClick={() => travel(-1)} className="grid h-10 w-9 place-items-center rounded-xl hover:bg-white/10 disabled:opacity-35">
                    <Undo2 size={19} />
                  </button>
                  <button type="button" title="Qaytarish" aria-label="Qaytarish" disabled={!future.current.length} onClick={() => travel(1)} className="grid h-10 w-9 place-items-center rounded-xl hover:bg-white/10 disabled:opacity-35">
                    <Redo2 size={19} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
        </div>

        {/* Kompyuter: o'ng panel */}
        <aside className="hidden w-[340px] shrink-0 overflow-y-auto border-l border-black/5 bg-bg p-4 lg:block">{panelEl}</aside>
      </div>

      {/* Himoya pardasi */}
      {shield && (
        <button
          type="button"
          onClick={() => setShield(false)}
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-3 bg-black/55 p-6 text-center text-white backdrop-blur-2xl"
        >
          <span className="grid h-16 w-16 place-items-center rounded-full bg-white/15">
            <Lock size={28} />
          </span>
          <span className="text-[18px] font-bold">Kitob himoyalangan</span>
          <span className="max-w-[300px] text-[14px] leading-snug text-white/75">
            Ilovadan chiqilganda sahifalar yashiriladi. Davom etish uchun ekranga bosing.
          </span>
        </button>
      )}

      <Sheet open={panel} onClose={() => setPanel(false)} title="Kitob bo'yicha">
        <div className="pb-4">{panelEl}</div>
      </Sheet>

      <Sheet
        open={!!noteAt || !!noteEdit}
        onClose={() => {
          setNoteAt(null)
          setNoteEdit(null)
        }}
        title={`${(noteAt ?? noteEdit)?.kind === "text" ? "Yozuv" : "Izoh"} · ${(noteAt ?? noteEdit)?.page ?? ""}-bet`}
        footer={
          <Button size="lg" className="w-full" disabled={!noteText.trim()} onClick={saveNote}>
            Saqlash
          </Button>
        }
      >
        <Textarea autoFocus value={noteText} onChange={(e) => setNoteText(e.target.value)} maxLength={1000} placeholder={(noteAt ?? noteEdit)?.kind === "text" ? "Sahifa ustiga yoziladigan matn" : "O'quvchilar ko'radigan izoh"} />
      </Sheet>

      <Sheet
        open={jump}
        onClose={() => setJump(false)}
        title="Betga o'tish"
        footer={
          <Button
            size="lg"
            className="w-full"
            onClick={() => {
              setJump(false)
              goTo(jumpTo)
            }}
          >
            O'tish
          </Button>
        }
      >
        <Wheel label="Bet raqami" min={1} max={book.total} value={jumpTo} onChange={setJumpTo} className="mx-auto max-w-[220px]" />
      </Sheet>

      {teacher && (
        <BookTaskSheet
          open={!!taskSheet}
          onClose={() => setTaskSheet(null)}
          book={book}
          defaultPage={page}
          task={taskSheet === "new" ? null : taskSheet}
          onSaved={(b) => {
            setTaskSheet(null)
            setBook((cur) => (cur ? { ...cur, tasks: b.tasks } : b))
          }}
        />
      )}
    </div>
  )
}
