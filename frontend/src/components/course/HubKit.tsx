import { useMemo, useState } from "react"
import { BookOpen, CalendarDays, Check, ClipboardCheck, Footprints, Gem, GraduationCap, MapPin, Medal, Mountain, Shield, Star, Trophy, type LucideIcon } from "lucide-react"
import { dueText, pagesText } from "@/components/book/BookKit"
import { Progress } from "@/components/ui/progress"
import { haptic, openLink } from "@/lib/telegram"
import type { BookTask, BookView, CourseBadge, CourseOcc, StepTag } from "@/lib/types"
import { cn } from "@/lib/utils"
import { DAY_FULL, DAY_SHORT, dayText, daysFromNow, isoDay, startOfDay } from "@/lib/week"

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

/**
 * Yaqin 7 kun. Telefonda: kunlar qatori va tanlangan kun darslari; keng ekranda: 7 ustunli hafta.
 */
export function WeekBoard({ lessons, onPick, empty }: { lessons: WeekItem[]; onPick?: (o: WeekItem) => void; empty?: string }) {
  const days = useMemo(() => {
    const t0 = new Date(startOfDay(Date.now()))
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(t0)
      d.setDate(d.getDate() + i)
      return { i, d, list: lessons.filter((o) => daysFromNow(o.at) === i) }
    })
  }, [lessons])
  const [sel, setSel] = useState<number | null>(null)
  const cur = sel ?? days.find((x) => x.list.some((o) => !o.cancelled))?.i ?? 0

  const item = (o: WeekItem, compact: boolean) => {
    const Comp = onPick ? "button" : "div"
    return (
      <Comp
        key={`${o.lessonId}-${o.at}`}
        type={onPick ? "button" : undefined}
        onClick={
          onPick
            ? () => {
                haptic.select()
                onPick(o)
              }
            : undefined
        }
        className={cn(
          "block w-full min-w-0 rounded-xl border-l-[3px] px-2.5 py-2 text-left",
          o.cancelled ? "border-hint/30 bg-raised/60 text-hint" : "border-pen bg-pen-soft",
          onPick && "transition hover:brightness-[0.97] active:scale-[0.99]",
        )}
      >
        <span className={cn("tabular block font-bold", compact ? "text-[13.5px]" : "text-[15px]", o.cancelled && "line-through")}>
          {o.start}–{o.end}
        </span>
        {o.course && <span className="block truncate text-[12.5px] font-medium">{o.course}</span>}
        {o.cancelled ? <span className="block truncate text-[12.5px]">Bekor qilingan{o.reason ? `: ${o.reason}` : ""}</span> : <Place o={o} />}
      </Comp>
    )
  }

  return (
    <section className="rounded-card bg-card p-3 shadow-card">
      <div className="grid grid-cols-7 gap-1 md:hidden">
        {days.map(({ i, d, list }) => {
          const on = i === cur
          const live = list.filter((o) => !o.cancelled).length
          return (
            <button
              key={i}
              type="button"
              aria-pressed={on}
              aria-label={`${DAY_FULL[isoDay(d)]}, ${d.getDate()}: ${live} ta dars`}
              onClick={() => {
                haptic.select()
                setSel(i)
              }}
              className={cn("flex flex-col items-center gap-0.5 rounded-xl py-2 transition-colors", on ? "bg-pen text-primary-fg" : live ? "bg-pen-soft text-pen" : "text-hint")}
            >
              <span className="text-[11.5px] font-semibold">{i === 0 ? "Bugun" : DAY_SHORT[isoDay(d)]}</span>
              <span className={cn("tabular text-[17px] font-bold leading-none", !on && !live && "text-ink/60")}>{d.getDate()}</span>
              <span className="flex h-1.5 gap-0.5">
                {Array.from({ length: Math.min(3, live) }, (_, k) => (
                  <span key={k} className="h-1.5 w-1.5 rounded-full bg-current" />
                ))}
              </span>
            </button>
          )
        })}
      </div>
      <div className="mt-2.5 space-y-1.5 md:hidden">
        {days[cur].list.length ? days[cur].list.map((o) => item(o, false)) : <p className="py-2 text-center text-[13.5px] text-hint">{lessons.length ? "Bu kuni dars yo'q" : (empty ?? "Yaqin 7 kunda dars yo'q")}</p>}
      </div>

      <div className="hidden grid-cols-7 gap-2 md:grid">
        {days.map(({ i, d, list }) => (
          <div key={i} className="min-w-0">
            <div className={cn("mb-1.5 flex items-baseline justify-center gap-1 rounded-lg py-1 text-[12.5px]", i === 0 ? "bg-pen font-bold text-primary-fg" : "font-semibold text-hint")}>
              {DAY_SHORT[isoDay(d)]} <span className="tabular text-[15px]">{d.getDate()}</span>
            </div>
            <div className="min-h-[64px] space-y-1.5">{list.map((o) => item(o, true))}</div>
          </div>
        ))}
      </div>
      {lessons.length === 0 && empty && <p className="hidden pb-1 text-center text-[13.5px] text-hint md:block">{empty}</p>}
    </section>
  )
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
