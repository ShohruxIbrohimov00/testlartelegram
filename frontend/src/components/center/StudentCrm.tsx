import { useCallback, useEffect, useState } from "react"
import { Banknote, BellRing, PauseCircle, Pencil, Phone, Receipt, Undo2 } from "lucide-react"
import { PaySheet } from "@/components/center/Finance"
import { AttPill } from "@/components/center/Attendance"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { Field, Input } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { Switch } from "@/components/ui/switch"
import { ChoiceChips } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { dayLabel, monthName, sum, sumShort } from "@/lib/crm"
import { haptic } from "@/lib/telegram"
import type { CrmStudentLedger, Payment, Student } from "@/lib/types"
import { cn } from "@/lib/utils"

/** O'quvchi sahifasida: moliya va davomat (faqat ega/admin; boshqalarga 403 — bo'lim ko'rinmaydi) */
export function StudentCrm({ centerId, student }: { centerId: string; student: Student }) {
  const [d, setD] = useState<CrmStudentLedger | null>(null)
  const [pay, setPay] = useState(false)
  const [card, setCard] = useState(false)
  const [cancel, setCancel] = useState<Payment | null>(null)
  const [reminding, setReminding] = useState(false)

  const load = useCallback(() => {
    api.getCRMStudent(centerId, student.id).then(setD).catch(() => setD(null))
  }, [centerId, student.id])
  useEffect(load, [load])
  if (!d) return null

  const b = d.money.balance
  const paused = !!d.card?.paused?.[d.month]
  const remind = async () => {
    setReminding(true)
    try {
      const r = await api.remindCRM(centerId, [student.id])
      haptic.success()
      if (r.skipped) toast.info("Bugun allaqachon eslatilgan")
      else toast.success("Eslatma yuborildi", r.reached ? `${r.reached} ta qabul qiluvchi` : "O'quvchi va ota-ona botni ochmagan")
      load()
    } catch (e: any) {
      toast.error("Yuborib bo'lmadi", e?.message)
    } finally {
      setReminding(false)
    }
  }

  return (
    <>
      <section className="rounded-card bg-card p-4 shadow-card">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[13px] font-semibold text-hint">{b < 0 ? "Qarz" : b > 0 ? "Oldindan to'langan" : "Balans"}</div>
            <div className={cn("tabular text-[26px] font-bold leading-tight", b < 0 ? "text-danger" : b > 0 ? "text-success" : "")}>
              {sum(Math.abs(b))}
            </div>
            <div className="mt-0.5 text-[12px] text-hint">
              {monthName(d.month)}: {paused ? "to'xtatilgan" : d.money.monthDue ? sum(d.money.monthDue) : "hisob yo'q"}
              {d.card?.discount ? ` · chegirma ${d.card.discount}%` : ""}
            </div>
          </div>
          <button className="grid h-9 w-9 place-items-center rounded-full bg-raised text-hint" onClick={() => setCard(true)} aria-label="Hisob kartasi">
            <Pencil size={16} />
          </button>
        </div>
        {(d.card?.phone || d.card?.parentPhone) && (
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            {d.card?.phone && (
              <a href={`tel:${d.card.phone}`} className="flex items-center gap-1 rounded-full bg-raised px-3 py-1">
                <Phone size={13} /> {d.card.phone}
              </a>
            )}
            {d.card?.parentPhone && (
              <a href={`tel:${d.card.parentPhone}`} className="flex items-center gap-1 rounded-full bg-raised px-3 py-1">
                <Phone size={13} /> Ota-ona: {d.card.parentPhone}
              </a>
            )}
          </div>
        )}
        {d.card?.note && <p className="mt-2 text-sm text-hint">📝 {d.card.note}</p>}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button onClick={() => setPay(true)}>
            <Banknote size={17} /> To'lov
          </Button>
          <Button variant="secondary" disabled={b >= 0} loading={reminding} onClick={remind}>
            <BellRing size={16} /> Eslatish
          </Button>
        </div>
        {d.parents === 0 && (
          <p className="mt-2 text-[12px] text-hint">Ota-ona ulanmagan — chek va eslatmalar faqat o'quvchiga boradi.</p>
        )}
      </section>

      {d.att && (d.att.present + d.att.late + d.att.absent > 0) && (
        <Section title="Davomat (90 kun)">
          <div className="grid grid-cols-4 gap-2 p-4 text-center">
            {[
              ["Foiz", d.att.pct != null ? `${d.att.pct}%` : "—", ""],
              ["Keldi", d.att.present, "text-success"],
              ["Kechikdi", d.att.late, "text-warning"],
              ["Kelmadi", d.att.absent, "text-danger"],
            ].map(([l, val, c]) => (
              <div key={l as string}>
                <div className={cn("tabular text-[18px] font-bold", c as string)}>{val}</div>
                <div className="text-[12px] text-hint">{l}</div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5 px-4 pb-4">
            {d.attendance.slice(0, 24).map((a) => (
              <div key={a.date + a.start} className="text-center">
                <AttPill status={a.status} className="block px-1.5" />
                <div className="mt-0.5 text-[10px] text-hint tabular">{dayLabel(a.date).full}</div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {d.ledger.length > 0 && (
        <Section title="Hisob varag'i">
          {d.ledger.slice(0, 30).map((it, i) =>
            it.kind === "charge" ? (
              <Row
                key={`c${i}`}
                title={`${monthName(it.month!)} — ${it.group || "guruh"}`}
                subtitle="Oylik hisob"
                trailing={<span className="tabular font-semibold text-hint">−{sumShort(it.amount)}</span>}
              />
            ) : (
              <Row
                key={it.payment!.id}
                onClick={it.payment!.cancelled ? undefined : () => setCancel(it.payment!)}
                leading={
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-success/12 text-success">
                    <Receipt size={16} />
                  </span>
                }
                title={`To'lov · ${d.methods[it.payment!.method] ?? it.payment!.method}`}
                subtitle={
                  it.payment!.cancelled
                    ? `Bekor qilingan: ${it.payment!.cancelReason}`
                    : `${new Date(it.at).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })}${it.payment!.note ? ` · ${it.payment!.note}` : ""}`
                }
                trailing={
                  <span className={cn("tabular font-semibold text-success", it.payment!.cancelled && "text-hint line-through")}>
                    +{sumShort(it.amount)}
                  </span>
                }
              />
            ),
          )}
        </Section>
      )}

      <PaySheet
        centerId={centerId}
        open={pay}
        studentId={student.id}
        students={[{ student, money: d.money }]}
        methods={d.methods}
        onClose={() => setPay(false)}
        onDone={load}
      />
      <CardSheet open={card} onClose={() => setCard(false)} centerId={centerId} student={student} d={d} paused={paused} onDone={load} />
      <CancelSheet payment={cancel} centerId={centerId} onClose={() => setCancel(null)} onDone={load} />
    </>
  )
}

function CardSheet({
  open,
  onClose,
  centerId,
  student,
  d,
  paused,
  onDone,
}: {
  open: boolean
  onClose: () => void
  centerId: string
  student: Student
  d: CrmStudentLedger
  paused: boolean
  onDone: () => void
}) {
  const [discount, setDiscount] = useState(0)
  const [phone, setPhone] = useState("")
  const [parentPhone, setParentPhone] = useState("")
  const [note, setNote] = useState("")
  const [pause, setPause] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setDiscount(d.card?.discount ?? 0)
    setPhone(d.card?.phone ?? "")
    setParentPhone(d.card?.parentPhone ?? "")
    setNote(d.card?.note ?? "")
    setPause(paused)
  }, [open, d, paused])

  const save = async () => {
    setBusy(true)
    try {
      await api.setCRMStudent(centerId, student.id, {
        discount,
        phone,
        parentPhone,
        note,
        ...(pause !== paused ? { pause, pauseMonth: d.month } : {}),
      })
      haptic.success()
      toast.success("Saqlandi")
      onDone()
      onClose()
    } catch (e: any) {
      toast.error("Saqlab bo'lmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      title="Hisob kartasi"
      description={student.name}
      footer={
        <Button size="lg" loading={busy} onClick={save}>
          Saqlash
        </Button>
      }
    >
      <div className="space-y-4 pb-3">
        <Field label="Chegirma" hint="Keyingi oy hisobidan qo'llanadi">
          <ChoiceChips options={[0, 10, 15, 20, 25, 30, 50, 100]} value={discount} onChange={setDiscount} render={(x) => (x ? `${x}%` : "Yo'q")} />
        </Field>
        <Field label="Telefon">
          <Input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+998 90 123 45 67" maxLength={30} />
        </Field>
        <Field label="Ota-ona telefoni">
          <Input inputMode="tel" value={parentPhone} onChange={(e) => setParentPhone(e.target.value)} placeholder="+998 90 123 45 67" maxLength={30} />
        </Field>
        <Field label="Izoh">
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Masalan: oyning 15-sida to'laydi" />
        </Field>
        <label className="flex items-center justify-between gap-3">
          <span>
            <div className="flex items-center gap-1.5 font-medium">
              <PauseCircle size={16} /> {monthName(d.month)} — to'xtatish
            </div>
            <div className="text-[13px] text-hint">Ta'tilda/kasal: bu oy hisob yozilmaydi</div>
          </span>
          <Switch checked={pause} onChange={setPause} />
        </label>
      </div>
    </Sheet>
  )
}

function CancelSheet({ payment, centerId, onClose, onDone }: { payment: Payment | null; centerId: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => setReason(""), [payment])
  const go = async () => {
    if (!payment) return
    setBusy(true)
    try {
      await api.cancelCRMPayment(centerId, payment.id, reason)
      haptic.success()
      toast.success("To'lov bekor qilindi")
      onDone()
      onClose()
    } catch (e: any) {
      toast.error("Bekor qilib bo'lmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={!!payment}
      onClose={() => !busy && onClose()}
      title="To'lovni bekor qilish"
      description={payment ? `${sum(payment.amount)} · ${new Date(payment.at).toLocaleDateString("ru-RU")}. Yozuv o'chmaydi — tarixda «bekor» bo'lib qoladi.` : ""}
      footer={
        <Button size="lg" variant="danger" disabled={reason.trim().length < 3} loading={busy} onClick={go}>
          <Undo2 size={17} /> Bekor qilish
        </Button>
      }
    >
      <div className="pb-3">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Sabab: masalan, summa xato kiritildi" maxLength={200} />
      </div>
    </Sheet>
  )
}
