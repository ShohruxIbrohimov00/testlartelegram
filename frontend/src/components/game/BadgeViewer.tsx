import { lazy, Suspense, useEffect, useMemo } from "react"
import { createPortal } from "react-dom"
import { AnimatePresence, motion } from "motion/react"
import { Hand, X } from "lucide-react"
import type { BadgeTier } from "@/lib/types"
import { haptic } from "@/lib/telegram"
import { BadgeMedal, TIER } from "./Badge"

// three.js faqat nishon ochilganda yuklanadi
const Medal3D = lazy(() => import("./Medal3D"))

export interface ViewerBadge {
  id: string
  icon: string
  title: string
  desc: string
  tier: BadgeTier
  category?: string
  at?: number
  progress?: number
  goal?: number
  scale?: number
  secret?: boolean
}

function webglOK() {
  try {
    const c = document.createElement("canvas")
    return !!(c.getContext("webgl2") || c.getContext("webgl"))
  } catch {
    return false
  }
}

const MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"]
const fmtDate = (ms: number) => {
  const d = new Date(ms)
  return `${d.getDate()}-${MONTHS[d.getMonth()]}, ${d.getFullYear()}`
}

/** Nishonni to'liq ekranda ko'rsatish: markazda aylanayotgan 3D medal (Apple Fitness uslubida) */
export function BadgeViewer({ badge, onClose }: { badge: ViewerBadge | null; onClose: () => void }) {
  const gl = useMemo(() => webglOK(), [])
  useEffect(() => {
    if (!badge) return
    haptic.success()
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", esc)
    return () => window.removeEventListener("keydown", esc)
  }, [badge, onClose])

  const hidden = !!badge && !!badge.secret && !badge.at
  const locked = !!badge && !badge.at
  const icon = hidden ? "❓" : (badge?.icon ?? "")
  const title = hidden ? "Maxfiy nishon" : (badge?.title ?? "")
  const sc = badge?.scale || 1
  const fmt = (v: number) => (sc > 1 ? (v / sc).toFixed(1).replace(/\.0$/, "") : String(v))

  return createPortal(
    <AnimatePresence>
      {badge && (
        <motion.div
          key={badge.id}
          className="fixed inset-0 z-[80] flex flex-col items-center overflow-y-auto bg-[#07070c] text-white"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
        >
          {/* Daraja rangidagi yorug'lik */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(60% 45% at 50% 38%, ${locked ? "#5b6170" : TIER[badge.tier].c[1]}55 0%, transparent 70%)`,
            }}
          />
          <button
            type="button"
            aria-label="Yopish"
            onClick={onClose}
            className="absolute right-4 top-[max(16px,env(safe-area-inset-top))] z-10 grid h-10 w-10 place-items-center rounded-full bg-white/10 backdrop-blur active:scale-95"
          >
            <X size={20} />
          </button>

          <div className="relative mt-[8vh] aspect-square w-[min(88vw,400px)]">
            {gl ? (
              <Suspense
                fallback={
                  <div className="grid h-full w-full place-items-center">
                    <BadgeMedal icon={icon} tier={badge.tier} locked={locked} size={190} />
                  </div>
                }
              >
                <Medal3D
                  icon={icon}
                  title={title}
                  tier={badge.tier}
                  category={badge.category}
                  locked={locked}
                  caption={badge.at ? fmtDate(badge.at) : "Hali olinmagan"}
                  className="h-full w-full"
                />
              </Suspense>
            ) : (
              <div className="grid h-full w-full place-items-center">
                <BadgeMedal icon={icon} tier={badge.tier} locked={locked} size={200} />
              </div>
            )}
          </div>

          <motion.div
            className="relative z-10 flex w-full max-w-[420px] flex-col items-center px-6 pb-10 text-center"
            initial={{ y: 16, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.25 }}
          >
            <div className="text-[13px] font-bold uppercase tracking-[0.18em]" style={{ color: locked ? "#9aa2b1" : TIER[badge.tier].c[0] }}>
              {TIER[badge.tier].name}
            </div>
            <h2 className="mt-1 text-[28px] font-bold leading-tight tracking-[-0.02em]">{title}</h2>
            <p className="mt-2 max-w-[320px] text-[15px] leading-snug text-white/70">{hidden ? "Shartini topish — sizning vazifangiz." : badge.desc}</p>
            {badge.at ? (
              <p className="mt-3 text-[14px] text-white/55">Olingan: {fmtDate(badge.at)}</p>
            ) : (
              badge.goal != null &&
              badge.goal > 1 &&
              !hidden && (
                <div className="mt-4 w-full max-w-[260px]">
                  <div className="h-2 overflow-hidden rounded-full bg-white/15">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${Math.min(100, ((badge.progress ?? 0) / badge.goal) * 100)}%`, background: TIER[badge.tier].c[1] }}
                    />
                  </div>
                  <p className="mt-1.5 text-[13px] text-white/55 tabular">
                    {fmt(badge.progress ?? 0)} / {fmt(badge.goal)}
                  </p>
                </div>
              )
            )}
            {gl && (
              <p className="mt-6 flex items-center gap-1.5 text-[12px] text-white/40">
                <Hand size={14} /> Barmoq bilan aylantiring
              </p>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
