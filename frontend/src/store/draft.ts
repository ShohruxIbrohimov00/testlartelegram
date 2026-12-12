import { create } from "zustand"
import type { ExamFormat, ExamSection, Question, TestMode } from "@/lib/types"

export interface DraftData {
  title: string
  subject: string
  mode: TestMode
  questions: Question[]
  sheetImage: string
  sheetCount: number
  sheetKeys: number[]
  /** qoralamadan davom ettirilayotgan test id si */
  draftId: string | null
  /** imtihon formati (bo'sh — oddiy test) */
  format: ExamFormat | null
  sections: ExamSection[]
  booklet: string[]
  examMinutes: number
  /** IELTS: "general" — General Training */
  track: string
  /** Tayyor testdan olingan (server savollarni solishtiradi) */
  catalogId: string | null
  /** Launch'dagi "orqaga" manzili (masalan, katalogdan olingan test) */
  origin: string | null
  /** Qaysi kurs uchun: test va cards dasturga bosqich bo'lib qo'shiladi, exam kurs a'zolariga vaqt bilan chiqariladi */
  course: { id: string; groupId: string; title: string; kind: "test" | "cards" | "exam" } | null
}

const initial: DraftData = {
  title: "",
  subject: "Matematika",
  mode: "questions",
  questions: [],
  sheetImage: "",
  sheetCount: 20,
  sheetKeys: [],
  draftId: null,
  format: null,
  sections: [],
  booklet: [],
  examMinutes: 0,
  track: "",
  catalogId: null,
  origin: null,
  course: null,
}

interface DraftState extends DraftData {
  set: (p: Partial<DraftData>) => void
  reset: () => void
}

export const useDraft = create<DraftState>((set) => ({
  ...initial,
  set: (p) => set(p),
  reset: () => set({ ...initial }),
}))