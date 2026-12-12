import { m as motion } from "motion/react"
import { Flame, Snowflake } from "lucide-react"
import { cn } from "@/lib/utils"
import type { GameProfile } from "@/lib/types"

/** Daraja halqasi: markazda daraja raqami, atrofda keyingi darajagacha jarayon */
export function LevelRing({ p, size = 84 }: { p: GameProfile; size?: number }) {
  const r = 42
  const circ = 2 * Math.PI * r
  const frac = p.levelTo > p.levelFrom ? (p.xp - p.levelFrom) / (p.levelTo - p.levelFrom) : 1
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size}>
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--c-line)" strokeWidth="9" />
        <motion.circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="var(--c-pen)"
          strokeWidth="9"
          strokeLinecap="round"
          transform="rotate(-90 50 50)"
          initial={{ strokeDasharray: `0 ${circ}` }}
          animate={{ strokeDasharray: `${circ * Math.max(0.02, frac)} ${circ}` }}
          transition={{ duration: 1, ease: "easeOut" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center leading-none">
        <div>
          {size >= 72 && <div className="text-[10px] font-semibold uppercase tracking-wide text-hint">daraja</div>}
          <div className="tabular font-bold" style={{ fontSize: size * 0.34 }}>
            {p.level}
          </div>
        </div>
      </div>
    </div>
  )
}

/** Seriya olovi: bugun faol bo'lsa — yonib turadi, xavf ostida — xira */
export function StreakFlame({ p, size = 22 }: { p: GameProfile; size?: number }) {
  const lit = p.today
  return (
    <span className={cn("inline-flex items-center gap-1 font-bold tabular", lit ? "text-orange-500" : "text-hint")}>
      <motion.span
        animate={lit ? { scale: [1, 1.12, 1] } : undefined}
        transition={{ repeat: Infinity, duration: 1.6, ease: "easeInOut" }}
        className="inline-flex"
      >
        <Flame size={size} fill={lit ? "currentColor" : "none"} strokeWidth={lit ? 1.6 : 2} />
      </motion.span>
      {p.streak}
    </span>
  )
}

const WD = ["Du", "Se", "Cho", "Pa", "Ju", "Sha", "Ya"]

/** Oxirgi 28 kun (4 hafta): faol kun — olov, muzlatilgan — qor parchasi. Oxirgi katak — bugun. */
export function StreakCalendar({ days }: { days: string[] }) {
  // Haftalar dushanbadan: oxirgi 3 to'liq hafta va shu hafta, qolgan kunlar bo'sh
  const wd = new Date().getDay() || 7
  const shown = days.slice(-(21 + wd))
  return (
    <div>
      <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold text-hint">
        {WD.map((d, i) => (
          <div key={i}>{d}</div>
        ))}
      </div>
      <div className="mt-1.5 grid grid-cols-7 gap-1.5">
        {shown.map((d, i) => (
          <div
            key={i}
            className={cn(
              "grid aspect-square place-items-center rounded-xl text-[15px]",
              d === "on" ? "bg-orange-500/15" : d === "frozen" ? "bg-sky-500/15" : "bg-raised",
              i === shown.length - 1 && "ring-2 ring-pen/60",
            )}
          >
            {d === "on" ? "🔥" : d === "frozen" ? <Snowflake size={15} className="text-sky-500" /> : null}
          </div>
        ))}
        {Array.from({ length: 7 - wd }, (_, i) => (
          <div key={`f${i}`} className="aspect-square rounded-xl border border-dashed border-line" />
        ))}
      </div>
    </div>
  )
}

export function XpBar({ p }: { p: GameProfile }) {
  const frac = p.levelTo > p.levelFrom ? (p.xp - p.levelFrom) / (p.levelTo - p.levelFrom) : 1
  return (
    <div>
      <div className="h-2.5 overflow-hidden rounded-full bg-line">
        <motion.div
          className="h-full rounded-full bg-gradient-to-r from-pen to-[#7b5cff]"
          initial={{ width: 0 }}
          animate={{ width: `${Math.max(2, frac * 100)}%` }}
          transition={{ duration: 0.9, ease: "easeOut" }}
        />
      </div>
      <div className="mt-1 flex justify-between text-[12px] text-hint tabular">
        <span>{p.xp} XP</span>
        <span>
          {p.level + 1}-darajagacha {p.levelTo - p.xp} XP
        </span>
      </div>
    </div>
  )
}
