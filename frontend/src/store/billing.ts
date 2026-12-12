import { create } from "zustand"
import type { BillingGroup, BillingView, Plan, PlanId } from "@/lib/types"
import * as api from "@/lib/api"

interface BillingState {
  loaded: boolean
  view: BillingView | null
  load: () => Promise<void>
  set: (v: BillingView) => void
  canScan: () => boolean
  applyScan: (used: number) => void
}

export const useBilling = create<BillingState>((set, get) => ({
  loaded: false,
  view: null,

  load: async () => {
    try {
      set({ view: await api.getBilling(), loaded: true })
    } catch {
      set({ loaded: true })
    }
  },

  set: (view) => set({ view, loaded: true }),

  // AI skaner: shaxsiy obuna, bo'lmasa markaz tarifi (server scanMax'ni hisoblaydi)
  canScan: () => {
    const v = get().view
    return !!v && v.scanMax > 0 && v.usedScans < v.scanMax
  },

  applyScan: (used) => {
    const v = get().view
    if (v) set({ view: { ...v, usedScans: used } })
  },
}))

export function planById(v: BillingView | null, id?: PlanId): Plan | null {
  if (!v || !id) return null
  if (id === "trial") return v.trial
  return [...v.plans, ...(v.legacy ?? [])].find((p) => p.id === id) ?? null
}

/** Guruh va kanallar kurslar bo'yicha: bitta kurs — bitta qator */
export function billingCourses(v: BillingView): BillingCourse[] {
  const out = new Map<string, BillingCourse>()
  for (const g of v.groups) {
    const x = out.get(g.main)
    if (x) {
      x.chats.push(g.name)
      x.trialOpen = x.trialOpen || g.trialOpen
    } else out.set(g.main, { ...g, id: g.main, name: g.course || g.name, chats: [g.name], ref: g.id })
  }
  return [...out.values()]
}

/** ref — o'qituvchi admin bo'lgan chat (kursning asosiy guruhida admin bo'lmasligi mumkin) */
export type BillingCourse = BillingGroup & { chats: string[]; ref: string }

/** Joriy obuna tarifi (tugagan bo'lsa ham — oxirgisi) */
export function currentPlan(v: BillingView | null): Plan | null {
  return planById(v, v?.sub?.plan)
}

export const DAY_MS = 24 * 3600 * 1000

/** Obuna tugashiga necha kun qoldi (yuqoriga yaxlitlangan, tugagan bo'lsa 0) */
export function daysLeft(until: number, now = Date.now()) {
  return Math.max(0, Math.ceil((until - now) / DAY_MS))
}

export const money = (n: number) => `${n.toLocaleString("ru-RU")} so'm`

export function fmtDate(ms: number) {
  const d = new Date(ms)
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`
}
