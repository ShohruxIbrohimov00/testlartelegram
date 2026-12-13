import { useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Ban, BookOpen, CalendarPlus, ClipboardList, Clock, Megaphone, Plus, RotateCcw, Trash2, Upload } from "lucide-react"
import { BookCard, BookTaskSheet, BookUploadSheet } from "@/components/book/BookKit"
import { DayPicker } from "@/components/course/DayPicker"
import { HomeworkRow, TAG_LABEL, TagPill, WeekBoard, openHomework, type WeekItem } from "@/components/course/HubKit"
import { StatusBadge } from "@/components/StatusBadge"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/feedback"
import { Field, Input, SearchInput } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { ChoiceChips } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { TimeInput } from "@/components/ui/datetime"
import * as api from "@/lib/api"
import { libraryOnly } from "@/lib/library"
import { matches } from "@/lib/search"
import { teacherTestHref } from "@/lib/testHref"
import type { BookView, CourseHub, CourseSlot, CourseStep } from "@/lib/types"
import { DAY_SHORT, dayText } from "@/lib/week"
import { useDraft, type DraftData } from "@/store/draft"
import { useMyGroups, useMyTests } from "@/store/teacherData"

const REMIND = [0, 15, 30, 60, 120]
const DURATIONS = [45, 60, 80, 90, 120, 180]

export function slotText(s: CourseSlot) {
  const [h, m] = s.start.split(":").map(Number)
  const end = h * 60 + m + s.durationMin
  return `${s.start}–${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`
}

// ---------- Jadval ----------

export function ScheduleTab({ courseId, hub, onHub }: { courseId: string; hub: CourseHub; onHub: (h: CourseHub) => void }) {
  const [edit, setEdit] = useState<{ slot: CourseSlot; index: number } | null>(null)
  const [pick, setPick] = useState<WeekItem | null>(null)
  const [busy, setBusy] = useState(false)
  const slots = hub.schedule

  const save = async (lessons: CourseSlot[], remindMin: number, notify: boolean, msg: string, teacherMin = hub.teacherMin) => {
    setBusy(true)
    try {
      onHub(await api.saveCourseSchedule(courseId, { lessons, remindMin, teacherMin, notify }))
      toast.success(msg)
      return true
    } catch (e) {
      toast.error("Saqlanmadi", (e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }
  const create = () => setEdit({ slot: { id: "", days: slots.length ? [] : [1, 3, 5], start: "14:00", durationMin: 90 }, index: -1 })

  return (
    <div className="space-y-5">
      <WeekBoard lessons={hub.lessons} onPick={(o) => o.endAt > Date.now() && setPick(o)} empty="Jadval hali tuzilmagan" />
      {slots.length === 0 ? (
        <EmptyState
          icon={<CalendarPlus size={24} />}
          title="Dars kunlarini belgilang"
          text="Masalan: dushanba, chorshanba, juma 14:00. Shundan keyin vazifa muddati keyingi dars kuniga o'zi qo'yiladi va guruhga darsdan oldin eslatma boradi."
          action={
            <Button onClick={create}>
              <Plus size={17} /> Dars vaqtini qo'shish
            </Button>
          }
        />
      ) : (
        <>
          <Section title="Haftalik jadval">
            {slots.map((s, i) => (
              <Row
                key={s.id}
                chevron
                onClick={() => setEdit({ slot: s, index: i })}
                leading={
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
                    <Clock size={18} />
                  </span>
                }
                title={`${s.days.map((d) => DAY_SHORT[d]).join(", ")} · ${slotText(s)}`}
                subtitle={[s.room, s.note].filter(Boolean).join(" · ") || `${s.durationMin} daqiqa`}
              />
            ))}
          </Section>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={create}>
              <Plus size={17} /> Dars vaqti
            </Button>
            <Button variant="quiet" loading={busy} onClick={() => void save(slots, hub.remindMin, true, "Jadval guruhga yuborildi")}>
              <Megaphone size={17} /> Guruhga yuborish
            </Button>
          </div>
          <Field label="Darsdan oldin guruhga eslatma">
            <ChoiceChips
              options={REMIND}
              value={hub.remindMin}
              onChange={(v) => void save(slots, v, false, v ? "Eslatma saqlandi" : "Eslatma o'chirildi")}
              render={(v) => (v === 0 ? "Yo'q" : v < 60 ? `${v} daqiqa` : `${v / 60} soat`)}
            />
          </Field>
          <Field label="O'zimga shaxsiy eslatma" hint="Bot sizga darsdan oldin va har kuni ertalab bugungi darslar ro'yxatini yozadi">
            <ChoiceChips
              options={REMIND}
              value={hub.teacherMin}
              onChange={(v) => void save(slots, hub.remindMin, false, v ? "Eslatma saqlandi" : "Eslatma o'chirildi", v)}
              render={(v) => (v === 0 ? "Yo'q" : v < 60 ? `${v} daqiqa` : `${v / 60} soat`)}
            />
          </Field>
        </>
      )}

      <SlotSheet
        value={edit}
        busy={busy}
        onClose={() => setEdit(null)}
        onSave={async (s) => {
          const next = [...slots]
          if (edit!.index < 0) next.push(s)
          else next[edit!.index] = s
          if (await save(next, hub.remindMin, false, "Jadval saqlandi")) setEdit(null)
        }}
        onDelete={async () => {
          if (await save(slots.filter((_, i) => i !== edit!.index), hub.remindMin, false, "Dars vaqti olib tashlandi")) setEdit(null)
        }}
      />
      <LessonSheet courseId={courseId} o={pick} onClose={() => setPick(null)} onHub={onHub} />
    </div>
  )
}

function SlotSheet({
  value,
  busy,
  onClose,
  onSave,
  onDelete,
}: {
  value: { slot: CourseSlot; index: number } | null
  busy: boolean
  onClose: () => void
  onSave: (s: CourseSlot) => void
  onDelete: () => void
}) {
  const [s, setS] = useState<CourseSlot>({ id: "", days: [], start: "14:00", durationMin: 90 })
  const [old, setOld] = useState(false)
  useEffect(() => {
    if (!value) return
    setS(value.slot)
    setOld(value.index >= 0)
  }, [value])
  const durations = DURATIONS.includes(s.durationMin) ? DURATIONS : [...DURATIONS, s.durationMin].sort((a, b) => a - b)
  return (
    <Sheet
      open={!!value}
      onClose={() => !busy && onClose()}
      title={old ? "Dars vaqti" : "Yangi dars vaqti"}
      footer={
        <div className="flex gap-2">
          {old && (
            <Button size="lg" variant="danger-soft" className="w-auto px-4" aria-label="Olib tashlash" disabled={busy} onClick={onDelete}>
              <Trash2 size={18} />
            </Button>
          )}
          <Button size="lg" className="flex-1" loading={busy} disabled={!s.days.length || !s.start} onClick={() => onSave(s)}>
            Saqlash
          </Button>
        </div>
      }
    >
      <div className="space-y-5 pb-2">
        <Field label="Hafta kunlari">
          <DayPicker value={s.days} onChange={(days) => setS({ ...s, days })} />
        </Field>
        <Field label="Boshlanishi">
          <TimeInput value={s.start} onChange={(start) => setS({ ...s, start })} />
        </Field>
        <Field label="Davomiyligi">
          <ChoiceChips options={durations} value={s.durationMin} onChange={(durationMin) => setS({ ...s, durationMin })} render={(v) => `${v} daq`} />
        </Field>
        <Field label="Joyi (ixtiyoriy)">
          <Input value={s.room ?? ""} maxLength={30} placeholder="Masalan: 3-xona yoki onlayn" onChange={(e) => setS({ ...s, room: e.target.value })} />
        </Field>
        <Field label="Izoh yoki dars havolasi (ixtiyoriy)" hint="Zoom, Google Meet yoki Telegram efir havolasini qo'ysangiz, o'quvchida «Darsga kirish» bo'lib chiqadi">
          <Input value={s.note ?? ""} maxLength={120} placeholder="https://" onChange={(e) => setS({ ...s, note: e.target.value })} />
        </Field>
      </div>
    </Sheet>
  )
}

/** Bitta kundagi dars: bekor qilish yoki tiklash */
function LessonSheet({ courseId, o, onClose, onHub }: { courseId: string; o: WeekItem | null; onClose: () => void; onHub: (h: CourseHub) => void }) {
  const [last, setLast] = useState<WeekItem | null>(null)
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!o) return
    setLast(o)
    setReason("")
  }, [o])
  if (!last) return null
  const go = async () => {
    setBusy(true)
    try {
      onHub(await api.cancelCourseLesson(courseId, { lessonId: last.lessonId, date: last.date, reason: reason.trim(), undo: !!last.cancelled }))
      toast.success(last.cancelled ? "Dars tiklandi" : "Dars bekor qilindi", "Guruhga xabar yuborildi")
      onClose()
    } catch (e) {
      toast.error("Bo'lmadi", (e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={!!o}
      onClose={() => !busy && onClose()}
      title={`${dayText(last.at)}, ${last.start}–${last.end}`}
      description={last.center ? "Bu dars o'quv markaz jadvalidan. Uni markaz sahifasida o'zgartirasiz." : undefined}
      footer={
        last.center ? undefined : (
          <Button size="lg" variant={last.cancelled ? "primary" : "danger-soft"} loading={busy} onClick={go}>
            {last.cancelled ? <RotateCcw size={18} /> : <Ban size={18} />} {last.cancelled ? "Darsni tiklash" : "Shu kungi darsni bekor qilish"}
          </Button>
        )
      }
    >
      {!last.center &&
        (last.cancelled ? (
          <p className="pb-2 text-[14.5px] text-hint">Bekor qilingan{last.reason ? `: ${last.reason}` : "."} Tiklasangiz, guruhga «dars bo'ladi» degan xabar boradi.</p>
        ) : (
          <Field label="Sababi (ixtiyoriy)" hint="Faqat shu kungi dars bekor bo'ladi, keyingi haftalar o'zgarmaydi. Guruhga xabar boradi.">
            <Input value={reason} maxLength={200} placeholder="Masalan: bayram kuni" onChange={(e) => setReason(e.target.value)} />
          </Field>
        ))}
    </Sheet>
  )
}

// ---------- Kitob va vazifalar ----------

export function HomeworkTab({ hub, onReload }: { hub: CourseHub; onReload: () => void }) {
  const navigate = useNavigate()
  const groups = useMyGroups()
  const chats = useMemo(() => groups.filter((g) => hub.chats.some((c) => c.id === g.id)), [groups, hub.chats])
  const [upload, setUpload] = useState(false)
  const [choose, setChoose] = useState(false)
  const [task, setTask] = useState<BookView | null>(null)
  const [taskOpen, setTaskOpen] = useState(false)
  const ready = hub.books.filter((b) => b.ready)
  const open = openHomework(hub.books)
  const past = hub.books
    .flatMap((book) => book.tasks.map((t) => ({ book, task: t })))
    .filter((h) => !open.some((x) => x.task.id === h.task.id && x.book.id === h.book.id))
    .sort((a, b) => b.task.at - a.task.at)
  const give = (b: BookView) => {
    setChoose(false)
    setTask(b)
    setTaskOpen(true)
  }
  const href = (b: BookView, page: number) => `/book/${b.id}?page=${page}`

  return (
    <div className="space-y-5">
      {hub.books.length === 0 ? (
        <EmptyState
          icon={<BookOpen size={24} />}
          title="Kurs kitobi hali yo'q"
          text="Darslikni yuklang: o'quvchilar uni ilova ichida o'qiydi, siz betlarini belgilab uyga vazifa berasiz."
          action={
            <Button onClick={() => setUpload(true)}>
              <Upload size={17} /> Kitob yuklash
            </Button>
          }
        />
      ) : (
        <>
          <Section
            title="Uyga vazifalar"
            action={
              <button type="button" disabled={!ready.length} onClick={() => (ready.length === 1 ? give(ready[0]) : setChoose(true))} className="flex items-center gap-1 text-[13.5px] font-semibold text-pen disabled:opacity-40">
                <Plus size={16} /> Vazifa berish
              </button>
            }
          >
            {open.length ? (
              open.map((h) => <HomeworkRow key={`${h.book.id}-${h.task.id}`} h={h} onClick={() => navigate(href(h.book, h.task.from))} />)
            ) : (
              <p className="px-4 py-4 text-[14px] text-hint">Hozir ochiq vazifa yo'q. Muddat keyingi dars kuniga o'zi qo'yiladi.</p>
            )}
          </Section>
          <section className="space-y-2">
            <div className="flex items-end justify-between px-1">
              <h2 className="text-[13px] font-semibold text-hint">Kurs kitoblari</h2>
              <button type="button" onClick={() => setUpload(true)} className="flex items-center gap-1 text-[13.5px] font-semibold text-pen">
                <Plus size={16} /> Kitob
              </button>
            </div>
            <div className="grid gap-3 md:grid-cols-[repeat(auto-fill,minmax(330px,1fr))]">
              {hub.books.map((b) => (
                <BookCard key={b.id} b={b} onClick={() => navigate(`/teacher/books/${b.id}`)} />
              ))}
            </div>
          </section>
          {past.length > 0 && (
            <Section title="O'tgan vazifalar">
              {past.slice(0, 10).map((h) => (
                <HomeworkRow key={`${h.book.id}-${h.task.id}`} h={h} onClick={() => navigate(href(h.book, h.task.from))} />
              ))}
            </Section>
          )}
        </>
      )}

      <Sheet open={choose} onClose={() => setChoose(false)} title="Qaysi kitobdan?">
        <div className="space-y-3 pb-2">
          {ready.map((b) => (
            <BookCard key={b.id} b={b} onClick={() => give(b)} />
          ))}
        </div>
      </Sheet>
      {task && (
        <BookTaskSheet
          open={taskOpen}
          onClose={() => setTaskOpen(false)}
          book={task}
          defaultPage={Math.min(task.total, Math.max(0, ...task.tasks.map((t) => t.to)) + 1)}
          onSaved={() => {
            setTaskOpen(false)
            onReload()
          }}
        />
      )}
      <BookUploadSheet
        open={upload}
        onClose={() => setUpload(false)}
        groups={chats}
        preset={chats}
        onDone={() => {
          setUpload(false)
          onReload()
        }}
      />
    </div>
  )
}

// ---------- Imtihonlar va testlar ----------

export function ExamsTab({ hub, steps, course, onNew }: { hub: CourseHub; steps: CourseStep[]; course: DraftData["course"]; onNew: () => void }) {
  const navigate = useNavigate()
  const tests = useMyTests()
  const [q, setQ] = useState("")
  const inSteps = new Set(steps.map((s) => s.testId).filter(Boolean))
  // Imtihon — vaqti belgilangan test, jonli musobaqa yoki DTM/SAT/IELTS kabi bosqichli test. Flashcard bu yerga kirmaydi.
  const list = tests.filter((t) => t.mode !== "cards" && !inSteps.has(t.id) && !libraryOnly(t) && t.groupIds.some((g) => hub.chats.some((c) => c.id === g)))
  const exams = steps.filter((s) => s.tag && s.tag !== "solution")
  const order = { active: 0, scheduled: 1, draft: 2, finished: 3 }
  const sorted = list.filter((t) => matches(q, t.title, t.subject, t.format)).sort((a, b) => order[a.status] - order[b.status])
  return (
    <div className="space-y-5">
      {exams.length > 0 && (
        <Section title="Dasturdagi imtihonlar" footer="Dastur bo'limida bosqichni ochib, turini o'zgartirasiz.">
          {exams.map((s) => (
            <Row key={s.id} title={s.title} subtitle={s.tag ? TAG_LABEL[s.tag] : undefined} trailing={<TagPill tag={s.tag} />} />
          ))}
        </Section>
      )}
      {list.length === 0 ? (
        <EmptyState
          icon={<ClipboardList size={24} />}
          title="Kursda hali imtihon o'tkazilmagan"
          text="Vaqti belgilangan test, jonli musobaqa yoki DTM, SAT, IELTS formatidagi imtihon o'tkazing. Natijasi Natijalar bo'limiga tushadi."
          action={
            <Button onClick={onNew}>
              <Plus size={17} /> Imtihon tuzish
            </Button>
          }
        />
      ) : (
        <>
          {list.length > 4 && <SearchInput value={q} onChange={setQ} placeholder="Imtihon nomi" />}
          <Section
            title="Kurs imtihonlari"
            action={
              <button type="button" onClick={onNew} className="flex items-center gap-1 text-[13.5px] font-semibold text-pen">
                <Plus size={16} /> Yangi imtihon
              </button>
            }
          >
            {sorted.length === 0 && <p className="px-4 py-4 text-[14px] text-hint">«{q.trim()}» bo'yicha imtihon topilmadi.</p>}
            {sorted.slice(0, 40).map((t) => {
              // teacherTestHref qoralamani tahrirga yuklaydi — faqat bosilganda chaqiriladi
              const can = t.status !== "scheduled"
              return (
                <Row
                  key={t.id}
                  chevron={can}
                  onClick={
                    can
                      ? () => {
                          const href = teacherTestHref(t) ?? "/teacher/library"
                          if (t.status === "draft") useDraft.getState().set({ course })
                          navigate(href)
                        }
                      : undefined
                  }
                  title={t.title}
                  subtitle={t.status === "finished" || t.status === "active" ? `${t.questions} savol · ${t.submitted}/${t.total} topshirdi` : `${t.questions} savol`}
                  trailing={t.status === "finished" && t.avg != null ? <span className="tabular font-semibold">{t.avg}%</span> : <StatusBadge status={t.status} />}
                />
              )
            })}
          </Section>
        </>
      )}
    </div>
  )
}
