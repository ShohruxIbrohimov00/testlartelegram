import { useId, type ReactNode } from "react"
import { m as motion } from "motion/react"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"

export interface TabItem<T extends string> {
  value: T
  label: string
  icon?: ReactNode
  count?: number
}

/** Segment: 2-4 ta teng variant (iOS uslubida, siljiydigan oq tagi bilan) */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  className,
}: {
  items: TabItem<T>[]
  value: T
  onChange: (v: T) => void
  className?: string
}) {
  const id = useId()
  // 5+ tab telefonga sig'maydi — nomlar qirqilmasin, gorizontal suriladi
  const scroll = items.length > 4
  return (
    <div
      role="tablist"
      className={cn(
        "seg-tabs flex rounded-2xl bg-line p-1",
        scroll && "overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      {items.map((it) => {
        const on = value === it.value
        return (
          <button
            key={it.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={(e) => {
              if (!on) haptic.select()
              onChange(it.value)
              if (scroll) e.currentTarget.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" })
            }}
            className={cn(
              "relative flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-sm font-semibold transition-colors",
              scroll ? "shrink-0 grow px-3.5" : items.length === 4 ? "min-w-0 flex-auto px-2" : "min-w-0 flex-1",
              on ? "text-ink" : "text-hint",
            )}
          >
            {on && (
              <motion.span
                layoutId={`seg-${id}`}
                className="absolute inset-0 rounded-xl bg-card shadow-[0_1px_3px_rgba(0,0,0,0.12)]"
                transition={{ type: "spring", stiffness: 500, damping: 38 }}
              />
            )}
            <span className="relative flex min-w-0 items-center gap-1.5 truncate">
              {it.icon}
              <span className="truncate">{it.label}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** Gorizontal suriladigan filtr tugmalari (ko'p variant bo'lsa) */
export function ChipTabs<T extends string>({
  items,
  value,
  onChange,
  className,
}: {
  items: TabItem<T>[]
  value: T
  onChange: (v: T) => void
  className?: string
}) {
  return (
    <div role="tablist" className={cn("chip-tabs no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4", className)}>
      {items.map((it) => {
        const on = value === it.value
        return (
          <button
            key={it.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => {
              if (!on) haptic.select()
              onChange(it.value)
            }}
            className={cn(
              // Chegara ichki: suriladigan qator tepa-pastini qirqadi, tashqi soya ko'rinmay qolardi
              "flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors",
              on ? "border-ink bg-ink text-paper" : "border-hint/25 bg-card text-hint hover:text-ink",
            )}
          >
            {it.icon}
            {it.label}
            {it.count !== undefined && (
              <span className={cn("tabular text-xs", on ? "opacity-60" : "text-hint/70")}>{it.count}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** Bitta tanlov: tugmachalar (fan, davomiylik va h.k.) */
export function ChoiceChips<T extends string | number>({
  options,
  value,
  onChange,
  render,
  className,
}: {
  options: T[]
  value: T
  onChange: (v: T) => void
  render?: (v: T) => ReactNode
  className?: string
}) {
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {options.map((o) => {
        const on = o === value
        return (
          <button
            key={String(o)}
            type="button"
            aria-pressed={on}
            onClick={() => {
              haptic.select()
              onChange(o)
            }}
            className={cn(
              "h-10 rounded-full border px-4 text-sm font-semibold transition active:scale-95",
              on ? "border-pen bg-pen text-primary-fg" : "border-line bg-card text-ink hover:border-hint/40",
            )}
          >
            {render ? render(o) : String(o)}
          </button>
        )
      })}
    </div>
  )
}
