import { useEffect, useMemo, useState } from "react"
import { AnimatePresence, animate, motion, useReducedMotion } from "motion/react"
import { useNavigate } from "react-router-dom"
import { create } from "zustand"
import { Flame, Snowflake } from "lucide-react"
import { Button } from "@/components/ui/button"
import { BadgeMedal, TIER } from "@/components/game/Badge"
import { BadgeViewer, type ViewerBadge } from "@/components/game/BadgeViewer"
import { haptic } from "@/lib/telegram"
import type { Gains } from "@/lib/types"

interface CelebrateState {
  queue: Gains[]
  push: (g?: Gains | null) => void
  shift: () => void
}

/** Faoliyatdan keyin tabrik: celebrate(resp.game) */
export const useCelebrate = create<CelebrateState>((set) => ({
  queue: [],
  push: (g) => {
    if (!g || g.xp <= 0) return
    set((s) => ({ queue: [...s.queue, g] }))
  },
  shift: () => set((s) => ({ queue: s.queue.slice(1) })),
}))

export const celebrate = (g?: Gains | null) => useCelebrate.getState().push(g)

/** Kichik tabrik (faqat XP) — pastdan chiqib yo'qoladi; katta (nishon/daraja/seriya) — to'liq oyna */
export function Celebration() {
  const g = useCelebrate((s) => s.queue[0])
  const shift = useCelebrate((s) => s.shift)
  const big = !!g && (g.badges.length > 0 || !!g.levelUp || (!!g.streakUp && g.streak >= 2))

  useEffect(() => {
    if (!g) return
    if (big) haptic.success()
    else {
      const t = setTimeout(shift, 2600)
      return () => clearTimeout(t)
    }
  }, [g, big, shift])

  return (
    <AnimatePresence>
      {g && !big && <XpToast key={`t${g.total}`} g={g} />}
      {g && big && <BigCelebration key={`b${g.total}`} g={g} onClose={shift} />}
    </AnimatePresence>
  )
}

function CountUp({ to, prefix = "" }: { to: number; prefix?: string }) {
  const [v, setV] = useState(0)
  useEffect(() => {
    const c = animate(0, to, { duration: 0.9, ease: "easeOut", onUpdate: (x) => setV(Math.round(x)) })
    return () => c.stop()
  }, [to])
  return (
    <span className="tabular">
      {prefix}
      {v}
    </span>
  )
}

function XpToast({ g }: { g: Gains }) {
  return (
    <motion.div
      initial={{ y: 80, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: 80, opacity: 0 }}
      transition={{ type: "spring", stiffness: 420, damping: 30 }}
      className="pointer-events-none fixed inset-x-0 bottom-[max(96px,calc(env(safe-area-inset-bottom)+96px))] z-[60] flex justify-center"
    >
      <div className="flex items-center gap-3 rounded-full bg-ink px-5 py-3 text-paper shadow-float">
        <span className="text-xl">⚡</span>
        <span className="text-lg font-bold">
          <CountUp to={g.xp} prefix="+" /> XP
        </span>
        {g.streak > 0 && (
          <span className="flex items-center gap-1 text-sm font-semibold text-amber-400">
            <Flame size={16} /> {g.streak}
          </span>
        )}
      </div>
    </motion.div>
  )
}

const CONFETTI = ["#4f46e5", "#f2b705", "#12925a", "#e0362c", "#b04dff", "#38b6f0"]

function Confetti() {
  const reduce = useReducedMotion()
  const bits = useMemo(
    () =>
      Array.from({ length: 46 }, (_, i) => ({
        x: (Math.random() - 0.5) * 360,
        y: -220 - Math.random() * 220,
        r: Math.random() * 540 - 270,
        c: CONFETTI[i % CONFETTI.length],
        d: Math.random() * 0.25,
        w: 6 + Math.random() * 6,
      })),
    [],
  )
  if (reduce) return null
  return (
    <div className="pointer-events-none absolute left-1/2 top-[38%]">
      {bits.map((b, i) => (
        <motion.span
          key={i}
          className="absolute block rounded-[2px]"
          style={{ width: b.w, height: b.w * 0.45, background: b.c }}
          initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }}
          animate={{ x: b.x, y: [0, b.y, b.y + 520], rotate: b.r, opacity: [1, 1, 0] }}
          transition={{ duration: 2.2, delay: b.d, ease: "easeOut", times: [0, 0.35, 1] }}
        />
      ))}
    </div>
  )
}

function BigCelebration({ g, onClose }: { g: Gains; onClose: () => void }) {
  const [view, setView] = useState<ViewerBadge | null>(null)
  const navigate = useNavigate()
  const head = g.levelUp
    ? { emoji: "🎉", title: `${g.level}-daraja!`, text: `Yangi unvon: ${g.levelTitle}` }
    : g.badges.length > 0
      ? { emoji: "🏅", title: g.badges.length > 1 ? `${g.badges.length} ta yangi nishon!` : "Yangi nishon!", text: "" }
      : { emoji: "🔥", title: `${g.streak} kunlik seriya!`, text: "Ertaga ham davom ettiring — olov o'chmasin" }

  return (
    <motion.div
      className="fixed inset-0 z-[70] grid place-items-center bg-overlay p-5 backdrop-blur-sm"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <Confetti />
      <motion.div
        role="dialog"
        aria-modal
        onClick={(e) => e.stopPropagation()}
        initial={{ scale: 0.8, y: 30, opacity: 0 }}
        animate={{ scale: 1, y: 0, opacity: 1 }}
        exit={{ scale: 0.9, opacity: 0 }}
        transition={{ type: "spring", stiffness: 380, damping: 26 }}
        className="relative w-full max-w-[360px] rounded-[28px] bg-card p-6 text-center shadow-float"
      >
        <motion.div
          className="text-5xl"
          initial={{ scale: 0, rotate: -30 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 12, delay: 0.1 }}
        >
          {head.emoji}
        </motion.div>
        <h2 className="mt-2 text-2xl font-bold tracking-tight">{head.title}</h2>
        {head.text && <p className="mt-1 text-hint">{head.text}</p>}

        <div className="mt-4 flex items-center justify-center gap-3">
          <div className="rounded-2xl bg-pen-soft px-4 py-2 text-lg font-bold text-pen">
            <CountUp to={g.xp} prefix="+" /> XP
          </div>
          {g.streak > 0 && (
            <div className="flex items-center gap-1.5 rounded-2xl bg-amber-500/12 px-4 py-2 text-lg font-bold text-amber-600 dark:text-amber-400">
              <Flame size={20} /> {g.streak}
            </div>
          )}
        </div>
        {g.freezeUsed && (
          <p className="mt-3 flex items-center justify-center gap-1.5 text-sm text-sky-600 dark:text-sky-400">
            <Snowflake size={15} /> Muzlatish seriyangizni saqlab qoldi
          </p>
        )}

        {g.badges.length > 0 && (
          <div className="mt-5 space-y-3">
            {g.badges.slice(0, 4).map((b, i) => (
              <motion.button
                type="button"
                onClick={() => setView(b)}
                key={b.id}
                className="flex w-full items-center gap-3 rounded-2xl bg-raised p-3 text-left active:scale-[0.98]"
                initial={{ x: -20, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                transition={{ delay: 0.3 + i * 0.15 }}
              >
                <BadgeMedal icon={b.icon} tier={b.tier} size={52} />
                <div className="min-w-0">
                  <div className="font-semibold">{b.title}</div>
                  <div className="text-[13px] text-hint">{b.desc}</div>
                  <div className="text-[12px] font-semibold" style={{ color: TIER[b.tier].ring }}>
                    {TIER[b.tier].name}
                  </div>
                </div>
              </motion.button>
            ))}
            {g.badges.length > 4 && <p className="text-sm text-hint">yana {g.badges.length - 4} ta…</p>}
            <BadgeViewer badge={view} onClose={() => setView(null)} />
          </div>
        )}

        <div className="mt-6 grid gap-2">
          <Button size="lg" onClick={onClose}>
            Zo'r!
          </Button>
          <Button
            size="lg"
            variant="quiet"
            onClick={() => {
              onClose()
              navigate("/student/achievements")
            }}
          >
            Yutuqlarimni ko'rish
          </Button>
        </div>
      </motion.div>
    </motion.div>
  )
}
