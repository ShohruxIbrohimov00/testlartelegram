import type { BadgeTier } from "@/lib/types"
import { BADGE_ICON, CATEGORY_ICON, DEFAULT_ICON, SECRET_ICON, type IconData } from "./badgeIcons"

/**
 * Medal yuzi (2D canvas): emal, gilyosh naqshi, bo'rtma ikon, raqam va aylana bo'ylab nom.
 * Bir xil chizma 3D medalning teksturasi (rang, bo'rtma, metall xaritalari) va 2D zaxira sifatida ishlatiladi.
 */
export interface MedalSpec {
  id: string
  title: string
  tier: BadgeTier
  category?: string
  locked?: boolean
  /** Maxfiy va hali olinmagan: belgi "?" */
  hidden?: boolean
  goal?: number
  scale?: number
}

/** Daraja metali: [yorug', asosiy, to'q] */
export const METAL: Record<BadgeTier, [string, string, string]> = {
  bronze: ["#ffe6cc", "#eaa36c", "#a8622e"], // yorqin mis (oldingi to'q jigarrang xira ko'rinardi)
  silver: ["#ffffff", "#c9d1dc", "#77808f"],
  gold: ["#fff3b0", "#f0b628", "#9a6400"],
  diamond: ["#e9fbff", "#8fd6ff", "#2f7fd0"],
  legend: ["#ffe4fb", "#d29bff", "#7a33d6"],
}
const LOCKED_METAL: [string, string, string] = ["#f1f3f6", "#b3bac6", "#6c7482"]

// Emal: kategoriya bo'yicha [yorug', asosiy, to'q]
export const ENAMEL: Record<string, [string, string, string]> = {
  streak: ["#ffb35c", "#f2560f", "#8f1f05"],
  tests: ["#7fb8ff", "#2463e0", "#0d2a78"],
  mastery: ["#b7a3ff", "#6a45f0", "#2a138a"],
  live: ["#ff8d8d", "#e0283a", "#7a0818"],
  practice: ["#7ff0b4", "#16a865", "#05542f"],
  cards: ["#ffd27a", "#e89400", "#844800"],
  team: ["#7fe6ee", "#0f9fad", "#044e58"],
  level: ["#ffc98a", "#b86a2c", "#5a2a0c"],
  friends: ["#ffa3d0", "#e23d8f", "#7c0f4b"],
  course: ["#b4f08f", "#4aa823", "#1f5a0a"],
  exam: ["#9cc8ff", "#1a4fc4", "#081c5e"],
  growth: ["#8ff0e0", "#0f9a80", "#04463a"],
  special: ["#6c6c8a", "#262636", "#09090f"],
}
const LOCKED_ENAMEL: [string, string, string] = ["#9aa1ad", "#5e6572", "#2c3038"]

/** Ikonga qo'shiladigan raqam/harf (bir seriyadagi nishonlar farqlansin) */
const MARKS: Record<string, string> = {
  ielts_6: "6.0",
  ielts_7: "7.0",
  ielts_8: "8.0",
  cert_b: "B",
  cert_a: "A",
  cert_aplus: "A+",
  cefr_b2: "B2",
  cefr_c1: "C1",
  dtm_150: "150",
  dtm_170: "170",
  lucky_7: "7",
}
export function badgeMark(b: MedalSpec): string {
  if (b.hidden) return ""
  if (MARKS[b.id]) return MARKS[b.id]
  if (b.goal && b.goal > 1) {
    const v = b.goal / (b.scale || 1)
    return Number.isInteger(v) ? String(v) : v.toFixed(1)
  }
  return ""
}

export function badgeIcon(b: MedalSpec): IconData {
  if (b.hidden) return SECRET_ICON
  return BADGE_ICON[b.id] ?? CATEGORY_ICON[b.category ?? ""] ?? DEFAULT_ICON
}

export const metalOf = (b: MedalSpec) => (b.locked ? LOCKED_METAL : METAL[b.tier])
export const enamelOf = (b: MedalSpec) => (b.locked ? LOCKED_ENAMEL : (ENAMEL[b.category ?? ""] ?? ENAMEL.tests))

const num = (v: string | number | undefined) => Number(v ?? 0)
function pts(s: string) {
  const a = String(s)
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  const out: [number, number][] = []
  for (let i = 0; i + 1 < a.length; i += 2) out.push([a[i], a[i + 1]])
  return out
}

/** Lucide ikonini (24x24, chiziqli) canvasga chizadi */
function iconPaths(icon: IconData): Path2D[] {
  return icon.node.map(([tag, a]) => {
    const p = new Path2D()
    switch (tag) {
      case "path":
        return new Path2D(String(a.d))
      case "circle":
        p.arc(num(a.cx), num(a.cy), num(a.r), 0, Math.PI * 2)
        break
      case "ellipse":
        p.ellipse(num(a.cx), num(a.cy), num(a.rx), num(a.ry), 0, 0, Math.PI * 2)
        break
      case "rect": {
        const x = num(a.x),
          y = num(a.y),
          w = num(a.width),
          h = num(a.height),
          r = Math.min(num(a.rx ?? a.ry), w / 2, h / 2)
        if (r > 0) p.roundRect(x, y, w, h, r)
        else p.rect(x, y, w, h)
        break
      }
      case "line":
        p.moveTo(num(a.x1), num(a.y1))
        p.lineTo(num(a.x2), num(a.y2))
        break
      case "polyline":
      case "polygon": {
        const ps = pts(String(a.points))
        ps.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)))
        if (tag === "polygon") p.closePath()
        break
      }
    }
    return p
  })
}

function strokeIcon(c: CanvasRenderingContext2D, paths: Path2D[], cx: number, cy: number, size: number, width: number) {
  c.save()
  c.translate(cx - size / 2, cy - size / 2)
  c.scale(size / 24, size / 24)
  c.lineCap = "round"
  c.lineJoin = "round"
  c.lineWidth = width / (size / 24)
  for (const p of paths) c.stroke(p)
  c.restore()
}

/** Aylana bo'ylab matn (pastki yoki yuqori yoy), harflar oralig'i o'lchov bo'yicha */
function arcText(c: CanvasRenderingContext2D, text: string, cx: number, cy: number, r: number, bottom: boolean, mode: "fill" | "stroke" = "fill") {
  const chars = [...text]
  const widths = chars.map((ch) => c.measureText(ch).width * 1.12)
  const total = widths.reduce((s, w) => s + w, 0)
  const maxArc = Math.PI * 0.95 * r
  const k = total > maxArc ? maxArc / total : 1
  let a = bottom ? Math.PI / 2 + (total * k) / r / 2 : -Math.PI / 2 - (total * k) / r / 2
  chars.forEach((ch, i) => {
    const step = (widths[i] * k) / r
    const mid = bottom ? a - step / 2 : a + step / 2
    c.save()
    c.translate(cx + r * Math.cos(mid), cy + r * Math.sin(mid))
    c.rotate(bottom ? mid - Math.PI / 2 : mid + Math.PI / 2)
    if (mode === "fill") c.fillText(ch, 0, 0)
    else c.strokeText(ch, 0, 0)
    c.restore()
    a = bottom ? a - step : a + step
  })
}

export type FaceMode = "color" | "bump" | "mr"

const FONT = `system-ui,-apple-system,"SF Pro Display","Segoe UI",Roboto,sans-serif`

/**
 * Medal yuzini chizish. mode:
 *  color — rang; bump — balandlik (oq — bo'rtiq); mr — G: g'adir-budurlik, B: metallik (three.js tartibi)
 */
export function drawFace(c: CanvasRenderingContext2D, s: number, b: MedalSpec, mode: FaceMode) {
  const m = s / 2
  const [el, eb, ed] = enamelOf(b)
  const [ml, mb, md] = metalOf(b)
  const mark = badgeMark(b)
  const icon = iconPaths(badgeIcon(b))
  const BAND_IN = s * 0.385 // nom yozilgan halqa ichki chegarasi
  const iconSize = mark ? s * 0.36 : s * 0.46
  const iconY = mark ? m - s * 0.07 : m
  const iconW = s * 0.034
  const title = (b.hidden ? "Maxfiy nishon" : b.title).toUpperCase()

  // --- Fon ---
  if (mode === "color") {
    const g = c.createRadialGradient(m * 0.75, m * 0.6, s * 0.02, m, m, m * 1.05)
    g.addColorStop(0, el)
    g.addColorStop(0.5, eb)
    g.addColorStop(1, ed)
    c.fillStyle = g
  } else if (mode === "bump") c.fillStyle = "#000"
  else c.fillStyle = "rgb(0,92,40)" // emal: g'adir 0.36, metallik 0.16
  c.fillRect(0, 0, s, s)

  // --- Gilyosh: nurlar va to'lqinli aylanalar (emal ostidagi o'yma) ---
  c.save()
  c.beginPath()
  c.arc(m, m, BAND_IN, 0, Math.PI * 2)
  c.clip()
  if (mode === "color") {
    c.strokeStyle = "rgba(255,255,255,0.10)"
    c.lineWidth = s * 0.0025
    for (let k = 0; k < 96; k++) {
      const a = (k / 96) * Math.PI * 2
      c.beginPath()
      c.moveTo(m, m)
      c.lineTo(m + Math.cos(a) * s, m + Math.sin(a) * s)
      c.stroke()
    }
    c.strokeStyle = "rgba(0,0,0,0.10)"
    for (let r = s * 0.05; r < BAND_IN; r += s * 0.022) {
      c.beginPath()
      for (let t = 0; t <= 200; t++) {
        const a = (t / 200) * Math.PI * 2
        const rr = r + Math.sin(a * 12) * s * 0.004
        const x = m + Math.cos(a) * rr
        const y = m + Math.sin(a) * rr
        if (t) c.lineTo(x, y)
        else c.moveTo(x, y)
      }
      c.stroke()
    }
    // Yuqoridan yorug'lik dog'i (emal shishasimon)
    const hl = c.createRadialGradient(m * 0.7, m * 0.45, 0, m * 0.7, m * 0.45, s * 0.42)
    hl.addColorStop(0, "rgba(255,255,255,0.28)")
    hl.addColorStop(1, "rgba(255,255,255,0)")
    c.fillStyle = hl
    c.fillRect(0, 0, s, s)
  } else if (mode === "bump") {
    c.strokeStyle = "rgba(255,255,255,0.10)"
    c.lineWidth = s * 0.003
    for (let r = s * 0.05; r < BAND_IN; r += s * 0.022) {
      c.beginPath()
      c.arc(m, m, r, 0, Math.PI * 2)
      c.stroke()
    }
  }
  c.restore()

  // --- Nom halqasi (metall) ---
  c.save()
  c.beginPath()
  c.arc(m, m, s * 0.5, 0, Math.PI * 2)
  c.arc(m, m, BAND_IN, 0, Math.PI * 2, true)
  if (mode === "color") {
    const g = c.createLinearGradient(0, 0, s, s)
    g.addColorStop(0, ml)
    g.addColorStop(0.45, mb)
    g.addColorStop(1, md)
    c.fillStyle = g
  } else if (mode === "bump") c.fillStyle = "rgb(70,70,70)"
  else c.fillStyle = "rgb(0,70,255)"
  c.fill("evenodd")
  c.restore()
  // halqa qirrasi
  c.lineWidth = s * 0.012
  c.strokeStyle = mode === "color" ? md : mode === "bump" ? "rgb(110,110,110)" : "rgb(0,40,255)"
  c.beginPath()
  c.arc(m, m, BAND_IN, 0, Math.PI * 2)
  c.stroke()

  // Nom (halqa bo'ylab, o'yib yozilgan) + yuqorida 3 yulduz
  c.textAlign = "center"
  c.textBaseline = "middle"
  c.font = `800 ${Math.round(s * 0.052)}px ${FONT}`
  c.fillStyle = mode === "color" ? md : mode === "bump" ? "rgb(25,25,25)" : "rgb(0,150,255)"
  arcText(c, title, m, m, s * 0.443, true)
  c.font = `900 ${Math.round(s * 0.05)}px ${FONT}`
  arcText(c, "★  ★  ★", m, m, s * 0.443, false)

  // --- Ikon va raqam: bo'rtma metall ---
  const relief = (draw: (w: number) => void) => {
    if (mode === "bump") {
      // pog'onali qiyalik: keng va xira -> ingichka va oq
      const steps = 6
      for (let i = 0; i < steps; i++) {
        const t = i / (steps - 1)
        const v = Math.round(90 + 165 * t)
        c.strokeStyle = c.fillStyle = `rgb(${v},${v},${v})`
        draw(1 + (1 - t) * 0.9)
      }
    } else if (mode === "mr") {
      c.strokeStyle = c.fillStyle = "rgb(0,45,255)" // jilo: g'adir 0.18, metallik 1
      draw(1.5)
    } else {
      // Soya (emal ustida), keyin metall gradient
      c.save()
      c.shadowColor = "rgba(0,0,0,0.45)"
      c.shadowBlur = s * 0.02
      c.shadowOffsetY = s * 0.01
      c.strokeStyle = c.fillStyle = md
      draw(1.25)
      c.restore()
      const g = c.createLinearGradient(m - iconSize / 2, iconY - iconSize / 2, m + iconSize / 2, iconY + iconSize / 2)
      g.addColorStop(0, ml)
      g.addColorStop(0.5, mb)
      g.addColorStop(1, ml)
      c.strokeStyle = c.fillStyle = g
      draw(1)
    }
  }
  relief((k) => {
    strokeIcon(c, icon, m, iconY, iconSize, iconW * k)
    if (mark) {
      c.font = `900 ${Math.round(s * (mark.length > 3 ? 0.1 : 0.12))}px ${FONT}`
      c.textAlign = "center"
      c.textBaseline = "middle"
      c.lineWidth = s * 0.006 * k
      c.lineJoin = "round"
      c.strokeText(mark, m, m + s * 0.2)
      c.fillText(mark, m, m + s * 0.2)
    }
  })

  if (mode === "color" && b.locked) {
    c.globalCompositeOperation = "saturation"
    c.fillStyle = "#808080"
    c.fillRect(0, 0, s, s)
    c.globalCompositeOperation = "source-over"
  }
}

export function faceCanvas(b: MedalSpec, size: number, mode: FaceMode) {
  const cv = document.createElement("canvas")
  cv.width = cv.height = size
  drawFace(cv.getContext("2d")!, size, b, mode)
  return cv
}

// 2D zaxira (WebGL yo'q yoki 3D tayyor bo'lguncha): dumaloq yuz rasmi
const flatCache = new Map<string, string>()
/** Keshdagi 2D rasm (chizmasdan) */
export const flatMedalCached = (b: MedalSpec, px: number) => flatCache.get(`${b.id}|${b.locked ? 1 : 0}|${b.hidden ? 1 : 0}|${px}`)

// Navbat: bir kadrda ~8 ms dan ko'p chizmaymiz — ko'p medalli sahifa qotmaydi
const flatQueue: (() => void)[] = []
let flatBusy = false
function drainFlat() {
  const t0 = performance.now()
  while (flatQueue.length && performance.now() - t0 < 8) flatQueue.shift()!()
  if (flatQueue.length) requestAnimationFrame(drainFlat)
  else flatBusy = false
}
/** 2D rasmni navbat bilan chizadi */
export function flatMedalLater(b: MedalSpec, px: number, done: (url: string) => void): () => void {
  let alive = true
  flatQueue.push(() => alive && done(flatMedalURL(b, px)))
  if (!flatBusy) {
    flatBusy = true
    requestAnimationFrame(drainFlat)
  }
  return () => {
    alive = false
  }
}

export function flatMedalURL(b: MedalSpec, px: number) {
  const key = `${b.id}|${b.locked ? 1 : 0}|${b.hidden ? 1 : 0}|${px}`
  let u = flatCache.get(key)
  if (!u) {
    const cv = document.createElement("canvas")
    cv.width = cv.height = px
    const c = cv.getContext("2d")!
    const face = faceCanvas(b, px, "color")
    c.beginPath()
    c.arc(px / 2, px / 2, px / 2, 0, Math.PI * 2)
    c.clip()
    c.drawImage(face, 0, 0)
    u = cv.toDataURL("image/png")
    flatCache.set(key, u)
  }
  return u
}
