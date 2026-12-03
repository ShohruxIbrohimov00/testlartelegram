import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

export interface TabItem<T extends string> {
  value: T
  label: string
  icon?: ReactNode
}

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
  return (
    <div className={cn("flex gap-1 overflow-x-auto rounded-xl bg-hint/15 p-1", className)}>
      {items.map((it) => (
        <button
          key={it.value}
          onClick={() => onChange(it.value)}
          className={cn(
            "flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold transition",
            value === it.value ? "bg-bg shadow-sm" : "text-hint",
          )}
        >
          {it.icon}
          {it.label}
        </button>
      ))}
    </div>
  )
}