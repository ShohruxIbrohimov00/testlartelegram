import { Fragment, useState } from "react"
import { ChevronDown } from "lucide-react"
import { Sheet } from "@/components/ui/modal"
import { ChoiceList } from "./ChoiceList"
import { FormatHint } from "./TextAnswer"
import { splitCloze } from "@/lib/questions"
import type { Gap } from "@/lib/types"
import { cn } from "@/lib/utils"

const clipStart = (s: string, n = 70) => (s.length > n ? "…" + s.slice(-n).trimStart() : s)
const clipEnd = (s: string, n = 70) => (s.length > n ? s.slice(0, n).trimEnd() + "…" : s)

/**
 * Bo'sh joyni to'ldirish. Matndagi "...." o'rnida:
 *  - variantli bo'sh joy: bosilganda pastdan variantlar chiqadi
 *  - yoziladigan bo'sh joy: shu joyning o'zida kiritish maydoni
 */
export function Cloze({
  text,
  gaps,
  values,
  onChange,
  hint,
  review,
}: {
  text: string
  gaps: { options?: string[] }[]
  values: string[]
  onChange?: (next: string[]) => void
  hint?: string
  /** tahlil: to'liq bo'sh joylar (to'g'ri javoblari bilan) va har birining natijasi */
  review?: { gaps: Gap[]; parts: boolean[] }
}) {
  const { parts } = splitCloze(text)
  const [open, setOpen] = useState<number | null>(null)
  const hasTyped = gaps.some((g) => !g.options)

  const set = (i: number, v: string) => {
    const next = Array.from({ length: gaps.length }, (_, k) => values[k] ?? "")
    next[i] = v
    onChange?.(next)
  }

  const gapView = (i: number) => {
    const g = gaps[i]
    const v = values[i] ?? ""
    const num = (
      <span className="tabular mr-1 inline-grid h-[18px] min-w-[18px] place-items-center rounded-full bg-current/12 px-1 align-[2px] text-[11px] font-bold leading-none">
        {i + 1}
      </span>
    )

    if (review) {
      const ok = review.parts[i]
      const full = review.gaps[i]
      const shown = g.options ? (v === "" ? "" : (g.options[Number(v)] ?? "")) : v
      const right = full?.options ? full.options[full.correct] : full?.accept?.[0]
      return (
        <span className="inline">
          <span
            className={cn(
              "mx-0.5 inline rounded-lg px-1.5 py-0.5 font-semibold [box-decoration-break:clone]",
              ok ? "bg-success/12 text-success" : "bg-danger/10 text-danger line-through decoration-2",
              !shown && "italic no-underline",
            )}
          >
            {num}
            {shown || "bo'sh"}
          </span>
          {!ok && right && <span className="mx-0.5 rounded-lg bg-success/12 px-1.5 py-0.5 font-semibold text-success">{right}</span>}
        </span>
      )
    }

    if (g.options) {
      const label = v === "" ? "" : (g.options[Number(v)] ?? "")
      return (
        <button
          type="button"
          onClick={() => setOpen(i)}
          aria-label={`${i + 1}-bo'sh joy${label ? `: ${label}` : ", tanlanmagan"}`}
          className={cn(
            "mx-0.5 inline-flex max-w-full items-center rounded-xl border-2 px-2 py-0.5 align-baseline font-semibold leading-tight transition active:scale-95",
            label ? "border-pen bg-pen-soft text-pen" : "border-dashed border-hint/45 text-hint",
          )}
        >
          {num}
          <span className="truncate">{label || "tanlang"}</span>
          <ChevronDown size={15} className="ml-0.5 shrink-0 opacity-70" />
        </button>
      )
    }

    return (
      <span className="mx-0.5 inline-flex items-baseline text-pen">
        {num}
        <input
          value={v}
          onChange={(e) => set(i, e.target.value)}
          aria-label={`${i + 1}-bo'sh joy`}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={120}
          style={{ width: `${Math.min(28, Math.max(5, v.length + 2))}ch` }}
          className={cn(
            "max-w-[70vw] border-0 border-b-2 bg-transparent px-1 py-0 text-center text-[17px] font-semibold text-pen outline-none transition-colors",
            v ? "border-pen" : "border-dashed border-hint/50",
            "focus:border-solid focus:border-pen focus:bg-pen-soft",
          )}
        />
      </span>
    )
  }

  const og = open !== null ? gaps[open] : null

  return (
    <div className="space-y-3">
      {hasTyped && !review && <FormatHint hint={hint} />}
      <div className={cn("rounded-card text-[18px] leading-[2.15]", review ? "bg-raised p-4" : "bg-card p-5 shadow-card")}>
        <p className="whitespace-pre-wrap break-words">
          {parts.map((p, i) => (
            <Fragment key={i}>
              {p}
              {i < parts.length - 1 && gapView(i)}
            </Fragment>
          ))}
        </p>
      </div>

      <Sheet
        open={open !== null}
        onClose={() => setOpen(null)}
        title={open !== null ? `${open + 1}-bo'sh joy` : ""}
        description={
          open !== null ? (
            <span className="block text-[15px] leading-relaxed">
              {clipStart(parts[open])}
              <span className="mx-1 rounded-md bg-marker/70 px-1.5 font-semibold text-ink">?</span>
              {clipEnd(parts[open + 1] ?? "")}
            </span>
          ) : undefined
        }
      >
        {og?.options && open !== null && (
          <div className="pb-4">
            <ChoiceList
              size="sm"
              label={`${open + 1}-bo'sh joy variantlari`}
              options={og.options}
              selected={values[open] !== undefined && values[open] !== "" ? [Number(values[open])] : []}
              onToggle={(orig) => {
                const cur = values[open]
                set(open, cur === String(orig) ? "" : String(orig))
                // keyingi to'ldirilmagan variantli bo'sh joyga o'tamiz
                const nextEmpty = gaps.findIndex((g, k) => k > open && g.options && !(values[k] ?? ""))
                setOpen(cur === String(orig) ? open : nextEmpty >= 0 ? nextEmpty : null)
              }}
            />
          </div>
        )}
      </Sheet>
    </div>
  )
}
