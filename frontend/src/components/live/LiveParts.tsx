import { useState } from "react"
import { m as motion } from "motion/react"
import { Users, WifiOff } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { Rich } from "@/components/Rich"
import { RankMark } from "@/components/RatingList"
import { Bubble } from "@/components/ui/bubble"
import { LETTERS } from "@/lib/exam"
import type { LiveOption, LiveTop } from "@/lib/types"
import { useCountdown } from "@/lib/live"
import { cn } from "@/lib/utils"

/** Savol taymeri: raqam va qisqarib boruvchi chiziq */
export function LiveTimer({ left, total }: { left: number; total: number }) {
  const pct = total > 0 ? Math.min(100, (left / total) * 100) : 0
  const low = left <= 5
  return (
    <div className="space-y-1.5" role="timer" aria-label={`${Math.ceil(left)} soniya qoldi`}>
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] font-semibold text-hint">Qolgan vaqt</span>
        <span className={cn("tabular text-[28px] font-bold leading-none tracking-[-0.03em]", low ? "text-danger" : "text-ink")}>
          {Math.ceil(left)}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-line">
        <div
          className={cn("h-full rounded-full transition-[width] duration-100 ease-linear", low ? "bg-danger" : "bg-pen")}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

/**
 * Javoblar taqsimoti: har variant — nechta kishi va kimlar tanlagani.
 * correct berilsa — to'g'ri variant yashil, qolganlari xira.
 */
export function LiveDistribution({
  options,
  dist,
  correct,
  mine,
}: {
  options: string[]
  dist: LiveOption[]
  correct?: number[]
  /** Mening tanlovim (o'quvchi) */
  mine?: number[]
}) {
  const [open, setOpen] = useState<number | null>(null)
  const max = Math.max(1, ...dist.map((d) => d.count))
  return (
    <div className="space-y-2">
      {options.map((opt, i) => {
        const d = dist[i] ?? { count: 0, names: [] }
        const ok = correct?.includes(i)
        const dim = correct && !ok
        const me = mine?.includes(i)
        const shown = open === i
        return (
          <div
            key={i}
            className={cn(
              "rounded-2xl bg-card px-3 py-2.5 shadow-card transition-opacity",
              ok && "ring-2 ring-inset ring-success/60",
              dim && "opacity-60",
            )}
          >
            <button
              type="button"
              className="flex w-full items-center gap-3 text-left"
              onClick={() => d.names.length > 0 && setOpen(shown ? null : i)}
              aria-expanded={shown}
              aria-label={`${LETTERS[i]}: ${d.count} kishi`}
            >
              <Bubble letter={LETTERS[i] ?? String(i + 1)} state={ok ? "correct" : me && correct ? "wrong" : me ? "filled" : "idle"} size={34} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <Rich className="min-w-0 truncate text-[15px] leading-snug">{opt}</Rich>
                  <span className="tabular shrink-0 text-[15px] font-bold">{d.count}</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line">
                  <motion.div
                    className={cn("h-full rounded-full", ok ? "bg-success" : correct ? "bg-hint/50" : "bg-pen")}
                    initial={false}
                    animate={{ width: `${(d.count / max) * 100}%` }}
                    transition={{ type: "spring", stiffness: 160, damping: 26 }}
                  />
                </div>
              </div>
            </button>
            {shown && (
              <p className="mt-2 pl-[46px] text-[13px] leading-snug text-hint">
                {d.names.join(", ")}
                {d.count > d.names.length && ` va yana ${d.count - d.names.length} kishi`}
              </p>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** Top-5: o'rin, ism, ball */
export function LiveTopList({ top, meId, title = "Top-5" }: { top: LiveTop[]; meId?: string; title?: string }) {
  if (top.length === 0) return null
  return (
    <section className="space-y-2">
      <h2 className="px-1 text-[13px] font-semibold text-hint">{title}</h2>
      <div className="overflow-hidden rounded-card bg-card shadow-card">
        {top.map((r, i) => (
          <motion.div
            layout
            key={r.studentId}
            className={cn(
              "flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-0",
              r.studentId === meId && "bg-pen-soft",
            )}
          >
            <RankMark n={i + 1} />
            <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
            <span className="tabular text-xs text-hint">{r.correct} ta</span>
            <span className="tabular w-14 text-right font-bold">{r.score}</span>
          </motion.div>
        ))}
      </div>
    </section>
  )
}

/** Kutish zali: nechta kishi kirgan va ismlar */
export function LiveLobby({ players, names }: { players: number; names: string[] }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-col items-center py-4 text-center">
        <span className="grid h-16 w-16 place-items-center rounded-full bg-pen-soft text-pen">
          <Users size={28} />
        </span>
        <p className="tabular mt-3 text-[40px] font-bold leading-none tracking-[-0.04em]">{players}</p>
        <p className="mt-1 text-sm text-hint">kishi kirdi</p>
      </div>
      {names.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2">
          {names.map((n, i) => (
            <motion.span
              key={n + i}
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              className="flex items-center gap-1.5 rounded-full bg-card py-1 pl-1 pr-3 text-sm font-medium shadow-card"
            >
              <Avatar name={n} size={24} />
              {n}
            </motion.span>
          ))}
          {players > names.length && (
            <span className="rounded-full bg-raised px-3 py-1 text-sm text-hint">+{players - names.length}</span>
          )}
        </div>
      )}
    </div>
  )
}

/** Avto rejim: "... N soniya" */
export function AutoCountdown({ at, offset, label }: { at?: number; offset: number; label: string }) {
  const left = useCountdown(at, offset)
  return (
    <span className="tabular">
      {label} {Math.ceil(left)} soniya
    </span>
  )
}

/** Aloqa uzilganda */
export function LiveOffline() {
  return (
    <div className="flex items-center justify-center gap-2 rounded-full bg-warning/12 px-3 py-1.5 text-[13px] font-medium text-warning">
      <WifiOff size={14} /> Aloqa uzildi, qayta ulanmoqda…
    </div>
  )
}
