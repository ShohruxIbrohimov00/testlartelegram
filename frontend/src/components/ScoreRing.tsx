import { motion } from "motion/react"

export function ScoreRing({ value, size = 160 }: { value: number; size?: number }) {
  const r = size / 2 - 10
  const c = 2 * Math.PI * r
  const tone = value >= 80 ? "#34c759" : value >= 60 ? "#3390ec" : value >= 40 ? "#ff9f0a" : "#ff3b30"
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#8a8a8e" strokeOpacity={0.2} strokeWidth={12} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth={12}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - value / 100) }}
          transition={{ duration: 1, ease: "easeOut" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-4xl font-bold">{value}%</div>
    </div>
  )
}