import { m as motion } from "motion/react"
import { cn } from "@/lib/utils"

export type Tone = "primary" | "success" | "danger" | "warning"

export function Progress({
  value,
  className,
  tone = "primary",
}: {
  value: number
  className?: string
  tone?: Tone
}) {
  const color = {
    primary: "bg-pen",
    success: "bg-success",
    danger: "bg-danger",
    warning: "bg-warning",
  }[tone]
  return (
    <div
      role="progressbar"
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-line", className)}
    >
      <motion.div
        className={cn("h-full rounded-full", color)}
        initial={false}
        animate={{ width: `${Math.max(0, Math.min(100, value))}%` }}
        transition={{ type: "spring", stiffness: 120, damping: 22 }}
      />
    </div>
  )
}

/** Foizga qarab rang: 80+ yashil, 60+ ko'k, 40+ sariq, past — qizil */
export function toneOf(pct: number): Tone {
  return pct >= 80 ? "success" : pct >= 60 ? "primary" : pct >= 40 ? "warning" : "danger"
}
