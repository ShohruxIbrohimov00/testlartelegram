import { useEffect, useState } from "react"
import { ShareResult } from "@/components/growth/ShareResult"
import { useParams } from "react-router-dom"
import { Building2, Clock, Flame, Target, TrendingDown, TrendingUp } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { Screen } from "@/components/Screen"
import { Row, Section } from "@/components/ui/card"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Tabs } from "@/components/ui/tabs"
import * as api from "@/lib/api"
import type { GroupLeague, LeagueRow } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useSession } from "@/store/session"

function leftText(ms: number) {
  if (ms <= 0) return "yakunlanmoqda"
  const h = Math.floor(ms / 3_600_000)
  const d = Math.floor(h / 24)
  if (d > 0) return `${d} kun ${h % 24} soat qoldi`
  const m = Math.floor((ms % 3_600_000) / 60_000)
  return h > 0 ? `${h} soat ${m} daqiqa qoldi` : `${m} daqiqa qoldi`
}

const MEDAL = ["🥇", "🥈", "🥉"]

type Tab = "subject" | "center" | "members"

export function LeaguePage() {
  const { id = "" } = useParams()
  const role = useSession((s) => s.role)
  const [lg, setLg] = useState<GroupLeague | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("subject")
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    api.getGroupLeague(id).then(setLg).catch((e) => setError(e?.message || "Xatolik"))
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [id])

  const back = role === "teacher" ? `/teacher/groups/${id}` : "/student/achievements"
  if (error)
    return (
      <Screen back={back} title="Liga">
        <EmptyState title="Liga ochilmadi" text={error} />
      </Screen>
    )
  if (!lg)
    return (
      <Screen back={back} title="Liga">
        <PageSkeleton />
      </Screen>
    )

  const tabs = [
    { value: "subject" as Tab, label: lg.group.group.subject ? `${lg.group.group.subject}` : "Fan" },
    ...(lg.center ? [{ value: "center" as Tab, label: "Markaz" }] : []),
    { value: "members" as Tab, label: "Guruh ichida" },
  ]
  const goalPct = Math.min(100, Math.round((lg.group.xp / Math.max(1, lg.goal)) * 100))
  const delta = lg.prev && lg.group.rank ? lg.prev.rank - lg.group.rank : 0

  return (
    <Screen back={back} title="Haftalik liga" subtitle={lg.group.group.name}>
      <section className="overflow-hidden rounded-card bg-gradient-to-br from-hero to-hero-2 p-5 text-white shadow-card">
        <div className="flex items-center justify-between text-[13px] font-semibold text-white/80">
          <span>{lg.group.group.subject || "Fan"} ligasi</span>
          <span className="flex items-center gap-1">
            <Clock size={14} /> {leftText(lg.endsAt - now)}
          </span>
        </div>
        <div className="mt-3 flex items-end gap-3">
          <div className="text-[52px] font-bold leading-none tabular">{lg.group.rank ? `#${lg.group.rank}` : "—"}</div>
          <div className="pb-1.5 text-sm text-white/85">
            {lg.subject.length} ta faol guruh orasida
            {delta !== 0 && (
              <div className="flex items-center gap-1 font-semibold">
                {delta > 0 ? <TrendingUp size={15} /> : <TrendingDown size={15} />}
                o'tgan haftaga nisbatan {delta > 0 ? `${delta} pog'ona yuqori` : `${-delta} pog'ona past`}
              </div>
            )}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 text-center">
          <div className="rounded-2xl bg-white/15 py-2">
            <div className="text-[20px] font-bold tabular">{lg.group.score}</div>
            <div className="text-[12px] text-white/80">ball (XP / o'quvchi)</div>
          </div>
          <div className="rounded-2xl bg-white/15 py-2">
            <div className="text-[20px] font-bold tabular">{lg.group.xp}</div>
            <div className="text-[12px] text-white/80">guruh XP</div>
          </div>
        </div>
        <div className="mt-4">
          <div className="flex items-center justify-between text-[13px] font-semibold">
            <span className="flex items-center gap-1">
              <Target size={14} /> Haftalik maqsad
            </span>
            <span className="tabular">
              {lg.group.xp} / {lg.goal} {lg.goalHit && "🎉"}
            </span>
          </div>
          <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/20">
            <div className="h-full rounded-full bg-amber-300 transition-all" style={{ width: `${goalPct}%` }} />
          </div>
        </div>
      </section>

      {lg.prev?.rank === 1 && (lg.prevOf ?? 0) >= 3 && <ChampionCard lg={lg} />}

      <Tabs value={tab} onChange={setTab} items={tabs} />

      {tab === "subject" && <Standings rows={lg.subject} me={lg.group.group.id} empty="Bu hafta hali hech bir guruh XP to'plamagan." />}
      {tab === "center" && lg.center && <Standings rows={lg.center} me={lg.group.group.id} title={lg.centerName} empty="Markazda boshqa guruh yo'q." />}
      {tab === "members" &&
        (lg.members.length === 0 ? (
          <EmptyState title="Bu hafta hali XP yo'q" text="Test, mashq yoki jonli musobaqada qatnashing — XP shu yerda ko'rinadi." />
        ) : (
          <Section footer="Shu guruh testlari, mashqlari va kartalaridan bu hafta olingan XP.">
            {lg.members.map((m, i) => (
              <Row
                key={m.student.id}
                leading={
                  <div className="relative">
                    <Avatar id={m.student.id} name={m.student.name} />
                    {i < 3 && <span className="absolute -bottom-1 -right-1 text-[15px]">{MEDAL[i]}</span>}
                  </div>
                }
                title={m.student.name}
                subtitle={
                  <span className="flex items-center gap-2">
                    {m.level}-daraja
                    {m.streak > 0 && (
                      <span className="flex items-center gap-0.5 text-orange-500">
                        <Flame size={13} /> {m.streak}
                      </span>
                    )}
                  </span>
                }
                trailing={<span className="tabular font-semibold">{m.xp} XP</span>}
              />
            ))}
          </Section>
        ))}
    </Screen>
  )
}

function Standings({ rows, me, title, empty }: { rows: LeagueRow[]; me: string; title?: string; empty: string }) {
  if (rows.filter((r) => r.xp > 0).length === 0) return <EmptyState title="Liga endi boshlanmoqda" text={empty} />
  return (
    <Section title={title} footer="Ball = guruh to'plagan XP / o'quvchilar soni (kamida 5). Kichik va katta guruhlar teng sharoitda.">
      {rows.map((r) => (
        <Row
          key={r.group.id}
          highlight={r.group.id === me}
          leading={
            <span
              className={cn(
                "grid h-10 w-10 place-items-center rounded-full text-[15px] font-bold tabular",
                r.rank <= 3 && r.xp > 0 ? "bg-amber-500/15" : "bg-raised text-hint",
              )}
            >
              {r.rank <= 3 && r.xp > 0 ? MEDAL[r.rank - 1] : r.rank}
            </span>
          }
          title={r.group.id === me ? `${r.group.name} (siz)` : r.group.name}
          subtitle={
            r.center ? (
              <span className="flex items-center gap-1">
                <Building2 size={13} className="text-amber-600" /> markaz · {r.students} o'quvchi · {r.xp} XP
              </span>
            ) : (
              `${r.students} o'quvchi · ${r.xp} XP`
            )
          }
          trailing={<span className="tabular font-semibold">{r.score}</span>}
        />
      ))}
    </Section>
  )
}

/** O'tgan hafta 1-o'rin: g'alaba kartasi — markaz va guruh uni ulashadi */
function ChampionCard({ lg }: { lg: GroupLeague }) {
  const subj = lg.group.group.subject || "Fan"
  const who = lg.centerName ? `${lg.centerName} · ${lg.group.group.name}` : lg.group.group.name
  return (
    <section className="space-y-3 rounded-card bg-gradient-to-br from-hero to-hero-2 p-5 text-white shadow-card">
      <div className="flex items-center gap-3">
        <span className="text-[40px] leading-none">🏆</span>
        <div className="min-w-0">
          <div className="text-[13px] font-semibold uppercase tracking-wide opacity-90">O'tgan hafta</div>
          <div className="text-[20px] font-black leading-tight">«{subj}» ligasi g'olibi!</div>
        </div>
      </div>
      <ShareResult
        label="G'alabani ulashish"
        className="bg-white text-orange-700 hover:bg-white/90"
        card={{
          name: who,
          title: `«${subj}» haftalik ligasi`,
          big: "#1",
          unit: `${lg.prev!.score} ball`,
          pct: 100,
          caption: "Haftaning eng kuchli guruhi",
          tone: ["#f59e0b", "#ea580c"],
        }}
        text={`Guruhimiz «${subj}» haftalik ligasida 1-o'rinni oldi! 🏆${lg.centerName ? ` ${lg.centerName}` : ""} — bizga qo'shiling 👇`}
      />
    </section>
  )
}
