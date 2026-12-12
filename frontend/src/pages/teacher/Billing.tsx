import { useEffect, useMemo, useState, type ReactNode } from "react"
import { InviteBanner } from "@/components/growth/InviteBanner"
import { CalendarClock, Check, ClipboardList, Gift, Sparkles } from "lucide-react"
import { m as motion } from "motion/react"
import { Screen } from "@/components/Screen"
import { ConfirmModal } from "@/components/ConfirmModal"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { Callout } from "@/components/ui/feedback"
import { Progress } from "@/components/ui/progress"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { cn } from "@/lib/utils"
import { haptic, openLink } from "@/lib/telegram"
import { billingCourses, currentPlan, daysLeft, fmtDate, money, planById, useBilling, type BillingCourse } from "@/store/billing"
import { CardPaySheet } from "@/components/CardPay"
import type { BillingView, Order, PayProvider, PlanId } from "@/lib/types"

export function Billing() {
  const view = useBilling((s) => s.view)
  const loaded = useBilling((s) => s.loaded)
  const load = useBilling((s) => s.load)

  // To'lov sahifasidan qaytganda holat yangilanadi
  useEffect(() => {
    void load()
    const onShow = () => document.visibilityState === "visible" && void load()
    document.addEventListener("visibilitychange", onShow)
    return () => document.removeEventListener("visibilitychange", onShow)
  }, [load])

  if (!view)
    return (
      <Screen title="Obuna">
        <div className="grid place-items-center py-16 text-hint">
          {loaded ? "Obuna ma'lumotlari yuklanmadi." : <Spinner />}
        </div>
      </Screen>
    )

  return (
    <Screen title="Obuna" subtitle="Bitta kurs: bitta guruh va unga ulangan kanal. O'quvchilar to'lamaydi.">
      <div className="split flex flex-col gap-5">
        <StatusCard view={view} />
        <div className="split-main flex min-w-0 flex-col gap-5">
          <TrialOffer view={view} />
          <PlanPicker view={view} />
        </div>
        <InviteBanner teacher />
        <History view={view} />
      </div>
    </Screen>
  )
}

/* ---------------- Joriy holat ---------------- */

function StatusCard({ view }: { view: BillingView }) {
  const plan = currentPlan(view)
  const sub = view.sub
  if (!sub || !plan) return null
  const left = daysLeft(sub.until, view.serverNow)
  const names = billingCourses(view).filter((g) => g.mine).map((g) => g.name)
  const trial = sub.plan === "trial"

  if (!view.active)
    return (
      <Callout tone="danger" icon={<CalendarClock size={18} />}>
        {trial ? "Bepul haftangiz" : `«${plan.name}» tarifi`} {fmtDate(sub.until)} kuni tugadi. Kurs va natijalar joyida turibdi. Yangi dars va test qo'shish
        uchun pastda tarif tanlang.
      </Callout>
    )

  return (
    <Section
      title="Joriy obuna"
      footer={names.length ? `Kurs: ${names.join(", ")}` : undefined}
    >
      <div className="space-y-4 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[19px] font-bold tracking-[-0.015em]">{plan.name}</h3>
            <p className="text-sm text-hint">
              {fmtDate(sub.until)} gacha · {left} kun qoldi
            </p>
          </div>
          <Badge tone={left <= 3 ? "warning" : trial ? "primary" : "success"}>
            {trial ? "Bepul" : "Faol"}
          </Badge>
        </div>
        <Meter
          icon={<ClipboardList size={17} />}
          label={trial ? "Testlar" : "Testlar (bu oy)"}
          used={view.usedTests}
          max={plan.tests}
        />
        <Meter icon={<Sparkles size={17} />} label={trial ? "AI skaner" : "AI skaner (bu oy)"} used={view.usedScans} max={plan.scans} />
      </div>
    </Section>
  )
}

export function Meter({ icon, label, used, max }: { icon: ReactNode; label: string; used: number; max: number }) {
  const pct = max ? Math.round((used / max) * 100) : 100
  const tone = pct >= 90 ? "danger" : pct >= 70 ? "warning" : "primary"
  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-[15px]">
        <span className="flex items-center gap-2 font-medium">
          <span className="text-pen">{icon}</span>
          {label}
        </span>
        <span className="tabular font-semibold">
          {used} / {max}
        </span>
      </div>
      <Progress value={pct} tone={tone} className="h-2" />
    </div>
  )
}

/* ---------------- Bepul sinov ---------------- */

function TrialOffer({ view }: { view: BillingView }) {
  const setView = useBilling((s) => s.set)
  const open = billingCourses(view).filter((g) => g.trialOpen)
  const [pick, setPick] = useState<string | null>(null)
  if (view.active || view.sub?.trialUsed || open.length === 0) return null
  const chosen = open.find((g) => g.id === pick)

  return (
    <Section
      title="Bepul hafta"
      footer={`7 kun: 1 ta kurs, ${view.trial.tests} ta test va ${view.trial.scans} ta AI skaner. Bir marta beriladi. Hozir bosish shart emas: birinchi dars yoki testingiz bilan o'zi boshlanadi.`}
    >
      <div className="flex items-center gap-3 px-4 pt-4">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-pen-soft text-pen">
          <Gift size={19} />
        </span>
        <p className="text-[15px] font-semibold leading-snug">Bir hafta bepul. Qaysi kursdan boshlaysiz?</p>
      </div>
      <div className="pt-2">
        {open.map((g) => (
          <PickRow key={g.id} on={pick === g.id} onClick={() => setPick(g.id)} title={g.name} />
        ))}
      </div>
      <div className="p-4 pt-2">
        <Button
          size="lg"
          disabled={!chosen}
          onClick={async () => {
            if (!chosen) return
            try {
              setView(await api.startTrial(chosen.ref))
              haptic.success()
              toast.success("Bepul hafta boshlandi", `«${chosen.name}», 7 kun`)
            } catch (e) {
              toast.error("Boshlab bo'lmadi", (e as Error)?.message)
            }
          }}
        >
          Bepul haftani boshlash
        </Button>
      </div>
    </Section>
  )
}

/* ---------------- Tarif tanlash va to'lov ---------------- */

const PROVIDERS: { id: PayProvider; label: string }[] = [
  { id: "payme", label: "Payme" },
  { id: "click", label: "Click" },
]

function PlanPicker({ view }: { view: BillingView }) {
  const setView = useBilling((s) => s.set)
  const paidPlan = view.sub && view.sub.plan !== "trial" ? view.sub.plan : null
  const [planId, setPlanId] = useState<PlanId>(view.plans.some((p) => p.id === paidPlan) ? paidPlan! : view.plans[0].id)
  const plan = view.plans.find((p) => p.id === planId) ?? view.plans[0]
  const rows = useMemo(() => billingCourses(view), [view])

  // Boshlang'ich tanlov: obunamdagi kurslar; bitta kursi bor o'qituvchida — o'sha
  const initial = useMemo(() => (rows.length === 1 ? rows : rows.filter((g) => g.mine)).map((g) => g.id), [rows])
  const [picked, setPicked] = useState<string[]>(initial)
  const ids = picked.slice(0, plan.groups)
  const over = picked.length > plan.groups
  const [demo, setDemo] = useState<{ id: string; amount: number } | null>(null)
  const [busy, setBusy] = useState<PayProvider | null>(null)
  const [cardOrder, setCardOrder] = useState<Order | null>(null)

  const toggle = (g: BillingCourse) => {
    if (plan.groups === 1) return setPicked([g.id]) // bitta kurslik tarif: tanlov almashadi
    if (picked.includes(g.id)) return setPicked(picked.filter((x) => x !== g.id))
    if (ids.length >= plan.groups) {
      toast.warning(`«${plan.name}» tarifi ${plan.groups} ta kurs uchun`, "Avval boshqasini olib tashlang yoki kattaroq tarif tanlang")
      return
    }
    setPicked([...ids, g.id])
  }

  const renew = view.active && paidPlan === plan.id
  const pay = async (provider: PayProvider) => {
    if (ids.length === 0) {
      toast.error("Qaysi kurs uchun ekanini tanlang")
      return
    }
    setBusy(provider)
    try {
      const res = await api.createOrder(plan.id, rows.filter((g) => ids.includes(g.id)).map((g) => g.ref), provider)
      if (provider === "demo") setDemo({ id: res.order.id, amount: res.order.amount })
      else if (provider === "card") setCardOrder(res.order)
      else {
        openLink(res.payUrl)
        toast.info("To'lov sahifasi ochildi", "To'lagach shu yerga qayting — obuna o'zi yangilanadi")
      }
    } catch (e) {
      toast.error("Buyurtma yaratilmadi", (e as Error)?.message)
    } finally {
      setBusy(null)
    }
  }

  const anyProvider = view.providers.payme || view.providers.click || view.demoPay || !!view.providers.card

  return (
    <section className="space-y-3">
      <h2 className="px-1 text-[13px] font-semibold text-hint">{view.active && paidPlan ? "Uzaytirish yoki tarifni almashtirish" : "Tariflar"}</h2>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${view.plans.length}, minmax(0,1fr))` }}>
        {view.plans.map((p) => {
          const on = p.id === plan.id
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                haptic.select()
                setPlanId(p.id)
              }}
              className={cn(
                "relative rounded-2xl border-2 bg-card px-3 py-3 text-left transition",
                on ? "border-pen" : "border-transparent shadow-card",
              )}
            >
              <span className="block truncate text-sm font-semibold">{p.name}</span>
              <span className="tabular mt-0.5 block text-[13px] text-hint">Oyiga {Math.round(p.price / 1000)} ming so'm</span>
              {p.id === paidPlan && view.active && (
                <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-success" aria-label="Joriy" />
              )}
            </button>
          )
        })}
      </div>

      <motion.div
        key={plan.id}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="overflow-hidden rounded-card bg-card shadow-card md:grid md:grid-cols-2"
      >
        <div className="p-5 pb-3 lg:p-6">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[19px] font-bold tracking-[-0.015em]">{plan.name}</h3>
            {renew && <Badge tone="success">Joriy tarif</Badge>}
          </div>
          <p className="mt-1">
            <span className="tabular text-[32px] font-bold tracking-[-0.03em]">{money(plan.price)}</span>
            <span className="text-hint"> / 30 kun</span>
          </p>
          <ul className="mt-4 space-y-2.5">
            {plan.features.map((f) => (
              <li key={f} className="flex gap-2.5 text-[15px] leading-snug">
                <Check size={18} className="mt-0.5 shrink-0 text-success" strokeWidth={2.5} />
                {f}
              </li>
            ))}
          </ul>
        </div>

        <div className="border-t border-line pt-2 md:border-l md:border-t-0 md:py-4">
          <p className="px-4 pb-1 pt-2 text-[13px] font-semibold text-hint">
            {plan.groups > 1 ? `Qaysi kurslar uchun: ${ids.length} / ${plan.groups}` : "Qaysi kurs uchun"}
          </p>
          {rows.length === 0 && (
            <p className="px-4 pb-3 text-sm text-hint">Siz admin bo'lgan guruh yo'q. Avval botni guruhga qo'shing.</p>
          )}
          {rows.map((g) => {
            const on = picked.includes(g.id)
            const cut = on && !ids.includes(g.id)
            return (
              <PickRow
                key={g.id}
                on={on && !cut}
                multi={plan.groups > 1}
                onClick={() => toggle(g)}
                title={g.name}
                note={
                  g.byCenter
                    ? `«${g.byCenter}» markaz tarifida`
                    : g.byOther && !g.mine
                        ? "boshqa admin obunasida"
                        : g.course
                          ? g.chats.join(" va ")
                          : "hali kurs ochilmagan"
                }
              />
            )
          })}
          {over && plan.groups > 1 && (
            <p className="px-4 pb-1 text-[13px] text-warning">
              «{plan.name}» tarifi {plan.groups} ta kurs uchun, ortiqchasi kirmaydi.
            </p>
          )}
        </div>

        <div className="space-y-2 p-4 md:col-span-2 lg:flex lg:flex-wrap lg:gap-3 lg:space-y-0 lg:border-t lg:border-line lg:px-6">
          {PROVIDERS.filter((p) => view.providers[p.id as "payme" | "click"]).map((p) => (
            <Button key={p.id} size="lg" loading={busy === p.id} disabled={!!busy} onClick={() => pay(p.id)}>
              {p.label} orqali {renew ? "uzaytirish" : "to'lash"} · {money(plan.price)}
            </Button>
          ))}
          {view.providers.card && (
            <Button size="lg" variant={view.providers.payme || view.providers.click ? "secondary" : "primary"} loading={busy === "card"} disabled={!!busy} onClick={() => pay("card")}>
              Kartaga {renew ? "uzaytirish" : "to'lash"} · {money(plan.price)}
            </Button>
          )}
          {view.demoPay && (
            <Button size="lg" variant="quiet" loading={busy === "demo"} disabled={!!busy} onClick={() => pay("demo")}>
              Demo to'lov · {money(plan.price)}
            </Button>
          )}
          {!anyProvider && (
            <p className="text-center text-sm text-hint">To'lov tizimi hali ulanmagan. Tez orada Payme va Click orqali to'lash mumkin bo'ladi.</p>
          )}
        </div>
      </motion.div>
      <p className="px-1 text-[13px] leading-snug text-hint">
        {view.active && paidPlan
          ? "Oldindan to'lasangiz, 30 kun joriy muddat ustiga qo'shiladi. Tarifni almashtirsangiz, qolgan kunlar narxga qarab qayta hisoblanadi. Tugashiga 3 kun qolganda bot eslatadi."
          : "To'lov tasdiqlangach obuna 30 kunga yoqiladi, pul o'zi avtomatik yechilmaydi. Tugashiga 3 kun qolganda bot eslatadi."}
      </p>

      <CardPaySheet
        order={cardOrder}
        card={view.card}
        onClose={() => setCardOrder(null)}
        onSent={() => void api.getBilling().then(setView).catch(() => {})}
      />
      <ConfirmModal
        open={!!demo}
        onClose={() => setDemo(null)}
        onConfirm={async () => {
          if (!demo) return
          try {
            setView(await api.demoPay(demo.id))
            haptic.success()
            toast.success("To'lov qabul qilindi", `«${plan.name}», 30 kun`)
          } catch (e) {
            toast.error("To'lab bo'lmadi", (e as Error)?.message)
          }
        }}
        title={`${plan.name} — ${money(demo?.amount ?? plan.price)}`}
        text="Demo rejimi: pul yechilmaydi, buyurtma to'langan deb belgilanadi."
        confirmLabel="To'lash"
      />
    </section>
  )
}

/** Tanlanadigan guruh qatori (radio yoki checkbox ko'rinishida) */
export function PickRow({
  on,
  multi,
  title,
  note,
  onClick,
}: {
  on: boolean
  multi?: boolean
  title: string
  note?: string
  onClick: () => void
}) {
  return (
    <Row
      onClick={onClick}
      leading={
        <span
          className={cn(
            "grid h-[22px] w-[22px] place-items-center border-2 transition",
            multi ? "rounded-md" : "rounded-full",
            on ? "border-pen bg-pen text-primary-fg" : "border-line",
          )}
        >
          {on && <Check size={14} strokeWidth={3} />}
        </span>
      }
      title={title}
      subtitle={note}
    />
  )
}

/* ---------------- To'lovlar tarixi ---------------- */

const PROVIDER_NAME: Record<PayProvider, string> = { payme: "Payme", click: "Click", demo: "Demo", card: "Karta" }

function History({ view }: { view: BillingView }) {
  const paid = view.orders.filter((o) => o.status === "paid")
  const [open, setOpen] = useState<Order | null>(null)
  const setView = useBilling((s) => s.set)
  // Kartaga to'lovlar: chek yuklanmagan / tasdiqlanmoqda / rad etilgan
  const card = view.orders.filter((o) => o.provider === "card" && o.status !== "paid" && (o.status === "pending" || o.receiptAt))
  if (paid.length === 0 && card.length === 0) return null
  return (
    <>
    {card.length > 0 && (
      <Section title="Kartaga to'lovlar">
        {card.map((o) => (
          <Row
            key={o.id}
            onClick={o.status === "pending" ? () => setOpen(o) : undefined}
            chevron={o.status === "pending"}
            title={`${planById(view, o.plan)?.name ?? o.plan} · ${money(o.amount)}`}
            subtitle={
              o.status === "cancelled"
                ? `Rad etildi${o.rejectNote ? `: ${o.rejectNote}` : ""}`
                : o.receiptAt
                  ? "Chek tekshirilmoqda"
                  : "Chek yuklanmagan — bosing"
            }
          />
        ))}
        <CardPaySheet
          order={open}
          card={view.card}
          onClose={() => setOpen(null)}
          onSent={() => void api.getBilling().then(setView).catch(() => {})}
        />
      </Section>
    )}
    {paid.length > 0 && (
    <Section title="To'lovlar tarixi">
      {paid.map((o) => (
        <Row
          key={o.id}
          title={`${planById(view, o.plan)?.name ?? o.plan} · ${o.groupIds.length} kurs`}
          subtitle={`${fmtDate(o.paidAt ?? o.createdAt)} · ${PROVIDER_NAME[o.provider]} · №${o.id}`}
          trailing={<span className="tabular font-semibold">{money(o.amount)}</span>}
        />
      ))}
    </Section>
    )}
    </>
  )
}

