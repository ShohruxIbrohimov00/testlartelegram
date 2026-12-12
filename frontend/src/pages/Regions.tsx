import { useEffect, useState } from "react"
import { MapPin, Trophy } from "lucide-react"
import { Screen } from "@/components/Screen"
import { EmptyState, ListSkeleton } from "@/components/ui/feedback"
import { Tabs } from "@/components/ui/tabs"
import * as api from "@/lib/api"
import type { RegionReport, RegionStar } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useSession } from "@/store/session"

const MEDAL = ["🥇", "🥈", "🥉"]

/** Viloyatlar bo'yicha haftalik reyting (XP) */
export function RegionsPage() {
  const role = useSession((s) => s.role)
  const [week, setWeek] = useState<"current" | "last">("current")
  const [rep, setRep] = useState<RegionReport | null>(null)
  const [error, setError] = useState("")
  const [view, setView] = useState<"regions" | "mine">("regions")

  useEffect(() => {
    setRep(null)
    api
      .getRegions(week)
      .then(setRep)
      .catch((e) => setError(e?.message || "Yuklanmadi"))
  }, [week])

  const myName = rep?.all.find((r) => r.code === rep.myRegion)?.name

  return (
    <Screen back={role === "teacher" ? "/teacher/rating" : "/student/rating"} title="Viloyatlar reytingi" subtitle={rep ? `Hafta: ${rep.range}` : "Haftalik XP bo'yicha"}>
      <Tabs
        value={week}
        onChange={setWeek}
        items={[
          { value: "current", label: "Shu hafta" },
          { value: "last", label: "O'tgan hafta" },
        ]}
      />
      {error ? (
        <EmptyState title="Yuklanmadi" text={error} />
      ) : !rep ? (
        <ListSkeleton rows={6} />
      ) : (
        <>
          {rep.me ? (
            <section className="flex items-center gap-4 rounded-card bg-gradient-to-br from-hero to-hero-2 p-5 text-white shadow-card">
              <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white/20 text-2xl font-black tabular">{rep.me.regionRank}</div>
              <div className="min-w-0">
                <div className="text-[13px] font-semibold opacity-90">{rep.me.regionName} bo'yicha o'rningiz</div>
                <div className="text-[20px] font-bold leading-tight">{rep.me.xp} XP shu hafta</div>
                <div className="text-[13px] opacity-90">Umumiy reytingda {rep.me.rank}-o'rin</div>
              </div>
            </section>
          ) : (
            <p className="rounded-card bg-card p-4 text-[14px] leading-snug text-hint shadow-card">
              {rep.myRegion
                ? "Bu hafta hali XP yig'madingiz. Test yoki mashq ishlang — viloyat reytingiga chiqasiz!"
                : role === "teacher"
                  ? "Guruhingizni reytingga qo'shish uchun: Guruhlar → guruh → «Viloyat reytingi»."
                  : "O'qituvchingiz guruhni viloyat reytingiga qo'shsa, o'rningiz shu yerda ko'rinadi."}
            </p>
          )}

          {rep.myRegion && (
            <Tabs
              value={view}
              onChange={setView}
              items={[
                { value: "regions", label: "Viloyatlar" },
                { value: "mine", label: myName ?? "Viloyatim" },
              ]}
            />
          )}

          {view === "mine" && rep.myRegion ? (
            <Stars rows={rep.local ?? []} local empty="Viloyatingizda bu hafta hali natija yo'q." />
          ) : (
            <div className="flex flex-col gap-5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6">
              <section className="space-y-2">
                <h2 className="flex items-center gap-1.5 px-1 text-[13px] font-semibold text-hint">
                  <MapPin size={14} /> Viloyatlar · faol o'quvchi boshiga o'rtacha XP
                </h2>
                {rep.regions.length === 0 ? (
                  <p className="px-1 text-[14px] text-hint">Jadvalga kirish uchun viloyatda kamida 3 ta faol o'quvchi kerak.</p>
                ) : (
                  <div className="overflow-hidden rounded-card bg-card shadow-card">
                    {rep.regions.map((r, i) => (
                      <div
                        key={r.code}
                        className={cn("flex items-center gap-3 border-b border-line px-4 py-3 last:border-0", r.code === rep.myRegion && "bg-pen-soft")}
                      >
                        <span className="w-7 text-center text-[16px] font-bold tabular">{i < 3 ? MEDAL[i] : i + 1}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{r.name}</span>
                          <span className="block text-xs text-hint tabular">{r.active} o'quvchi · jami {r.xp} XP</span>
                        </span>
                        <span className="font-bold tabular">{r.avg} XP</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
              <Stars rows={rep.stars} empty="Bu hafta hali natija yo'q." />
            </div>
          )}
          <p className="px-1 text-center text-[12px] leading-snug text-hint">
            Har yakshanba 20:00 da natijalar e'lon qilinadi. Ismlar qisqartirib ko'rsatiladi, guruh nomlari ko'rinmaydi.
          </p>
        </>
      )}
    </Screen>
  )
}

function Stars({ rows, local, empty }: { rows: RegionStar[]; local?: boolean; empty: string }) {
  return (
    <section className="space-y-2">
      <h2 className="flex items-center gap-1.5 px-1 text-[13px] font-semibold text-hint">
        <Trophy size={14} /> {local ? "Viloyatim yetakchilari" : "Hafta yulduzlari"}
      </h2>
      {rows.length === 0 ? (
        <p className="px-1 text-[14px] text-hint">{empty}</p>
      ) : (
        <div className="overflow-hidden rounded-card bg-card shadow-card">
          {rows.map((s, i) => {
            const n = local ? s.regionRank : s.rank
            return (
              <div key={i} className={cn("flex items-center gap-3 border-b border-line px-4 py-3 last:border-0", s.me && "bg-pen-soft")}>
                <span className="w-7 text-center text-[16px] font-bold tabular">{n <= 3 ? MEDAL[n - 1] : n}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {s.name}
                    {s.me && " (siz)"}
                  </span>
                  {!local && <span className="block text-xs text-hint">{s.regionName}</span>}
                </span>
                <span className="font-bold tabular">{s.xp} XP</span>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
