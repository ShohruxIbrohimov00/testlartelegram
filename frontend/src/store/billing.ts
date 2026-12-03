import { create } from "zustand"
import type { Payment, Plan, PlanId } from "@/lib/types"
import * as api from "@/lib/api"

interface BillingState {
  loaded: boolean
  plan: PlanId
  aiUsed: number
  payments: Payment[]
  plans: Plan[]
  load: () => Promise<void>
  canScan: () => boolean
  setPlan: (p: PlanId) => Promise<void>
  resetUsage: () => Promise<void>
  applyScan: (aiUsed: number) => void
}

export const useBilling = create<BillingState>((set, get) => ({
  loaded: false,
  plan: "free",
  aiUsed: 0,
  payments: [],
  plans: [],

  load: async () => {
    try {
      const res = await api.getBilling()
      set({
        loaded: true,
        plan: res.billing.plan,
        aiUsed: res.billing.aiUsed,
        payments: res.billing.payments ?? [],
        plans: res.plans ?? [],
      })
    } catch {
      // Agar backend ishlamasa, tests store dan plans ni olamiz
    }
  },

  canScan: () => {
    const { plan, aiUsed, plans } = get()
    const current = plans.find((p) => p.id === plan)
    return current ? aiUsed < current.scans : false
  },

  setPlan: async (plan) => {
    const res = await api.setPlanApi(plan)
    set({ plan: res.plan, aiUsed: res.aiUsed, payments: res.payments ?? [] })
  },

  resetUsage: async () => {
    const res = await api.resetBillingApi()
    set({ plan: res.plan, aiUsed: res.aiUsed, payments: res.payments ?? [] })
  },

  applyScan: (aiUsed) => set({ aiUsed }),
}))

export function planOf(id: PlanId): Plan
export function planOf(plans: Plan[], id: PlanId): Plan
export function planOf(a: Plan[] | PlanId, b?: PlanId): Plan {
  const plans = Array.isArray(a) ? a : useBilling.getState().plans
  const targetId = Array.isArray(a) ? (b as PlanId) : (a as PlanId)
  return plans.find((p) => p.id === targetId) ?? plans[0]
}