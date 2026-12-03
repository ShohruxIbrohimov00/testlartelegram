import { motion } from "motion/react"
import { cn } from "@/lib/utils"

export function Progress({
  value,
  className,
  tone = "primary",
}: {
  value: number
  className?: string
  tone?: "primary" | "success" | "danger" | "warning"
}) {
  const color = {
    primary: "bg-primary",
    success: "bg-success",
    danger: "bg-danger",
    warning: "bg-warning",
  }[tone]
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-hint/20", className)}>
      <motion.div
        className={cn("h-full rounded-full", color)}
        initial={false}
        animate={{ width: `${Math.max(0, Math.min(100, value))}%` }}
        transition={{ type: "spring", stiffness: 120, damping: 20 }}
      />
    </div>
  )
}