import { useCallback, useLayoutEffect, useRef, useState } from "react"
import { m as motion, useReducedMotion } from "motion/react"
import { RotateCcw } from "lucide-react"
import { Rich } from "@/components/Rich"
import { LETTERS } from "@/lib/exam"
import { haptic } from "@/lib/telegram"
import { cn } from "@/lib/utils"

type Pt = { x: number; y: number }
type Side = "L" | "R"
const thread = (i: number) => `var(--thread-${(i % 10) + 1})`

/** Ikki nuqta orasidagi yumshoq egri ip */
function curve(a: Pt, b: Pt) {
  const dx = Math.max(24, Math.abs(b.x - a.x) * 0.55)
  const s = b.x >= a.x ? 1 : -1
  return `M ${a.x} ${a.y} C ${a.x + dx * s} ${a.y}, ${b.x - dx * s} ${b.y}, ${b.x} ${b.y}`
}

/**
 * Moslashtirish: chap ustundagi elementni o'ngdagisi bilan ip orqali ulash.
 * Ikki usul: (1) chapni, keyin o'ngni bosish; (2) nuqtadan sudrab olib borish.
 * values[i] — i-chap element ulangan o'ng elementning ekrandagi o'rni (-1 — ulanmagan).
 */
type MatchProps = {
  lefts: string[]
  rights: string[]
  values: number[]
  onChange?: (next: number[]) => void
  /** tahlil: har chap element uchun to'g'ri o'ng o'rin va natija */
  review?: { correct: number[]; parts: boolean[] }
}

/** Shundan uzun element bo'lsa — iplar o'rniga ro'yxat ko'rinishi (tor ekranda ikki ustun sig'maydi) */
const LONG_MATCH_TEXT = 60

export function Match(props: MatchProps) {
  const long = [...props.lefts, ...props.rights].some((t) => t.length > LONG_MATCH_TEXT)
  return long ? <ListMatch {...props} /> : <ThreadMatch {...props} />
}

/**
 * Uzun matnli moslashtirish: o'ng ustun harflar bilan tepada, har chap element ostida
 * harf tugmalari. Bitta harf bitta elementga (boshqasidan olib qo'yiladi).
 */
function ListMatch({ lefts, rights, values, onChange, review }: MatchProps) {
  const val = (i: number) => values[i] ?? -1
  const done = lefts.filter((_, i) => val(i) >= 0).length
  const pick = (i: number, k: number) => {
    if (review) return
    haptic.select()
    const next = lefts.map((_, j) => val(j))
    if (next[i] === k) next[i] = -1
    else {
      for (let j = 0; j < next.length; j++) if (next[j] === k) next[j] = -1
      next[i] = k
    }
    onChange?.(next)
  }
  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded-[22px] bg-raised p-3">
        <p className="px-1 text-[12px] font-semibold uppercase tracking-[0.06em] text-hint">Javob variantlari</p>
        {rights.map((t, k) => {
          const used = lefts.some((_, i) => val(i) === k)
          return (
            <div key={k} className={cn("flex items-start gap-2.5 rounded-2xl bg-card px-3 py-2.5 shadow-card transition-opacity", used && !review && "opacity-55")}>
              <span className="tabular mt-0.5 grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-ink text-[12px] font-bold text-paper">
                {LETTERS[k]}
              </span>
              <Rich className="min-w-0 flex-1 text-[15px] leading-snug [overflow-wrap:anywhere]">{t}</Rich>
            </div>
          )
        })}
      </div>

      {!review && (
        <p className="flex items-center justify-between px-1 text-[13px] text-hint">
          <span>Har bir band uchun mos harfni tanlang</span>
          <span className="tabular font-semibold">
            {done}/{lefts.length}
          </span>
        </p>
      )}

      <div className="space-y-2.5">
        {lefts.map((t, i) => {
          const v = val(i)
          const ok = review?.parts[i]
          return (
            <div
              key={i}
              className={cn(
                "space-y-3 rounded-[22px] border-2 bg-card p-3.5 shadow-card transition-colors",
                review ? (ok ? "border-success/50" : "border-danger/45") : v >= 0 ? "border-pen/60" : "border-transparent",
              )}
            >
              <div className="flex items-start gap-2.5">
                <span className="tabular mt-0.5 grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-raised text-[12px] font-bold text-hint">
                  {i + 1}
                </span>
                <Rich className="min-w-0 flex-1 text-[15px] font-medium leading-snug [overflow-wrap:anywhere]">{t}</Rich>
              </div>
              <div className="flex flex-wrap gap-1.5 pl-8" role="radiogroup" aria-label={`${i + 1}-band uchun javob`}>
                {rights.map((_, k) => {
                  const on = v === k
                  const right = review && review.correct[i] === k
                  return (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={!!review}
                      onClick={() => pick(i, k)}
                      className={cn(
                        "tabular h-10 min-w-10 rounded-full border-2 px-2 text-[15px] font-bold transition-all duration-150 active:scale-90 disabled:cursor-default",
                        review
                          ? right
                            ? "border-success bg-success text-white"
                            : on
                              ? "border-danger text-danger line-through"
                              : "border-line text-hint/50"
                          : on
                            ? "border-pen bg-pen text-primary-fg shadow-float"
                            : "border-line text-hint hover:border-hint/40",
                      )}
                    >
                      {LETTERS[k]}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ThreadMatch({ lefts, rights, values, onChange, review }: MatchProps) {
  const reduce = useReducedMotion()
  const box = useRef<HTMLDivElement>(null)
  const lRefs = useRef<(HTMLElement | null)[]>([])
  const rRefs = useRef<(HTMLElement | null)[]>([])
  const [geo, setGeo] = useState<{ L: Pt[]; R: Pt[] }>({ L: [], R: [] })
  const [active, setActive] = useState<{ side: Side; i: number } | null>(null)
  const [drag, setDrag] = useState<{ side: Side; i: number; p: Pt; p0: Pt; moved: boolean } | null>(null)

  const val = (i: number) => values[i] ?? -1
  const leftOf = (k: number) => lefts.findIndex((_, i) => val(i) === k)

  const measure = useCallback(() => {
    const c = box.current
    if (!c) return
    const o = c.getBoundingClientRect()
    const at = (el: HTMLElement | null, side: Side): Pt => {
      if (!el) return { x: 0, y: 0 }
      const r = el.getBoundingClientRect()
      return { x: (side === "L" ? r.right : r.left) - o.left, y: r.top + r.height / 2 - o.top }
    }
    setGeo({ L: lefts.map((_, i) => at(lRefs.current[i], "L")), R: rights.map((_, k) => at(rRefs.current[k], "R")) })
  }, [lefts, rights])

  useLayoutEffect(() => {
    measure()
    const ro = new ResizeObserver(measure)
    if (box.current) ro.observe(box.current)
    window.addEventListener("resize", measure)
    return () => {
      ro.disconnect()
      window.removeEventListener("resize", measure)
    }
  }, [measure])

  const connect = (i: number, k: number) => {
    const next = lefts.map((_, j) => val(j))
    if (next[i] === k) next[i] = -1
    else {
      for (let j = 0; j < next.length; j++) if (next[j] === k) next[j] = -1
      next[i] = k
      haptic.tap()
    }
    onChange?.(next)
    setActive(null)
  }

  const tap = (side: Side, i: number) => {
    if (review) return
    haptic.select()
    if (active && active.side !== side) {
      side === "L" ? connect(i, active.i) : connect(active.i, i)
      return
    }
    if (active && active.side === side && active.i === i) {
      setActive(null)
      return
    }
    setActive({ side, i })
  }

  // ---- Sudrab ulash (nuqtadan) ----
  const local = (e: React.PointerEvent): Pt => {
    const o = box.current!.getBoundingClientRect()
    return { x: e.clientX - o.left, y: e.clientY - o.top }
  }
  const onDown = (side: Side, i: number) => (e: React.PointerEvent) => {
    if (review) return
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    const p = local(e)
    setDrag({ side, i, p, p0: p, moved: false })
  }
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return
    const p = local(e)
    const moved = drag.moved || Math.hypot(p.x - drag.p0.x, p.y - drag.p0.y) > 6
    if (moved && !drag.moved) setActive({ side: drag.side, i: drag.i })
    setDrag({ ...drag, p, moved })
  }
  const onUp = (e: React.PointerEvent) => {
    if (!drag) return
    if (!drag.moved) {
      // joyida bosildi — oddiy bosish kabi
      setDrag(null)
      tap(drag.side, drag.i)
      return
    }
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-match]")
    const [side, idx] = (el?.dataset.match ?? "").split(":")
    if (side && side !== drag.side) {
      const j = Number(idx)
      drag.side === "L" ? connect(drag.i, j) : connect(j, drag.i)
    }
    setDrag(null)
  }

  const done = values.filter((v) => v >= 0).length
  const lineFor = (i: number) => {
    const k = val(i)
    if (k < 0 || !geo.L[i] || !geo.R[k]) return null
    return curve(geo.L[i], geo.R[k])
  }

  const card = (side: Side, i: number, text: string) => {
    const k = side === "L" ? val(i) : i
    const owner = side === "L" ? (k >= 0 ? i : -1) : leftOf(i)
    const linked = owner >= 0
    const isActive = active?.side === side && active.i === i
    // tahlilda iplar va kartalar faqat yashil/qizil bo'ladi
    const color = !linked ? undefined : review ? (review.parts[owner] ? "var(--c-green)" : "var(--c-red)") : thread(owner)
    const unlinkedInReview = !!review && side === "L" && !linked

    return (
      <button
        key={`${side}${i}`}
        ref={(el) => {
          ;(side === "L" ? lRefs : rRefs).current[i] = el
        }}
        type="button"
        data-match={`${side}:${i}`}
        disabled={!!review}
        onClick={() => tap(side, i)}
        aria-pressed={isActive}
        aria-label={`${side === "L" ? `${i + 1}` : LETTERS[i]}: ${text}${linked ? ", ulangan" : ""}`}
        style={color ? ({ "--tc": color } as React.CSSProperties) : undefined}
        className={cn(
          "relative flex min-h-14 w-full items-center gap-2 rounded-2xl border-2 bg-card px-3 py-2.5 text-left shadow-card transition-[border-color,transform,box-shadow] disabled:cursor-default",
          side === "R" && "pl-4",
          side === "L" && "pr-4",
          !review && "active:scale-[0.98]",
          isActive ? "border-ink shadow-float" : linked ? "border-[var(--tc)]" : "border-transparent",
          unlinkedInReview && "border-dashed border-danger/60",
        )}
      >
        <span
          className={cn(
            "tabular grid h-6 min-w-6 shrink-0 place-items-center rounded-full text-[12px] font-bold",
            linked ? "bg-[var(--tc)] text-white" : "bg-raised text-hint",
          )}
        >
          {side === "L" ? i + 1 : LETTERS[i]}
        </span>
        <Rich className="min-w-0 flex-1 text-[15px] font-medium leading-snug [overflow-wrap:anywhere]">{text}</Rich>

        {/* Ulash nuqtasi: bosib sudrash mumkin */}
        <span
          onPointerDown={onDown(side, i)}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => setDrag(null)}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "absolute top-1/2 z-10 grid h-9 w-9 -translate-y-1/2 touch-none place-items-center",
            side === "L" ? "-right-[19px]" : "-left-[19px]",
            !review && "cursor-grab active:cursor-grabbing",
          )}
          aria-hidden
        >
          <span
            className={cn(
              "h-3.5 w-3.5 rounded-full border-2 bg-card transition-transform",
              linked ? "border-[var(--tc)] bg-[var(--tc)]" : isActive ? "scale-125 border-ink" : "border-hint/50",
            )}
          />
        </span>
      </button>
    )
  }

  const dragFrom = drag ? (drag.side === "L" ? geo.L[drag.i] : geo.R[drag.i]) : null

  return (
    <div className="space-y-3">
      {!review && (
        <div className="flex items-center justify-between gap-2 px-1">
          <p className="text-[13px] leading-snug text-hint">
            {active
              ? active.side === "L"
                ? "Endi o'ng tomondagi juftini bosing"
                : "Endi chap tomondagi juftini bosing"
              : "Chapdagini bosing, keyin o'ngdagini. Yoki nuqtadan sudrang."}
          </p>
          <span className="tabular shrink-0 text-[13px] font-semibold text-hint">
            {done}/{lefts.length}
          </span>
        </div>
      )}

      <div ref={box} className="relative grid grid-cols-[1fr_1fr] gap-x-11 sm:gap-x-16">
        <svg className="pointer-events-none absolute inset-0 z-[5] h-full w-full overflow-visible" aria-hidden>
          {lefts.map((_, i) => {
            const d = lineFor(i)
            if (!d) return null
            const bad = review && !review.parts[i]
            const color = review ? (bad ? "var(--c-red)" : "var(--c-green)") : thread(i)
            return (
              <motion.path
                key={`${i}-${val(i)}`}
                d={d}
                fill="none"
                stroke={color}
                strokeWidth={3}
                strokeLinecap="round"
                strokeDasharray={bad ? "6 6" : undefined}
                initial={reduce ? false : { pathLength: 0, opacity: 0.4 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              />
            )
          })}
          {drag?.moved && dragFrom && (
            <path
              d={drag.side === "L" ? curve(dragFrom, drag.p) : curve(drag.p, dragFrom)}
              fill="none"
              stroke="var(--c-ink)"
              strokeOpacity={0.55}
              strokeWidth={2.5}
              strokeDasharray="4 5"
              strokeLinecap="round"
            />
          )}
        </svg>

        <div className="flex flex-col justify-center gap-2.5">{lefts.map((t, i) => card("L", i, t))}</div>
        <div className="flex flex-col justify-center gap-2.5">{rights.map((t, k) => card("R", k, t))}</div>
      </div>

      {!review && done > 0 && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => {
              haptic.tap()
              onChange?.(lefts.map(() => -1))
              setActive(null)
            }}
            className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-semibold text-hint hover:bg-card"
          >
            <RotateCcw size={14} /> Iplarni tozalash
          </button>
        </div>
      )}

      {review && review.parts.some((p) => !p) && (
        <div className="space-y-1.5 rounded-2xl bg-success/8 p-3.5">
          <p className="text-xs font-semibold text-success">To'g'ri juftliklar</p>
          {lefts.map((l, i) =>
            review.parts[i] ? null : (
              <p key={i} className="text-[15px]">
                <span className="font-medium">{l}</span>
                <span className="mx-2 text-hint">→</span>
                <span className="font-semibold text-success">{rights[review.correct[i]]}</span>
              </p>
            ),
          )}
        </div>
      )}
    </div>
  )
}
