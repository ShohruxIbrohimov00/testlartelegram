import { useRef, useState, type PointerEvent as RPointerEvent, type RefObject } from "react"
import { Check, Copy, Minus, Pencil, Plus, Trash2 } from "lucide-react"
import { haptic } from "@/lib/telegram"
import type { BookMark } from "@/lib/types"
import { cn } from "@/lib/utils"

/** Yozuv o'lchami: sahifa kengligi 1000 birlik deb olingan */
export const FONT = [24, 34, 50]
const FONT_MIN = 10
const FONT_MAX = 160
export const fontOf = (m: Pick<BookMark, "s" | "f">) => m.f || FONT[(m.s || 2) - 1]
const clampFont = (v: number) => Math.round(Math.min(FONT_MAX, Math.max(FONT_MIN, v)) * 10) / 10

type Box = { x: number; y: number; w: number; h: number }
/** Sahifaga nisbatan (0..1) chegaralari. Yozuv va izoh o'lchami ekrandan olinadi. */
export function markBox(m: BookMark, el?: Element | null, page?: Element | null): Box {
  if (m.pts?.length) {
    const xs = m.pts.filter((_, i) => i % 2 === 0)
    const ys = m.pts.filter((_, i) => i % 2 === 1)
    const x = Math.min(...xs)
    const y = Math.min(...ys)
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
  }
  if ((m.kind === "text" || m.kind === "note") && el && page) {
    const a = el.getBoundingClientRect()
    const b = page.getBoundingClientRect()
    return m.kind === "note" ? { x: m.x, y: m.y, w: 0, h: 0 } : { x: m.x, y: m.y, w: a.width / b.width, h: a.height / b.height }
  }
  return { x: m.x, y: m.y, w: m.w ?? 0, h: m.h ?? 0 }
}

const r4 = (v: number) => Math.round(v * 10000) / 10000
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(a, b), Math.max(a, v))

/** Belgini surish: sahifadan chiqib ketmaydi */
export function shiftMark(m: BookMark, b: Box, dx: number, dy: number): BookMark {
  const x = clamp(dx, -b.x, 1 - b.x - Math.min(b.w, 1 - b.x))
  const y = clamp(dy, -b.y, 1 - b.y - Math.min(b.h, 1 - b.y))
  if (m.pts) return { ...m, pts: m.pts.map((v, i) => r4(v + (i % 2 ? y : x))) }
  return { ...m, x: r4(m.x + x), y: r4(m.y + y) }
}

export type Grip = "move" | "tl" | "tr" | "bl" | "br" | "p0" | "p1"

/** Chetidan tortish: qarama-qarshi burchak joyida qoladi */
function stretch(m: BookMark, b: Box, g: Grip, dx: number, dy: number, ratio: number): BookMark {
  if (g === "p0" || g === "p1") {
    const i = g === "p0" ? 0 : 2
    const pts = [...m.pts!]
    pts[i] = r4(clamp(pts[i] + dx, 0, 1))
    pts[i + 1] = r4(clamp(pts[i + 1] + dy, 0, 1))
    return { ...m, pts }
  }
  if (m.kind === "text") {
    // Diagonal bo'yicha: shrift o'sadi yoki kichrayadi
    const w = b.w || 0.01
    const h = (b.h || 0.01) * ratio
    const k = ((w + dx) * w + (h + dy * ratio) * h) / (w * w + h * h)
    return { ...m, f: clampFont(fontOf(m) * Math.max(0.1, k)) }
  }
  const left = g === "tl" || g === "bl"
  const top = g === "tl" || g === "tr"
  const ax = left ? b.x + b.w : b.x
  const ay = top ? b.y + b.h : b.y
  let w = clamp(b.w + (left ? -dx : dx), 0.012, left ? ax : 1 - ax)
  let h = clamp(b.h + (top ? -dy : dy), 0.008, top ? ay : 1 - ay)
  if (m.pts) {
    // Qo'lda chizilgani shaklini yo'qotmasin: ikki tomoni teng o'zgaradi
    const k = Math.min(Math.max(b.w > 0.01 ? w / b.w : 0, b.h > 0.008 ? h / b.h : 0) || 1, (left ? ax : 1 - ax) / Math.max(b.w, 0.001), (top ? ay : 1 - ay) / Math.max(b.h, 0.001))
    w = b.w * k
    h = b.h * k
    const x = left ? ax - w : ax
    const y = top ? ay - h : ay
    return { ...m, pts: m.pts.map((v, i) => r4(i % 2 ? y + (v - b.y) * k : x + (v - b.x) * k)) }
  }
  return { ...m, x: r4(left ? ax - w : ax), y: r4(top ? ay - h : ay), w: r4(w), h: r4(h) }
}

/** Tanlangan belgini surish va o'lchamini o'zgartirish. live — harakat paytidagi ko'rinish, qo'yib yuborilganda saqlanadi. */
export function useMarkDrag(page: RefObject<HTMLDivElement | null>, pinching: RefObject<boolean>, onCommit: (from: BookMark, to: BookMark) => void) {
  const [live, setLive] = useState<BookMark | null>(null)
  const busy = useRef(false)
  const begin = (e: RPointerEvent, m: BookMark, grip: Grip) => {
    const pg = page.current
    if (!pg || busy.current || !e.isPrimary || pinching.current || m.id.startsWith("tmp")) return
    e.preventDefault()
    e.stopPropagation()
    busy.current = true
    const r = pg.getBoundingClientRect()
    const box = markBox(m, pg.querySelector(`[data-mark="${m.id}"]`), pg)
    const [x0, y0, pid] = [e.clientX, e.clientY, e.pointerId]
    let next: BookMark | null = null
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return
      if (pinching.current) return end(false)
      const [px, py] = [ev.clientX - x0, ev.clientY - y0]
      if (!next && Math.hypot(px, py) < 4) return
      next = grip === "move" ? shiftMark(m, box, px / r.width, py / r.height) : stretch(m, box, grip, px / r.width, py / r.height, r.height / r.width)
      setLive(next)
    }
    const end = (save: boolean) => {
      busy.current = false
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", cancel)
      setLive(null)
      if (save && next) onCommit(m, next)
    }
    const up = (ev: PointerEvent) => ev.pointerId === pid && end(true)
    const cancel = (ev: PointerEvent) => ev.pointerId === pid && end(false)
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", cancel)
  }
  return { live, begin }
}

/** Tanlangan belgi atrofidagi ramka va tutqichlar */
export function MarkFrame({ m, onGrip }: { m: BookMark; onGrip: (e: RPointerEvent, g: Grip) => void }) {
  if (m.kind === "note" || m.kind === "text") return null // ularning ramkasi o'z elementida
  const b = markBox(m)
  const dot = (g: Grip, left: number, top: number, cursor: string) => <GripDot key={g} style={{ left: `${left * 100}%`, top: `${top * 100}%`, cursor }} onPointerDown={(e) => onGrip(e, g)} />
  if (m.kind === "line" || m.kind === "arrow") {
    const p = m.pts!
    return (
      <div className="pointer-events-none absolute inset-0 z-[15]">
        {dot("p0", p[0], p[1], "move")}
        {dot("p1", p[2], p[3], "move")}
      </div>
    )
  }
  return (
    <div className="pointer-events-none absolute inset-0 z-[15]">
      <div
        onPointerDown={(e) => onGrip(e, "move")}
        className="pointer-events-auto absolute cursor-move touch-none rounded border-2 border-dashed border-[#4f46e5]"
        style={{ left: `calc(${b.x * 100}% - 5px)`, top: `calc(${b.y * 100}% - 5px)`, width: `calc(${b.w * 100}% + 10px)`, height: `calc(${b.h * 100}% + 10px)` }}
      />
      {dot("tl", b.x, b.y, "nwse-resize")}
      {dot("tr", b.x + b.w, b.y, "nesw-resize")}
      {dot("bl", b.x, b.y + b.h, "nesw-resize")}
      {dot("br", b.x + b.w, b.y + b.h, "nwse-resize")}
    </div>
  )
}

/** Barmoq uchun 36px, ko'zga 14px */
export function GripDot({ style, onPointerDown }: { style: React.CSSProperties; onPointerDown: (e: RPointerEvent) => void }) {
  return (
    <span onPointerDown={onPointerDown} data-grip className="pointer-events-auto absolute z-[16] grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 touch-none place-items-center" style={style}>
      <span className="h-3.5 w-3.5 rounded-full border-2 border-[#4f46e5] bg-white shadow" />
    </span>
  )
}

/** Tanlangan belgi amallari: chizish paneli ustida turadi */
export function MarkActions({ m, onScale, onText, onCopy, onDelete, onDone }: { m: BookMark; onScale: (k: number) => void; onText: () => void; onCopy: () => void; onDelete: () => void; onDone: () => void }) {
  const written = m.kind === "text" || m.kind === "note"
  const btn = (label: string, icon: React.ReactNode, fn: () => void, text?: string, cls?: string) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={() => {
        haptic.select()
        fn()
      }}
      className={cn("flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[13px] font-semibold hover:bg-white/10", cls)}
    >
      {icon}
      {text}
    </button>
  )
  return (
    <div className="absolute inset-x-0 bottom-full flex justify-center px-2 pb-2">
      <div className="flex max-w-full items-center gap-0.5 rounded-2xl bg-[#1f1f26] p-1 text-white shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
        {m.kind !== "note" && btn("Kichraytirish", <Minus size={18} />, () => onScale(1 / 1.15))}
        {m.kind !== "note" && btn("Kattalashtirish", <Plus size={18} />, () => onScale(1.15))}
        {written && btn("Matnni o'zgartirish", <Pencil size={16} />, onText, "Matn")}
        {btn("Nusxa olish", <Copy size={16} />, onCopy)}
        {btn("Belgini o'chirish", <Trash2 size={17} />, onDelete, undefined, "text-red-300")}
        {btn("Tayyor", <Check size={17} />, onDone, undefined, "bg-white/15")}
      </div>
    </div>
  )
}

/** Tugma bilan kattalashtirish: markazi joyida qoladi */
export function scaleMark(m: BookMark, k: number): BookMark {
  if (m.kind === "text") return { ...m, f: clampFont(fontOf(m) * k) }
  const b = markBox(m)
  const cx = b.x + b.w / 2
  const cy = b.y + b.h / 2
  const fit = Math.min(k, (2 * Math.min(cx, 1 - cx)) / Math.max(b.w, 0.001), (2 * Math.min(cy, 1 - cy)) / Math.max(b.h, 0.001))
  if (k < 1 && b.w * k < 0.012 && b.h * k < 0.01) return m
  if (m.pts) return { ...m, pts: m.pts.map((v, i) => r4(i % 2 ? cy + (v - cy) * fit : cx + (v - cx) * fit)) }
  return { ...m, x: r4(cx - (b.w * fit) / 2), y: r4(cy - (b.h * fit) / 2), w: r4(b.w * fit), h: r4(b.h * fit) }
}
