import { m as motion, useReducedMotion } from "motion/react"
import { cn } from "@/lib/utils"

/** Natijalar o'sishi: har bir test — bitta ustun (eski → yangi) */
export function TrendBars({ values, labels }: { values: number[]; labels?: string[] }) {
  const reduce = useReducedMotion()
  const last = values.length - 1
  return (
    <div className="flex h-36 items-end gap-1.5" role="img" aria-label={`Natijalar: ${values.join(", ")} foiz`}>
      {values.map((p, i) => (
        <div key={i} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
          <span className={cn("tabular text-[11px] font-semibold", i === last ? "text-ink" : "text-hint")}>{p}</span>
          <motion.div
            className={cn("w-full max-w-9 rounded-t-lg rounded-b-sm", i === last ? "bg-pen" : "bg-pen/25")}
            initial={{ height: reduce ? `${Math.max(6, p)}%` : 0 }}
            animate={{ height: `${Math.max(6, p) * 0.82}%` }}
            transition={{ duration: 0.6, delay: reduce ? 0 : i * 0.04, ease: [0.22, 1, 0.36, 1] }}
            title={labels?.[i]}
          />
        </div>
      ))}
    </div>
  )
}
