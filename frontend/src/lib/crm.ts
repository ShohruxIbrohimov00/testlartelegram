import type { AttStatus } from "@/lib/types"

/** 1250000 -> "1 250 000 so'm" */
export const sum = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} so'm`
/** qisqa: 1 250 000 -> "1,25 mln" */
export const sumShort = (n: number) => {
  const a = Math.abs(n)
  if (a >= 1_000_000) return `${String(parseFloat((n / 1_000_000).toFixed(a >= 10_000_000 ? 1 : 2))).replace(".", ",")} mln`
  if (a >= 1_000) return `${Math.round(n / 1_000)} ming`
  return String(n)
}

const MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"]
export const monthName = (m: string) => {
  const [y, mo] = m.split("-").map(Number)
  const n = MONTHS[(mo || 1) - 1] ?? m
  return `${n[0].toUpperCase()}${n.slice(1)} ${y}`
}

export const ATT: Record<AttStatus, { label: string; short: string; tone: string; emoji: string }> = {
  present: { label: "Keldi", short: "Keldi", tone: "bg-success/15 text-success", emoji: "✓" },
  late: { label: "Kechikdi", short: "Kech", tone: "bg-warning/15 text-warning", emoji: "⏰" },
  absent: { label: "Kelmadi", short: "Yo'q", tone: "bg-danger/12 text-danger", emoji: "✗" },
  excused: { label: "Sababli", short: "Sabab", tone: "bg-sky-500/15 text-sky-600 dark:text-sky-400", emoji: "📝" },
}

/** YYYY-MM-DD (mahalliy) */
export const isoDate = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const WD = ["Yak", "Du", "Se", "Cho", "Pa", "Ju", "Sha"]
export const dayLabel = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number)
  const dt = new Date(y, m - 1, d)
  return { wd: WD[dt.getDay()], d: String(d), full: `${String(d).padStart(2, "0")}.${String(m).padStart(2, "0")}` }
}
