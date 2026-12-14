/**
 * Natija kartasi (1080×1920, Telegram hikoyasi o'lchami) — canvas'da chiziladi, PNG Blob qaytaradi.
 * Tashqi kutubxonasiz: matn, halqa, gradient fon.
 */
export interface CardData {
  name: string
  title: string
  /** Katta raqam: "92" yoki IELTS "7.5", sertifikat "62.4" */
  big: string
  /** Kichik birlik: "%", "/ 9", "/ 75 ball" */
  unit: string
  /** Daraja yorlig'i: "B+", "C1" */
  grade?: string
  /** Halqa to'lishi 0..100 */
  pct: number
  caption: string
  /** "3-o'rin · 28 kishidan" */
  rank?: string
  /** Pastdagi kichik qatorlar */
  chips?: string[]
  /** Rang mavzusi */
  tone: [string, string]
}

const W = 1080
const H = 1920

export function toneFor(pct: number, format?: string): [string, string] {
  if (format === "dtm") return ["#0284c7", "#1d4ed8"]
  if (format === "cert") return ["#059669", "#0f766e"]
  if (format === "ielts") return ["#e11d48", "#b91c1c"]
  if (format === "cefr") return ["#7c3aed", "#4338ca"]
  if (pct >= 85) return ["#10b981", "#047857"]
  if (pct >= 60) return ["#3b82f6", "#4338ca"]
  if (pct >= 40) return ["#f59e0b", "#ea580c"]
  return ["#8b5cf6", "#6d28d9"]
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let cur = ""
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w
    if (ctx.measureText(t).width <= maxW) cur = t
    else {
      if (cur) lines.push(cur)
      cur = w
    }
  }
  if (cur) lines.push(cur)
  if (lines.length > maxLines) {
    const cut = lines.slice(0, maxLines)
    let last = cut[maxLines - 1]
    while (ctx.measureText(last + "…").width > maxW && last.length > 1) last = last.slice(0, -1)
    cut[maxLines - 1] = last + "…"
    return cut
  }
  return lines
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

export async function drawResultCard(d: CardData): Promise<Blob> {
  await document.fonts?.ready
  const font = getComputedStyle(document.body).fontFamily || "system-ui, sans-serif"
  const c = document.createElement("canvas")
  c.width = W
  c.height = H
  const ctx = c.getContext("2d")!
  const f = (weight: number, size: number) => `${weight} ${size}px ${font}`

  // Fon
  const bg = ctx.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, d.tone[0])
  bg.addColorStop(1, d.tone[1])
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  // Bezak doiralar
  ctx.fillStyle = "rgba(255,255,255,0.07)"
  for (const [x, y, r] of [
    [980, 180, 260],
    [60, 1500, 340],
    [900, 1750, 160],
  ]) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  // Brend
  ctx.fillStyle = "#fff"
  roundRect(ctx, 90, 120, 96, 96, 28)
  ctx.fill()
  // Logo belgisi (favicon.svg dagi shakl, 64 birlikdan 96 px ga)
  ctx.save()
  ctx.translate(90, 120)
  ctx.scale(1.5, 1.5)
  ctx.lineWidth = 8.5
  ctx.lineCap = "round"
  ctx.lineJoin = "round"
  ctx.strokeStyle = d.tone[1]
  ctx.stroke(new Path2D("M14 16.5H50M32 16.5V28"))
  ctx.strokeStyle = "#f5b301"
  ctx.stroke(new Path2D("M19 37.5L30 48.5L47 31.5"))
  ctx.restore()
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillStyle = "#fff"
  ctx.font = f(800, 50)
  ctx.fillText("TestAI", 214, 170)

  // Test nomi
  ctx.textBaseline = "alphabetic"
  ctx.font = f(700, 58)
  const titleLines = wrap(ctx, d.title, W - 180, 2)
  titleLines.forEach((l, i) => ctx.fillText(l, 90, 360 + i * 72))

  // Halqa
  const cx = W / 2
  const cy = 860
  const R = 300
  ctx.lineCap = "round"
  ctx.lineWidth = 44
  ctx.strokeStyle = "rgba(255,255,255,0.18)"
  ctx.beginPath()
  ctx.arc(cx, cy, R, 0, Math.PI * 2)
  ctx.stroke()
  const p = Math.max(0, Math.min(100, d.pct))
  if (p > 0) {
    ctx.strokeStyle = "#fff"
    ctx.beginPath()
    ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * p) / 100)
    ctx.stroke()
  }
  ctx.textAlign = "center"
  ctx.fillStyle = "#fff"
  ctx.font = f(900, d.big.length > 3 ? 190 : 230)
  ctx.textBaseline = "middle"
  ctx.fillText(d.big, cx, cy - (d.unit ? 20 : 0))
  if (d.unit) {
    ctx.font = f(700, 54)
    ctx.globalAlpha = 0.85
    ctx.fillText(d.unit, cx, cy + 125)
    ctx.globalAlpha = 1
  }
  // Daraja yorlig'i
  if (d.grade) {
    ctx.font = f(900, 72)
    const gw = Math.max(150, ctx.measureText(d.grade).width + 70)
    ctx.fillStyle = "#fff"
    roundRect(ctx, cx + R - gw / 2 - 10, cy - R - 20, gw, 110, 36)
    ctx.fill()
    ctx.fillStyle = d.tone[1]
    ctx.fillText(d.grade, cx + R - 10, cy - R + 36)
  }

  // Izoh va o'rin
  ctx.fillStyle = "#fff"
  ctx.textBaseline = "alphabetic"
  ctx.font = f(800, 76)
  ctx.fillText(d.caption, cx, 1300)
  if (d.rank) {
    ctx.font = f(700, 48)
    const rw = ctx.measureText(d.rank).width + 80
    ctx.fillStyle = "rgba(255,255,255,0.2)"
    roundRect(ctx, cx - rw / 2, 1350, rw, 90, 45)
    ctx.fill()
    ctx.fillStyle = "#fff"
    ctx.fillText(d.rank, cx, 1412)
  }
  // Chiplar
  if (d.chips?.length) {
    ctx.font = f(600, 40)
    ctx.globalAlpha = 0.9
    ctx.fillText(d.chips.join("   ·   "), cx, 1520)
    ctx.globalAlpha = 1
  }

  // Pastki qism: ism va chaqiruv
  ctx.fillStyle = "rgba(255,255,255,0.16)"
  roundRect(ctx, 90, 1620, W - 180, 190, 48)
  ctx.fill()
  ctx.textAlign = "left"
  ctx.fillStyle = "#fff"
  ctx.font = f(800, 52)
  ctx.fillText(wrap(ctx, d.name, 560, 1)[0] ?? "", 140, 1702)
  ctx.font = f(600, 38)
  ctx.globalAlpha = 0.85
  ctx.fillText("Siz ham sinab ko'ring 👇", 140, 1762)
  ctx.globalAlpha = 1
  ctx.textAlign = "right"
  ctx.font = f(800, 44)
  ctx.fillText("TestAI ↗", W - 140, 1730)

  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("canvas"))), "image/png"))
}
