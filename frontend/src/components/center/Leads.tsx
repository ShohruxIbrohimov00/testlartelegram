import { useCallback, useEffect, useMemo, useState } from "react"
import { Phone, Plus, Trash2, UserPlus } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Field, Input, SearchInput } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { ChipTabs, ChoiceChips } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { DateInput } from "@/components/ui/datetime"
import * as api from "@/lib/api"
import { dayLabel, isoDate } from "@/lib/crm"
import { haptic } from "@/lib/telegram"
import type { Lead, LeadStatus, LeadsView } from "@/lib/types"
import { cn } from "@/lib/utils"

const STATUS: Record<LeadStatus, { label: string; tone: "primary" | "warning" | "success" | "danger" | "neutral" }> = {
  new: { label: "Yangi", tone: "primary" },
  contacted: { label: "Bog'landik", tone: "warning" },
  trial: { label: "Sinov darsi", tone: "warning" },
  joined: { label: "O'qiyapti", tone: "success" },
  lost: { label: "Rad etdi", tone: "danger" },
}
const ORDER = Object.keys(STATUS) as LeadStatus[]
const SOURCES = ["Instagram", "Telegram", "Tanish orqali", "Ko'chadan", "Boshqa"]

/** Yangi mijozlar: qo'ng'iroq qilganlardan o'quvchi bo'lguncha (ega va admin) */
export function LeadsTab({ centerId }: { centerId: string }) {
  const [v, setV] = useState<LeadsView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<LeadStatus | "all">("all")
  const [q, setQ] = useState("")
  const [edit, setEdit] = useState<Partial<Lead> | null>(null)
  const load = useCallback(() => {
    api.getLeads(centerId).then(setV).catch((e) => setError(e?.message || "Xatolik"))
  }, [centerId])
  useEffect(load, [load])
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (v?.leads ?? []).filter((l) => (filter === "all" || l.status === filter) && (!s || `${l.name} ${l.phone} ${l.subject ?? ""}`.toLowerCase().includes(s)))
  }, [v, filter, q])

  if (error) return <EmptyState title="Ro'yxat ochilmadi" text={error} />
  if (!v) return <PageSkeleton />
  const open = (v.counts.new ?? 0) + (v.counts.contacted ?? 0) + (v.counts.trial ?? 0)

  return (
    <div className="space-y-3">
      {v.leads.length === 0 ? (
        <EmptyState
          icon={<UserPlus size={26} />}
          title="Hali mijoz yozilmagan"
          text="Qo'ng'iroq qilgan yoki yozgan har bir odamni shu yerga kiriting — kim bilan qachon bog'lanish esdan chiqmaydi."
        />
      ) : (
        <StatStrip
          items={[
            { label: "Bugun aloqa", value: v.due, tone: v.due ? "red" : undefined },
            { label: "Jarayonda", value: open },
            { label: "O'quvchi bo'ldi", value: `${v.conversion}%`, tone: "green" },
          ]}
        />
      )}
      <Button size="lg" onClick={() => setEdit({ status: "new" })}>
        <Plus size={19} /> Yangi mijoz
      </Button>
      {v.leads.length > 0 && (
        <>
          <ChipTabs
            value={filter}
            onChange={setFilter}
            items={[{ value: "all" as LeadStatus | "all", label: "Hammasi", count: v.leads.length }, ...ORDER.map((s) => ({ value: s as LeadStatus | "all", label: STATUS[s].label, count: v.counts[s] ?? 0 }))]}
          />
          {v.leads.length > 8 && <SearchInput value={q} onChange={setQ} placeholder="Ism, telefon yoki fan" />}
          <LeadBoard leads={shown} today={v.today} only={filter === "all" ? undefined : filter} onOpen={setEdit} />
          <Section className="lg:hidden">
            {shown.map((l) => {
              const due = !!l.nextAt && l.nextAt <= v.today && l.status !== "joined" && l.status !== "lost"
              return (
                <Row
                  key={l.id}
                  onClick={() => setEdit(l)}
                  title={l.name}
                  subtitle={[due ? "Bugun bog'laning" : l.nextAt && dayLabel(l.nextAt).full, l.phone, l.subject].filter(Boolean).join(" · ")}
                  trailing={<Badge tone={due ? "danger" : STATUS[l.status].tone}>{STATUS[l.status].label}</Badge>}
                />
              )
            })}
            {shown.length === 0 && <p className="p-5 text-center text-sm text-hint">Bu bo'limda hech kim yo'q.</p>}
          </Section>
        </>
      )}
      <LeadSheet centerId={centerId} value={edit} onClose={() => setEdit(null)} onDone={load} />
    </div>
  )
}

/** Kompyuterda: har holat alohida ustun */
function LeadBoard({ leads, today, only, onOpen }: { leads: Lead[]; today: string; only?: LeadStatus; onOpen: (l: Lead) => void }) {
  const cols = only ? [only] : ORDER
  return (
    <div className="hidden gap-4 lg:grid lg:items-start" style={{ gridTemplateColumns: only ? "1fr" : `repeat(${cols.length}, minmax(0, 1fr))` }}>
      {cols.map((s) => {
        const list = leads.filter((l) => l.status === s)
        return (
          <section key={s} className="rounded-card bg-raised p-2.5">
            <h3 className="flex items-center justify-between px-1.5 pb-2.5 pt-1 text-[14px] font-semibold">
              {STATUS[s].label}
              <span className="tabular text-hint">{list.length}</span>
            </h3>
            <div className={cn("grid gap-2", only && "grid-cols-[repeat(auto-fill,minmax(260px,1fr))]")}>
              {list.map((l) => {
                const due = !!l.nextAt && l.nextAt <= today && s !== "joined" && s !== "lost"
                return (
                  <button key={l.id} type="button" onClick={() => onOpen(l)} className="rounded-xl bg-card p-3 text-left shadow-card transition hover:shadow-float">
                    <span className="block font-semibold leading-snug">{l.name}</span>
                    {l.subject && <span className="mt-0.5 block text-[13px] text-hint">{l.subject}</span>}
                    {l.phone && <span className="tabular mt-1.5 block text-[14px]">{l.phone}</span>}
                    {l.nextAt && s !== "joined" && s !== "lost" && (
                      <span className={cn("mt-1.5 block text-[13px] font-medium", due ? "text-danger" : "text-hint")}>{due ? "Bugun bog'laning" : dayLabel(l.nextAt).full}</span>
                    )}
                  </button>
                )
              })}
              {list.length === 0 && <p className="px-1.5 pb-2 text-[13px] text-hint">Hech kim yo'q</p>}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function LeadSheet({ centerId, value, onClose, onDone }: { centerId: string; value: Partial<Lead> | null; onClose: () => void; onDone: () => void }) {
  const [l, setL] = useState<Partial<Lead>>({})
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (value) setL(value)
  }, [value])
  const set = (x: Partial<Lead>) => setL((p) => ({ ...p, ...x }))
  const day = (n: number) => {
    const d = new Date()
    d.setDate(d.getDate() + n)
    return isoDate(d)
  }
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true)
    try {
      await fn()
      haptic.success()
      toast.success(msg)
      onDone()
      onClose()
    } catch (e: any) {
      toast.error("Saqlanmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }
  const tel = (l.phone ?? "").replace(/[^\d+]/g, "")
  return (
    <Sheet
      open={!!value}
      onClose={() => !busy && onClose()}
      title={l.id ? l.name || "Mijoz" : "Yangi mijoz"}
      footer={
        <div className="flex gap-2">
          {l.id && (
            <Button size="lg" variant="danger-soft" className="w-auto px-4" aria-label="O'chirish" disabled={busy} onClick={() => run(() => api.deleteLead(centerId, l.id!), "O'chirildi")}>
              <Trash2 size={18} />
            </Button>
          )}
          <Button size="lg" className="flex-1" disabled={!l.name?.trim()} loading={busy} onClick={() => run(() => api.saveLead(centerId, l), "Saqlandi")}>
            Saqlash
          </Button>
        </div>
      }
    >
      <div className="space-y-4 pb-3">
        <Field label="Ismi">
          <Input value={l.name ?? ""} maxLength={60} placeholder="Masalan: Aziza Karimova" onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Telefon">
          <div className="flex gap-2">
            <Input value={l.phone ?? ""} inputMode="tel" maxLength={30} placeholder="+998 90 123 45 67" onChange={(e) => set({ phone: e.target.value })} />
            {tel.length >= 7 && (
              <a href={`tel:${tel}`} aria-label="Qo'ng'iroq" className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-success/12 text-success">
                <Phone size={19} />
              </a>
            )}
          </div>
        </Field>
        <Field label="Holati">
          <ChoiceChips options={ORDER} value={l.status ?? "new"} onChange={(s) => set({ status: s })} render={(s) => STATUS[s].label} />
        </Field>
        <Field label="Keyingi aloqa">
          <div className="space-y-2">
            <ChoiceChips options={["", day(0), day(1), day(3), day(7)]} value={l.nextAt ?? ""} onChange={(d) => set({ nextAt: d })} render={(d) => (d === "" ? "Belgilanmagan" : d === day(0) ? "Bugun" : d === day(1) ? "Ertaga" : d === day(3) ? "3 kundan keyin" : "1 haftadan keyin")} />
            <DateInput value={l.nextAt ?? ""} onChange={(nextAt) => set({ nextAt })} />
          </div>
        </Field>
        <Field label="Qaysi kurs">
          <Input value={l.subject ?? ""} maxLength={60} placeholder="Masalan: Ingliz tili, boshlang'ich" onChange={(e) => set({ subject: e.target.value })} />
        </Field>
        <Field label="Qayerdan bildi">
          <ChoiceChips options={SOURCES} value={l.source ?? ""} onChange={(s) => set({ source: s })} render={(s) => s} />
        </Field>
        <Field label="Izoh">
          <Textarea rows={2} maxLength={500} value={l.note ?? ""} onChange={(e) => set({ note: e.target.value })} placeholder="Masalan: kechki guruh so'radi" />
        </Field>
      </div>
    </Sheet>
  )
}
