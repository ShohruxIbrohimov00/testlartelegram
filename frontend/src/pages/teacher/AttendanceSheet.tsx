import { useCallback, useEffect, useRef, useState } from "react"
import { useParams } from "react-router-dom"
import { CheckCheck, KeyRound, Lock, SearchX, X } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { Screen } from "@/components/Screen"
import { Button } from "@/components/ui/button"
import { Section, StatStrip } from "@/components/ui/card"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { ATT, dayLabel } from "@/lib/crm"
import { haptic } from "@/lib/telegram"
import type { AttSheetView, AttStatus } from "@/lib/types"
import { cn } from "@/lib/utils"

const ORDER: AttStatus[] = ["present", "late", "absent", "excused"]

/** /teacher/center/:id/attendance/:lid/:date — dars davomati varag'i */
export function AttendanceSheet() {
  const { id = "", lid = "", date = "" } = useParams()
  const back = `/teacher/center/${id}?tab=attendance`
  const [v, setV] = useState<AttSheetView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<"" | "code" | "close" | "all">("")
  const [now, setNow] = useState(Date.now())
  // Belgilashlar darhol ko'rinadi, serverga 600ms keyin to'plab yuboriladi
  const pending = useRef<Record<string, string>>({})
  const timer = useRef<number | undefined>(undefined)

  const load = useCallback(() => {
    api.getAttSheet(id, lid, date).then(setV).catch((e) => setError(e?.message || "Xatolik"))
  }, [id, lid, date])
  useEffect(load, [load])
  useEffect(() => {
    if (!v?.code) return
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    // Kod ochiqligida o'quvchilar o'zini belgilaydi — ro'yxat yangilanib turadi
    const p = window.setInterval(() => !Object.keys(pending.current).length && load(), 5000)
    return () => {
      clearInterval(t)
      clearInterval(p)
    }
  }, [v?.code, load])

  const flush = useCallback(async () => {
    const marks = pending.current
    if (!Object.keys(marks).length) return
    pending.current = {}
    try {
      const r = await api.saveAttSheet(id, lid, date, { marks })
      setV(r.sheet)
    } catch (e: any) {
      toast.error("Saqlanmadi", e?.message)
      load()
    }
  }, [id, lid, date, load])
  useEffect(() => () => void flush(), [flush])

  const mark = (sid: string, st: AttStatus) => {
    if (!v) return
    haptic.tap()
    const cur = v.students.find((s) => s.student.id === sid)?.status
    const next = cur === st ? "" : st
    setV({ ...v, students: v.students.map((s) => (s.student.id === sid ? { ...s, status: next } : s)) })
    pending.current[sid] = next
    clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, 600)
  }

  const act = async (kind: "code" | "close" | "all", body: Parameters<typeof api.saveAttSheet>[3]) => {
    clearTimeout(timer.current)
    const marks = { ...pending.current, ...(body.marks ?? {}) }
    pending.current = {}
    setBusy(kind)
    try {
      const r = await api.saveAttSheet(id, lid, date, { ...body, marks })
      setV(r.sheet)
      haptic.success()
      if (kind === "close")
        toast.success("Davomat yopildi", r.notified ? `${r.notified} ta oilaga xabar yuborildi` : undefined)
    } catch (e: any) {
      toast.error("Bajarib bo'lmadi", e?.message)
    } finally {
      setBusy("")
    }
  }

  if (error)
    return (
      <Screen back={back}>
        <EmptyState icon={<SearchX size={26} />} title="Varaq ochilmadi" text={error} />
      </Screen>
    )
  if (!v)
    return (
      <Screen back={back} title="Davomat">
        <PageSkeleton />
      </Screen>
    )

  const cnt = (s: AttStatus) => v.students.filter((x) => x.status === s).length
  const unmarked = v.students.filter((x) => !x.status).length
  const left = v.codeUntil ? Math.max(0, Math.round((v.codeUntil - now) / 1000)) : 0
  const edit = v.canEdit
  const L = v.lesson

  return (
    <Screen
      back={back}
      title={L.group}
      subtitle={`${dayLabel(date).full} · ${L.start}–${L.end}${L.room ? ` · ${L.room}` : ""}`}
      bottom={
        edit && !v.closed ? (
          <Button size="lg" loading={busy === "close"} onClick={() => act("close", { close: true })}>
            <Lock size={17} /> Yopish{unmarked ? ` (${unmarked} — kelmadi)` : ""}
          </Button>
        ) : undefined
      }
    >
      <StatStrip
        items={[
          { label: "Keldi", value: cnt("present") + cnt("late") },
          { label: "Kelmadi", value: cnt("absent") },
          { label: "Belgilanmagan", value: unmarked },
        ]}
      />

      {v.closed && (
        <div className="flex items-center gap-2 rounded-2xl bg-success/10 p-3 text-sm">
          <Lock size={16} className="text-success" />
          Davomat yopilgan. Kerak bo'lsa, belgilarni o'zgartirishingiz mumkin.
        </div>
      )}

      {edit && !v.closed && (
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="secondary"
            loading={busy === "all"}
            disabled={unmarked === 0}
            onClick={() =>
              act("all", {
                marks: Object.fromEntries(v.students.filter((s) => !s.status).map((s) => [s.student.id, "present"])),
              })
            }
          >
            <CheckCheck size={17} /> Hammasi keldi
          </Button>
          {v.code ? (
            <Button variant="quiet" loading={busy === "code"} onClick={() => act("code", { code: false })}>
              <X size={17} /> Kodni yopish
            </Button>
          ) : (
            <Button variant="secondary" loading={busy === "code"} onClick={() => act("code", { code: true })}>
              <KeyRound size={17} /> Kod bilan
            </Button>
          )}
        </div>
      )}

      {v.code && left > 0 && (
        <section className="rounded-card bg-pen p-5 text-center text-primary-fg shadow-card">
          <div className="text-[13px] font-semibold opacity-80">Doskaga yozing — o'quvchilar ilovada kiritadi</div>
          <div className="my-2 font-mono text-[56px] font-bold leading-none tracking-[0.25em]">{v.code}</div>
          <div className="tabular text-[13px] opacity-80">
            {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} qoldi · darsdan 10 daqiqa keyin — «kechikdi»
          </div>
        </section>
      )}

      <Section footer={v.notify ? "Yopilganda kelmaganlarning ota-onasiga bot xabar yuboradi." : undefined}>
        {v.students.length === 0 ? (
          <p className="px-4 py-4 text-sm text-hint">Guruhda hali o'quvchi yo'q.</p>
        ) : (
          v.students.map((s) => (
            <div key={s.student.id} className="flex items-center gap-3 px-4 py-2.5">
              <Avatar id={s.student.id} name={s.student.name} size={36} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{s.student.name}</div>
                <div className="text-[12px] text-hint tabular">
                  {s.att?.pct != null ? `${s.att.pct}% davomat` : "yangi"}
                  {s.att && s.att.streak >= 2 && <span className="text-danger"> · {s.att.streak} marta ketma-ket kelmadi</span>}
                </div>
              </div>
              <div className="flex gap-1">
                {ORDER.map((st) => {
                  const on = s.status === st
                  return (
                    <button
                      key={st}
                      disabled={!edit}
                      onClick={() => mark(s.student.id, st)}
                      aria-label={ATT[st].label}
                      title={ATT[st].label}
                      className={cn(
                        "h-9 min-w-9 rounded-xl px-1.5 text-[12px] font-semibold transition",
                        on ? ATT[st].tone + " ring-1 ring-current" : "bg-raised text-hint",
                      )}
                    >
                      {st === "present" ? "✓" : st === "absent" ? "✗" : ATT[st].short}
                    </button>
                  )
                })}
              </div>
            </div>
          ))
        )}
      </Section>
    </Screen>
  )
}
