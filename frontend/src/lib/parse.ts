import type { Question } from "./types"

type Draft = Question & { options: string[] }

let counter = 0
const uid = () => `q${Date.now().toString(36)}${counter++}`

/** "1-A, 2-C, 3-B" yoki "1A 2C 3B" -> { 1: 0, 2: 2, 3: 1 } */
export function parseKeys(input: string): Record<number, number> {
  const out: Record<number, number> = {}
  const re = /(\d{1,3})\s*[-–:.)=]*\s*([A-Da-d])(?![A-Za-z])/g
  let m: RegExpExecArray | null
  while ((m = re.exec(input))) {
    out[Number(m[1])] = "ABCD".indexOf(m[2].toUpperCase())
  }
  return out
}

/**
 * Matnli testni savollarga aylantiradi.
 * Variantlar: "A) matn", "B. matn". To'g'ri javob: variant boshida yoki oxirida *
 * yoki alohida qatorda "Javob: B".
 */
export function parseQuiz(input: string): Question[] {
  const qs: Draft[] = []
  let cur: Draft | null = null

  for (const raw of input.split(/\r?\n/)) {
    let line = raw.trim()
    if (!line) continue

    const ans = /^(?:javob|kalit|to'g'ri javob|answer|ans)\s*[:\-=]\s*([A-Da-d])\b/i.exec(line)
    if (ans) {
      if (cur) cur.correct = "ABCD".indexOf(ans[1].toUpperCase())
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

    const opt = /^([A-Da-d])\s*[).:]\s*(.+)$/.exec(line)
    if (opt && cur) {
      cur.options.push(opt[2].trim())
      if (mark) cur.correct = cur.options.length - 1
      continue
    }

    const text = line.replace(/^\d+\s*[.)-]\s*/, "")
    if (cur && cur.options.length === 0) {
      cur.text += " " + text
    } else {
      cur = { id: uid(), type: "single", text, options: [], correct: -1 }
      qs.push(cur)
    }
  }

  return qs
    .map((q) => ({ ...q, options: q.options.slice(0, 4) }))
    .filter((q) => q.options.length >= 2)
}