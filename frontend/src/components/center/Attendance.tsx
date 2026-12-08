import { useCallback, useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { CalendarCheck, ChevronLeft, ChevronRight, KeyRound, Lock } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Row, Section } from "@/components/ui/card"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import * as api from "@/lib/api"
import { ATT, dayLabel, isoDate } from "@/lib/crm"
import type { AttLesson } from "@/lib/types"
import { cn } from "@/lib/utils"

/** Markaz davomati: kun tanlanadi, shu kungi darslar ro'yxati */
export function AttendanceTab({ centerId }: { centerId: string }) {
  const navigate = useNavigate()
  const today = isoDate(new Date())
  const [date, setDate] = useState(today)
  const [lessons, setLessons] = useState<AttLesson[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const days = useMemo(() => {
    const out: string[] = []
    // Tanlangan kun atrofida 7 kun; oxiri bugundan o'tmaydi
    const [y, m, d] = date.split("-").map(Number)
    const [ty, tm, td] = today.split("-").map(Number)
    let end = new Date(y, m - 1, d + 3)
    const t = new Date(ty, tm - 1, td)
    if (end > t) end = t
    for (let i = 6; i >= 0; i--) out.push(isoDate(new Date(end.getFullYear(), end.getMonth(), end.getDate() - i)))
    return out
  }, [date, today])

  const load = useCallback(() => {
    setLessons(null)
    api
      .getAttendanceDay(centerId, date)
      .then((r) => setLessons(r.lessons))
      .catch((e) => setError(e?.message || "Xatolik"))
  }, [centerId, date])
  useEffect(load, [load])

  const shift = (n: number) => {
    const [y, m, d] = date.split("-").map(Number)
    const x = isoDate(new Date(y, m - 1, d + n))
    if (x <= today) setDate(x)
  }

  if (error) return <EmptyState title="Davomat ochilmadi" text={error} />

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1 rounded-card bg-card p-2 shadow-card">
        <button className="grid h-10 w-8 place-items-center text-hint" onClick={() => shift(-7)} aria-label="Oldingi hafta">
          <ChevronLeft size={18} />
        </button>
        <div className="flex flex-1 justify-between">
          {days.map((d) => {
            const l = dayLabel(d)
            const on = d === date
            return (
              <button
                key={d}
                onClick={() => setDate(d)}
                className={cn(
                  "flex w-10 flex-col items-center rounded-xl py-1.5 text-[12px]",
                  on ? "bg-pen text-primary-fg" : d === today ? "text-pen" : "text-hint",
                )}
              >
                <span>{l.wd}</span>
                <span className={cn("text-[16px] font-semibold", !on && "text-ink")}>{l.d}</span>
              </button>
            )
          })}
        </div>
        <button
          className="grid h-10 w-8 place-items-center text-hint disabled:opacity-30"
          disabled={date >= today}
          onClick={() => shift(7)}
          aria-label="Keyingi hafta"
        >
          <ChevronRight size={18} />
        </button>
      </div>

      {!lessons ? (
        <PageSkeleton />
      ) : lessons.length === 0 ? (
        <EmptyState
          icon={<CalendarCheck size={24} />}
          title="Bu kuni dars yo'q"
          text="Davomat jadvaldagi darslar bo'yicha olinadi. Darslarni «Jadval» bo'limida qo'shing."
        />
      ) : (
        <Section title={date === today ? "Bugungi darslar" : `${dayLabel(date).full} darslari`}>
          {lessons.map((l) => (
            <Row
              key={l.lessonId}
              chevron={!l.cancelled}
              onClick={l.cancelled ? undefined : () => navigate(`/teacher/center/${centerId}/attendance/${l.lessonId}/${l.date}`)}
              leading={
                <span className="grid h-11 w-12 place-items-center rounded-2xl bg-raised text-[13px] font-semibold tabular">
                  {l.start}
                </span>
              }
              title={l.group}
              subtitle={`${l.subject || "—"} · ${l.teacher}${l.room ? ` · ${l.room}` : ""}`}
              trailing={
                l.cancelled ? (
                  <Badge>Bekor</Badge>
                ) : l.closed ? (
                  <span className="text-right">
                    <span className="flex items-center justify-end gap-1 font-semibold tabular text-success">
                      <Lock size={13} /> {l.present}/{l.total}
                    </span>
                    {l.absent > 0 && <span className="block text-xs text-danger">{l.absent} kelmadi</span>}
                  </span>
                ) : l.codeOpen ? (
                  <Badge tone="primary">
                    <KeyRound size={12} /> Kod ochiq
                  </Badge>
                ) : l.marked > 0 ? (
                  <span className="tabular text-sm text-hint">
                    {l.marked}/{l.total}
                  </span>
                ) : (
                  <Badge tone="warning">Belgilanmagan</Badge>
                )
              }
            />
          ))}
        </Section>
      )}
      <p className="px-1 text-[13px] text-hint">
        Varaqni yopganingizda belgilanmaganlar «kelmadi» bo'ladi va ularning ota-onasiga bot xabar yuboradi.
      </p>
    </div>
  )
}

export function AttPill({ status, className }: { status?: string; className?: string }) {
  const a = status ? ATT[status as keyof typeof ATT] : undefined
  if (!a) return null
  return <span className={cn("rounded-full px-2 py-0.5 text-[12px] font-semibold", a.tone, className)}>{a.label}</span>
}

