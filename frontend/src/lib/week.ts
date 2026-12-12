import type { CourseOcc } from "@/lib/types"

/** 1 — dushanba ... 7 — yakshanba */
export const DAY_SHORT = ["", "Du", "Se", "Cho", "Pa", "Ju", "Sha", "Ya"]
export const DAY_FULL = ["", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba", "Yakshanba"]
const MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"]

export const isoDay = (d: Date) => d.getDay() || 7
export const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)
export const hhmm = (ms: number) => new Date(ms).toTimeString().slice(0, 5)
/** YYYY-MM-DD (qurilma vaqti) */
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/** Bugundan necha kun keyin (0 — bugun) */
export const daysFromNow = (ms: number) => Math.round((startOfDay(ms) - startOfDay(Date.now())) / 86_400_000)

/** "bugun", "ertaga", "payshanba, 17-dekabr" */
export function dayText(ms: number) {
  const n = daysFromNow(ms)
  if (n === 0) return "bugun"
  if (n === 1) return "ertaga"
  if (n === -1) return "kecha"
  const d = new Date(ms)
  return `${DAY_FULL[isoDay(d)].toLowerCase()}, ${d.getDate()}-${MONTHS[d.getMonth()]}`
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
