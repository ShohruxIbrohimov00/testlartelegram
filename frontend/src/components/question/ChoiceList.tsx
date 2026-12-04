import { Bubble, type BubbleState } from "@/components/ui/bubble"
import { Rich } from "@/components/Rich"
import { LETTERS } from "@/lib/exam"
import { haptic } from "@/lib/telegram"
import { cn } from "@/lib/utils"

/**
 * Variantlar ro'yxati.
 *  multi=false — bitta javob (doiracha), qayta bosilsa bekor qilinadi
 *  multi=true  — bir nechta javob (kvadratcha)
 * review berilsa — tahlil: to'g'ri yashil, noto'g'ri tanlangan qizil.
 */
export function ChoiceList({
  options,
  order,
  multi,
  selected,
  onToggle,
  review,
  size = "lg",
  label,
}: {
  options: string[]
  /** ekrandagi o'rin -> asl indeks (aralashtirish) */
  order?: number[]
  multi?: boolean
  selected: number[]
  onToggle?: (orig: number) => void
  /** to'g'ri javoblar (asl indekslar) — tahlil rejimi */
  review?: number[]
  size?: "lg" | "sm"
  label?: string
}) {
  const ord = order && order.length === options.length ? order : options.map((_, i) => i)
  const sm = size === "sm"
  return (
    <div role={multi ? "group" : "radiogroup"} aria-label={label} className={sm ? "space-y-1.5" : "space-y-2.5"}>
      {ord.map((orig, pos) => {
        const on = selected.includes(orig)
        let state: BubbleState = on ? "filled" : "idle"
        if (review) state = review.includes(orig) ? "correct" : on ? "wrong" : "idle"
        const body = (
          <>
            <Bubble letter={LETTERS[pos] ?? String(pos + 1)} state={state} size={sm ? 32 : 40} square={multi} />
            <Rich className={cn("min-w-0 flex-1 leading-snug", sm ? "text-[15px]" : "text-[17px]", review && state === "idle" && "text-hint")}>
              {options[orig] ?? ""}
            </Rich>
            {review && on && <span className="shrink-0 text-xs font-medium text-hint">siz</span>}
          </>
        )
        if (review)
          return (
            <div
              key={orig}
              className={cn(
                "flex items-center gap-3 rounded-2xl px-2.5 py-2",
                state === "correct" && "bg-success/8",
                state === "wrong" && "bg-danger/6",
              )}
            >
              {body}
            </div>
          )
        return (
          <button
            key={orig}
            type="button"
            role={multi ? "checkbox" : "radio"}
            aria-checked={on}
            onClick={() => {
              haptic.select()
              onToggle?.(orig)
            }}
            className={cn(
              "flex w-full items-center gap-3 border-2 bg-card text-left transition-[border-color,transform,background-color] active:scale-[0.985]",
              sm ? "rounded-2xl p-2.5 pr-3" : "rounded-[22px] p-3.5 pr-4 shadow-card",
              on ? "border-pen bg-pen-soft/40" : sm ? "border-line hover:border-hint/25" : "border-transparent hover:border-hint/20",
            )}
          >
            {body}
          </button>
        )
      })}
    </div>
  )
}
