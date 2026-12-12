import { haptic } from "@/lib/telegram"
import { cn } from "@/lib/utils"
import { DAY_FULL, DAY_SHORT } from "@/lib/week"

/** Hafta kunlari: bir nechtasini tanlash */
export function DayPicker({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  return (
    <div className="grid grid-cols-7 gap-1.5">
      {[1, 2, 3, 4, 5, 6, 7].map((d) => {
        const on = value.includes(d)
        return (
          <button
            key={d}
            type="button"
            aria-pressed={on}
            aria-label={DAY_FULL[d]}
            onClick={() => {
              haptic.select()
              onChange(on ? value.filter((x) => x !== d) : [...value, d].sort())
            }}
            className={cn("h-12 rounded-xl text-[14px] font-bold transition active:scale-95", on ? "bg-pen text-primary-fg" : "bg-raised text-hint hover:text-ink")}
          >
            {DAY_SHORT[d]}
          </button>
        )
      })}
    </div>
  )
}
