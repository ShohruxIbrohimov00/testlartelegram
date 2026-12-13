import * as React from "react"
import { Search, X } from "lucide-react"
import { cn } from "@/lib/utils"

const base =
  "w-full rounded-2xl border border-transparent bg-raised px-4 text-[16px] text-ink outline-none transition-[border-color,background-color,box-shadow] placeholder:text-hint/80 focus:border-pen focus:bg-card focus:shadow-[0_0_0_4px_var(--c-pen-soft)] disabled:opacity-50 aria-[invalid=true]:border-danger"

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <input ref={ref} className={cn(base, "h-12", className)} {...props} />,
)
Input.displayName = "Input"

export const inputClass = base

/** Qidiruv maydoni: lupa va tozalash tugmasi bilan */
export function SearchInput({
  value,
  onChange,
  placeholder = "Qidirish",
  className,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  className?: string
}) {
  return (
    <div className={cn("search-box relative", className)}>
      <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink/60" />
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={cn(base, "h-11 border-ink/15 bg-card pl-10 pr-10 shadow-[0_1px_2px_rgba(18,20,28,0.06)] hover:border-ink/25 [&::-webkit-search-cancel-button]:hidden")}
      />
      {value && (
        <button
          type="button"
          aria-label="Tozalash"
          onClick={() => onChange("")}
          className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full bg-hint/20 text-hint"
        >
          <X size={14} />
        </button>
      )}
    </div>
  )
}

/** Yorliq, izoh va xato matni bilan maydon */
export function Field({
  label,
  hint,
  error,
  action,
  children,
  className,
}: {
  label?: React.ReactNode
  hint?: React.ReactNode
  error?: React.ReactNode
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      {(label || action) && (
        <div className="flex items-center justify-between gap-2 px-1">
          {label && <label className="text-[13px] font-semibold text-hint">{label}</label>}
          {action}
        </div>
      )}
      {children}
      {error ? (
        <p className="px-1 text-[13px] font-medium text-danger">{error}</p>
      ) : hint ? (
        <p className="px-1 text-[13px] text-hint">{hint}</p>
      ) : null}
    </div>
  )
}
