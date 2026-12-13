import { dayMonth, MONTH_NAMES } from "@/lib/i18n"
import type { CourseOcc } from "@/lib/types"

export { MONTH_NAMES }

/** 1 — dushanba ... 7 — yakshanba */
export const DAY_SHORT = ["", "Du", "Se", "Cho", "Pa", "Ju", "Sha", "Ya"]
export const DAY_FULL = ["", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba", "Yakshanba"]

export const isoDay = (d: Date) => d.getDay() || 7
export const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)
export const hhmm = (ms: number) => new Date(ms).toTimeString().slice(0, 5)
/** YYYY-MM-DD (qurilma vaqti) */
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

// Dars sanalari Uzbekiston vaqtida (server ham shunday beradi): telefon boshqa vaqt mintaqasida bo'lsa ham kun siljimaydi
const UZ = 5 * 3_600_000
export const uzDate = (ms: number) => new Date(ms + UZ).toISOString().slice(0, 10)

/** Hafta kunlari dushanbadan yakshanbagacha. n: 0 — shu hafta, 1 — keyingisi */
export function weekDays(n = 0) {
  const now = Date.now() + UZ
  const today = uzDate(Date.now())
  const monday = now - ((new Date(now).getUTCDay() || 7) - 1 - n * 7) * 86_400_000
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday + i * 86_400_000)
    const date = d.toISOString().slice(0, 10)
    return { day: i + 1, date, num: d.getUTCDate(), dayMonth: dayMonth(d.getUTCDate(), d.getUTCMonth()), today: date === today, past: date < today }
  })
}

/** "14–20-dekabr", oy almashsa "28.12 – 03.01" */
export function weekRange(days: ReturnType<typeof weekDays>) {
  const a = days[0]
  const b = days[6]
  const dm = (d: typeof a) => `${d.date.slice(8, 10)}.${d.date.slice(5, 7)}`
  return a.date.slice(5, 7) === b.date.slice(5, 7) ? `${a.num}–${b.dayMonth}` : `${dm(a)} – ${dm(b)}`
}

/** "1,5 soat", "45 daqiqa" */
export const spanText = (min: number) => (min < 60 ? `${min} daqiqa` : `${String(Math.round(min / 6) / 10).replace(".", ",")} soat`)

/** Bugundan necha kun keyin (0 — bugun) */
export const daysFromNow = (ms: number) => Math.round((startOfDay(ms) - startOfDay(Date.now())) / 86_400_000)

/** "bugun", "ertaga", "payshanba, 17-dekabr" */
export function dayText(ms: number) {
  const n = daysFromNow(ms)
  if (n === 0) return "bugun"
  if (n === 1) return "ertaga"
  if (n === -1) return "kecha"
  const d = new Date(ms)
  return `${DAY_FULL[isoDay(d)].toLowerCase()}, ${dayMonth(d.getDate(), d.getMonth())}`
}

/** Bekor qilinmagan eng yaqin dars */
export const nextLesson = (list?: CourseOcc[]) => (list ?? []).find((o) => !o.cancelled && o.endAt > Date.now())

/** Bugundan keyingi dars kunlari (vazifa muddati uchun): har kundan bittadan */
export function lessonDays(list?: CourseOcc[]) {
  const seen = new Set<string>()
  return (list ?? []).filter((o) => {
    if (o.cancelled || daysFromNow(o.at) < 1 || seen.has(o.date)) return false
    seen.add(o.date)
    return true
  })
}
