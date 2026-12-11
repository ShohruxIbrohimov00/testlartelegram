import { m as motion, useReducedMotion } from "motion/react"

/** Natija halqasi: tekshirilgan varaqdagi ustoz belgisi kabi */
export function ScoreRing({ value, size = 168 }: { value: number; size?: number }) {
  const reduce = useReducedMotion()
  const stroke = 12
  const r = size / 2 - stroke
  const c = 2 * Math.PI * r
  const tone =
    value >= 80 ? "var(--c-green)" : value >= 60 ? "var(--c-pen)" : value >= 40 ? "var(--c-amber)" : "var(--c-red)"
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--c-line)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: reduce ? c * (1 - value / 100) : c }}
          animate={{ strokeDashoffset: c * (1 - value / 100) }}
          transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1], delay: 0.15 }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <div className="text-center">
          <div className="tabular text-[44px] font-bold leading-none tracking-[-0.04em]">
            {value}
            <span className="text-2xl text-hint">%</span>
          </div>
        </div>
      </div>
    </div>
  )
}
