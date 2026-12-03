import { useState, type ReactNode } from "react"
import { Check, Sparkles, Users } from "lucide-react"
import { motion } from "motion/react"
import { Screen } from "@/components/Screen"
import { ConfirmModal } from "@/components/ConfirmModal"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { toast } from "@/components/ui/toast"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"
import { planOf, useBilling } from "@/store/billing"
import { useSession } from "@/store/session"
import { useMyGroups } from "@/store/teacherData"
import type { Plan } from "@/lib/types"

const money = (n: number) => (n === 0 ? "Bepul" : `${n.toLocaleString("ru-RU")} so'm`)

export function Billing() {
  const { plan, aiUsed, payments, plans, setPlan, resetUsage } = useBilling()
  const isMock = useSession((s) => s.isMock)
  const groups = useMyGroups()
  const [pick, setPick] = useState<Plan | null>(null)
  const [view, setView] = useState<string>(plan)

  if (!plans.length)
    return (
      <Screen title="Tarif">
        <p className="py-10 text-center text-hint">Tariflar ro'yxati yuklanmadi.</p>
      </Screen>
    )

  const current = planOf(plans, plan)
  const left = Math.max(0, current.scans - aiUsed)
  const pct = Math.round((aiUsed / current.scans) * 100)
  const gPct = Math.round((groups.length / current.groups) * 100)
  const selected = plans.find((p) => p.id === view) ?? current

  return (
    <Screen title="Tarif" subtitle="Limitlar har oyning 1-sanasida yangilanadi.">
      <Section title="Bu oy">
        <div className="space-y-4 p-4">
          <Meter
            icon={<Sparkles size={17} />}
            label="AI skaner"
            value={`${aiUsed} / ${current.scans}`}
            pct={pct}
            note={`${left} ta qoldi`}
          />
          <Meter
            icon={<Users size={17} />}
            label="Guruhlar"
            value={`${groups.length} / ${current.groups}`}
            pct={gPct}
          />
        </div>
        {isMock && (
          <Row
            onClick={async () => {
              await resetUsage()
              toast.info("Hisob nolga tushirildi")
            }}
            title={<span className="text-pen">Demo: hisobni nolga tushirish</span>}
          />
        )}
      </Section>

      <section className="space-y-3">
        <h2 className="px-1 text-[13px] font-semibold text-hint">Tariflar</h2>
        {/* Tarif tanlash: segment + tanlangan tarif tafsiloti */}
        <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${plans.length}, minmax(0,1fr))` }}>
          {plans.map((p) => {
            const on = p.id === view
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  haptic.select()
                  setView(p.id)
                }}
                className={cn(
                  "relative rounded-2xl border-2 bg-card px-3 py-3 text-left transition",
                  on ? "border-pen" : "border-transparent shadow-card",
                )}
              >
                <span className="block text-sm font-semibold">{p.name}</span>
                <span className="tabular mt-0.5 block text-[13px] text-hint">
                  {p.price ? `${Math.round(p.price / 1000)}k` : "0"}
                </span>
                {p.id === plan && (
                  <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-success" aria-label="Joriy" />
                )}
              </button>
            )
          })}
        </div>

        <motion.div
          key={selected.id}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="rounded-card bg-card p-5 shadow-card"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[19px] font-bold tracking-[-0.015em]">{selected.name}</h3>
            {selected.id === plan && <Badge tone="success">Joriy tarif</Badge>}
          </div>
          <p className="mt-1">
            <span className="tabular text-[32px] font-bold tracking-[-0.03em]">{money(selected.price)}</span>
            {selected.price > 0 && <span className="text-hint"> / oy</span>}
          </p>
          <ul className="mt-4 space-y-2.5">
            {selected.features.map((f) => (
              <li key={f} className="flex gap-2.5 text-[15px] leading-snug">
                <Check size={18} className="mt-0.5 shrink-0 text-success" strokeWidth={2.5} />
                {f}
              </li>
            ))}
          </ul>
          <Button
            size="lg"
            className="mt-5"
            variant={selected.id === plan ? "quiet" : "primary"}
            disabled={selected.id === plan}
            onClick={() => setPick(selected)}
          >
            {selected.id === plan ? "Siz shu tarifdasiz" : `${selected.name} tarifiga o'tish`}
          </Button>
        </motion.div>
        <p className="px-1 text-[13px] text-hint">To'lov Payme yoki Click orqali qilinadi.</p>
      </section>

      <Section title="To'lovlar tarixi">
        {payments.length === 0 ? (
          <p className="px-4 py-4 text-sm text-hint">Hali to'lov qilinmagan.</p>
        ) : (
          payments.map((p) => (
            <Row
              key={p.id}
              title={p.plan}
              subtitle={p.date}
              trailing={<span className="tabular font-semibold">{p.amount.toLocaleString("ru-RU")} so'm</span>}
            />
          ))
        )}
      </Section>

      <ConfirmModal
        open={!!pick}
        onClose={() => setPick(null)}
        onConfirm={async () => {
          if (!pick) return
          await setPlan(pick.id)
          setView(pick.id)
          toast.success(`${pick.name} tarifi yoqildi`)
        }}
        title={`${pick?.name ?? ""} tarifiga o'tasizmi?`}
        text={
          pick && pick.price > current.price
            ? `Oyiga ${money(pick.price)}. Demo rejimida to'lov haqiqatda yechilmaydi.`
            : "Limitlar kamayadi. O'zgarish darhol kuchga kiradi."
        }
        confirmLabel="O'tish"
      />
    </Screen>
  )
}

function Meter({
  icon,
  label,
  value,
  pct,
  note,
}: {
  icon: ReactNode
  label: string
  value: string
  pct: number
  note?: string
}) {
  const tone = pct > 100 || pct >= 90 ? "danger" : pct >= 70 ? "warning" : "primary"
  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-[15px]">
        <span className="flex items-center gap-2 font-medium">
          <span className="text-pen">{icon}</span>
          {label}
        </span>
        <span className="tabular font-semibold">{value}</span>
      </div>
      <Progress value={pct} tone={tone} className="h-2" />
      {note && <p className="mt-1.5 text-[13px] text-hint">{note}</p>}
    </div>
  )
}
