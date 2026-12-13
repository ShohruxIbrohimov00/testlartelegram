import { useState, type ReactNode } from "react"
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from "lucide-react"
import { Wheel } from "@/components/ui/wheel"
import { inputClass } from "@/components/ui/input"
import { haptic } from "@/lib/telegram"
import { cn } from "@/lib/utils"
import { DAY_SHORT, MONTH_NAMES, isoDay, ymd } from "@/lib/week"

/*
 * Vaqt va sana maydonlari. Brauzerning o'z maydonlari telefon tiliga qarab "2:00 PM" yoki "12/31/2026"
 * ko'rsatadi, shuning uchun ilovada faqat shular ishlatiladi: 24 soat, kun.oy.yil, hafta dushanbadan.
 */

const two = (n: number) => String(n).padStart(2, "0")

function FieldButton({ icon, open, invalid, onClick, children }: { icon: ReactNode; open: boolean; invalid?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-invalid={invalid}
      onClick={() => {
        haptic.tap()
        onClick()
      }}
      className={cn(inputClass, "flex h-12 min-w-0 items-center gap-2.5 text-left font-semibold tabular-nums", open && "border-pen bg-card")}
    >
      <span className="shrink-0 text-hint">{icon}</span>
      <span className="truncate">{children}</span>
    </button>
  )
}

function TimeWheels({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [h, m] = (value || "14:00").split(":").map(Number)
  return (
    <div className="flex items-center gap-2">
      <Wheel className="flex-1" label="Soat" min={0} max={23} value={h} render={two} onChange={(v) => onChange(`${two(v)}:${two(m)}`)} />
      <span className="text-[22px] font-bold">:</span>
      <Wheel className="flex-1" label="Daqiqa" min={0} max={59} value={m} render={two} onChange={(v) => onChange(`${two(h)}:${two(v)}`)} />
    </div>
  )
}

/** Oy taqvimi. value va onChange — "YYYY-MM-DD" */
function Month({ value, onChange, min }: { value: string; onChange: (v: string) => void; min?: string }) {
  const [at, setAt] = useState(() => {
    const d = value ? new Date(`${value}T00:00`) : new Date()
    return { y: d.getFullYear(), m: d.getMonth() }
  })
  const lead = isoDay(new Date(at.y, at.m, 1)) - 1
  const count = new Date(at.y, at.m + 1, 0).getDate()
  const today = ymd(new Date())
  const go = (n: number) => {
    const d = new Date(at.y, at.m + n, 1)
    setAt({ y: d.getFullYear(), m: d.getMonth() })
  }
  const arrow = "grid h-9 w-9 place-items-center rounded-full bg-raised text-hint hover:text-ink"
  return (
    <div className="rounded-2xl border border-line p-3">
      <div className="flex items-center justify-between">
        <button type="button" aria-label="Oldingi oy" className={arrow} onClick={() => go(-1)}>
          <ChevronLeft size={18} />
        </button>
        <span className="text-[15px] font-bold capitalize">{`${MONTH_NAMES[at.m]} ${at.y}`}</span>
        <button type="button" aria-label="Keyingi oy" className={arrow} onClick={() => go(1)}>
          <ChevronRight size={18} />
        </button>
      </div>
      <div className="mt-2 grid grid-cols-7 gap-1">
        {DAY_SHORT.slice(1).map((x) => (
          <span key={x} className="text-center text-[11.5px] font-semibold text-hint">
            {x}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`e${i}`} />
        ))}
        {Array.from({ length: count }, (_, i) => {
          const day = `${at.y}-${two(at.m + 1)}-${two(i + 1)}`
          const on = day === value
          return (
            <button
              key={day}
              type="button"
              aria-pressed={on}
              disabled={!!min && day < min}
              onClick={() => {
                haptic.select()
                onChange(day)
              }}
              className={cn(
                "grid h-10 place-items-center rounded-xl text-[15px] font-semibold tabular-nums transition-colors disabled:opacity-30",
                on ? "bg-pen text-primary-fg" : day === today ? "bg-pen-soft text-pen" : "hover:bg-raised",
              )}
            >
              {i + 1}
            </button>
          )
        })}
      </div>
    </div>
  )
}

const dateLabel = (v: string) => (v ? v.split("-").reverse().join(".") : "Sanani tanlang")

/** Soat: "HH:MM" (24 soat) */
export function TimeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="space-y-2">
      <FieldButton icon={<Clock size={18} />} open={open} onClick={() => setOpen(!open)}>
        {value || "Vaqtni tanlang"}
      </FieldButton>
      {open && <TimeWheels value={value} onChange={onChange} />}
    </div>
  )
}

/** Sana: qiymati "YYYY-MM-DD", ko'rinishi 31.12.2026 */
export function DateInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="space-y-2">
      <FieldButton icon={<CalendarDays size={18} />} open={open} onClick={() => setOpen(!open)}>
        {dateLabel(value)}
      </FieldButton>
      {open && (
        <Month
          value={value}
          onChange={(v) => {
            onChange(v)
            setOpen(false)
          }}
        />
      )}
    </div>
  )
}

/** Sana va soat: qiymati "YYYY-MM-DDTHH:MM" (qurilma vaqti). O'tgan kunlar tanlanmaydi. */
export function DateTimeInput({ value, onChange, invalid }: { value: string; onChange: (v: string) => void; invalid?: boolean }) {
  const [open, setOpen] = useState<"" | "date" | "time">("")
  const [date = "", time = "14:00"] = value.split("T")
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[1.4fr_1fr] gap-2">
        <FieldButton icon={<CalendarDays size={18} />} open={open === "date"} invalid={invalid} onClick={() => setOpen(open === "date" ? "" : "date")}>
          {dateLabel(date)}
        </FieldButton>
        <FieldButton icon={<Clock size={18} />} open={open === "time"} invalid={invalid} onClick={() => setOpen(open === "time" ? "" : "time")}>
          {time}
        </FieldButton>
      </div>
      {open === "date" && (
        <Month
          value={date}
          min={ymd(new Date())}
          onChange={(v) => {
            onChange(`${v}T${time}`)
            setOpen("time")
          }}
        />
      )}
      {open === "time" && <TimeWheels value={time} onChange={(v) => onChange(`${date || ymd(new Date())}T${v}`)} />}
    </div>
  )
}
