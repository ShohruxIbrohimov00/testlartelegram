import { create } from "zustand"
import * as api from "@/lib/api"
import type { GameProfile, MyLeague } from "@/lib/types"
import { useCelebrate } from "@/components/game/celebrateStore"

interface GameState {
  profile: GameProfile | null
  leagues: MyLeague[]
  loading: boolean
  error: string | null
  load: () => Promise<void>
}

export const useGame = create<GameState>((set, get) => ({
  profile: null,
  leagues: [],
  loading: false,
  error: null,
  load: async () => {
    if (get().loading) return
    set({ loading: true })
    try {
      const r = await api.getMyGame()
      set({ profile: r.profile, leagues: r.leagues, error: null })
    } catch (e: any) {
      set({ error: e?.message || "Xatolik" })
    } finally {
      set({ loading: false })
    }
  },
}))

// Yangi XP kelganda profil yangilansin
useCelebrate.subscribe((s, prev) => {
  if (s.queue.length > prev.queue.length && useGame.getState().profile) void useGame.getState().load()
})
