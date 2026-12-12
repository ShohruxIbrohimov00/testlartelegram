import { useCallback, useEffect, useMemo, useState } from "react"
import { useParams } from "react-router-dom"
import { Building2, CalendarClock, Check, ClipboardList, SearchX, Sparkles, Users } from "lucide-react"
import { m as motion } from "motion/react"
import { ConfirmModal } from "@/components/ConfirmModal"
import { Screen } from "@/components/Screen"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { Callout, EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { haptic, openLink } from "@/lib/telegram"
import { cn } from "@/lib/utils"
import { daysLeft, fmtDate, money } from "@/store/billing"
import { Meter, PickRow } from "@/pages/teacher/Billing"
import { CardPaySheet } from "@/components/CardPay"
import type { CenterBillingView, Order, PayProvider, PlanId } from "@/lib/types"

/* ================= /teacher/center/:id/billing — markaz tarifi ================= */

export function CenterBilling() {
  const { id = "" } = useParams()
  const [view, setView] = useState<CenterBillingView | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    api
      .getCenterBilling(id)
      .then(setView)
      .catch((e) => setError(e?.message || "Xatolik"))
  }, [id])

  // To'lov sahifasidan qaytganda holat yangilanadi
  useEffect(() => {
    load()
    const onShow = () => document.visibilityState === "visible" && load()
    document.addEventListener("visibilitychange", onShow)
    return () => document.removeEventListener("visibilitychange", onShow)
  }, [load])

  const back = `/teacher/center/${id}`
  if (error)
    return (
      <Screen title="Markaz tarifi" back={back}>
        <EmptyState icon={<SearchX size={26} />} title="Yuklab bo'lmadi" text={error} />
      </Screen>
    )
  if (!view)
    return (
      <Screen title="Markaz tarifi" back={back}>
        <PageSkeleton />
      </Screen>
    )

  return (
    <Screen
      title="Markaz tarifi"
      back={back}
      subtitle="Bitta to'lov markazning barcha sinf guruhlarini qamraydi — o'qituvchilar alohida to'lamaydi."
    >
      <div className="split flex flex-col gap-5">
      <Status view={view} />
      {view.canPay ? (
        <div className="split-main min-w-0">
          <PlanPicker view={view} onPaid={load} />
        </div>
      ) : (
        <Callout tone="info" icon={<Building2 size={18} />}>
          Tarifni markaz egasi{view.owner ? ` (${view.owner})` : ""} to'laydi. Siz holatni ko'rasiz.
        </Callout>
      )}
      <History view={view} />
      </div>
    </Screen>
  )
}

function planName(view: CenterBillingView, id?: PlanId) {
  return view.plans.find((p) => p.id === id)?.name ?? id ?? ""
}

/* ---------------- Joriy holat ---------------- */

function Status({ view }: { view: CenterBillingView }) {
  const sub = view.sub
  const plan = view.plans.find((p) => p.id === sub?.plan)
  if (!sub || !plan)
    return (
      <Callout tone="info" icon={<Users size={18} />}>
        Markaz tarifi hali olinmagan. Hozir har bir o'qituvchi o'z obunasi bilan ishlaydi
        {view.teacherSubs > 0 ? ` (${view.teacherSubs} ta o'qituvchi obunasi markaz guruhlarini qamrab turibdi)` : ""}.
      </Callout>
    )
  if (!view.active)
    return (
      <Callout tone="danger" icon={<CalendarClock size={18} />}>
        {plan.name} tarifi {fmtDate(sub.until)} kuni tugadi. O'qituvchilar markaz guruhlariga faqat o'z obunasi bilan test
        chiqara oladi.
      </Callout>
    )
  const left = daysLeft(sub.until, view.serverNow)
  const names = view.centers.filter((c) => c.mine).map((c) => c.name)
  const total = view.centers.filter((c) => c.mine).reduce((s, c) => s + c.groups, 0)
  return (
    <Section title="Joriy tarif" footer={`Filiallar: ${names.join(", ")}`}>
      <div className="space-y-4 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[19px] font-bold tracking-[-0.015em]">{plan.name}</h3>
            <p className="text-sm text-hint">
              {fmtDate(sub.until)} gacha · {left} kun qoldi
            </p>
          </div>
          <Badge tone={left <= 3 ? "warning" : "success"}>Faol</Badge>
        </div>
        <Meter icon={<Users size={17} />} label="Guruhlar" used={view.covered} max={plan.groups} />
        <Meter icon={<ClipboardList size={17} />} label="Testlar (bu oy)" used={view.usedTests} max={plan.tests} />
        <Meter icon={<Sparkles size={17} />} label="AI skaner (bu oy)" used={view.usedScans} max={plan.scans} />
        {total > plan.groups && (
          <p className="text-[13px] leading-snug text-warning">
            Filiallarda {total} ta guruh — tarifga {plan.groups} tasi kiradi. Qolganlari o'qituvchining o'z obunasi bilan
            ishlaydi. Kattaroq tarifni tanlang.
          </p>
        )}
      </div>
    </Section>
  )
}

/* ---------------- Tarif tanlash va to'lov ---------------- */

const PROVIDERS: { id: PayProvider; label: string }[] = [
  { id: "payme", label: "Payme" },
  { id: "click", label: "Click" },
]

function PlanPicker({ view, onPaid }: { view: CenterBillingView; onPaid: () => void }) {
  const current = view.sub?.plan
  const [planId, setPlanId] = useState<PlanId>(current ?? view.plans[0].id)
  const plan = view.plans.find((p) => p.id === planId) ?? view.plans[0]
  const maxCenters = plan.centers ?? 1

  // Boshlang'ich tanlov: obunadagi filiallar, bo'lmasa — shu markaz
  const initial = useMemo(() => {
    const mine = view.centers.filter((c) => c.mine).map((c) => c.id)
    return mine.length ? mine : [view.currentId]
  }, [view.centers, view.currentId])
  const [picked, setPicked] = useState<string[]>(initial)
  const ids = picked.slice(0, maxCenters)
  const groups = view.centers.filter((c) => ids.includes(c.id)).reduce((s, c) => s + c.groups, 0)
  const [demo, setDemo] = useState<{ id: string; amount: number } | null>(null)
  const [busy, setBusy] = useState<PayProvider | null>(null)
  const [cardOrder, setCardOrder] = useState<Order | null>(null)

  const toggle = (cid: string) => {
    if (picked.includes(cid)) return setPicked(picked.filter((x) => x !== cid))
    if (maxCenters === 1) return setPicked([cid])
    if (ids.length >= maxCenters) {
      toast.warning(`${plan.name} tarifida ${maxCenters} ta filial`, "Avval boshqasini olib tashlang yoki kattaroq tarif tanlang")
      return
    }
    setPicked([...ids, cid])
  }

  const renew = view.active && current === plan.id
  const pay = async (provider: PayProvider) => {
    if (ids.length === 0) {
      toast.error("Kamida bitta filial tanlang")
      return
    }
    setBusy(provider)
    try {
      const res = await api.centerOrder(view.currentId, plan.id, ids, provider)
      if (provider === "demo") setDemo({ id: res.order.id, amount: res.order.amount })
      else if (provider === "card") setCardOrder(res.order)
      else {
        openLink(res.payUrl)
        toast.info("To'lov sahifasi ochildi", "To'lagach shu yerga qayting — tarif o'zi yangilanadi")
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
      <h2 className="px-1 text-[13px] font-semibold text-hint">
        {view.active ? "Uzaytirish yoki tarifni almashtirish" : "Tariflar"}
      </h2>
      <div className="grid grid-cols-3 gap-2">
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
              <span className="tabular mt-0.5 block text-[13px] text-hint">{(p.price / 1_000_000).toLocaleString("ru-RU")} mln</span>
              {p.id === current && view.active && (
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
            <span className="tabular text-[30px] font-bold tracking-[-0.03em]">{money(plan.price)}</span>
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
            Filiallar: {ids.length} / {maxCenters}
          </p>
          {view.centers.map((c) => {
            const on = ids.includes(c.id)
            return (
              <PickRow
                key={c.id}
                on={on}
                multi={maxCenters > 1}
                onClick={() => toggle(c.id)}
                title={c.name}
                note={`${c.groups} ta guruh`}
              />
            )
          })}
          {groups > plan.groups && (
            <p className="px-4 pb-1 text-[13px] text-warning">
              Tanlangan filiallarda {groups} ta guruh — {plan.name} tarifiga {plan.groups} tasi kiradi.
            </p>
          )}
          {view.centers.length < maxCenters && (
            <p className="px-4 pb-1 text-[13px] text-hint">
              Yangi filial — alohida xodimlar guruhi bilan yana bitta markaz oching (O'quv markaz → yangi markaz).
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
            <p className="text-center text-sm text-hint">To'lov tizimi hali ulanmagan.</p>
          )}
        </div>
      </motion.div>
      <p className="px-1 text-[13px] leading-snug text-hint">
        Markaz guruhiga test chiqarilganda limit markaz tarifidan yeyiladi, o'qituvchining o'z obunasi tejaladi. Muddatdan oldin
        to'lansa, 30 kun davomiga qo'shiladi; tugashiga 3 kun qolganda bot eslatadi.
      </p>

      <CardPaySheet order={cardOrder} card={view.card} onClose={() => setCardOrder(null)} onSent={onPaid} />
      <ConfirmModal
        open={!!demo}
        onClose={() => setDemo(null)}
        onConfirm={async () => {
          if (!demo) return
          try {
            await api.demoPay(demo.id)
            haptic.success()
            toast.success("To'lov qabul qilindi", `${plan.name} — 30 kun`)
            onPaid()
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

/* ---------------- To'lovlar tarixi ---------------- */

const PROVIDER_NAME: Record<PayProvider, string> = { payme: "Payme", click: "Click", demo: "Demo", card: "Karta" }

function History({ view }: { view: CenterBillingView }) {
  if (view.orders.length === 0) return null
  return (
    <Section title="To'lovlar tarixi">
      {view.orders.map((o) => (
        <Row
          key={o.id}
          title={`${planName(view, o.plan)} · ${o.centerIds?.length ?? 0} filial`}
          subtitle={`${fmtDate(o.paidAt ?? o.createdAt)} · ${PROVIDER_NAME[o.provider]} · №${o.id}`}
          trailing={<span className="tabular font-semibold">{money(o.amount)}</span>}
        />
      ))}
    </Section>
  )
}
