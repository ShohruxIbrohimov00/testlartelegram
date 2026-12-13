import { useEffect, useRef, useState } from "react"
import type { BadgeTier } from "@/lib/types"
import { cn } from "@/lib/utils"
import { flatMedalCached, flatMedalLater, type MedalSpec } from "./medalArt"

/** Daraja ranglari: [yorug', asosiy, to'q] */
export const TIER: Record<BadgeTier, { name: string; c: [string, string, string]; ring: string }> = {
  bronze: { name: "Bronza", c: ["#ffe0c2", "#e39a5f", "#a35d2a"], ring: "#e39a5f" },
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

export interface MedalBadge {
  id: string
  title: string
  tier: BadgeTier
  category?: string
  goal?: number
  scale?: number
  secret?: boolean
}

let glCache: boolean | null = null
export function webglOK() {
  if (glCache == null) {
    try {
      const c = document.createElement("canvas")
      glCache = !!(c.getContext("webgl2") || c.getContext("webgl"))
    } catch {
      glCache = false
    }
  }
  return glCache
}

export function medalSpec(b: MedalBadge, locked: boolean): MedalSpec {
  return { id: b.id, title: b.title, tier: b.tier, category: b.category, goal: b.goal, scale: b.scale, locked, hidden: locked && !!b.secret }
}

/**
 * Nishon (kichik): katta 3D ko'rinish bilan aynan bir xil medal — o'sha sahnadan olingan surat.
 * Surat qurilmada bir marta chiziladi va xotirada saqlanadi. WebGL bo'lmasa — 2D yuz.
 */
export function BadgeMedal({
  b,
  locked = false,
  progress,
  size = 64,
  className,
}: {
  b: MedalBadge
  locked?: boolean
  /** 0..1 — olinmagan nishon uchun jarayon halqasi */
  progress?: number
  size?: number
  className?: string
}) {
  const spec = medalSpec(b, locked)
  const ring = locked && (progress ?? 0) > 0
  const inner = ring ? size * 0.8 : size
  const px = Math.ceil((inner * Math.min(window.devicePixelRatio || 1, 3)) / 32) * 32
  const key = `${spec.id}|${spec.tier}|${locked}|${spec.hidden}|${px}`
  const [shot, setShot] = useState<{ key: string; url: string } | null>(null)
  const [flat, setFlat] = useState<{ key: string; url: string } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(false)
  // Faqat ekranga yaqinlashganda chiziladi (100+ nishonli sahifa birdan og'irlashmasin)
  useEffect(() => {
    const el = box.current
    if (!el || seen) return
    if (typeof IntersectionObserver === "undefined") return setSeen(true)
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: "300px" })
    io.observe(el)
    return () => io.disconnect()
  }, [seen])
  // Ko'z oldida almashmasin: 3D surat kutiladi. Kechiksa yoki WebGL bo'lmasa — 2D chiqadi va shunday qoladi.
  const [useFlat, setUseFlat] = useState(() => !webglOK())
  useEffect(() => {
    if (!seen || useFlat || shot) return
    const t = setTimeout(() => setUseFlat(true), 4000)
    return () => clearTimeout(t)
  }, [seen, useFlat, shot])
  useEffect(() => {
    if (!seen || !useFlat || flatMedalCached(spec, px)) return
    return flatMedalLater(spec, px, (url) => setFlat({ key, url }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, seen, useFlat])
  useEffect(() => {
    if (!seen || useFlat) return
    let alive = true
    import("./Medal3D")
      .then((m) => m.snapshotMedal(spec, px))
      .then((url) => alive && setShot({ key, url }))
      .catch(() => alive && setUseFlat(true))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, seen, useFlat])
  const url = useFlat ? (flatMedalCached(spec, px) ?? (flat?.key === key ? flat.url : null)) : shot?.key === key ? shot.url : null
  const r = 47
  const circ = 2 * Math.PI * r
  const p = Math.max(0, Math.min(1, progress ?? 0))
  return (
    <div ref={box} className={cn("relative grid shrink-0 place-items-center", className)} style={{ width: size, height: size }}>
      {ring && (
        <svg viewBox="0 0 100 100" width={size} height={size} className="absolute inset-0">
          <circle cx="50" cy="50" r={r} fill="none" stroke="var(--c-line)" strokeWidth="4" />
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke="var(--c-pen)"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={`${circ * p} ${circ}`}
            transform="rotate(-90 50 50)"
          />
        </svg>
      )}
      {url ? (
        <img
          src={url}
          alt=""
          draggable={false}
          width={inner}
          height={inner}
          className={cn("medal-in select-none", locked && "opacity-80")}
          style={{ width: inner, height: inner }}
        />
      ) : (
        <div className="skeleton rounded-full" style={{ width: inner * 0.78, height: inner * 0.78 }} />
      )}
    </div>
  )
}
