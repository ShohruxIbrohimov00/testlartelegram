import { useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Snowflake, Trophy } from "lucide-react"
import { Screen } from "@/components/Screen"
import { BadgeMedal, TIER } from "@/components/game/Badge"
import { LevelRing, StreakCalendar, StreakFlame, XpBar } from "@/components/game/Parts"
import { Row, Section } from "@/components/ui/card"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Sheet } from "@/components/ui/modal"
import { ChipTabs } from "@/components/ui/tabs"
import type { GameBadgeState, GameProfile, MyLeague } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useGame } from "@/store/game"

export function Achievements() {
  const { profile, leagues, error, load } = useGame()
  useEffect(() => {
    void load()
  }, [load])

  if (error && !profile) return <Screen title="Yutuqlar"><EmptyState title="Yuklab bo'lmadi" text={error} /></Screen>
  if (!profile)
    return (
      <Screen title="Yutuqlar">
        <PageSkeleton />
      </Screen>
    )
  return (
    <Screen title="Yutuqlar">
      <Hero p={profile} />
      <StreakCard p={profile} />
      {leagues.length > 0 && <Leagues leagues={leagues} />}
      <Badges p={profile} />
    </Screen>
  )
}

function Hero({ p }: { p: GameProfile }) {
  return (
    <section className="rounded-card bg-card p-5 shadow-card">
      <div className="flex items-center gap-4">
        <LevelRing p={p} />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold uppercase tracking-wide text-pen">{p.levelTitle}</div>
          <div className="tabular text-[26px] font-bold leading-tight">{p.xp.toLocaleString("ru-RU")} XP</div>
          <div className="text-sm text-hint tabular">Bu hafta: +{p.weekXp} XP</div>
        </div>
      </div>
      <div className="mt-4">
        <XpBar p={p} />
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
        <Stat value={<StreakFlame p={p} />} label="seriya" />
        <Stat value={<span className="tabular">{p.bestStreak}</span>} label="eng uzun" />
        <Stat
          value={
            <span className="tabular">
              {p.earned}
              <span className="text-hint">/{p.badges.length}</span>
            </span>
          }
          label="nishon"
        />
      </div>
    </section>
  )
}

function Stat({ value, label }: { value: React.ReactNode; label: string }) {
  return (
    <div className="rounded-2xl bg-raised px-2 py-2.5">
      <div className="text-[20px] font-bold leading-tight">{value}</div>
      <div className="text-[12px] text-hint">{label}</div>
    </div>
  )
}

function StreakCard({ p }: { p: GameProfile }) {
  const navigate = useNavigate()
  const msg = p.today
    ? "Bugungi olov yondi! Ertaga ham bitta mashq — seriya davom etadi."
    : p.atRisk
      ? "Bugun hali shug'ullanmadingiz — seriya uzilmasin! Bitta mashq kifoya."
      : p.bestStreak > 0
        ? "Yangi seriyani bugun boshlang — bitta test yoki mashq yetarli."
        : "Har kuni bitta test yoki mashq — seriya o'sadi va nishonlar ochiladi."
  return (
    <Section title="Seriya">
      <div className="space-y-4 p-4">
        <div
          className={cn(
            "rounded-2xl p-3 text-sm",
            p.atRisk ? "bg-orange-500/12 text-orange-700 dark:text-orange-300" : "bg-raised",
          )}
        >
          {msg}
          {!p.today && (
            <button className="mt-1 block font-semibold text-pen" onClick={() => navigate("/student")}>
              Mashq qilish →
            </button>
          )}
        </div>
        <StreakCalendar days={p.days} />
        <div className="flex gap-3 rounded-2xl bg-sky-500/10 p-3 text-sm">
          <Snowflake size={20} className="mt-0.5 shrink-0 text-sky-500" />
          <p>
            <b className="tabular">Muzlatish: {p.freezes}/2.</b>{" "}
            <span className="text-hint">Har 7 kunlik seriyada 1 ta beriladi va o'tkazib yuborilgan kunni o'zi yopadi.</span>
          </p>
        </div>
      </div>
    </Section>
  )
}

function Leagues({ leagues }: { leagues: MyLeague[] }) {
  const navigate = useNavigate()
  return (
    <Section title="Guruhlar ligasi" footer="Har hafta yakshanba 20:00 da yakunlanadi. Guruh balli — a'zolar to'plagan XP / o'quvchilar soni.">
      {leagues.map((l) => {
        const pct = Math.min(100, Math.round((l.xp / Math.max(1, l.goal)) * 100))
        return (
          <Row
            key={l.group.id}
            chevron
            onClick={() => navigate(`/league/${l.group.id}`)}
            leading={
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-amber-500/15 text-[17px] font-bold text-amber-600 tabular dark:text-amber-400">
                {l.rank > 0 ? `#${l.rank}` : <Trophy size={18} />}
              </span>
            }
            title={l.group.name}
            subtitle={
              <span className="flex items-center gap-2">
                <span className="h-1.5 w-16 overflow-hidden rounded-full bg-line">
                  <span className="block h-full rounded-full bg-amber-500" style={{ width: `${pct}%` }} />
                </span>
                {l.goalHit ? "maqsad bajarildi 🎉" : `maqsad ${pct}%`} · siz +{l.myXp}
              </span>
            }
            trailing={<span className="text-[13px] text-hint">{l.of > 1 ? `${l.of} guruhdan` : ""}</span>}
          />
        )
      })}
    </Section>
  )
}

function Badges({ p }: { p: GameProfile }) {
  const [cat, setCat] = useState<string>("all")
  const [open, setOpen] = useState<GameBadgeState | null>(null)
  const items = useMemo(() => {
    const list = cat === "all" ? p.badges : p.badges.filter((b) => b.category === cat)
    // Olinganlar oldin (yangisi birinchi), keyin eng yaqini
    return [...list].sort((a, b) => {
      if (!!a.at !== !!b.at) return a.at ? -1 : 1
      if (a.at && b.at) return b.at - a.at
      return b.progress / b.goal - a.progress / a.goal
    })
  }, [p.badges, cat])

  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-hint">Nishonlar</h2>
        <span className="text-sm text-hint tabular">
          {p.earned} / {p.badges.length}
        </span>
      </div>
      <ChipTabs
        items={[{ value: "all", label: "Hammasi" }, ...p.categories.map((c) => ({ value: c.id, label: c.title }))]}
        value={cat}
        onChange={setCat}
      />
      <div className="grid grid-cols-3 gap-2 min-[420px]:grid-cols-4">
        {items.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => setOpen(b)}
            className="flex flex-col items-center gap-1.5 rounded-2xl bg-card px-1.5 pb-2.5 pt-3 text-center shadow-card transition active:scale-95"
          >
            <BadgeMedal icon={b.secret && !b.at ? "❓" : b.icon} tier={b.tier} locked={!b.at} progress={b.at ? 1 : b.progress / b.goal} size={58} />
            <span className={cn("line-clamp-2 text-[12px] font-semibold leading-tight", !b.at && "text-hint")}>
              {b.secret && !b.at ? "Maxfiy" : b.title}
            </span>
            {!b.at && b.goal > 1 && (
              <span className="text-[11px] text-hint tabular">
                {b.progress}/{b.goal}
              </span>
            )}
          </button>
        ))}
      </div>
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open && (open.secret && !open.at ? "Maxfiy nishon" : open.title)}>
        {open && (
          <div className="flex flex-col items-center gap-3 pb-5 text-center">
            <BadgeMedal
              icon={open.secret && !open.at ? "❓" : open.icon}
              tier={open.tier}
              locked={!open.at}
              progress={open.at ? 1 : open.progress / open.goal}
              size={112}
            />
            <div className="text-sm font-semibold" style={{ color: TIER[open.tier].ring }}>
              {TIER[open.tier].name}
            </div>
            <p className="max-w-[300px] text-[15px]">{open.desc}</p>
            {open.at ? (
              <p className="text-sm text-hint">
                Olingan: {new Date(open.at).toLocaleDateString("uz-UZ", { day: "numeric", month: "long", year: "numeric" })}
              </p>
            ) : (
              <div className="w-full max-w-[260px]">
                <div className="h-2 overflow-hidden rounded-full bg-line">
                  <div className="h-full rounded-full bg-pen" style={{ width: `${(open.progress / open.goal) * 100}%` }} />
                </div>
                <p className="mt-1 text-sm text-hint tabular">
                  {open.progress} / {open.goal}
                </p>
              </div>
            )}
          </div>
        )}
      </Sheet>
    </section>
  )
}
