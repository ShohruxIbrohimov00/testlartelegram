import { useMemo } from "react"
import { CalendarCheck, CalendarDays, Infinity as InfinityIcon } from "lucide-react"
import { Tabs } from "@/components/ui/tabs"
import { haptic } from "@/lib/telegram"
import { DAY_SHORT, dayText, daysFromNow, hhmm, isoDay, lessonDays, ymd } from "@/lib/week"
import type { CourseOcc } from "@/lib/types"
import { cn } from "@/lib/utils"

const TIMES = ["09:00", "14:00", "20:00", "23:59"]
const at = (daysAhead: number, time: string) => {
  const d = new Date()
  d.setDate(d.getDate() + daysAhead)
  const [h, m] = time.split(":").map(Number)
  return d.setHours(h, m, 0, 0)
}

/** Boshlang'ich muddat: jadval bo'lsa — keyingi dars, bo'lmasa — 3 kundan keyin */
export function defaultDue(lessons?: CourseOcc[]) {
  return lessonDays(lessons)[0]?.at ?? at(3, "23:59")
}

type Mode = "lesson" | "day" | "none"

/**
 * Vazifa muddati: dars jadvalidagi kunlar, istalgan kun (bugundan ikki hafta) yoki muddatsiz.
 * value: ms, undefined — muddatsiz.
 */
export function DuePicker({ value, onChange, lessons }: { value?: number; onChange: (v?: number) => void; lessons?: CourseOcc[] }) {
  const days = useMemo(() => lessonDays(lessons), [lessons])
  const onLesson = days.some((o) => o.at === value)
  const mode: Mode = value === undefined ? "none" : onLesson ? "lesson" : "day"
  const lessonDates = useMemo(() => new Map((lessons ?? []).filter((o) => !o.cancelled).map((o) => [o.date, o])), [lessons])
  const picked = value === undefined ? -1 : daysFromNow(value)
  const time = value === undefined ? "23:59" : hhmm(value)
  const times = TIMES.includes(time) ? TIMES : [time, ...TIMES]

  const setMode = (m: Mode) => {
    if (m === mode) return
    if (m === "none") onChange(undefined)
    else if (m === "lesson") onChange(days[0]?.at)
    else onChange(at(Math.max(1, picked), "23:59"))
  }
  return (
    <div className="space-y-3">
      <Tabs<Mode>
        value={mode}
        onChange={setMode}
        items={[
          ...(days.length ? [{ value: "lesson" as const, label: "Dars kuni", icon: <CalendarCheck size={15} /> }] : []),
          { value: "day" as const, label: "Kun", icon: <CalendarDays size={15} /> },
          { value: "none" as const, label: "Muddatsiz", icon: <InfinityIcon size={15} /> },
        ]}
      />

      {mode === "lesson" && (
        <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5">
          {days.slice(0, 8).map((o, i) => {
            const on = o.at === value
            const d = new Date(o.at)
            return (
              <button
                key={o.date}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  haptic.select()
                  onChange(o.at)
                }}
                className={cn("flex w-[84px] shrink-0 flex-col items-center rounded-2xl px-2 py-2.5 transition-colors", on ? "bg-pen text-primary-fg" : "bg-raised hover:bg-line")}
              >
                <span className={cn("text-[11px] font-semibold", on ? "opacity-85" : "text-hint")}>{i === 0 ? "Keyingi" : `${i + 1}-dars`}</span>
                <span className="text-[17px] font-bold leading-tight">
                  {DAY_SHORT[o.day]}, {d.getDate()}
                </span>
                <span className={cn("text-[12px] tabular-nums", on ? "opacity-85" : "text-hint")}>{o.start}</span>
              </button>
            )
          })}
        </div>
      )}

      {mode === "day" && (
        <>
          <div className="grid grid-cols-7 gap-1">
            {DAY_SHORT.slice(1).map((x) => (
              <span key={x} className="text-center text-[11.5px] font-semibold text-hint">
                {x}
              </span>
            ))}
            {Array.from({ length: 28 }, (_, k) => {
              const n = k - (isoDay(new Date()) - 1)
              const d = new Date()
              d.setDate(d.getDate() + n)
              const on = picked === n
              const lesson = lessonDates.has(ymd(d))
              return (
                <button
                  key={k}
                  type="button"
                  disabled={n < 0}
                  aria-pressed={on}
                  aria-label={dayText(d.getTime())}
                  onClick={() => {
                    haptic.select()
                    onChange(at(n, n === 0 ? "23:59" : time))
                  }}
                  className={cn("relative grid h-11 place-items-center rounded-xl pb-1 text-[16px] font-bold tabular-nums transition-colors disabled:opacity-30", on ? "bg-pen text-primary-fg" : n === 0 ? "bg-pen-soft text-pen" : "bg-raised hover:bg-line")}
                >
                  {d.getDate()}
                  {lesson && <span className={cn("absolute bottom-1.5 h-1 w-1 rounded-full", on ? "bg-white" : "bg-pen")} />}
                </button>
              )
            })}
          </div>
          <div className="flex items-center gap-1.5">
            {times.map((t) => {
              const ms = at(Math.max(0, picked), t)
              const off = ms <= Date.now()
              return (
                <button
                  key={t}
                  type="button"
                  disabled={off}
                  aria-pressed={time === t}
                  onClick={() => {
                    haptic.select()
                    onChange(ms)
                  }}
                  className={cn(
                    "h-9 flex-1 rounded-full text-[13.5px] font-semibold tabular-nums transition-colors disabled:opacity-35",
                    time === t ? "bg-ink text-paper" : "bg-raised hover:bg-line",
                  )}
                >
                  {t}
                </button>
              )
            })}
          </div>
        </>
      )}

      <p className="px-1 text-[13px] leading-snug text-hint">
        {value === undefined ? (
          "Vazifa muddati cheklanmaydi."
        ) : (
          <>
            <b className="font-semibold text-ink">
              {dayText(value)}, {hhmm(value)}
            </b>{" "}
            gacha{picked > 1 ? ` · ${picked} kun` : ""}
            {mode === "lesson" ? " · dars boshlanguncha" : ""}
          </>
        )}
        {!days.length && mode !== "none" && " Kursga dars jadvali kiritsangiz, keyingi dars kuni o'zi tanlanadi."}
      </p>
    </div>
  )
}
