import { useEffect } from "react"
import { useNavigate } from "react-router-dom"
import { ChevronRight } from "lucide-react"
import { LevelRing, StreakFlame } from "@/components/game/Parts"
import { useGame } from "@/store/game"

/** Bosh sahifadagi ixcham kartochka */
export function GameSummary() {
  const navigate = useNavigate()
  const { profile, load } = useGame()
  useEffect(() => {
    void load()
  }, [load])
  if (!profile) return null
  const p = profile
  return (
    <button
      type="button"
      onClick={() => navigate("/student/achievements")}
      className="flex w-full items-center gap-3 rounded-card bg-card p-4 text-left shadow-card transition active:scale-[0.99]"
    >
      <LevelRing p={p} size={56} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-semibold">{p.levelTitle}</span>
          <span className="text-sm text-hint tabular">{p.xp} XP</span>
        </div>
        <div className="mt-0.5 text-[13px] text-hint">
          {p.today ? "Bugungi olov yondi 🔥" : p.atRisk ? "Seriya xavf ostida — bugun shug'ullaning!" : "Bugun boshlang — seriya o'sadi"}
        </div>
      </div>
      <StreakFlame p={p} size={24} />
      <ChevronRight size={18} className="text-hint/70" />
    </button>
  )
}
