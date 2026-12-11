import type { ExamFormat, ExamScore, ExamSection, ExamSkill } from "@/lib/types"

export interface FormatMeta {
  id: ExamFormat
  name: string
  short: string
  sub: string
  /** kartochka rangi */
  tone: string
  scale: string
}

export const FORMATS: Record<ExamFormat, FormatMeta> = {
  dtm: {
    id: "dtm",
    name: "DTM (abituriyent)",
    short: "DTM",
    sub: "90 savol · 3 soat · 189 ball — majburiy va mutaxassislik bloklari",
    tone: "from-sky-600 to-blue-700",
    scale: "Ball: to'g'ri javob × blok bali (1.1 / 3.1 / 2.1)",
  },
  cert: {
    id: "cert",
    name: "Milliy sertifikat",
    short: "Sertifikat",
    sub: "Yopiq va ochiq savollar · Rasch modeli · 75 ball, A+ … C",
    tone: "from-emerald-600 to-teal-700",
    scale: "Rasch modeli: savollar qiyinligi natijalardan aniqlanadi, ball 0–75",
  },
  ielts: {
    id: "ielts",
    name: "IELTS Academic",
    short: "IELTS",
    sub: "Listening · Reading · Writing · Speaking — band 0–9",
    tone: "from-rose-600 to-red-700",
    scale: "Listening/Reading — rasmiy jadval (40 ball), Writing/Speaking — o'qituvchi",
  },
  sat: {
    id: "sat",
    name: "SAT (Digital)",
    short: "SAT",
    sub: "Reading & Writing · Math — moslashuvchan 2-modul, 400–1600",
    tone: "from-blue-700 to-slate-800",
    scale: "Rasch (IRT): 2-modul 1-modul natijasiga qarab oson/qiyin, har bo'lim 200–800 (taxminiy)",
  },
  cefr: {
    id: "cefr",
    name: "CEFR Multilevel",
    short: "CEFR",
    sub: "4 ko'nikma · 75 ball · B1 / B2 / C1",
    tone: "from-violet-600 to-indigo-700",
    scale: "Har ko'nikma 0–75, daraja: B1 38+, B2 51+, C1 65+",
  },
}

export const SKILL_LABEL: Record<ExamSkill, string> = {
  block: "Blok",
  listening: "Listening",
  reading: "Reading",
  writing: "Writing",
  speaking: "Speaking",
  rw: "Reading and Writing",
  math: "Math",
}

/** Sertifikat darajasi rangi */
export const gradeTone = (g?: string) =>
  !g || g === "—" ? "bg-raised text-hint" : g.startsWith("A") || g === "C1" ? "bg-success/15 text-success" : g.startsWith("B") ? "bg-pen-soft text-pen" : "bg-warning/15 text-warning"

export const fmtScore = (es: ExamScore) => {
  if (es.score == null) return "—"
  if (es.format === "ielts") return es.score.toFixed(1)
  if (es.format === "sat") return String(Math.round(es.score))
  return String(Number(es.score.toFixed(1)))
}

/** Bo'lim savollari diapazoni: [boshlanish, tugash) */
export function sectionRanges(sections: ExamSection[]): [number, number][] {
  let k = 0
  return sections.map((s) => {
    const r: [number, number] = [k, k + s.count]
    k += s.count
    return r
  })
}

export const sectionTotal = (sections: ExamSection[]) => sections.reduce((s, x) => s + x.count, 0)
export const examMax = (sections: ExamSection[]) => Math.round(sections.reduce((s, x) => s + x.count * (x.weight || 1), 0) * 10) / 10
