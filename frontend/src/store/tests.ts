import { create } from "zustand"
import type { Group, PracticeStat, Question, SheetInfo, Student, Test } from "@/lib/types"
import * as api from "@/lib/api"
import { useBilling } from "@/store/billing"
import { BOT_USERNAME } from "@/lib/constants"

interface TestsState {
  loaded: boolean
  loading: boolean
  meId: string
  adminGroupIds: string[]
  miniAppLink: string
  botUsername: string
  subjects: string[]
  groups: Group[]
  students: Student[]
  tests: Test[]
  banks: Record<string, Question[]>
  sheets: Record<string, SheetInfo>
  practice: Record<string, PracticeStat>

  load: () => Promise<void>
  addTest: (t: Test, bank?: Question[], sheet?: SheetInfo, draftId?: string) => Promise<Test>
  removeTest: (id: string) => Promise<void>
  extendTest: (id: string, minutes: number) => Promise<void>
  startNow: (id: string) => Promise<void>
  finishTest: (id: string) => Promise<void>
  setLibrary: (id: string, on: boolean) => Promise<Test>
  setGroupSubject: (id: string, subject: string) => Promise<void>
  applyPractice: (stat: PracticeStat) => void
  getBank: (id: string) => Question[]
  getSheet: (id: string) => SheetInfo | null
}

export const useTests = create<TestsState>((set, get) => ({
  loaded: false,
  loading: false,
  meId: "s5",
  adminGroupIds: [],
  miniAppLink: "",
  botUsername: BOT_USERNAME,
  subjects: [],
  groups: [],
  students: [],
  tests: [],
  banks: {},
  sheets: {},
  practice: {},

  load: async () => {
    if (get().loading || get().loaded) return
    set({ loading: true })
    try {
      const data = await api.bootstrap()
      api.setStudentId(data.meId) // Header uchun ID ni saqlaymiz
      set({
        loaded: true,
        loading: false,
        meId: data.meId,
        adminGroupIds: data.adminGroupIds ?? [],
        miniAppLink: data.miniAppLink ?? "",
        botUsername: data.botUsername || BOT_USERNAME,
        subjects: data.subjects,
        groups: data.groups ?? [],
        students: data.students ?? [],
        tests: data.tests ?? [],
        banks: data.banks ?? {},
        sheets: data.sheets ?? {},
        practice: data.practice ?? {},
      })
    } catch (e) {
      console.error("Bootstrap xatosi:", e)
      set({ loading: false })
    }
  },

  addTest: async (t, bank, sheet, draftId) => {
    const created = await api.createTest({ test: t, bank, sheet, draftId })
    void useBilling.getState().load() // oylik limit o'zgargan bo'lishi mumkin
    set((s) => ({
      tests: [created, ...s.tests.filter((x) => x.id !== created.id && x.id !== draftId)],
      banks: bank ? { ...s.banks, [created.id]: bank } : s.banks,
      sheets: sheet ? { ...s.sheets, [created.id]: sheet } : s.sheets,
    }))
    return created
  },

  removeTest: async (id) => {
    await api.deleteTest(id)
    set((s) => ({
      tests: s.tests.filter((t) => t.id !== id),
    }))
  },

  extendTest: async (id, minutes) => {
    const updated = await api.extendTestApi(id, minutes)
    set((s) => ({ tests: s.tests.map((t) => (t.id === id ? updated : t)) }))
  },

  startNow: async (id) => {
    const updated = await api.startTestNow(id)
    void useBilling.getState().load()
    set((s) => ({ tests: s.tests.map((t) => (t.id === id ? updated : t)) }))
  },

  finishTest: async (id) => {
    const updated = await api.finishTestApi(id)
    set((s) => ({ tests: s.tests.map((t) => (t.id === id ? updated : t)) }))
  },

  setLibrary: async (id, on) => {
    const updated = await api.setLibraryApi(id, on)
    void useBilling.getState().load()
    set((s) => ({ tests: s.tests.map((t) => (t.id === id ? { ...updated, mine: t.mine } : t)) }))
    return updated
  },

  setGroupSubject: async (id, subject) => {
    const g = await api.setGroupSubjectApi(id, subject)
    set((s) => ({ groups: s.groups.map((x) => (x.id === id ? { ...x, subject: g.subject } : x)) }))
  },

  applyPractice: (stat) => set((s) => ({ practice: { ...s.practice, [stat.testId]: stat } })),

  getBank: (id) => get().banks[id] ?? [],
  getSheet: (id) => get().sheets[id] ?? null,
}))