import type { Question } from "./types"

type Draft = Question & { options: string[] }

let counter = 0
const uid = () => `q${Date.now().toString(36)}${counter++}`

/** Variant harfining o'rni. Ruscha testlarda А Б В Г yoki lotinchaga o'xshash А В С Д yoziladi: letters — savoldagi variant harflari */
function letterIndex(ch: string, letters = ""): number {
  const c = ch.toUpperCase()
  const order = /[БГ]/.test(letters + c) ? "АБВГ" : "АВСД"
  return "ABCD".includes(c) ? "ABCD".indexOf(c) : order.indexOf(c)
}

/** "1-A, 2-C, 3-B" yoki "1A 2C 3B" -> { 1: 0, 2: 2, 3: 1 } */
export function parseKeys(input: string): Record<number, number> {
  const out: Record<number, number> = {}
  const re = /(\d{1,3})\s*[-–:.)=]*\s*([A-DА-ДС])(?![\p{L}])/giu
  let m: RegExpExecArray | null
  while ((m = re.exec(input))) {
    const i = letterIndex(m[2], input.replace(/[^БГбг]/g, "").toUpperCase())
    if (i >= 0) out[Number(m[1])] = i
  }
  return out
}

/**
 * Matnli testni savollarga aylantiradi.
 * Variantlar: "A) matn", "B. matn". To'g'ri javob: variant boshida yoki oxirida *
 * yoki alohida qatorda "Javob: B" ("Ответ: Б").
 */
export function parseQuiz(input: string): Question[] {
  const qs: Draft[] = []
  let cur: Draft | null = null
  let letters = "" // joriy savol variantlarining harflari

  for (const raw of input.split(/\r?\n/)) {
    let line = raw.trim()
    if (!line) continue

    const ans = /^(?:javob|kalit|to'g'ri javob|answer|ans|ответ|ключ|правильный ответ)\s*[:\-=]\s*([A-DА-ДС])(?!\p{L})/iu.exec(line)
    if (ans) {
      if (cur) cur.correct = letterIndex(ans[1], letters)
      continue
    }

    let mark = false
    if (/^[*✓✅]/.test(line)) {
      mark = true
      line = line.replace(/^[*✓✅]\s*/, "")
    }
    if (/[*✓✅]$/.test(line)) {
      mark = true
      line = line.replace(/\s*[*✓✅]$/, "")
    }

    const opt = /^([A-DА-ДС])\s*[).:]\s*(.+)$/iu.exec(line)
    if (opt && cur) {
      cur.options.push(opt[2].trim())
      letters += opt[1].toUpperCase()
      if (mark) cur.correct = cur.options.length - 1
      continue
    }

    const text = line.replace(/^\d+\s*[.)-]\s*/, "")
    if (cur && cur.options.length === 0) {
      cur.text += " " + text
    } else {
      cur = { id: uid(), type: "single", text, options: [], correct: -1 }
      qs.push(cur)
      letters = ""
    }
  }

  return qs
    .map((q) => ({ ...q, options: q.options.slice(0, 4) }))
    .filter((q) => q.options.length >= 2)
}