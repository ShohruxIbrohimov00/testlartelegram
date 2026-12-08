import { useEffect, useState } from "react"
import { BadgeMedal } from "@/components/game/Badge"
import { StreakFlame } from "@/components/game/Parts"
import { Section } from "@/components/ui/card"
import * as api from "@/lib/api"
import type { GameProfile } from "@/lib/types"

/** O'qituvchi uchun: o'quvchining darajasi, seriyasi va oxirgi nishonlari */
export function StudentGameStrip({ studentId }: { studentId: string }) {
  const [p, setP] = useState<GameProfile | null>(null)
  useEffect(() => {
    api.getStudentGame(studentId).then(setP).catch(() => {})
  }, [studentId])
  if (!p || p.xp === 0) return null
  const recent = p.badges.filter((b) => b.at).sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
  return (
    <Section title="Faollik">
      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="font-semibold">
              {p.level}-daraja · {p.levelTitle}
            </div>
            <div className="text-[13px] text-hint tabular">
              {p.xp} XP · bu hafta +{p.weekXp} · eng uzun seriya {p.bestStreak} kun
            </div>
          </div>
          <StreakFlame p={p} />
        </div>
        {recent.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">
            {recent.slice(0, 10).map((b) => (
              <BadgeMedal key={b.id} icon={b.icon} tier={b.tier} size={40} />
            ))}
            <span className="shrink-0 pl-1 text-[13px] text-hint tabular">
              {p.earned}/{p.badges.length}
            </span>
          </div>
        )}
      </div>
    </Section>
  )
}
