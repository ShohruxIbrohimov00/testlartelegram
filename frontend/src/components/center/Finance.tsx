import { useCallback, useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { BellRing, Banknote, Receipt, Settings2, Tag, Wallet } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Field, Input, SearchInput } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { Select } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { ChipTabs, ChoiceChips, Tabs } from "@/components/ui/tabs"
import { ExpensesPanel } from "./Expenses"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { monthName, sum, sumShort } from "@/lib/crm"
import { haptic } from "@/lib/telegram"
import type { CrmGroupFee, CrmStudentRow, CrmView } from "@/lib/types"
import { cn } from "@/lib/utils"
import { DataTable, Pill } from "@/components/ui/table"

type Filter = "all" | "debt" | "paid" | "absent"

/** Moliya: o'quvchilar to'lovi | foyda, xarajat va oylik (ega va admin) */
export function FinanceTab({ centerId }: { centerId: string }) {
  const [part, setPart] = useState<"income" | "expenses">("income")
  return (
    <div className="space-y-3">
      <Tabs
        value={part}
        onChange={setPart}
        items={[
          { value: "income", label: "To'lovlar" },
          { value: "expenses", label: "Xarajat va oylik" },
        ]}
      />
      {part === "income" ? <IncomePanel centerId={centerId} /> : <ExpensesPanel centerId={centerId} />}
    </div>
  )
}

/** Oylik hisob, to'lovlar, qarzdorlar */
function IncomePanel({ centerId }: { centerId: string }) {
  const navigate = useNavigate()
  const [v, setV] = useState<CrmView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>("all")
  const [q, setQ] = useState("")
  const [pay, setPay] = useState<{ sid?: string } | null>(null)
  const [fee, setFee] = useState<CrmGroupFee | null>(null)
  const [settings, setSettings] = useState(false)
  const [reminding, setReminding] = useState(false)
  const [limit, setLimit] = useState(30)
  useEffect(() => setLimit(30), [filter, q])

  const load = useCallback(() => {
    api.getCRM(centerId).then(setV).catch((e) => setError(e?.message || "Xatolik"))
  }, [centerId])
  useEffect(load, [load])

  const shown = useMemo(() => {
    if (!v) return []
    const s = q.trim().toLowerCase()
    return v.students.filter((r) => {
      if (s && !r.student.name.toLowerCase().includes(s)) return false
      if (filter === "debt") return r.money.balance < 0
      if (filter === "paid") return r.money.balance >= 0 && r.money.charged > 0
      if (filter === "absent") return r.flags.includes("absent3")
      return true
    })
  }, [v, filter, q])

  if (error) return <EmptyState title="Moliya ochilmadi" text={error} />
  if (!v) return <PageSkeleton />

  const noFees = v.groups.every((g) => !g.fee)
  const rate = v.summary.expected > 0 ? Math.min(100, Math.round((v.summary.collected / v.summary.expected) * 100)) : 0
  const remindAll = async () => {
    setReminding(true)
    try {
      const r = await api.remindCRM(centerId, [])
      haptic.success()
      toast.success(
        r.students ? `${r.students} qarzdorga eslatma yuborildi` : "Eslatiladigan qarzdor yo'q",
        r.skipped ? `${r.skipped} kishiga bugun allaqachon yuborilgan` : undefined,
      )
      load()
    } catch (e: any) {
      toast.error("Yuborib bo'lmadi", e?.message)
    } finally {
      setReminding(false)
    }
  }

  return (
    <div className="space-y-3 lg:space-y-6">
      <div className="space-y-3 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:space-y-0">
      <div className="space-y-3">
      <section className="rounded-card bg-card p-5 shadow-card">
        <div className="flex items-center justify-between text-[13px] font-semibold text-hint">
          <span>{monthName(v.month)}</span>
          <button className="flex items-center gap-1 text-pen" onClick={() => setSettings(true)}>
            <Settings2 size={15} /> Sozlamalar
          </button>
        </div>
        <div className="mt-2 flex items-end justify-between gap-3">
          <div>
            <div className="text-[13px] text-hint">Kelib tushdi</div>
            <div className="tabular text-[28px] font-bold leading-tight">{sum(v.summary.collected)}</div>
          </div>
          <div className="text-right">
            <div className="text-[13px] text-hint">Kutilgan</div>
            <div className="tabular text-[17px] font-semibold">{sumShort(v.summary.expected)}</div>
          </div>
        </div>
        <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-success transition-all" style={{ width: `${rate}%` }} />
        </div>
        <div className="mt-1 text-[12px] text-hint tabular">
          {rate}% yig'ildi{v.summary.prevCollected > 0 ? ` · o'tgan oy ${sumShort(v.summary.prevCollected)}` : ""}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-danger/10 p-3">
            <div className="text-[12px] font-semibold text-danger">Qarz</div>
            <div className="tabular text-[17px] font-bold">{sumShort(v.summary.debt)}</div>
            <div className="text-[12px] text-hint">{v.summary.debtors} qarzdor</div>
          </div>
          <div className="rounded-2xl bg-success/10 p-3">
            <div className="text-[12px] font-semibold text-success">Oldindan to'langan</div>
            <div className="tabular text-[17px] font-bold">{sumShort(v.summary.prepaid)}</div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-2">
        <Button onClick={() => setPay({})}>
          <Banknote size={18} /> To'lov qabul qilish
        </Button>
        <Button variant="secondary" loading={reminding} disabled={v.summary.debtors === 0} onClick={remindAll}>
          <BellRing size={17} /> Eslatish
        </Button>
      </div>

      {noFees && (
        <div className="rounded-2xl bg-warning/12 p-4 text-sm">
          <b>Avval guruhlar narxini kiriting.</b> Har oy boshida guruh o'quvchilariga avtomatik hisob yoziladi, qarzdorlarga
          bot eslatma yuboradi.
        </div>
      )}
      </div>

      <Section title="Guruhlar narxi (oyiga)">
        {v.groups.length === 0 ? (
          <p className="px-4 py-4 text-sm text-hint">Markazda hali guruh yo'q.</p>
        ) : (
          v.groups.map((g) => (
            <Row
              key={g.group.id}
              chevron
              onClick={() => setFee(g)}
              leading={
                <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
                  <Tag size={18} />
                </span>
              }
              title={g.group.name}
              subtitle={`${g.students} o'quvchi${g.expected ? ` · shu oy ${sumShort(g.expected)}` : ""}`}
              trailing={
                g.fee ? <span className="tabular font-semibold">{sumShort(g.fee)}</span> : <Badge tone="warning">Narx yo'q</Badge>
              }
            />
          ))
        )}
      </Section>
      </div>

      <div className="min-w-0 space-y-3">
      <div className="space-y-2">
        <ChipTabs
          items={[
            { value: "all" as Filter, label: "Hammasi", count: v.students.length },
            { value: "debt" as Filter, label: "Qarzdorlar", count: v.summary.debtors },
            { value: "paid" as Filter, label: "To'laganlar" },
            { value: "absent" as Filter, label: "Kelmayapti", count: v.students.filter((s) => s.flags.includes("absent3")).length },
          ]}
          value={filter}
          onChange={setFilter}
        />
        {v.students.length > 6 && <SearchInput value={q} onChange={setQ} placeholder="O'quvchini qidirish" />}
      </div>
      {shown.length === 0 ? (
        <EmptyState icon={<Wallet size={24} />} title="Ro'yxat bo'sh" text="Bu filtrga mos o'quvchi yo'q." />
      ) : (
        <>
        <div className="hidden lg:block">
          <MoneyTable rows={shown.slice(0, limit)} onOpen={(r) => navigate(`/teacher/center/${centerId}/student/${r.student.id}`)} />
          {shown.length > limit && (
            <button className="mt-2 w-full py-3 text-center text-[15px] font-semibold text-pen" onClick={() => setLimit(limit + 50)}>
              Yana ko'rsatish ({shown.length - limit})
            </button>
          )}
        </div>
        <Section cols className="lg:hidden">
          {shown.slice(0, limit).map((r) => (
            <StudentMoneyRow key={r.student.id} r={r} onClick={() => navigate(`/teacher/center/${centerId}/student/${r.student.id}`)} />
          ))}
          {shown.length > limit && (
            <button className="col-span-full w-full py-3 text-center text-[15px] font-semibold text-pen" onClick={() => setLimit(limit + 50)}>
              Yana ko'rsatish ({shown.length - limit})
            </button>
          )}
        </Section>
        </>
      )}

      {v.recent.length > 0 && (
        <Section title="Oxirgi to'lovlar">
          {v.recent.slice(0, 10).map((p) => (
            <Row
              key={p.id}
              leading={
                <span className="grid h-10 w-10 place-items-center rounded-full bg-success/12 text-success">
                  <Receipt size={18} />
                </span>
              }
              title={p.student}
              subtitle={`${v.methods[p.method] ?? p.method} · ${new Date(p.at).toLocaleDateString("ru-RU")}${p.byName ? ` · ${p.byName}` : ""}`}
              trailing={
                <span className={cn("tabular font-semibold", p.cancelled && "text-hint line-through")}>+{sumShort(p.amount)}</span>
              }
            />
          ))}
        </Section>
      )}

      </div>
      <PaySheet
        centerId={centerId}
        open={!!pay}
        studentId={pay?.sid}
        students={v.students}
        methods={v.methods}
        onClose={() => setPay(null)}
        onDone={load}
      />
      <FeeSheet centerId={centerId} group={fee} onClose={() => setFee(null)} onDone={load} />
      <CrmSettingsSheet centerId={centerId} view={v} open={settings} onClose={() => setSettings(false)} onDone={load} />
    </div>
  )
}

/** Kompyuter: o'quvchilar to'lovi jadvali — guruh, davomat, chegirma, oxirgi to'lov va balans bir qatorda */
function MoneyTable({ rows, onOpen }: { rows: CrmStudentRow[]; onOpen: (r: CrmStudentRow) => void }) {
  return (
    <DataTable<CrmStudentRow>
      rows={rows}
      rowKey={(r) => r.student.id}
      onRowClick={onOpen}
      columns={[
        {
          key: "name",
          label: "O'quvchi",
          width: "minmax(0,1.6fr)",
          sortValue: (r) => r.student.name,
          render: (r) => (
            <div className="flex min-w-0 items-center gap-3">
              <Avatar id={r.student.id} name={r.student.name} size={34} />
              <div className="min-w-0">
                <div className="truncate font-semibold">{r.student.name}</div>
                {r.flags.includes("absent3") && <div className="text-[12px] font-semibold text-danger">{r.att?.streak} dars ketma-ket kelmadi</div>}
              </div>
            </div>
          ),
        },
        { key: "groups", label: "Guruh", width: "minmax(0,1.4fr)", render: (r) => <span className="block truncate text-hint">{r.groups.join(", ") || "guruhda emas"}</span> },
        {
          key: "att",
          label: "Davomat",
          width: "90px",
          align: "right",
          sortValue: (r) => r.att?.pct ?? -1,
          render: (r) =>
            r.att?.pct != null ? <span className={cn("tabular", r.att.pct < 70 && "font-semibold text-danger")}>{r.att.pct}%</span> : <span className="text-hint">—</span>,
        },
        {
          key: "disc",
          label: "Chegirma",
          width: "96px",
          align: "center",
          sortValue: (r) => r.card?.discount ?? 0,
          render: (r) => (r.card?.discount ? <Pill tone="pen">−{r.card.discount}%</Pill> : <span className="text-hint">—</span>),
        },
        {
          key: "last",
          label: "Oxirgi to'lov",
          width: "120px",
          sortValue: (r) => r.money.lastPaid ?? 0,
          render: (r) => <span className="tabular text-hint">{r.money.lastPaid ? new Date(r.money.lastPaid).toLocaleDateString("ru-RU") : "—"}</span>,
        },
        {
          key: "bal",
          label: "Balans",
          width: "130px",
          align: "right",
          sortValue: (r) => r.money.balance,
          render: (r) => {
            const b = r.money.balance
            return b < 0 ? (
              <Pill tone="red">−{sumShort(-b)}</Pill>
            ) : b > 0 ? (
              <Pill tone="green">+{sumShort(b)}</Pill>
            ) : r.money.charged > 0 ? (
              <Pill tone="green">To'langan</Pill>
            ) : (
              <span className="text-hint">—</span>
            )
          },
        },
      ]}
    />
  )
}

function StudentMoneyRow({ r, onClick }: { r: CrmStudentRow; onClick: () => void }) {
  const b = r.money.balance
  return (
    <Row
      chevron
      onClick={onClick}
      leading={<Avatar id={r.student.id} name={r.student.name} />}
      title={r.student.name}
      subtitle={
        <span className="flex items-center gap-1.5">
          {r.flags.includes("absent3") && <span className="font-semibold text-danger">{r.att?.streak} dars kelmadi ·</span>}
          {r.card?.discount ? <span className="text-pen">−{r.card.discount}% ·</span> : null}
          <span className="truncate">{r.groups.join(", ") || "guruhda emas"}</span>
        </span>
      }
      trailing={
        <span className={cn("tabular font-semibold", b < 0 ? "text-danger" : b > 0 ? "text-success" : "text-hint")}>
          {b < 0 ? `−${sumShort(-b)}` : b > 0 ? `+${sumShort(b)}` : r.money.charged > 0 ? "✓" : "—"}
        </span>
      }
    />
  )
}

const METHOD_ORDER = ["cash", "card", "transfer", "click", "payme", "other"]

export function PaySheet({
  centerId,
  open,
  studentId,
  students,
  methods,
  defaultAmount,
  onClose,
  onDone,
}: {
  centerId: string
  open: boolean
  studentId?: string
  students: { student: { id: string; name: string }; money: { balance: number; monthDue: number } }[]
  methods: Record<string, string>
  defaultAmount?: number
  onClose: () => void
  onDone: () => void
}) {
  const [sid, setSid] = useState("")
  const [amount, setAmount] = useState("")
  const [method, setMethod] = useState("cash")
  const [note, setNote] = useState("")
  const [notify, setNotify] = useState(true)
  const [busy, setBusy] = useState(false)
  const cur = students.find((s) => s.student.id === sid)
  const debt = cur && cur.money.balance < 0 ? -cur.money.balance : 0

  useEffect(() => {
    if (!open) return
    const id = studentId ?? ""
    setSid(id)
    const st = students.find((s) => s.student.id === id)
    const d = st && st.money.balance < 0 ? -st.money.balance : 0
    setAmount(String(defaultAmount ?? (d || "")))
    setMethod("cash")
    setNote("")
    setNotify(true)
  }, [open, studentId]) // eslint-disable-line react-hooks/exhaustive-deps

  const n = Number(amount.replace(/\s/g, ""))
  const ok = !!sid && n > 0
  const quick = [...new Set([debt, cur?.money.monthDue ?? 0].filter((x) => x > 0))]

  const submit = async () => {
    setBusy(true)
    try {
      const r = await api.addCRMPayment(centerId, { studentId: sid, amount: n, method, note, notify })
      haptic.success()
      const b = r.money.balance
      toast.success(`${sum(n)} qabul qilindi`, b < 0 ? `Qolgan qarz: ${sum(-b)}` : b > 0 ? `Oldindan: ${sum(b)}` : "Qarz yo'q")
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
      title="To'lov qabul qilish"
      footer={
        <Button size="lg" disabled={!ok} loading={busy} onClick={submit}>
          {ok ? `${sum(n)} qabul qilish` : "Qabul qilish"}
        </Button>
      }
    >
      <div className="space-y-4 pb-3">
        {!studentId && (
          <Field label="O'quvchi">
            <Select
              value={sid}
              onChange={(v) => {
                setSid(v)
                const st = students.find((s) => s.student.id === v)
                if (st && st.money.balance < 0) setAmount(String(-st.money.balance))
              }}
              title="O'quvchini tanlang"
              placeholder="Tanlang"
              options={students.map((s) => ({
                value: s.student.id,
                label: s.student.name,
                hint: s.money.balance < 0 ? `qarz ${sum(-s.money.balance)}` : undefined,
              }))}
            />
          </Field>
        )}
        {cur && (
          <div className={cn("rounded-2xl p-3 text-sm", debt ? "bg-danger/10" : "bg-raised")}>
            {debt ? (
              <>
                Qarz: <b className="tabular">{sum(debt)}</b>
              </>
            ) : cur.money.balance > 0 ? (
              <>
                Oldindan to'langan: <b className="tabular">{sum(cur.money.balance)}</b>
              </>
            ) : (
              "Qarz yo'q"
            )}
          </div>
        )}
        <Field label="Summa (so'm)">
          <Input
            inputMode="numeric"
            value={amount ? Number(amount.replace(/\D/g, "") || 0).toLocaleString("ru-RU") : ""}
            onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 9))}
            placeholder="500 000"
            className="tabular text-lg font-semibold"
          />
        </Field>
        {quick.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {quick.map((x) => (
              <button
                key={x}
                type="button"
                onClick={() => setAmount(String(x))}
                className="rounded-full border border-line px-3 py-1.5 text-sm font-semibold tabular"
              >
                {sum(x)}
              </button>
            ))}
          </div>
        )}
        <Field label="Usul">
          <ChoiceChips
            options={METHOD_ORDER.filter((m) => methods[m])}
            value={method}
            onChange={setMethod}
            render={(m) => methods[m][0].toUpperCase() + methods[m].slice(1)}
          />
        </Field>
        <Field label="Izoh (ixtiyoriy)">
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Masalan: dekabr + yanvar" />
        </Field>
        <label className="flex items-center justify-between gap-3">
          <span>
            <div className="font-medium">Chek yuborish</div>
            <div className="text-[13px] text-hint">O'quvchi va ota-onasiga botdan</div>
          </span>
          <Switch checked={notify} onChange={setNotify} />
        </label>
      </div>
    </Sheet>
  )
}

const FEE_QUICK = [200000, 300000, 400000, 500000, 600000, 800000]

function FeeSheet({ centerId, group, onClose, onDone }: { centerId: string; group: CrmGroupFee | null; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => setV(group?.fee ? String(group.fee) : ""), [group])
  const n = Number(v || 0)
  const save = async () => {
    if (!group) return
    setBusy(true)
    try {
      await api.setCRMFee(centerId, group.group.id, n)
      haptic.success()
      toast.success("Narx saqlandi", n ? `${group.group.name}: ${sum(n)} / oy` : "Narx olib tashlandi")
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
      open={!!group}
      onClose={() => !busy && onClose()}
      title="Oylik narx"
      description={`«${group?.group.name ?? ""}» — har oy boshida ${group?.students ?? 0} o'quvchiga shu summa hisoblanadi. Chegirma va shaxsiy narx o'quvchi sahifasida.`}
      footer={
        <Button size="lg" loading={busy} disabled={n === (group?.fee ?? 0)} onClick={save}>
          Saqlash
        </Button>
      }
    >
      <div className="space-y-3 pb-3">
        <Input
          inputMode="numeric"
          value={v ? Number(v).toLocaleString("ru-RU") : ""}
          onChange={(e) => setV(e.target.value.replace(/\D/g, "").slice(0, 9))}
          placeholder="500 000"
          className="tabular text-lg font-semibold"
        />
        <div className="flex flex-wrap gap-2">
          {FEE_QUICK.map((x) => (
            <button
              key={x}
              type="button"
              onClick={() => setV(String(x))}
              className={cn(
                "rounded-full border px-3 py-1.5 text-sm font-semibold tabular",
                n === x ? "border-pen bg-pen text-primary-fg" : "border-line",
              )}
            >
              {sumShort(x)}
            </button>
          ))}
        </div>
        <p className="text-[13px] text-hint">Joriy oy hisobi narx qo'yilganda darhol yoziladi. Allaqachon yozilgan hisoblar o'zgarmaydi.</p>
      </div>
    </Sheet>
  )
}

function CrmSettingsSheet({
  centerId,
  view,
  open,
  onClose,
  onDone,
}: {
  centerId: string
  view: CrmView
  open: boolean
  onClose: () => void
  onDone: () => void
}) {
  const [day, setDay] = useState(5)
  const [every, setEvery] = useState(7)
  const [absent, setAbsent] = useState(true)
  const [info, setInfo] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setDay(view.settings.remindDay)
    setEvery(view.settings.remindEvery)
    setAbsent(view.settings.notifyAbsent)
    setInfo(view.settings.payInfo)
  }, [open, view])
  const save = async () => {
    setBusy(true)
    try {
      await api.setCRMSettings(centerId, { remindDay: day, remindEvery: every, notifyAbsent: absent, payInfo: info })
      haptic.success()
      toast.success("Sozlamalar saqlandi")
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
      title="Moliya sozlamalari"
      footer={
        <Button size="lg" loading={busy} onClick={save}>
          Saqlash
        </Button>
      }
    >
      <div className="space-y-5 pb-3">
        <Field label="Qarz eslatmasi — oyning nechanchi kunidan">
          <ChoiceChips options={[1, 3, 5, 10, 15, 20]} value={day} onChange={setDay} render={(d) => `${d}-kun`} />
        </Field>
        <Field label="Qayta eslatish oralig'i" hint="Oyiga ko'pi bilan 3 marta, 10:00–20:00 oralig'ida">
          <ChoiceChips options={[3, 5, 7, 10, 14]} value={every} onChange={setEvery} render={(d) => `${d} kun`} />
        </Field>
        <Field label="To'lov rekvizitlari (eslatmada ko'rinadi)">
          <Textarea
            rows={3}
            value={info}
            onChange={(e) => setInfo(e.target.value)}
            maxLength={300}
            placeholder={"Masalan: Karta 8600 1234 5678 9012 (A. Karimov)\nYoki markazga naqd to'lash mumkin."}
          />
        </Field>
        <label className="flex items-center justify-between gap-3">
          <span>
            <div className="font-medium">Darsga kelmaganini ota-onaga xabar qilish</div>
            <div className="text-[13px] text-hint">Davomat yopilganda, botdan</div>
          </span>
          <Switch checked={absent} onChange={setAbsent} />
        </label>
      </div>
    </Sheet>
  )
}
