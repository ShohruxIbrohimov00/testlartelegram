import { useCallback, useEffect, useState } from "react"
import { ChevronLeft, ChevronRight, Plus } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { ConfirmModal } from "@/components/ConfirmModal"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Field, Input } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { ChoiceChips } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { monthName, sum, sumShort } from "@/lib/crm"
import { haptic } from "@/lib/telegram"
import type { Expense, ExpensesView, SalaryMode, SalaryRow } from "@/lib/types"
import { cn } from "@/lib/utils"

const shift = (m: string, n: number) => {
  const [y, mo] = m.split("-").map(Number)
  const d = new Date(y, mo - 1 + n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
}
const money = (s: string) => (s ? Number(s).toLocaleString("ru-RU") : "")
const digits = (s: string) => s.replace(/\D/g, "").slice(0, 10)

const ruleText = (r: SalaryRow) =>
  !r.rule
    ? "Oylik belgilanmagan"
    : r.rule.mode === "percent"
      ? `${r.rule.value}% · tushum ${sumShort(r.base)}`
      : r.rule.mode === "lesson"
        ? `${r.lessons} dars × ${sumShort(r.rule.value)}`
        : `Qat'iy ${sumShort(r.rule.value)}`

/** Foyda, xarajatlar va o'qituvchilar oyligi (ega va admin) */
export function ExpensesPanel({ centerId }: { centerId: string }) {
  const [v, setV] = useState<ExpensesView | null>(null)
  const [month, setMonth] = useState<string | undefined>()
  const [now, setNow] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [add, setAdd] = useState<{ cat: string; teacherId?: string; amount?: number } | null>(null)
  const [salary, setSalary] = useState<SalaryRow | null>(null)
  const [cancel, setCancel] = useState<Expense | null>(null)
  const load = useCallback(() => {
    api
      .getExpenses(centerId, month)
      .then((r) => {
        setV(r)
        setNow((n) => n || r.month)
      })
      .catch((e) => setError(e?.message || "Xatolik"))
  }, [centerId, month])
  useEffect(load, [load])

  if (error) return <EmptyState title="Ochilmadi" text={error} />
  if (!v) return <PageSkeleton />

  return (
    <div className="space-y-4 lg:grid lg:grid-cols-[minmax(340px,2fr)_3fr] lg:items-start lg:gap-5 lg:space-y-0">
      <section className="rounded-card bg-card p-5 shadow-card">
        <div className="flex items-center justify-between">
          <Button size="icon-sm" variant="quiet" aria-label="Oldingi oy" onClick={() => setMonth(shift(v.month, -1))}>
            <ChevronLeft size={18} />
          </Button>
          <span className="font-semibold">{monthName(v.month)}</span>
          <Button size="icon-sm" variant="quiet" aria-label="Keyingi oy" disabled={v.month >= now} onClick={() => setMonth(shift(v.month, 1))}>
            <ChevronRight size={18} />
          </Button>
        </div>
        <div className="mt-4 text-center">
          <div className="text-[13px] text-hint">{v.profit >= 0 ? "Foyda" : "Zarar"}</div>
          <div className={cn("tabular text-[30px] font-bold leading-tight", v.profit >= 0 ? "text-success" : "text-danger")}>{sum(Math.abs(v.profit))}</div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 text-center">
          <div className="rounded-2xl bg-raised p-3">
            <div className="text-[12px] text-hint">Tushum</div>
            <div className="tabular text-[17px] font-bold">{sumShort(v.income)}</div>
          </div>
          <div className="rounded-2xl bg-raised p-3">
            <div className="text-[12px] text-hint">Xarajat</div>
            <div className="tabular text-[17px] font-bold">{sumShort(v.total)}</div>
          </div>
        </div>
        <Button size="lg" className="mt-4" onClick={() => setAdd({ cat: "rent" })}>
          <Plus size={19} /> Xarajat yozish
        </Button>
      </section>

      <Section title="O'qituvchilar oyligi" footer="Foiz — o'qituvchi guruhlari o'quvchilarining shu oydagi to'lovlaridan. Dars — davomati yopilgan darslar.">
        {v.salaries.length === 0 && <p className="p-4 text-sm text-hint">Markazga guruh ulangach, o'qituvchilar shu yerda chiqadi.</p>}
        {v.salaries.map((r) => (
          <Row
            key={r.teacherId}
            onClick={() => setSalary(r)}
            leading={<Avatar name={r.name} />}
            title={r.name}
            subtitle={ruleText(r)}
            trailing={
              r.rule || r.paid ? (
                <span className="text-right">
                  <span className="tabular block font-semibold">{sumShort(r.earned)}</span>
                  <span className={cn("block text-[12px]", r.due > 0 ? "text-danger" : "text-success")}>{r.due > 0 ? `qoldi ${sumShort(r.due)}` : r.due < 0 ? `ortiqcha ${sumShort(-r.due)}` : "berilgan"}</span>
                </span>
              ) : (
                <span className="text-[13px] font-semibold text-pen">Belgilash</span>
              )
            }
          />
        ))}
      </Section>

      {v.expenses.length > 0 && (
        <Section className="lg:col-span-2" title="Xarajatlar" footer="Xato yozuvni bosib, bekor qiling — tarixda qoladi, hisobga kirmaydi.">
          {v.expenses.map((e) => (
            <Row
              key={e.id}
              onClick={e.cancelled ? undefined : () => setCancel(e)}
              title={`${v.cats[e.cat] ?? e.cat}${e.teacher ? ` · ${e.teacher}` : ""}`}
              subtitle={[e.cancelled && "Bekor qilingan", new Date(e.at).toLocaleDateString("ru-RU"), e.note].filter(Boolean).join(" · ")}
              trailing={<span className={cn("tabular font-semibold", e.cancelled && "text-hint line-through")}>{sumShort(e.amount)}</span>}
            />
          ))}
        </Section>
      )}

      <AddExpense centerId={centerId} view={v} value={add} onClose={() => setAdd(null)} onDone={load} />
      <SalarySheet
        centerId={centerId}
        row={salary}
        onClose={() => setSalary(null)}
        onDone={load}
        onPay={(r) => {
          setSalary(null)
          setAdd({ cat: "salary", teacherId: r.teacherId, amount: Math.max(0, r.due) })
        }}
      />
      <ConfirmModal
        open={!!cancel}
        onClose={() => setCancel(null)}
        title="Xarajatni bekor qilasizmi?"
        text={cancel ? `${v.cats[cancel.cat] ?? ""} — ${sum(cancel.amount)}` : ""}
        confirmLabel="Bekor qilish"
        danger
        onConfirm={async () => {
          try {
            if (cancel) await api.cancelExpense(centerId, cancel.id)
            load()
          } catch (e: any) {
            toast.error("Bo'lmadi", e?.message)
          }
        }}
      />
    </div>
  )
}

function AddExpense({
  centerId,
  view,
  value,
  onClose,
  onDone,
}: {
  centerId: string
  view: ExpensesView
  value: { cat: string; teacherId?: string; amount?: number } | null
  onClose: () => void
  onDone: () => void
}) {
  const [cat, setCat] = useState("rent")
  const [amount, setAmount] = useState("")
  const [note, setNote] = useState("")
  const [tid, setTid] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!value) return
    setCat(value.cat)
    setAmount(value.amount ? String(value.amount) : "")
    setTid(value.teacherId ?? "")
    setNote("")
  }, [value])
  const save = async () => {
    setBusy(true)
    try {
      await api.addExpense(centerId, { cat, amount: Number(amount), month: view.month, note, teacherId: cat === "salary" ? tid : undefined })
      haptic.success()
      toast.success("Xarajat yozildi", sum(Number(amount)))
      onDone()
      onClose()
    } catch (e: any) {
      toast.error("Yozilmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={!!value}
      onClose={() => !busy && onClose()}
      title="Xarajat"
      description={`${monthName(view.month)} hisobidan`}
      footer={
        <Button size="lg" loading={busy} disabled={!Number(amount) || (cat === "salary" && !tid)} onClick={save}>
          Saqlash
        </Button>
      }
    >
      <div className="space-y-4 pb-3">
        <Field label="Nima uchun">
          <ChoiceChips options={Object.keys(view.cats)} value={cat} onChange={setCat} render={(c) => view.cats[c]} />
        </Field>
        {cat === "salary" && (
          <Field label="Kimga">
            <ChoiceChips options={view.salaries.map((s) => s.teacherId)} value={tid} onChange={setTid} render={(id) => view.salaries.find((s) => s.teacherId === id)?.name ?? id} />
          </Field>
        )}
        <Field label="Summa (so'm)">
          <Input inputMode="numeric" value={money(amount)} onChange={(e) => setAmount(digits(e.target.value))} placeholder="1 000 000" className="tabular text-lg font-semibold" />
        </Field>
        <Field label="Izoh (ixtiyoriy)">
          <Input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Masalan: dekabr ijarasi" />
        </Field>
      </div>
    </Sheet>
  )
}

const MODES: { id: SalaryMode; label: string; unit: string }[] = [
  { id: "percent", label: "Tushumdan foiz", unit: "Foiz (%)" },
  { id: "lesson", label: "Har dars uchun", unit: "Bir dars narxi (so'm)" },
  { id: "fixed", label: "Qat'iy oylik", unit: "Oylik (so'm)" },
]

function SalarySheet({ centerId, row, onClose, onDone, onPay }: { centerId: string; row: SalaryRow | null; onClose: () => void; onDone: () => void; onPay: (r: SalaryRow) => void }) {
  const [mode, setMode] = useState<SalaryMode>("percent")
  const [val, setVal] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!row) return
    setMode(row.rule?.mode ?? "percent")
    setVal(row.rule ? String(row.rule.value) : "")
  }, [row])
  const n = Number(val)
  const bad = !n || (mode === "percent" && n > 100)
  const save = async () => {
    if (!row) return
    setBusy(true)
    try {
      await api.setSalary(centerId, { teacherId: row.teacherId, mode, value: n })
      haptic.success()
      toast.success("Oylik qoidasi saqlandi")
      onDone()
      onClose()
    } catch (e: any) {
      toast.error("Saqlanmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={!!row}
      onClose={() => !busy && onClose()}
      title={row?.name}
      description="Oylik qanday hisoblanadi?"
      footer={
        <div className="flex gap-2">
          {row?.rule && (
            <Button size="lg" variant="secondary" className="flex-1" onClick={() => onPay(row)}>
              Pul berildi
            </Button>
          )}
          <Button size="lg" className="flex-1" loading={busy} disabled={bad} onClick={save}>
            Saqlash
          </Button>
        </div>
      }
    >
      <div className="space-y-4 pb-3">
        {row?.rule && (
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ["Ishladi", row.earned],
              ["Berildi", row.paid],
              ["Qoldi", row.due],
            ].map(([l, x]) => (
              <div key={l} className="rounded-2xl bg-raised p-2.5">
                <div className="text-[12px] text-hint">{l}</div>
                <div className="tabular font-bold">{sumShort(x as number)}</div>
              </div>
            ))}
          </div>
        )}
        <ChoiceChips
          options={MODES.map((m) => m.id)}
          value={mode}
          onChange={(m) => {
            setMode(m)
            setVal(row?.rule?.mode === m ? String(row.rule.value) : "")
          }}
          render={(m) => MODES.find((x) => x.id === m)!.label}
        />
        <Field label={MODES.find((m) => m.id === mode)!.unit}>
          <Input inputMode="numeric" value={money(val)} onChange={(e) => setVal(digits(e.target.value))} placeholder={mode === "percent" ? "40" : "100 000"} className="tabular text-lg font-semibold" />
        </Field>
      </div>
    </Sheet>
  )
}
