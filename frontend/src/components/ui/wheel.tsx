import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"

const ROW = 40
const SIDE = 2 // tanlangan qatordan tepada va pastda nechta qator

/**
 * G'ildirakli son tanlagich (soat qo'ng'irog'idagi kabi): surib, aylantirib, bosib yoki strelkalar bilan.
 * Faqat ko'rinayotgan qatorlar chiziladi — 1500 betli kitobda ham yengil.
 */
export function Wheel({
  min,
  max,
  value,
  onChange,
  label,
  render = String,
  className,
}: {
  min: number
  max: number
  value: number
  onChange: (v: number) => void
  label: string
  render?: (v: number) => string
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(value)
  const live = useRef(value)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const clamp = (v: number) => Math.min(max, Math.max(min, v))

  // Tashqaridan o'zgargan qiymat (yoki chegara) — g'ildirak o'sha joyga qo'yiladi
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const top = (clamp(value) - min) * ROW
    live.current = clamp(value)
    setAt(clamp(value))
    if (Math.abs(el.scrollTop - top) > 1) el.scrollTop = top
  }, [value, min, max]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(timer.current), [])

  const onScroll = () => {
    const el = ref.current
    if (!el) return
    const v = clamp(min + Math.round(el.scrollTop / ROW))
    if (v !== live.current) {
      live.current = v
      setAt(v)
      haptic.select()
    }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      if (live.current !== value) onChange(live.current)
    }, 110)
  }
  const go = (v: number) => ref.current?.scrollTo({ top: (clamp(v) - min) * ROW, behavior: "smooth" })

  const rows: number[] = []
  for (let v = Math.max(min, at - SIDE - 4); v <= Math.min(max, at + SIDE + 4); v++) rows.push(v)
  return (
    <div className={cn("relative select-none overflow-hidden rounded-2xl bg-raised", className)}>
      <div className="pointer-events-none absolute inset-x-2 rounded-xl bg-card shadow-card" style={{ top: SIDE * ROW, height: ROW }} />
      <div
        ref={ref}
        role="spinbutton"
        aria-label={label}
        aria-valuenow={at}
        aria-valuemin={min}
        aria-valuemax={max}
        tabIndex={0}
        onScroll={onScroll}
        onKeyDown={(e) => {
          const d = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key]
          if (!d) return
          e.preventDefault()
          go(live.current + d)
        }}
        className="no-scrollbar relative snap-y snap-mandatory overflow-y-auto overscroll-contain outline-none focus-visible:ring-2 focus-visible:ring-pen/40"
        style={{ height: ROW * (SIDE * 2 + 1), maskImage: "linear-gradient(transparent, #000 32%, #000 68%, transparent)" }}
      >
        <div className="relative" style={{ height: (max - min + 1 + SIDE * 2) * ROW }}>
          {rows.map((v) => (
            <button
              key={v}
              type="button"
              tabIndex={-1}
              onClick={() => go(v)}
              className={cn(
                "absolute inset-x-0 grid place-items-center tabular-nums transition-[font-size,color] duration-100",
                v === at ? "text-[22px] font-bold text-ink" : "text-[17px] font-medium text-hint",
              )}
              style={{ top: (v - min + SIDE) * ROW, height: ROW }}
            >
              {render(v)}
            </button>
          ))}
          {/* snap nuqtalari: faqat yaqin qatorlar (ko'rinmas) */}
          {rows.map((v) => (
            <span key={`s${v}`} aria-hidden className="pointer-events-none absolute h-10 w-px snap-center" style={{ top: (v - min + SIDE) * ROW }} />
          ))}
        </div>
      </div>
    </div>
  )
}
