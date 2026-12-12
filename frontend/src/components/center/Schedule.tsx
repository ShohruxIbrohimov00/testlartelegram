import { useCallback, useEffect, useMemo, useState } from "react"
import { Bell, CalendarX2, Clock, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react"
import { ActionSheet } from "@/components/ui/action-sheet"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { EmptyState, ListSkeleton } from "@/components/ui/feedback"
import { Field, Input } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { Select } from "@/components/ui/select"
import { ChipTabs, ChoiceChips } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { haptic } from "@/lib/telegram"
import { cn } from "@/lib/utils"
import { useTests } from "@/store/tests"
import type { LessonInput, LessonOcc, LessonView, ScheduleView } from "@/lib/types"

const DAY_SHORT = ["", "Du", "Se", "Cho", "Pa", "Ju", "Sha", "Ya"]
const DAY_LONG = ["", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba", "Yakshanba"]
const DURATIONS = [45, 60, 90, 120, 180]

function minutesText(m: number) {
  if (m === 0) return "O'chiq"
  if (m % 60 === 0) return `${m / 60} soat`
  return `${m} daq`
}

function durationText(m: number) {
  const h = Math.floor(m / 60)
  const r = m % 60
  if (!h) return `${r} daq`
  return r ? `${h} soat ${r} daq` : `${h} soat`
}

function dayChipLabel(i: number, date: string, day: number) {
  if (i === 0) return "Bugun"
  if (i === 1) return "Ertaga"
  return `${DAY_SHORT[day]} ${date.slice(8, 10)}`
}

function dateTitle(date: string, day: number) {
  const [, m, d] = date.split("-")
  return `${DAY_LONG[day]}, ${d}.${m}`
}

/* ================= Jadval tabi ================= */

export function ScheduleTab({ centerId }: { centerId: string }) {
  const meId = useTests((s) => s.meId)
  const [view, setView] = useState<ScheduleView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dayIdx, setDayIdx] = useState(0)
  const [mine, setMine] = useState<"all" | "mine">("all")
  const [editor, setEditor] = useState<{ key: number; lesson: LessonView | null } | null>(null)
  const [menu, setMenu] = useState<LessonOcc | null>(null)
  const [cancel, setCancel] = useState<LessonOcc | null>(null)

  const load = useCallback(() => {
    api
      .getSchedule(centerId)
      .then((v) => {
        setView(v)
        setError(null)
      })
      .catch((e) => setError(e?.message || "Xatolik"))
  }, [centerId])
  useEffect(load, [load])

  const isMine = useCallback((teacherId: string) => teacherId === meId, [meId])
  const hasMine = useMemo(() => !!view?.lessons.some((l) => isMine(l.teacherId)), [view, isMine])

  if (error) return <EmptyState icon={<CalendarX2 size={24} />} title="Jadval yuklanmadi" text={error} />
  if (!view) return <ListSkeleton rows={4} />

  const day = view.days[dayIdx]
  const items = day.items.filter((o) => mine === "all" || isMine(o.teacherId))
  const lessons = view.lessons.filter((l) => mine === "all" || isMine(l.teacherId))
  const canAdd = view.groups.length > 0

  const restore = async (o: LessonOcc) => {
    try {
      await api.cancelLesson(centerId, o.lessonId, day.date, "", true)
      haptic.success()
      toast.success("Dars qaytarildi", "Guruhga xabar yuborildi")
      load()
    } catch (e) {
      toast.error("Qaytarib bo'lmadi", (e as Error)?.message)
    }
  }

  return (
    <div className="space-y-3">
      {hasMine && (
        <ChipTabs
          value={mine}
          onChange={setMine}
          items={[
            { value: "all", label: "Hamma darslar" },
            { value: "mine", label: "Mening darslarim" },
          ]}
        />
      )}

      <DayStrip days={view.days} value={dayIdx} onChange={setDayIdx} />

      <Section title={dateTitle(day.date, day.day)}>
        {items.length === 0 ? (
          <p className="px-4 py-5 text-center text-sm text-hint">Bu kuni dars yo'q</p>
        ) : (
          items.map((o) => (
            <OccRow
              key={o.lessonId}
              occ={o}
              onClick={o.canEdit && !o.past ? () => setMenu(o) : undefined}
            />
          ))
        )}
      </Section>

      {lessons.length > 0 && <WeekGrid lessons={lessons} onEdit={(l) => setEditor({ key: Date.now(), lesson: l })} />}
      <Section
        className={cn(lessons.length > 0 && "lg:hidden")}
        title="Haftalik jadval"
        footer={
          canAdd
            ? "Dars har hafta tanlangan kunlarda takrorlanadi. Jadval o'zgarsa — guruhga yangi jadval yuboriladi."
            : "Darslarni guruh o'qituvchisi yoki markaz admini qo'shadi."
        }
      >
        {lessons.length === 0 ? (
          <p className="px-4 py-5 text-center text-sm text-hint">Hali dars qo'shilmagan</p>
        ) : (
          lessons.map((l) => (
            <Row
              key={l.id}
              onClick={l.canEdit ? () => setEditor({ key: Date.now(), lesson: l }) : undefined}
              leading={<TimeBox start={l.start} end={l.end} />}
              title={l.group}
              subtitle={[l.days.map((d) => DAY_SHORT[d]).join(", "), l.teacher, l.room].filter(Boolean).join(" · ")}
              trailing={l.canEdit ? <Pencil size={16} className="text-hint/70" /> : undefined}
            />
          ))
        )}
      </Section>

      {canAdd && (
        <Button size="lg" variant="secondary" onClick={() => setEditor({ key: Date.now(), lesson: null })}>
          <Plus size={18} /> Dars qo'shish
        </Button>
      )}

      <RemindSettings view={view} centerId={centerId} onChanged={load} />

      <LessonEditor
        key={editor?.key ?? 0}
        open={!!editor}
        lesson={editor?.lesson ?? null}
        groups={view.groups}
        centerId={centerId}
        onClose={() => setEditor(null)}
        onSaved={load}
      />
      <ActionSheet
        open={!!menu}
        onClose={() => setMenu(null)}
        title={menu ? `${menu.group} · ${menu.start}–${menu.end}` : undefined}
        actions={[
          {
            label: "Shu kungi darsni bekor qilish",
            icon: <CalendarX2 size={18} />,
            danger: true,
            hidden: !menu || menu.cancelled,
            onSelect: () => menu && setCancel(menu),
          },
          {
            label: "Darsni qaytarish",
            icon: <RotateCcw size={18} />,
            hidden: !menu || !menu.cancelled,
            onSelect: () => menu && void restore(menu),
          },
          {
            label: "Jadvalni tahrirlash",
            icon: <Pencil size={18} />,
            onSelect: () => {
              const l = view.lessons.find((x) => x.id === menu?.lessonId)
              if (l) setEditor({ key: Date.now(), lesson: l })
            },
          },
        ]}
      />
      <CancelSheet
        key={cancel ? `${cancel.lessonId}-${day.date}` : "none"}
        occ={cancel}
        date={day.date}
        centerId={centerId}
        onClose={() => setCancel(null)}
        onDone={load}
      />
    </div>
  )
}

function DayStrip({
  days,
  value,
  onChange,
}: {
  days: ScheduleView["days"]
  value: number
  onChange: (i: number) => void
}) {
  return (
    <div role="tablist" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
      {days.map((d, i) => {
        const on = i === value
        const active = d.items.filter((o) => !o.cancelled).length
        return (
          <button
            key={d.date}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => {
              if (!on) haptic.select()
              onChange(i)
            }}
            className={cn(
              "flex h-14 min-w-[64px] shrink-0 flex-col items-center justify-center rounded-2xl px-3 transition-colors",
              on ? "bg-ink text-paper" : "bg-card text-ink shadow-card",
            )}
          >
            <span className="text-[13px] font-semibold">{dayChipLabel(i, d.date, d.day)}</span>
            <span className={cn("tabular text-xs", on ? "opacity-70" : "text-hint")}>
              {active ? `${active} dars` : "—"}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** Kompyuterda: hafta kunlari ustunlarda, darslar vaqt bo'yicha */
function WeekGrid({ lessons, onEdit }: { lessons: LessonView[]; onEdit: (l: LessonView) => void }) {
  return (
    <section className="hidden lg:block">
      <h2 className="px-1 pb-2 text-[13px] font-semibold text-hint">Haftalik jadval</h2>
      <div className="grid grid-cols-7 divide-x divide-line overflow-hidden rounded-card bg-card shadow-card">
        {[1, 2, 3, 4, 5, 6, 7].map((d) => {
          const list = lessons.filter((l) => l.days.includes(d)).sort((a, b) => a.start.localeCompare(b.start))
          return (
            <div key={d} className="min-w-0">
              <h3 className="truncate border-b border-line px-3 py-2.5 text-[14px] font-semibold">{DAY_LONG[d]}</h3>
              <div className="min-h-[180px] space-y-2 p-2">
                {list.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    disabled={!l.canEdit}
                    onClick={() => onEdit(l)}
                    className="block w-full rounded-xl bg-pen-soft p-2.5 text-left transition enabled:hover:ring-2 enabled:hover:ring-pen/40"
                  >
                    <span className="tabular block text-[13px] font-semibold text-pen">
                      {l.start}–{l.end}
                    </span>
                    <span className="mt-0.5 block break-words text-[14px] font-semibold leading-snug">{l.group}</span>
                    <span className="mt-0.5 block break-words text-[12px] leading-snug text-hint">{[l.teacher, l.room].filter(Boolean).join(", ")}</span>
                  </button>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function TimeBox({ start, end, dim }: { start: string; end: string; dim?: boolean }) {
  return (
    <span
      className={cn(
        "tabular flex h-11 w-[52px] flex-col items-center justify-center rounded-xl bg-pen-soft leading-tight text-pen",
        dim && "bg-raised text-hint",
      )}
    >
      <span className="text-[15px] font-bold">{start}</span>
      <span className="text-[11px] opacity-80">{end}</span>
    </span>
  )
}

function OccRow({ occ, onClick }: { occ: LessonOcc; onClick?: () => void }) {
  const dim = occ.cancelled || occ.past
  return (
    <Row
      onClick={onClick}
      leading={<TimeBox start={occ.start} end={occ.end} dim={dim} />}
      title={<span className={cn(occ.cancelled && "text-hint line-through")}>{occ.group}</span>}
      subtitle={
        occ.cancelled
          ? `Bekor qilindi${occ.reason ? ` · ${occ.reason}` : ""}`
          : [occ.subject, occ.teacher, occ.room].filter(Boolean).join(" · ")
      }
      trailing={
        occ.cancelled ? (
          <Badge tone="danger">Bekor</Badge>
        ) : occ.now ? (
          <Badge tone="success" dot>
            Hozir
          </Badge>
        ) : occ.past ? (
          <Badge>O'tdi</Badge>
        ) : undefined
      }
    />
  )
}

/* ---------------- Eslatma ---------------- */

function RemindSettings({ view, centerId, onChanged }: { view: ScheduleView; centerId: string; onChanged: () => void }) {
  const [busy, setBusy] = useState(false)
  if (!view.canSettings)
    return (
      <p className="flex items-center gap-2 px-1 text-[13px] text-hint">
        <Bell size={15} />
        {view.remindMin
          ? `Har darsdan ${minutesText(view.remindMin)} oldin guruhga va o'qituvchiga eslatma boradi.`
          : "Dars eslatmalari o'chirilgan."}
      </p>
    )
  return (
    <Section
      title="Darsdan oldin eslatma"
      footer="Bot sinf guruhiga va o'qituvchiga shaxsan eslatadi. Bekor qilingan darsga eslatma bormaydi."
    >
      <div className={cn("p-4", busy && "pointer-events-none opacity-60")}>
        <ChoiceChips
          options={view.remindChoices}
          value={view.remindMin}
          render={(m) => (m === 0 ? "O'chiq" : `${minutesText(m)} oldin`)}
          onChange={async (m) => {
            if (m === view.remindMin) return
            setBusy(true)
            try {
              await api.setLessonRemind(centerId, m)
              toast.success(m ? `Eslatma: ${minutesText(m)} oldin` : "Eslatmalar o'chirildi")
              onChanged()
            } catch (e) {
              toast.error("Saqlab bo'lmadi", (e as Error)?.message)
            } finally {
              setBusy(false)
            }
          }}
        />
      </div>
    </Section>
  )
}

/* ---------------- Dars qo'shish / tahrirlash ---------------- */

function LessonEditor({
  open,
  lesson,
  groups,
  centerId,
  onClose,
  onSaved,
}: {
  open: boolean
  lesson: LessonView | null
  groups: ScheduleView["groups"]
  centerId: string
  onClose: () => void
  onSaved: () => void
}) {
  const [f, setF] = useState<LessonInput>(
    lesson
      ? { groupId: lesson.groupId, days: lesson.days, start: lesson.start, durationMin: lesson.durationMin, room: lesson.room ?? "", note: lesson.note ?? "" }
      : { groupId: groups.length === 1 ? groups[0].id : "", days: [], start: "15:00", durationMin: 90, room: "", note: "" },
  )
  const [busy, setBusy] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const set = (p: Partial<LessonInput>) => setF((x) => ({ ...x, ...p }))
  const toggleDay = (d: number) => {
    haptic.select()
    set({ days: f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d].sort() })
  }
  const durations = DURATIONS.includes(f.durationMin) ? DURATIONS : [...DURATIONS, f.durationMin].sort((a, b) => a - b)
  const ok = !!f.groupId && f.days.length > 0 && /^\d{2}:\d{2}$/.test(f.start)

  // Tahrirlanayotgan dars guruhi ro'yxatda bo'lmasa ham (masalan, boshqa o'qituvchi guruhi) ko'rinsin
  const options = groups.map((g) => ({ value: g.id, label: g.name, hint: g.subject || undefined }))
  if (lesson && !options.some((o) => o.value === lesson.groupId))
    options.unshift({ value: lesson.groupId, label: lesson.group, hint: lesson.subject || undefined })

  const save = async () => {
    setBusy(true)
    try {
      if (lesson) await api.updateLesson(centerId, lesson.id, f)
      else await api.createLesson(centerId, f)
      haptic.success()
      toast.success(lesson ? "Jadval yangilandi" : "Dars qo'shildi", "Guruhga jadval yuborildi")
      onClose()
      onSaved()
    } catch (e) {
      toast.error("Saqlab bo'lmadi", (e as Error)?.message)
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    if (!lesson) return
    setBusy(true)
    try {
      await api.deleteLesson(centerId, lesson.id)
      toast.success("Dars jadvaldan o'chirildi")
      onClose()
      onSaved()
    } catch (e) {
      toast.error("O'chirib bo'lmadi", (e as Error)?.message)
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={lesson ? "Darsni tahrirlash" : "Yangi dars"}
      footer={
        <div className="flex gap-2">
          {lesson && (
            <Button
              size="lg"
              variant="quiet"
              className={cn("w-auto px-4", confirmDel && "text-danger")}
              disabled={busy}
              onClick={() => (confirmDel ? remove() : setConfirmDel(true))}
            >
              <Trash2 size={18} /> {confirmDel ? "Rostdan o'chirish" : "O'chirish"}
            </Button>
          )}
          <Button size="lg" className="flex-1" disabled={!ok} loading={busy} onClick={save}>
            Saqlash
          </Button>
        </div>
      }
    >
      <div className="space-y-4 pb-2">
        <Field label="Guruh">
          <Select value={f.groupId} onChange={(v) => set({ groupId: v })} options={options} title="Guruh" placeholder="Guruhni tanlang" />
        </Field>

        <Field label="Hafta kunlari">
          <div className="grid grid-cols-7 gap-1.5">
            {[1, 2, 3, 4, 5, 6, 7].map((d) => {
              const on = f.days.includes(d)
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleDay(d)}
                  className={cn(
                    "h-11 rounded-xl border text-sm font-semibold transition active:scale-95",
                    on ? "border-pen bg-pen text-primary-fg" : "border-line bg-card text-ink",
                  )}
                >
                  {DAY_SHORT[d]}
                </button>
              )
            })}
          </div>
        </Field>

        <Field label="Boshlanishi (Toshkent vaqti)">
          <div className="relative">
            <Clock size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-hint" />
            <Input type="time" value={f.start} onChange={(e) => set({ start: e.target.value })} className="pl-11" />
          </div>
        </Field>

        <Field label="Davomiyligi">
          <ChoiceChips options={durations} value={f.durationMin} onChange={(v) => set({ durationMin: v })} render={durationText} />
        </Field>

        <Field label="Xona (ixtiyoriy)">
          <Input value={f.room} onChange={(e) => set({ room: e.target.value })} placeholder="Masalan: 2-xona" maxLength={30} />
        </Field>

        <Field label="Eslatmaga izoh (ixtiyoriy)">
          <Input
            value={f.note}
            onChange={(e) => set({ note: e.target.value })}
            placeholder="Masalan: daftarlarni olib keling"
            maxLength={120}
          />
        </Field>
      </div>
    </Sheet>
  )
}

/* ---------------- Bekor qilish ---------------- */

const REASONS = ["O'qituvchi kasal", "Bayram kuni", "Xona band", "Ko'chirildi"]

function CancelSheet({
  occ,
  date,
  centerId,
  onClose,
  onDone,
}: {
  occ: LessonOcc | null
  date: string
  centerId: string
  onClose: () => void
  onDone: () => void
}) {
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  return (
    <Sheet
      open={!!occ}
      onClose={onClose}
      title="Darsni bekor qilish"
      description={occ ? `${occ.group} · ${date.slice(8, 10)}.${date.slice(5, 7)} ${occ.start}–${occ.end}. Guruhga darhol xabar boradi.` : undefined}
      footer={
        <Button
          size="lg"
          variant="danger"
          loading={busy}
          onClick={async () => {
            if (!occ) return
            setBusy(true)
            try {
              await api.cancelLesson(centerId, occ.lessonId, date, reason.trim())
              haptic.success()
              toast.success("Dars bekor qilindi", "Guruhga xabar yuborildi")
              onClose()
              onDone()
            } catch (e) {
              toast.error("Bekor qilib bo'lmadi", (e as Error)?.message)
              setBusy(false)
            }
          }}
        >
          <CalendarX2 size={18} /> Bekor qilish
        </Button>
      }
    >
      <div className="space-y-3 pb-2">
        <Field label="Sabab (ixtiyoriy)">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Sababini yozing" maxLength={200} />
        </Field>
        <div className="flex flex-wrap gap-2">
          {REASONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => {
                haptic.select()
                setReason(r)
              }}
              className="h-9 rounded-full bg-raised px-3.5 text-sm font-medium text-ink active:scale-95"
            >
              {r}
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  )
}
