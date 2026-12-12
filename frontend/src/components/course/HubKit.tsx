import { useEffect, useMemo, useState } from "react"
import { BookOpen, CalendarDays, Check, ClipboardCheck, Footprints, Gem, GraduationCap, MapPin, Medal, Mountain, Shield, Star, TriangleAlert, Trophy, type LucideIcon } from "lucide-react"
import { dueText, pagesText } from "@/components/book/BookKit"
import { Progress } from "@/components/ui/progress"
import { haptic, openLink } from "@/lib/telegram"
import type { BookTask, BookView, CourseBadge, CourseOcc, StepTag } from "@/lib/types"
import { cn } from "@/lib/utils"
import { DAY_FULL, DAY_SHORT, dayText, spanText, weekDays } from "@/lib/week"

/** Bosqich turi yorlig'i (oddiy dars/topshiriqda yo'q) */
export const TAG_LABEL: Record<Exclude<StepTag, "">, string> = {
  solution: "Yechim",
  midterm: "Oraliq nazorat",
  mock: "Mock imtihon",
  final: "Yakuniy imtihon",
}

export function TagPill({ tag, className }: { tag?: StepTag; className?: string }) {
  if (!tag) return null
  const tone = tag === "solution" ? "bg-success/12 text-success" : tag === "final" ? "bg-danger/10 text-danger" : "bg-warning/14 text-warning"
  return <span className={cn("inline-flex shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-semibold", tone, className)}>{TAG_LABEL[tag]}</span>
}

// ---------- Dars jadvali ----------

/** Dars va u qaysi kursniki (bir nechta kurs aralash ko'rsatilganda) */
export type WeekItem = CourseOcc & { course?: string; courseId?: string }

/** Keyingi dars necha vaqtdan keyin: "ertaga, 14:00", "hozir boshlangan" */
export function lessonWhen(o: CourseOcc) {
  if (o.at <= Date.now()) return `hozir, ${o.end} gacha`
  const min = Math.round((o.at - Date.now()) / 60_000)
  return min < 60 ? `${min} daqiqadan keyin` : `${dayText(o.at)}, ${o.start}`
}

function Place({ o }: { o: WeekItem }) {
  const link = /^https?:\/\/\S+$/.test(o.note ?? "") ? o.note! : null
  if (!o.room && !o.note) return null
  return (
    <span className="flex min-w-0 items-center gap-1 text-[12.5px] text-hint">
      {o.room && (
        <>
          <MapPin size={12} className="shrink-0" /> <span className="truncate">{o.room}</span>
        </>
      )}
      {link ? (
        <span
          role="link"
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation()
            openLink(link)
          }}
          className="truncate font-semibold text-pen underline"
        >
          Darsga kirish
        </span>
      ) : (
        o.note && <span className="truncate">{o.room ? `· ${o.note}` : o.note}</span>
      )}
    </span>
  )
}

// Har kurs o'z rangida: bir nechta kurs jadvalda adashmasin
const COLORS = ["#4f46e5", "#0d9488", "#ea580c", "#db2777", "#0284c7", "#65a30d", "#9333ea", "#b45309"]
const minOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const HOUR = 46

/**
 * Hafta jadvali, doim dushanbadan boshlanadi. Telefonda — kunlar qatori va tanlangan kun darslari,
 * kompyuterda — soatlar bo'yicha to'r. Bir nechta kurs bo'lsa har biri o'z rangida, ustma-ust darslar belgilanadi.
 */
export function WeekBoard({ lessons, onPick, empty, summary }: { lessons: WeekItem[]; onPick?: (o: WeekItem) => void; empty?: string; summary?: boolean }) {
  const inWeek = (n: number) => {
    const dates = new Set(weekDays(n).map((d) => d.date))
    return lessons.filter((o) => dates.has(o.date))
  }
  // Shu haftaning darslari tugagan bo'lsa — keyingi hafta ochiladi
  const [pickedWeek, setWeek] = useState<0 | 1 | null>(null)
  const week = pickedWeek ?? (!inWeek(0).some((o) => o.endAt > Date.now()) && inWeek(1).length ? 1 : 0)
  const [sel, setSel] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])

  const color = useMemo(() => {
    const ids = [...new Set(lessons.map((o) => o.courseId ?? ""))].sort()
    return (o: WeekItem) => COLORS[Math.max(0, ids.indexOf(o.courseId ?? "")) % COLORS.length]
  }, [lessons])
  const list = inWeek(week)
  const days = weekDays(week).map((d) => ({ ...d, list: list.filter((o) => o.date === d.date) }))
  const live = list.filter((o) => !o.cancelled)
  const clash = (o: WeekItem) => !o.cancelled && live.some((x) => x !== o && x.at < o.endAt && o.at < x.endAt)
  const clashes = live.filter(clash)
  const cur = days.find((d) => d.day === sel) ?? days.find((d) => d.list.some((o) => !o.cancelled && o.endAt > now)) ?? days.find((d) => d.today) ?? days[0]

  const from = Math.floor(Math.min(...list.map((o) => minOf(o.start)), 24 * 60) / 60)
  const to = Math.max(from + 3, Math.ceil(Math.max(...list.map((o) => minOf(o.start) + (o.endAt - o.at) / 60_000), 0) / 60))
  const pick = (o: WeekItem) => {
    if (!onPick) return
    haptic.select()
    onPick(o)
  }
  const label = (o: WeekItem) => `${DAY_FULL[o.day]}, ${o.start}–${o.end}${o.course ? `, ${o.course}` : ""}${o.cancelled ? ", bekor qilingan" : ""}`

  return (
    <section className="overflow-hidden rounded-card bg-card shadow-card">
      <div className="flex items-center gap-2 px-3 pt-3">
        <span className="min-w-0 flex-1 pl-1">
          <span className="block truncate text-[15px] font-bold">
            {days[0].month === days[6].month ? `${days[0].num}–${days[6].num}-${days[6].month}` : `${days[0].num}-${days[0].month.slice(0, 3)} – ${days[6].num}-${days[6].month.slice(0, 3)}`}
          </span>
          {summary && live.length > 0 && (
            <span className="block text-[12.5px] text-hint">
              {live.length} ta dars, {spanText(live.reduce((n, o) => n + (o.endAt - o.at) / 60_000, 0))}
            </span>
          )}
        </span>
        <span className="flex shrink-0 rounded-xl bg-raised p-0.5">
          {([0, 1] as const).map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={week === n}
              onClick={() => {
                haptic.select()
                setWeek(n)
                setSel(null)
              }}
              className={cn("h-8 rounded-[10px] px-2.5 text-[12.5px] font-semibold transition-colors", week === n ? "bg-card text-ink shadow-sm" : "text-hint")}
            >
              {n ? "Keyingisi" : "Shu hafta"}
            </button>
          ))}
        </span>
      </div>
      {summary && clashes.length > 0 && (
        <p className="mx-3 mt-2.5 flex items-start gap-2 rounded-xl bg-danger/10 px-3 py-2 text-[13px] font-medium text-danger">
          <TriangleAlert size={16} className="mt-px shrink-0" /> {DAY_FULL[clashes[0].day]} {clashes[0].start} da ikki dars ustma-ust tushgan
        </p>
      )}

      {/* Telefon */}
      <div className="p-3 md:hidden">
        <div className="grid grid-cols-7 gap-1">
          {days.map((d) => {
            const on = d.day === cur.day
            const own = d.list.filter((o) => !o.cancelled)
            return (
              <button
                key={d.day}
                type="button"
                aria-pressed={on}
                aria-label={`${DAY_FULL[d.day]}, ${d.num}: ${own.length} ta dars`}
                onClick={() => {
                  haptic.select()
                  setSel(d.day)
                }}
                className={cn(
                  "flex flex-col items-center gap-0.5 rounded-xl py-2 transition-colors",
                  on ? "bg-pen text-primary-fg" : own.length ? "bg-pen-soft text-pen" : "text-hint",
                  !on && d.past && "opacity-55",
                )}
              >
                <span className="text-[11.5px] font-semibold">{DAY_SHORT[d.day]}</span>
                <span className={cn("tabular text-[17px] font-bold leading-none", d.today && "underline decoration-2 underline-offset-4")}>{d.num}</span>
                <span className="flex h-1.5 gap-0.5 pt-px">
                  {own.slice(0, 4).map((o) => (
                    <span key={`${o.lessonId}-${o.at}`} className="h-1.5 w-1.5 rounded-full" style={{ background: on ? "#fff" : color(o) }} />
                  ))}
                </span>
              </button>
            )
          })}
        </div>
        <div className="mt-3 space-y-1.5">
          <p className="px-1 text-[13px] font-semibold text-hint">
            {cur.today ? "Bugun" : DAY_FULL[cur.day]}, {cur.num}-{cur.month}
          </p>
          {cur.list.length === 0 && <p className="px-1 py-1.5 text-[14px] text-hint">{lessons.length ? "Bu kuni dars yo'q" : (empty ?? "Dars yo'q")}</p>}
          {cur.list.map((o, i) => {
            const prev = cur.list[i - 1]
            const gap = prev && !prev.cancelled && !o.cancelled ? Math.round((o.at - prev.endAt) / 60_000) : 0
            const over = o.endAt <= now
            const Comp = onPick ? "button" : "div"
            return (
              <div key={`${o.lessonId}-${o.at}`}>
                {summary && gap >= 20 && <p className="py-1 pl-[74px] text-[12.5px] text-hint">{spanText(gap)} bo'sh</p>}
                <Comp
                  type={onPick ? "button" : undefined}
                  aria-label={label(o)}
                  onClick={onPick ? () => pick(o) : undefined}
                  className={cn("flex w-full items-stretch gap-3 rounded-xl bg-raised/60 p-2.5 text-left", (over || o.cancelled) && "opacity-60", onPick && "transition active:scale-[0.99]")}
                >
                  <span className="tabular w-[52px] shrink-0 pl-1 leading-tight">
                    <span className={cn("block text-[15.5px] font-bold", o.cancelled && "line-through")}>{o.start}</span>
                    <span className="block text-[13px] text-hint">{o.end}</span>
                  </span>
                  <span className="w-1 shrink-0 rounded-full" style={{ background: o.cancelled ? "#94a3b8" : color(o) }} />
                  <span className="min-w-0 flex-1 self-center">
                    {o.course && <span className="block truncate text-[15px] font-semibold">{o.course}</span>}
                    {o.cancelled ? (
                      <span className="block truncate text-[13px] text-hint">Bekor qilingan{o.reason ? `: ${o.reason}` : ""}</span>
                    ) : o.room || o.note ? (
                      <Place o={o} />
                    ) : (
                      <span className="text-[13px] text-hint">{spanText((o.endAt - o.at) / 60_000)}</span>
                    )}
                    {!o.cancelled && o.at <= now && !over && <span className="block text-[12.5px] font-semibold text-success">Hozir dars ketmoqda</span>}
                    {summary && clash(o) && <span className="block text-[12.5px] font-semibold text-danger">Boshqa dars bilan ustma-ust</span>}
                  </span>
                </Comp>
              </div>
            )
          })}
        </div>
      </div>

      {/* Kompyuter: soatlar to'ri */}
      <div className="hidden p-3 md:block">
        <div className="grid grid-cols-[44px_repeat(7,minmax(0,1fr))]">
          <span />
          {days.map((d) => (
            <div key={d.day} className={cn("pb-2 text-center text-[12.5px] font-semibold", d.today ? "text-pen" : d.past ? "text-hint/60" : "text-hint")}>
              {DAY_SHORT[d.day]}{" "}
              <span className={cn("tabular ml-0.5 inline-grid h-7 min-w-7 place-items-center rounded-full px-1 text-[14.5px] font-bold", d.today ? "bg-pen text-primary-fg" : !d.past && "text-ink")}>{d.num}</span>
            </div>
          ))}
        </div>
        {list.length === 0 ? (
          <p className="border-t border-line py-7 text-center text-[14px] text-hint">{lessons.length ? "Bu haftada dars yo'q" : (empty ?? "Dars yo'q")}</p>
        ) : (
          <div className="grid grid-cols-[44px_repeat(7,minmax(0,1fr))] pb-1 pt-2">
            <div className="relative" style={{ height: (to - from) * HOUR }}>
              {Array.from({ length: to - from + 1 }, (_, i) => (
                <span key={i} className="tabular absolute right-2 -translate-y-1/2 text-[11.5px] text-hint" style={{ top: i * HOUR }}>
                  {String((from + i) % 24).padStart(2, "0")}:00
                </span>
              ))}
            </div>
            {days.map((d) => {
              const nowMin = (now + 5 * 3_600_000) / 60_000 % 1440
              return (
                <div key={d.day} className={cn("relative border-l border-line", d.today && "bg-pen-soft/40")} style={{ height: (to - from) * HOUR }}>
                  {Array.from({ length: to - from + 1 }, (_, i) => (
                    <span key={i} className="absolute inset-x-0 border-t border-line/70" style={{ top: i * HOUR }} />
                  ))}
                  {lanes(d.list).map(({ o, lane, of }) => {
                    const h = ((o.endAt - o.at) / 3_600_000) * HOUR
                    const c = o.cancelled ? "#94a3b8" : color(o)
                    const Comp = onPick ? "button" : "div"
                    return (
                      <Comp
                        key={`${o.lessonId}-${o.at}`}
                        type={onPick ? "button" : undefined}
                        title={label(o)}
                        aria-label={label(o)}
                        onClick={onPick ? () => pick(o) : undefined}
                        className={cn("absolute overflow-hidden rounded-lg border-l-[3px] px-1.5 py-1 text-left leading-tight", (o.endAt <= now || o.cancelled) && "opacity-55", onPick && "transition hover:z-10 hover:brightness-95")}
                        style={{
                          top: ((minOf(o.start) - from * 60) / 60) * HOUR + 1,
                          height: Math.max(22, h - 2),
                          left: `calc(${(lane / of) * 100}% + 2px)`,
                          width: `calc(${100 / of}% - 4px)`,
                          borderColor: c,
                          background: `color-mix(in srgb, ${c} 15%, var(--color-card))`,
                        }}
                      >
                        <span className={cn("tabular block truncate text-[12px] font-bold", o.cancelled && "line-through")}>
                          {o.start}
                          {of === 1 && <span className="max-xl:hidden">–{o.end}</span>}
                        </span>
                        {o.course && h > 34 && <span className={cn("text-[12.5px] font-semibold", h > 60 ? "line-clamp-2" : "line-clamp-1")}>{o.course}</span>}
                        {h > 56 && (o.cancelled ? <span className="block truncate text-[12px]">Bekor qilingan</span> : <Place o={o} />)}
                      </Comp>
                    )
                  })}
                  {d.today && nowMin >= from * 60 && nowMin <= to * 60 && <span className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-danger" style={{ top: ((nowMin - from * 60) / 60) * HOUR }} />}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}

/** Ustma-ust darslar yonma-yon ustunlarga bo'linadi */
function lanes(list: WeekItem[]) {
  const out: { o: WeekItem; lane: number; of: number }[] = []
  let group: typeof out = []
  let end = 0
  for (const o of [...list].sort((a, b) => a.at - b.at)) {
    if (o.at >= end) group = []
    const used = new Set(group.filter((x) => x.o.endAt > o.at).map((x) => x.lane))
    let lane = 0
    while (used.has(lane)) lane++
    const it = { o, lane, of: 1 }
    group.push(it)
    out.push(it)
    const of = Math.max(...group.map((x) => x.lane)) + 1
    for (const x of group) x.of = of
    end = Math.max(end, o.endAt)
  }
  return out
}

/** Bitta qator: keyingi dars */
export function NextLessonLine({ o, className }: { o?: CourseOcc; className?: string }) {
  if (!o) return null
  return (
    <span className={cn("flex min-w-0 items-center gap-1.5", className)}>
      <CalendarDays size={15} className="shrink-0" />
      <span className="min-w-0">Keyingi dars: {lessonWhen(o)}</span>
    </span>
  )
}

// ---------- Uyga vazifa (kitobdan) ----------

export type Homework = { book: BookView; task: BookTask }

/** Hamma kitoblardagi vazifalar, muddati yaqini oldin. O'quvchida — bajarilmaganlari, o'qituvchida — muddati o'tmaganlari. */
export function openHomework(books: BookView[]): Homework[] {
  const now = Date.now()
  return books
    .flatMap((book) => book.tasks.map((task) => ({ book, task })))
    .filter(({ book, task }) => (book.role === "student" ? !task.done : !task.due || task.due > now))
    .sort((a, b) => (a.task.due || Infinity) - (b.task.due || Infinity))
}

export function HomeworkRow({ h, onClick }: { h: Homework; onClick: () => void }) {
  const { book, task: t } = h
  const teacher = book.role !== "student"
  const late = !!t.due && t.due < Date.now() && !t.done
  return (
    <button
      type="button"
      onClick={() => {
        haptic.select()
        onClick()
      }}
      className="relative flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-raised/60 active:bg-raised [&:not(:last-child)]:border-b [&:not(:last-child)]:border-line"
    >
      <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-[14px]", t.done ? "bg-success/12 text-success" : late ? "bg-danger/10 text-danger" : "bg-warning/14 text-warning")}>
        {t.done ? <Check size={20} strokeWidth={2.6} /> : <BookOpen size={19} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{t.title}</span>
        <span className="block truncate text-[13px] text-hint">
          {book.title} · {pagesText(t.from, t.to)}
        </span>
        {t.due ? <span className={cn("block truncate text-[13px] font-medium", late ? "text-danger" : "text-ink/80")}>{dueText(t.due)}</span> : null}
      </span>
      {teacher && (
        <span className="w-16 shrink-0 text-right">
          <span className="tabular block text-[13px] font-semibold">
            {t.doneCount ?? 0}/{book.members ?? 0}
          </span>
          <Progress value={book.members ? ((t.doneCount ?? 0) / book.members) * 100 : 0} tone="success" className="mt-1 h-1" />
        </span>
      )}
    </button>
  )
}

// ---------- Kurs nishonlari ----------

const BADGE: Record<string, { icon: LucideIcon; tone: string }> = {
  footprints: { icon: Footprints, tone: "from-emerald-400 to-teal-600" },
  medal: { icon: Medal, tone: "from-sky-400 to-indigo-600" },
  mountain: { icon: Mountain, tone: "from-violet-400 to-purple-700" },
  star: { icon: Star, tone: "from-amber-300 to-orange-500" },
  gem: { icon: Gem, tone: "from-cyan-300 to-blue-600" },
  clipboard: { icon: ClipboardCheck, tone: "from-lime-400 to-green-600" },
  shield: { icon: Shield, tone: "from-slate-400 to-slate-700" },
  book: { icon: BookOpen, tone: "from-rose-400 to-pink-600" },
  cap: { icon: GraduationCap, tone: "from-indigo-400 to-fuchsia-600" },
  trophy: { icon: Trophy, tone: "from-yellow-300 to-amber-600" },
}

/** Shu kursning o'z nishonlari. teacher: nechta o'quvchi olgani, aks holda — o'z holatim. */
export function CourseBadges({ list, teacher }: { list: CourseBadge[]; teacher?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-[repeat(auto-fill,minmax(170px,1fr))]">
      {list.map((b) => {
        const { icon: Icon, tone } = BADGE[b.icon] ?? BADGE.medal
        const lit = teacher ? (b.earned ?? 0) > 0 : !!b.at
        return (
          <div key={b.key} className="flex flex-col items-center rounded-card bg-card px-3 py-4 text-center shadow-card">
            <span className={cn("grid h-16 w-16 place-items-center rounded-full", lit ? `bg-gradient-to-br text-white shadow-[inset_0_-5px_0_rgba(0,0,0,0.14)] ${tone}` : "bg-raised text-hint/60")}>
              <Icon size={28} strokeWidth={2.1} />
            </span>
            <span className={cn("mt-2.5 text-[14.5px] font-bold leading-tight", !lit && "text-ink/70")}>{b.title}</span>
            <span className="mt-1 text-[12.5px] leading-snug text-hint">{b.text}</span>
            <span className="mt-auto w-full pt-2.5">
              {teacher ? (
                <span className="text-[12.5px] font-semibold text-pen">{b.earned ? `${b.earned} o'quvchi olgan` : "Hali hech kim olmagan"}</span>
              ) : b.at ? (
                <span className="text-[12.5px] font-semibold text-success">{dayText(b.at)} olingan</span>
              ) : (
                <span className="flex items-center gap-2">
                  <Progress value={(b.have / Math.max(1, b.need)) * 100} className="h-1.5" />
                  <span className="tabular shrink-0 text-[12px] text-hint">
                    {b.have}/{b.need}
                  </span>
                </span>
              )}
            </span>
          </div>
        )
      })}
    </div>
  )
}
