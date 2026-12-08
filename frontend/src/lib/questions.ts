import type { Answer, Gap, QType, Question, SafeQuestion } from "./types"

/** Cloze bo'sh joyi: 4+ nuqta, "…." yoki 3+ pastki chiziq (backend GapRe bilan bir xil) */
export const GAP_RE = /\.{4,}|…\.+|\.+…|_{3,}/g

export const countGaps = (text: string) => (text.match(GAP_RE) ?? []).length

/** Matnni bo'laklarga ajratadi: matn, bo'sh joy, matn, ... */
export function splitCloze(text: string): { parts: string[]; gaps: number } {
  const parts = text.split(GAP_RE)
  return { parts, gaps: parts.length - 1 }
}

export const kindOf = (q: { type?: QType }): QType => q.type || "single"

export interface TypeMeta {
  type: QType
  label: string
  short: string
  hint: string
}

export const TYPE_META: Record<Exclude<QType, "card" | "essay">, TypeMeta> = {
  single: { type: "single", label: "Bitta javob", short: "Bitta", hint: "2–8 variant, bittasi to'g'ri" },
  multi: { type: "multi", label: "Bir nechta javob", short: "Ko'p", hint: "3–8 variant, bir nechtasi to'g'ri" },
  text: { type: "text", label: "Yozma javob", short: "Yozma", hint: "O'quvchi javobni o'zi yozadi" },
  cloze: { type: "cloze", label: "Bo'sh joyni to'ldirish", short: "To'ldirish", hint: "Matndagi .... o'rniga javob" },
  passage: { type: "passage", label: "Matn va savollar", short: "Matn", hint: "Uzun matn va unga savollar" },
  match: { type: "match", label: "Moslashtirish", short: "Juftlik", hint: "Chap va o'ngni ip bilan ulash" },
}

export const QUESTION_TYPES = Object.values(TYPE_META)

let n = 0
export const newId = (p = "n") => `${p}${Date.now().toString(36)}${(n++).toString(36)}`

export function emptyQuestion(type: QType): Question {
  const id = newId()
  switch (type) {
    case "multi":
      return { id, type, text: "", options: ["", "", "", ""], correct: -1, corrects: [] }
    case "text":
      return { id, type, text: "", correct: -1, accept: [""], hint: "" }
    case "cloze":
      return { id, type, text: "", correct: -1, gaps: [], hint: "" }
    case "passage":
      return { id, type, text: "Matnni o'qing va savollarga javob bering.", passage: "", correct: -1, items: [{ text: "", options: ["", "", ""], correct: -1 }] }
    case "match":
      return { id, type, text: "Juftliklarni ulang.", correct: -1, pairs: [{ left: "", right: "" }, { left: "", right: "" }, { left: "", right: "" }] }
    case "card":
      return { id, type, text: "", back: "", correct: -1 }
    default:
      return { id, type: "single", text: "", options: ["", "", "", ""], correct: -1 }
  }
}

/** Savolni boshqa turga o'tkazadi, iloji boricha matn va variantlarni saqlab */
export function convertQuestion(q: Question, type: QType): Question {
  const base = emptyQuestion(type)
  const opts = (q.options ?? []).filter((o) => o.trim())
  const out: Question = { ...base, id: q.id, text: q.text || base.text, explain: q.explain }
  if ((type === "single" || type === "multi") && opts.length) {
    const min = type === "multi" ? 3 : 2
    out.options = [...opts, ...Array(Math.max(0, min - opts.length)).fill("")]
    if (type === "single" && q.corrects?.length) out.correct = q.corrects[0]
    if (type === "multi" && q.correct >= 0) out.corrects = [q.correct]
  }
  return out
}

/** Bo'sh joylar sonini matnga moslaydi (mavjudlarini saqlab) */
export function syncGaps(text: string, gaps: Gap[] = [], typed: boolean): Gap[] {
  const k = countGaps(text)
  return Array.from({ length: k }, (_, i) => gaps[i] ?? (typed ? { correct: -1, accept: [""] } : { correct: -1, options: ["", ""] }))
}

const filled = (xs?: string[]) => (xs ?? []).map((x) => x.trim())

/** O'qituvchi muharriri uchun: savoldagi birinchi muammo (bo'lmasa null). Backend NormalizeQuestion bilan mos. */
export function questionProblem(q: Question): string | null {
  const t = kindOf(q)
  if (!q.text.trim()) return t === "card" ? "Old tomoni bo'sh" : "Savol matni bo'sh"
  const optsOk = (o: string[] | undefined, min: number) => {
    const f = filled(o)
    if (f.length < min || f.length > 8) return `${min}–8 ta variant kerak`
    if (f.some((x) => !x)) return "Bo'sh variant bor"
    if (new Set(f).size !== f.length) return "Variantlar takrorlangan"
    return null
  }
  switch (t) {
    case "single": {
      const e = optsOk(q.options, 2)
      if (e) return e
      return q.correct >= 0 && q.correct < (q.options?.length ?? 0) ? null : "To'g'ri javob belgilanmagan"
    }
    case "multi": {
      const e = optsOk(q.options, 3)
      if (e) return e
      return q.corrects?.length ? null : "Kamida bitta to'g'ri javob belgilang"
    }
    case "essay":
      return null
    case "text":
      if (!filled(q.accept).some(Boolean)) return "To'g'ri javob yozilmagan"
      return q.hint?.trim() ? null : "Javob formati izohi majburiy"
    case "cloze": {
      const k = countGaps(q.text)
      if (!k) return "Matnda bo'sh joy yo'q: \"....\" yozing"
      const gaps = q.gaps ?? []
      if (gaps.length !== k) return "Bo'sh joylar soni mos emas"
      for (let i = 0; i < gaps.length; i++) {
        const g = gaps[i]
        if (g.options) {
          const e = optsOk(g.options, 2)
          if (e) return `${i + 1}-bo'sh joy: ${e}`
          if (g.correct < 0 || g.correct >= g.options.length) return `${i + 1}-bo'sh joy: to'g'risi belgilanmagan`
        } else if (!filled(g.accept).some(Boolean)) return `${i + 1}-bo'sh joy: javob yozilmagan`
      }
      if (gaps.some((g) => !g.options) && !q.hint?.trim()) return "Javob formati izohi majburiy"
      return null
    }
    case "passage": {
      if (!q.passage?.trim()) return "O'qish matni bo'sh"
      const items = q.items ?? []
      if (!items.length) return "Kamida bitta savol kerak"
      for (let i = 0; i < items.length; i++) {
        const it = items[i]
        if (!it.text.trim()) return `${i + 1}-savol matni bo'sh`
        const e = optsOk(it.options, 2)
        if (e) return `${i + 1}-savol: ${e}`
        if (it.correct < 0 || it.correct >= it.options.length) return `${i + 1}-savol: to'g'risi belgilanmagan`
      }
      return null
    }
    case "match": {
      const ps = q.pairs ?? []
      if (ps.length < 2 || ps.length > 10) return "2–10 ta juft kerak"
      if (ps.some((p) => !p.left.trim() || !p.right.trim())) return "To'liq bo'lmagan juft bor"
      const r = ps.map((p) => p.right.trim())
      return new Set(r).size === r.length ? null : "O'ng ustunda takror bor"
    }
    case "card":
      return q.back?.trim() ? null : "Orqa tomoni bo'sh"
  }
  return null
}

/** Serverga yuborishdan oldin: bo'sh qo'shimcha variantlarni olib tashlash, trim */
export function finalizeQuestion(q: Question): Question {
  const trimOpts = (o: string[] | undefined, min: number) => {
    const a = (o ?? []).map((s) => s.trim())
    while (a.length > min && !a[a.length - 1]) a.pop()
    return a
  }
  const t = kindOf(q)
  const out: Question = { ...q, type: t, text: q.text.trim(), hint: q.hint?.trim() || undefined, explain: q.explain?.trim() || undefined }
  if (t === "single" || t === "multi") out.options = trimOpts(q.options, t === "multi" ? 3 : 2)
  if (t === "multi") out.corrects = (q.corrects ?? []).filter((c) => c < (out.options?.length ?? 0))
  if (t === "text") out.accept = filled(q.accept).filter(Boolean)
  if (t === "cloze")
    out.gaps = (q.gaps ?? []).map((g) => (g.options ? { options: trimOpts(g.options, 2), correct: g.correct } : { correct: 0, accept: filled(g.accept).filter(Boolean) }))
  return out
}

/* ======================= Javoblar ======================= */

/** Javob "berilgan" hisoblanadimi (server SanitizeAnswer bilan mos) */
export function isAnswered(q: SafeQuestion, a?: Answer): boolean {
  if (!a) return false
  switch (q.type) {
    case "single":
      return a.c !== undefined && a.c >= 0
    case "multi":
      return !!a.m?.length
    case "text":
    case "essay":
      return !!a.t?.trim()
    case "cloze":
      return !!a.g?.some((x) => x !== "")
    case "passage":
    case "match":
      return !!a.m?.some((x) => x >= 0)
  }
  return false
}

/** Qisman javob: nechta qismi to'ldirilgan (navigatsiya uchun) */
export function answeredParts(q: SafeQuestion, a?: Answer): [number, number] {
  const total = q.points || 1
  if (!a) return [0, total]
  if (q.type === "cloze") return [(a.g ?? []).filter((x) => x !== "").length, total]
  if (q.type === "passage" || q.type === "match") return [(a.m ?? []).filter((x) => x >= 0).length, total]
  return [isAnswered(q, a) ? total : 0, total]
}

const APOS = /[ʻʼ‘’`´]/g
export function normText(s: string): string {
  return s.replace(APOS, "'").trim().toLowerCase().replace(/\s+/g, " ").replace(/\.+$/, "").replace(/ ,/g, ",")
}
function parseNum(s: string): number | null {
  const x = s.replace(/\s/g, "").replace(",", ".")
  if (!x) return null
  const f = Number(x)
  return Number.isFinite(f) ? f : null
}
export function textMatches(got: string, accept: string[] = []): boolean {
  const g = normText(got)
  if (!g) return false
  const gn = parseNum(g)
  return accept.some((a) => {
    const an = normText(a)
    if (an === g) return true
    const n2 = parseNum(an)
    return gn !== null && n2 !== null && Math.abs(gn - n2) < 1e-9
  })
}

/** Natija tahlili uchun baholash (server Grade bilan bir xil) */
export function gradeQuestion(q: Question, a?: Answer): { got: number; max: number; parts: boolean[] } {
  const t = kindOf(q)
  const one = (ok: boolean) => ({ got: ok ? 1 : 0, max: 1, parts: [ok] })
  switch (t) {
    case "single":
      return one(a?.c === q.correct)
    case "multi": {
      const want = [...(q.corrects ?? [])].sort((x, y) => x - y)
      const got = [...(a?.m ?? [])].sort((x, y) => x - y)
      return one(want.length === got.length && want.every((v, i) => v === got[i]))
    }
    case "text":
      return one(textMatches(a?.t ?? "", q.accept))
    case "cloze": {
      const parts = (q.gaps ?? []).map((g, i) => {
        const v = a?.g?.[i] ?? ""
        if (!v) return false
        return g.options ? Number(v) === g.correct : textMatches(v, g.accept)
      })
      return { got: parts.filter(Boolean).length, max: parts.length, parts }
    }
    case "passage": {
      const parts = (q.items ?? []).map((it, i) => a?.m?.[i] === it.correct)
      return { got: parts.filter(Boolean).length, max: parts.length, parts }
    }
    case "match": {
      const perm = q.perm ?? []
      const parts = (q.pairs ?? []).map((_, i) => {
        const k = a?.m?.[i]
        return k !== undefined && k >= 0 && perm[k] === i
      })
      return { got: parts.filter(Boolean).length, max: parts.length, parts }
    }
  }
  return { got: 0, max: 0, parts: [] }
}

/** To'liq savoldan o'quvchi ko'radigan versiya (tahlil va muharrir ko'rinishi uchun) */
export function toSafe(q: Question): SafeQuestion {
  const t = kindOf(q)
  const perm = q.perm && q.perm.length === (q.pairs?.length ?? 0) ? q.perm : (q.pairs ?? []).map((_, i) => i)
  return {
    id: q.id,
    type: t,
    text: q.text,
    options: t === "single" || t === "multi" ? q.options : undefined,
    hint: q.hint,
    gaps: t === "cloze" ? (q.gaps ?? []).map((g) => ({ options: g.options })) : undefined,
    passage: q.passage,
    items: t === "passage" ? (q.items ?? []).map((it) => ({ text: it.text, options: it.options })) : undefined,
    lefts: t === "match" ? (q.pairs ?? []).map((p) => p.left) : undefined,
    rights: t === "match" ? perm.map((k) => q.pairs![k].right) : undefined,
    points: t === "cloze" ? (q.gaps?.length ?? 0) : t === "passage" ? (q.items?.length ?? 0) : t === "match" ? (q.pairs?.length ?? 0) : t === "essay" ? 0 : 1,
    words: q.words,
  }
}

/** Natija ko'rinishida to'g'ri javobni o'quvchi formatida beradi (match uchun ko'rsatilgan o'rinlar) */
export function correctAnswer(q: Question): Answer {
  switch (kindOf(q)) {
    case "single":
      return { c: q.correct }
    case "multi":
      return { m: q.corrects ?? [] }
    case "text":
      return { t: q.accept?.[0] ?? "" }
    case "cloze":
      return { g: (q.gaps ?? []).map((g) => (g.options ? String(g.correct) : (g.accept?.[0] ?? ""))) }
    case "passage":
      return { m: (q.items ?? []).map((it) => it.correct) }
    case "match": {
      const perm = q.perm ?? []
      return { m: (q.pairs ?? []).map((_, i) => perm.indexOf(i)) }
    }
  }
  return {}
}
