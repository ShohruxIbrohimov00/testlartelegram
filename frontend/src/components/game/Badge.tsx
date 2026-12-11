import { useId } from "react"
import type { BadgeTier } from "@/lib/types"
import { cn } from "@/lib/utils"

/** Daraja ranglari: [yorug', asosiy, to'q] */
export const TIER: Record<BadgeTier, { name: string; c: [string, string, string]; ring: string }> = {
  bronze: { name: "Bronza", c: ["#f6c79a", "#c9773a", "#8a4a1c"], ring: "#c9773a" },
  silver: { name: "Kumush", c: ["#f4f7fb", "#aab4c3", "#6b7688"], ring: "#9aa5b6" },
  gold: { name: "Oltin", c: ["#fff2a8", "#f2b705", "#b07800"], ring: "#e0a800" },
  diamond: { name: "Olmos", c: ["#d9f6ff", "#38b6f0", "#1a5fd6"], ring: "#2b8ff0" },
  legend: { name: "Afsonaviy", c: ["#ffd6f5", "#b04dff", "#5b1fc7"], ring: "#9b3cf5" },
}

// Shakllar 100x100 maydonda
export const SHAPES: Record<BadgeTier, string> = {
  // doira
  bronze: "M50 6a44 44 0 1 1 0 88a44 44 0 1 1 0-88z",
  // olti burchak
  silver: "M50 5l39 22.5v45L50 95 11 72.5v-45z",
  // qalqon
  gold: "M50 4l40 14v30c0 24-17 40-40 48C27 88 10 72 10 48V18z",
  // olmos (romb, yumaloq)
  diamond: "M50 3l45 47-45 47L5 50z",
  // yulduzsimon nishon (12 qirrali)
  legend:
    "M50 2l9 13 15-6 2 16 16 2-6 15 13 9-13 9 6 15-16 2-2 16-15-6-9 13-9-13-15 6-2-16-16-2 6-15L2 51l13-9-6-15 16-2 2-16 15 6z",
}

export function BadgeMedal({
  icon,
  tier,
  locked = false,
  progress,
  size = 64,
  className,
}: {
  icon: string
  tier: BadgeTier
  locked?: boolean
  /** 0..1 — qulf ochilish jarayoni (faqat locked holatda ko'rsatiladi) */
  progress?: number
  size?: number
  className?: string
}) {
  const id = useId().replace(/:/g, "")
  const t = TIER[tier]
  const [light, base, dark] = locked ? ["#e9ecf2", "#c3c9d4", "#9aa2b1"] : t.c
  const r = 47
  const circ = 2 * Math.PI * r
  const p = Math.max(0, Math.min(1, progress ?? 0))
  return (
    <div className={cn("relative shrink-0", className)} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size} className="overflow-visible">
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={light} />
            <stop offset="0.55" stopColor={base} />
            <stop offset="1" stopColor={dark} />
          </linearGradient>
          <linearGradient id={`s${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        </defs>
        {locked && p > 0 && (
          <>
            <circle cx="50" cy="50" r={r} fill="none" stroke="var(--c-line)" strokeWidth="5" />
            <circle
              cx="50"
              cy="50"
              r={r}
              fill="none"
              stroke="var(--c-pen)"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={`${circ * p} ${circ}`}
              transform="rotate(-90 50 50)"
            />
          </>
        )}
        <g transform={locked && p > 0 ? "translate(50 50) scale(0.78) translate(-50 -50)" : undefined}>
          <path d={SHAPES[tier]} fill={dark} transform="translate(0 3)" opacity="0.35" />
          <path d={SHAPES[tier]} fill={`url(#g${id})`} />
          <path d={SHAPES[tier]} fill="none" stroke="#fff" strokeOpacity="0.5" strokeWidth="2.5" />
          <path d={SHAPES[tier]} fill={`url(#s${id})`} />
        </g>
      </svg>
      <span
        aria-hidden
        className={cn("absolute inset-0 grid place-items-center leading-none", locked && "opacity-45 grayscale")}
        style={{ fontSize: size * (locked && p > 0 ? 0.32 : 0.4) }}
      >
        {locked && !p ? "🔒" : icon}
      </span>
    </div>
  )
}
