import type { SafeQuestion } from "./types"

export const LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"]
/** Javoblar varag'i (rasm + kalit) rejimida server faqat A–D ni qabul qiladi */
export const SHEET_LETTERS = LETTERS.slice(0, 4)

export function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function mulberry32(seed: number) {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function seededShuffle<T>(arr: T[], seed: number): T[] {
  const r = mulberry32(seed)
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export interface ExamItem {
  q: SafeQuestion
  /** ekrandagi o'rin -> asl variant indeksi */
  order: number[]
}

/** Anti-cheat aralashtirish. SafeQuestion bilan ishlaydi (correct yo'q). */
export function buildExam(qs: SafeQuestion[], seed: number, shuffle: boolean): ExamItem[] {
  const base: ExamItem[] = qs.map((q) => ({ q, order: (q.options ?? []).map((_, i) => i) }))
  if (!shuffle) return base
  return seededShuffle(base, seed).map((it, i) => ({
    q: it.q,
    order: seededShuffle(it.order, seed + i + 1),
  }))
}

export function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const m = Math.floor(s / 60)
  return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`
}

export const hhmm = (d: Date) =>
  `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`

export function fmtDateTime(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")} ${hhmm(d)}`
}

const WEEKDAYS = ["yakshanba", "dushanba", "seshanba", "chorshanba", "payshanba", "juma", "shanba"]

/** Muddat: "05.12 (juma) 20:00" */
export function fmtDeadline(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")} (${WEEKDAYS[d.getDay()]}) ${hhmm(d)}`
}

/** Uzoq qolgan vaqt: "2 kun 3 soat", "5 soat 10 daq", soatdan kam bo'lsa — 12:30 */
export function fmtLeft(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  if (s < 3600) return fmtClock(s)
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  return d > 0 ? `${d} kun ${h} soat` : `${h} soat ${m} daq`
}

/** Test qachon yopilishi: muddatli — sana bilan, oddiy — soat */
export function closesText(t: { deadlineAt?: number; closesAt?: string }): string {
  return t.deadlineAt ? `${fmtDeadline(t.deadlineAt)} gacha` : t.closesAt ? `${t.closesAt} da yopiladi` : ""
}

export function toLocalInput(ms: number): string {
  const off = new Date(ms).getTimezoneOffset() * 60000
  return new Date(ms - off).toISOString().slice(0, 16)
}