import { useMemo, useState, type ReactNode } from "react"
import { Check, ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"
import { Sheet } from "./modal"
import { SearchInput } from "./input"

export interface SelectOption<T extends string = string> {
  value: T
  label: string
  hint?: string
  icon?: ReactNode
}

/**
 * Telefon uchun qulay tanlash: bosilganda pastdan ro'yxat chiqadi.
 * Variantlar ko'p bo'lsa qidiruv ham paydo bo'ladi.
 */
export function Select<T extends string>({
  value,
  onChange,
  options,
  title,
  placeholder = "Tanlang",
  className,
  size = "md",
}: {
  value: T
  onChange: (v: T) => void
  options: SelectOption<T>[]
  title?: string
  placeholder?: string
  className?: string
  size?: "sm" | "md"
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState("")
  const current = options.find((o) => o.value === value)
  const searchable = options.length > 7

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? options.filter((o) => o.label.toLowerCase().includes(s)) : options
  }, [options, q])

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          haptic.tap()
          setQ("")
          setOpen(true)
        }}
        className={cn(
          "flex w-full items-center gap-2 rounded-2xl bg-raised px-4 text-left font-medium transition active:scale-[0.99]",
          size === "sm" ? "h-10 text-sm" : "h-12",
          className,
        )}
      >
        {current?.icon}
        <span className={cn("min-w-0 flex-1 truncate", !current && "text-hint")}>{current?.label ?? placeholder}</span>
        <ChevronDown size={18} className="shrink-0 text-hint" />
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title={title ?? placeholder}>
        {searchable && (
          <div className="sticky top-0 z-10 bg-card pb-2">
            <SearchInput value={q} onChange={setQ} />
          </div>
        )}
        <div role="listbox" className="-mx-2 pb-2">
          {shown.map((o) => {
            const on = o.value === value
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={on}
                onClick={() => {
                  haptic.select()
                  onChange(o.value)
                  setOpen(false)
                }}
                className={cn(
                  "flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors active:bg-raised",
                  on && "bg-pen-soft",
                )}
              >
                {o.icon}
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate font-medium", on && "text-pen")}>{o.label}</span>
                  {o.hint && <span className="block truncate text-[13px] text-hint">{o.hint}</span>}
                </span>
                <span
                  className={cn(
                    "grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition",
                    on ? "border-pen bg-pen text-primary-fg" : "border-line",
                  )}
                >
                  {on && <Check size={14} strokeWidth={3} />}
                </span>
              </button>
            )
          })}
          {shown.length === 0 && <p className="py-8 text-center text-sm text-hint">Hech narsa topilmadi</p>}
        </div>
      </Sheet>
    </>
  )
}
