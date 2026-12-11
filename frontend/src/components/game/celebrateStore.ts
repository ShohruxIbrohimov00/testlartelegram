import { create } from "zustand"
import type { Gains } from "@/lib/types"

interface CelebrateState {
  queue: Gains[]
  push: (g?: Gains | null) => void
  shift: () => void
}

/** Tabrik navbati — yengil; oynaning o'zi (Celebrate.tsx) faqat navbatda biror narsa bo'lganda yuklanadi */
export const useCelebrate = create<CelebrateState>((set) => ({
  queue: [],
  push: (g) => {
    if (!g || g.xp <= 0) return
    set((s) => ({ queue: [...s.queue, g] }))
  },
  shift: () => set((s) => ({ queue: s.queue.slice(1) })),
}))

/** Faoliyatdan keyin tabrik: celebrate(resp.game) */
export const celebrate = (g?: Gains | null) => useCelebrate.getState().push(g)
