import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react"
import { useNavigate, useParams, useSearchParams } from "react-router-dom"
import {
  ChevronLeft,
  Eraser,
  Hand,
  Highlighter,
  ListChecks,
  Lock,
  Minus,
  PenLine,
  Plus,
  RotateCw,
  SearchX,
  StickyNote,
  Trash2,
  Undo2,
  X,
} from "lucide-react"
import { useBack } from "@/components/Screen"
import { BookTaskSheet, MARK_COLORS, dueText, pagesText } from "@/components/book/BookKit"
import { Button } from "@/components/ui/button"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Field, Input } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { Checkbox } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { haptic } from "@/lib/telegram"
import type { BookColor, BookMark, BookTask, BookView } from "@/lib/types"
import { cn } from "@/lib/utils"

type Tool = "hand" | "hl" | "pen" | "note" | "erase"
const GAP = 16
const PAD_TOP = 16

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

// ---------- Bitta sahifa ----------
function PageView({
  book,
  n,
  width,
  near,
  marks,
  tasks,
  tool,
  color,
  openNote,
  setOpenNote,
  onAdd,
  onDelete,
  onNoteAt,
  onTaskClick,
}: {
  book: BookView
  n: number
  width: number
  near: boolean
  marks: BookMark[]
  tasks: BookTask[]
  tool: Tool
  color: BookColor
  openNote: string | null
  setOpenNote: (id: string | null) => void
  onAdd: (m: Omit<BookMark, "id" | "at" | "by">) => void
  onDelete: (m: BookMark) => void
  onNoteAt: (page: number, x: number, y: number) => void
  onTaskClick: () => void
}) {
  const p = book.pages![n - 1]
  const height = Math.round((width * p.h) / p.w)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<"idle" | "ok" | "error" | "rate">("idle")
  const [retry, setRetry] = useState(0)
  const [draft, setDraft] = useState<{ kind: "hl" | "pen"; pts: number[] } | null>(null)
  const layerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const cv = canvasRef.current
    if (!cv) return
    if (!near) {
      cv.width = cv.height = 0 // xotira bo'shasin
      setState("idle")
      return
    }
    let off = false
    loadBitmap(book.id, n)
      .then((bmp) => {
        if (off) return
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5)
        const w = Math.min(bmp.width, Math.round(width * dpr))
        cv.width = w
        cv.height = Math.round((w * bmp.height) / bmp.width)
        const ctx = cv.getContext("2d")
        if (ctx) {
          ctx.imageSmoothingQuality = "high"
          ctx.drawImage(bmp, 0, 0, cv.width, cv.height)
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
  }, [near, book.id, n, width, retry])

  // Tez varaqlash cheklovi — biroz kutib o'zi qayta urinadi
  useEffect(() => {
    if (state !== "rate") return
    const t = setTimeout(() => setRetry((r) => r + 1), 20_000)
    return () => clearTimeout(t)
  }, [state])

  const rel = (e: RPointerEvent) => {
    const r = layerRef.current!.getBoundingClientRect()
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]
  }
  const drawing = tool === "hl" || tool === "pen" || tool === "note"
  const down = (e: RPointerEvent) => {
    if (tool === "note") return
    e.currentTarget.setPointerCapture(e.pointerId)
    const [x, y] = rel(e)
    setDraft({ kind: tool as "hl" | "pen", pts: [x, y, x, y] })
  }
  const move = (e: RPointerEvent) => {
    if (!draft) return
    const [x, y] = rel(e)
    if (draft.kind === "hl") setDraft({ ...draft, pts: [draft.pts[0], draft.pts[1], x, y] })
    else {
      const lx = draft.pts[draft.pts.length - 2]
      const ly = draft.pts[draft.pts.length - 1]
      if (Math.hypot(x - lx, (y - ly) * (p.h / p.w)) > 0.004) setDraft({ ...draft, pts: [...draft.pts, x, y] })
    }
  }
  const up = (e: RPointerEvent) => {
    if (tool === "note") {
      const [x, y] = rel(e)
      onNoteAt(n, x, y)
      return
    }
    if (!draft) return
    const d = draft
    setDraft(null)
    if (d.kind === "hl") {
      const [x1, y1, x2, y2] = d.pts
      const m = { page: n, kind: "hl" as const, color, x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }
      if (m.w > 0.01 && m.h > 0.006) onAdd(m)
    } else if (d.pts.length >= 6) {
      onAdd({ page: n, kind: "pen", color, x: 0, y: 0, pts: d.pts.map((v) => Math.round(v * 10000) / 10000) })
    }
  }

  const erase = tool === "erase"
  const pageTasks = tasks.filter((t) => n >= t.from && n <= t.to)
  const pts = (a: number[]) => {
    const out: string[] = []
    for (let i = 0; i + 1 < a.length; i += 2) out.push(`${a[i] * 1000},${a[i + 1] * 1000}`)
    return out.join(" ")
  }

  return (
    <div className="relative mx-auto bg-white shadow-[0_2px_10px_rgba(15,23,42,0.18)]" style={{ width, height }} data-page={n}>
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

      {/* Izohlar: marker va qalam */}
      <svg
        className="absolute inset-0 h-full w-full mix-blend-multiply"
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        style={{ pointerEvents: erase ? "auto" : "none" }}
      >
        {marks.map((m) =>
          m.kind === "hl" ? (
            <rect
              key={m.id}
              x={m.x * 1000}
              y={m.y * 1000}
              width={(m.w ?? 0) * 1000}
              height={(m.h ?? 0) * 1000}
              rx={4}
              fill={MARK_COLORS[m.color].fill}
              fillOpacity={0.38}
              className={erase ? "cursor-pointer hover:fill-opacity-60" : undefined}
              onClick={erase ? () => onDelete(m) : undefined}
            />
          ) : m.kind === "pen" ? (
            <g key={m.id} onClick={erase ? () => onDelete(m) : undefined} className={erase ? "cursor-pointer" : undefined}>
              {erase && <polyline points={pts(m.pts ?? [])} fill="none" stroke="transparent" strokeWidth={22} vectorEffect="non-scaling-stroke" />}
              <polyline
                points={pts(m.pts ?? [])}
                fill="none"
                stroke={MARK_COLORS[m.color].fill}
                strokeWidth={3}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </g>
          ) : null,
        )}
        {draft?.kind === "hl" && (
          <rect
            x={Math.min(draft.pts[0], draft.pts[2]) * 1000}
            y={Math.min(draft.pts[1], draft.pts[3]) * 1000}
            width={Math.abs(draft.pts[2] - draft.pts[0]) * 1000}
            height={Math.abs(draft.pts[3] - draft.pts[1]) * 1000}
            rx={4}
            fill={MARK_COLORS[color].fill}
            fillOpacity={0.38}
          />
        )}
        {draft?.kind === "pen" && (
          <polyline
            points={pts(draft.pts)}
            fill="none"
            stroke={MARK_COLORS[color].fill}
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>

      {/* Chizish qatlami */}
      <div
        ref={layerRef}
        className={cn("absolute inset-0", drawing ? "touch-none" : "pointer-events-none", tool === "note" ? "cursor-copy" : drawing && "cursor-crosshair")}
        onPointerDown={drawing ? down : undefined}
        onPointerMove={drawing ? move : undefined}
        onPointerUp={drawing ? up : undefined}
        onPointerCancel={() => setDraft(null)}
      />

      {/* Vazifa belgisi */}
      {pageTasks.length > 0 && (
        <button
          type="button"
          onClick={onTaskClick}
          className="absolute left-0 top-4 flex max-w-[70%] items-center gap-1.5 rounded-r-full bg-[#4f46e5] py-1 pl-2.5 pr-3 text-[11.5px] font-semibold text-white shadow-md"
        >
          <ListChecks size={13} className="shrink-0" />
          <span className="truncate">{pageTasks[0].title}</span>
          {pageTasks.length > 1 && <span className="shrink-0 opacity-80">+{pageTasks.length - 1}</span>}
        </button>
      )}

      {/* Izoh belgilari */}
      {marks
        .filter((m) => m.kind === "note")
        .map((m) => {
          const open = openNote === m.id
          const right = m.x > 0.55
          return (
            <div key={m.id} className="absolute" style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%`, zIndex: open ? 20 : 10 }}>
              <button
                type="button"
                aria-label="Izoh"
                onClick={() => (erase ? onDelete(m) : setOpenNote(open ? null : m.id))}
                className="grid h-8 w-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white text-white shadow-[0_3px_8px_rgba(0,0,0,0.3)] transition-transform hover:scale-110"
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
      <span className="pointer-events-none absolute -bottom-5 right-1 text-[11px] font-medium tabular-nums text-slate-400">{n}</span>
      <span className="sr-only">{height}</span>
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
  onDeleteTask,
}: {
  book: BookView
  page: number
  onGo: (n: number) => void
  onToggleTask: (t: BookTask) => void
  onNewTask: () => void
  onDeleteTask: (t: BookTask) => void
}) {
  const teacher = book.role !== "student"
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
                <div key={t.id} className={cn("rounded-2xl bg-card p-3.5 shadow-card", here && "ring-2 ring-pen/40")}>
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
                      {teacher && (
                        <div className="mt-2 flex items-center justify-between gap-2 text-[12.5px] text-hint">
                          <span>
                            Bajardi: <b className="text-ink">{t.doneCount ?? 0}</b>
                            {book.members ? ` / ${book.members}` : ""}
                          </span>
                          <button type="button" onClick={() => onDeleteTask(t)} className="text-hint hover:text-danger" aria-label="Vazifani o'chirish">
                            <Trash2 size={15} />
                          </button>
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
  const [noteAt, setNoteAt] = useState<{ page: number; x: number; y: number } | null>(null)
  const [noteText, setNoteText] = useState("")
  const [panel, setPanel] = useState(false)
  const [taskSheet, setTaskSheet] = useState(false)
  const [jump, setJump] = useState(false)
  const [jumpTo, setJumpTo] = useState("")
  const [shield, setShield] = useState(false)
  const mine = useRef<string[]>([])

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
  const pageW = Math.max(240, Math.round(Math.min(boxW - (boxW < 640 ? 16 : 48), 880) * zoom))
  // Sahifalar balandligi oldindan ma'lum: qaysi bet ko'rinayotganini scroll'dan hisoblaymiz
  const offsets = useMemo(() => {
    const out: number[] = []
    let y = PAD_TOP
    for (const p of pages) {
      out.push(y)
      y += Math.round((pageW * p.h) / Math.max(1, p.w)) + GAP + 20
    }
    out.push(y)
    return out
  }, [pages, pageW])

  const onScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el || offsets.length < 2) return
    const probe = el.scrollTop + el.clientHeight * 0.35
    let lo = 0
    let hi = offsets.length - 2
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (offsets[mid] <= probe) lo = mid
      else hi = mid - 1
    }
    setPage(lo + 1)
  }, [offsets])

  const goTo = useCallback(
    (n: number, smooth = true) => {
      const el = scrollRef.current
      if (!el || !offsets.length) return
      const k = Math.min(Math.max(1, n), offsets.length - 1)
      el.scrollTo({ top: offsets[k - 1] - 8, behavior: smooth ? "smooth" : "auto" })
      setPage(k)
    },
    [offsets],
  )

  // Ochilganda: ?page= yoki o'quvchi to'xtagan bet
  const opened = useRef(false)
  useEffect(() => {
    if (!book || opened.current || !boxW || !offsets.length) return
    opened.current = true
    const start = Number(params.get("page")) || (book.role === "student" ? book.last ?? 1 : 1)
    if (start > 1) requestAnimationFrame(() => goTo(start, false))
  }, [book, boxW, offsets, params, goTo])

  // Zoom o'zgarganda joriy bet joyida qolsin
  const lastZoomPage = useRef(page)
  useEffect(() => {
    lastZoomPage.current = page
  }, [page])
  const prevZoom = useRef(zoom)
  useEffect(() => {
    if (prevZoom.current === zoom) return
    prevZoom.current = zoom
    requestAnimationFrame(() => goTo(lastZoomPage.current, false))
  }, [zoom, goTo])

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
        toast.warning("Kitob himoyalangan", "Har bir sahifada ismingiz yozilgan — nusxa tarqalsa, kimdan chiqqani ko'rinadi")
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

  const addMark = async (m: Omit<BookMark, "id" | "at" | "by">) => {
    if (!book) return
    try {
      const saved = await api.addBookMark(book.id, m)
      mine.current.push(saved.id)
      setBook((b) => (b ? { ...b, marks: [...(b.marks ?? []), saved] } : b))
      haptic.tap()
    } catch (e) {
      toast.error("Izoh saqlanmadi", (e as Error).message)
    }
  }
  const delMark = async (m: BookMark) => {
    if (!book) return
    setBook((b) => (b ? { ...b, marks: (b.marks ?? []).filter((x) => x.id !== m.id) } : b))
    try {
      await api.deleteBookMark(book.id, m.id)
      haptic.tap()
    } catch (e) {
      setBook((b) => (b ? { ...b, marks: [...(b.marks ?? []), m] } : b))
      toast.error("O'chirilmadi", (e as Error).message)
    }
  }
  const undo = () => {
    const last = mine.current.pop()
    const m = book?.marks?.find((x) => x.id === last)
    if (m) void delMark(m)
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
    if (!noteAt || !noteText.trim()) return
    await addMark({ page: noteAt.page, kind: "note", color, x: noteAt.x, y: noteAt.y, text: noteText.trim() })
    setNoteAt(null)
    setNoteText("")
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

  const tasks = book.tasks
  const openTasks = tasks.filter((t) => (teacher ? true : !t.done)).length
  const marksBy = (n: number) => (book.marks ?? []).filter((m) => m.page === n)
  const near = (n: number) => n >= page - 2 && n <= page + 3
  const tools: { t: Tool; icon: typeof Hand; label: string }[] = [
    { t: "hand", icon: Hand, label: "Varaqlash" },
    { t: "hl", icon: Highlighter, label: "Marker" },
    { t: "pen", icon: PenLine, label: "Qalam" },
    { t: "note", icon: StickyNote, label: "Izoh" },
    { t: "erase", icon: Eraser, label: "O'chirish" },
  ]
  const panelEl = (
    <ReaderPanel
      book={book}
      page={page}
      onGo={(n) => {
        setPanel(false)
        goTo(n)
      }}
      onToggleTask={toggleTask}
      onNewTask={() => setTaskSheet(true)}
      onDeleteTask={deleteTask}
    />
  )

  return (
    <div className="book-reader fixed inset-0 z-40 flex select-none flex-col bg-[#e8e6e1] dark:bg-[#17171b]" onContextMenu={(e) => e.preventDefault()}>
      <style>{"@media print{.book-reader{display:none!important}}"}</style>
      {/* Yuqori qator */}
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-black/5 bg-card/95 px-2 backdrop-blur-xl sm:px-4">
        {!back.native && (
          <Button size="icon" variant="ghost" aria-label="Orqaga" onClick={() => navigate(backTo)}>
            <ChevronLeft size={22} />
          </Button>
        )}
        <div className="min-w-0 flex-1 pl-1">
          <div className="truncate text-[15px] font-bold leading-tight">{book.title}</div>
          <button type="button" onClick={() => setJump(true)} className="text-[12.5px] font-medium tabular-nums text-hint hover:text-pen">
            {page} / {book.total} bet
          </button>
        </div>
        <div className="hidden items-center rounded-full bg-raised sm:flex">
          <Button size="icon-sm" variant="ghost" aria-label="Kichraytirish" onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}>
            <Minus size={16} />
          </Button>
          <span className="w-11 text-center text-[12.5px] font-semibold tabular-nums">{Math.round(zoom * 100)}%</span>
          <Button size="icon-sm" variant="ghost" aria-label="Kattalashtirish" onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}>
            <Plus size={16} />
          </Button>
        </div>
        {teacher && (
          <Button
            size="sm"
            variant={editing ? "primary" : "secondary"}
            onClick={() => {
              setEditing(!editing)
              setTool(editing ? "hand" : "hl")
            }}
          >
            <PenLine size={16} /> <span className="hidden sm:inline">Izoh</span>
          </Button>
        )}
        <Button size="sm" variant="secondary" className="relative lg:hidden" onClick={() => setPanel(true)} aria-label="Vazifalar">
          <ListChecks size={17} />
          {openTasks > 0 && (
            <span className="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-danger px-1 text-[10.5px] font-bold text-white">
              {openTasks}
            </span>
          )}
        </Button>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Sahifalar */}
        <div
          ref={scrollRef}
          onScroll={onScroll}
          className={cn("relative min-w-0 flex-1 overflow-auto overscroll-contain transition-[filter] duration-150", shield && "blur-2xl")}
          style={{ WebkitTouchCallout: "none" } as React.CSSProperties}
          onDragStart={(e) => e.preventDefault()}
          onClick={(e) => {
            if (openNote && !(e.target as HTMLElement).closest("button")) setOpenNote(null)
          }}
        >
          <div className="relative" style={{ height: offsets[offsets.length - 1] + 80, minWidth: pageW + 16 }}>
            {pages.map((_, i) => {
              const n = i + 1
              return (
                <div key={n} className="absolute inset-x-0 px-2" style={{ top: offsets[i] }}>
                  <PageView
                    book={book}
                    n={n}
                    width={pageW}
                    near={near(n)}
                    marks={marksBy(n)}
                    tasks={tasks}
                    tool={editing ? tool : "hand"}
                    color={color}
                    openNote={openNote}
                    setOpenNote={setOpenNote}
                    onAdd={addMark}
                    onDelete={delMark}
                    onNoteAt={(p, x, y) => {
                      setNoteText("")
                      setNoteAt({ page: p, x, y })
                    }}
                    onTaskClick={() => setPanel(true)}
                  />
                </div>
              )
            })}
          </div>
        </div>

        {/* Kompyuter: o'ng panel */}
        <aside className="hidden w-[340px] shrink-0 overflow-y-auto border-l border-black/5 bg-bg p-4 lg:block">{panelEl}</aside>
      </div>

      {/* Izoh asboblari */}
      {teacher && editing && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[max(16px,env(safe-area-inset-bottom))] z-50 flex justify-center px-3 lg:pr-[340px]">
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 rounded-[22px] bg-[#1f1f26] p-1.5 text-white shadow-[0_12px_32px_-8px_rgba(0,0,0,0.5)]">
            {tools.map(({ t, icon: Icon, label }) => (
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
                className={cn("grid h-10 w-10 place-items-center rounded-2xl transition-colors", tool === t ? "bg-white text-[#1f1f26]" : "hover:bg-white/10")}
              >
                <Icon size={19} />
              </button>
            ))}
            <span className="mx-1 h-6 w-px bg-white/15" />
            {(Object.keys(MARK_COLORS) as BookColor[]).map((c) => (
              <button
                key={c}
                type="button"
                aria-label={MARK_COLORS[c].label}
                aria-pressed={color === c}
                onClick={() => setColor(c)}
                className={cn("grid h-8 w-8 place-items-center rounded-full", color === c && "ring-2 ring-white")}
              >
                <span className="h-5 w-5 rounded-full" style={{ background: MARK_COLORS[c].fill }} />
              </button>
            ))}
            <span className="mx-1 h-6 w-px bg-white/15" />
            <button type="button" title="Bekor qilish" aria-label="Bekor qilish" onClick={undo} className="grid h-10 w-10 place-items-center rounded-2xl hover:bg-white/10">
              <Undo2 size={19} />
            </button>
          </div>
        </div>
      )}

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
            Har bir sahifada sizning ismingiz va ID'ingiz yozilgan. Davom etish uchun ekranga bosing.
          </span>
        </button>
      )}

      <Sheet open={panel} onClose={() => setPanel(false)} title="Kitob bo'yicha">
        <div className="pb-4">{panelEl}</div>
      </Sheet>

      <Sheet
        open={!!noteAt}
        onClose={() => setNoteAt(null)}
        title={`Izoh · ${noteAt?.page ?? ""}-bet`}
        footer={
          <Button size="lg" className="w-full" disabled={!noteText.trim()} onClick={saveNote}>
            Saqlash
          </Button>
        }
      >
        <Textarea autoFocus value={noteText} onChange={(e) => setNoteText(e.target.value)} maxLength={1000} placeholder="O'quvchilar ko'radigan izoh" />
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
              goTo(Number(jumpTo) || 1)
            }}
          >
            O'tish
          </Button>
        }
      >
        <Field label={`1 dan ${book.total} gacha`}>
          <Input inputMode="numeric" autoFocus value={jumpTo} onChange={(e) => setJumpTo(e.target.value.replace(/\D/g, ""))} placeholder={String(page)} />
        </Field>
      </Sheet>

      {teacher && (
        <BookTaskSheet
          open={taskSheet}
          onClose={() => setTaskSheet(false)}
          book={book}
          defaultPage={page}
          onSaved={(b) => {
            setTaskSheet(false)
            setBook((cur) => (cur ? { ...cur, tasks: b.tasks } : b))
          }}
        />
      )}
    </div>
  )
}
