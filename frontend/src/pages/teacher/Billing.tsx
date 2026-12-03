import { useState } from "react"
import { Check, Sparkles } from "lucide-react"
import { Screen } from "@/components/Screen"
import { ConfirmModal } from "@/components/ConfirmModal"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardText, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { cn } from "@/lib/utils"
import { planOf, useBilling } from "@/store/billing"
import { useSession } from "@/store/session"
import { useMyGroups } from "@/store/teacherData"
import type { Plan } from "@/lib/types"

const money = (n: number) => (n === 0 ? "Bepul" : `${n.toLocaleString("ru-RU")} so'm/oy`)

export function Billing() {
  const { plan, aiUsed, payments, plans, setPlan, resetUsage } = useBilling()
  const isMock = useSession((s) => s.isMock)
  const groups = useMyGroups()
  const [pick, setPick] = useState<Plan | null>(null)

  const current = planOf(plans, plan)
  const left = Math.max(0, current.scans - aiUsed)
  const pct = Math.round((aiUsed / current.scans) * 100)
  const gPct = Math.round((groups.length / current.groups) * 100)

  return (
    <Screen title="Tarif va limit" subtitle="AI skaner va guruhlar limiti">
      <section className="grid gap-3 md:grid-cols-2">
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <CardTitle>Joriy tarif</CardTitle>
            <Badge tone="primary">{current.name}</Badge>
          </div>
          <p className="text-2xl font-bold">{money(current.price)}</p>
          <CardText>Limitlar har oyning 1-sanasida yangilanadi.</CardText>
        </Card>

        <Card className="space-y-4">
          <div>
            <div className="mb-1 flex items-center justify-between text-sm">
              <span className="flex items-center gap-1.5 font-semibold">
                <Sparkles size={16} className="text-primary" /> AI skaner
              </span>
              <span className="text-hint">
                {aiUsed} / {current.scans}
              </span>
            </div>
            <Progress value={pct} tone={pct >= 90 ? "danger" : pct >= 70 ? "warning" : "primary"} />
            <p className="mt-1 text-xs text-hint">{left} ta qoldi</p>
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between text-sm">
              <span className="font-semibold">Guruhlar</span>
              <span className="text-hint">
                {groups.length} / {current.groups}
              </span>
            </div>
            <Progress value={gPct} tone={gPct > 100 ? "danger" : "primary"} />
          </div>
          {isMock && (
            <Button size="sm" variant="ghost" className="self-start" onClick={resetUsage}>
              Demo: hisobni nolga tushirish
            </Button>
          )}
        </Card>
      </section>

      <section className="grid gap-3 md:grid-cols-3">
        {plans.map((p) => {
          const isCurrent = p.id === plan
          return (
            <Card key={p.id} className={cn("flex flex-col gap-3", isCurrent && "ring-2 ring-primary")}>
              <div className="flex items-center justify-between">
                <CardTitle>{p.name}</CardTitle>
                {isCurrent && <Badge tone="success">Joriy</Badge>}
              </div>
              <p className="text-2xl font-bold">{money(p.price)}</p>
              <ul className="flex-1 space-y-2 text-sm">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2">
                    <Check size={16} className="mt-0.5 shrink-0 text-success" />
                    {f}
                  </li>
                ))}
              </ul>
              <Button variant={isCurrent ? "outline" : "primary"} disabled={isCurrent} onClick={() => setPick(p)}>
                {isCurrent ? "Tanlangan" : "Tanlash"}
              </Button>
            </Card>
          )
        })}
      </section>

      <CardText>To'lov (Payme / Click) backend ulanganda ishlaydi.</CardText>

      <Card className="space-y-3 p-0">
        <div className="p-4 pb-0">
          <CardTitle className="text-base">To'lovlar tarixi</CardTitle>
        </div>
        {payments.length === 0 ? (
          <CardText className="p-4">Hali to'lov yo'q.</CardText>
        ) : (
          <div className="divide-y divide-border">
            {payments.map((p) => (
              <div key={p.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <span>
                  <span className="font-semibold">{p.plan}</span> <span className="text-hint">· {p.date}</span>
                </span>
                <span className="font-semibold">{p.amount.toLocaleString("ru-RU")} so'm</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <ConfirmModal
        open={!!pick}
        onClose={() => setPick(null)}
        onConfirm={() => pick && setPlan(pick.id).catch((e) => alert(e?.message || "Tarifni o'zgartirib bo'lmadi"))}
        title={`"${pick?.name ?? ""}" tarifiga o'tasizmi?`}
        text={
          pick && pick.price > current.price
            ? `${money(pick.price)}. Demo rejimida to'lov haqiqatda yechilmaydi.`
            : "Limitlar kamayadi. Demo rejimida o'zgarish darhol kuchga kiradi."
        }
        confirmLabel="Tasdiqlash"
      />
    </Screen>
  )
}