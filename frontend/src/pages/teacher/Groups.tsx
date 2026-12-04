import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { AlertTriangle, Plus } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Onboarding } from "@/components/Onboarding"
import { Avatar } from "@/components/Avatar"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { Callout } from "@/components/ui/feedback"
import { Sheet } from "@/components/ui/modal"
import { planOf, useBilling } from "@/store/billing"
import { useMyGroups } from "@/store/teacherData"

export function TeacherGroups() {
  const navigate = useNavigate()
  const groups = useMyGroups()
  const plans = useBilling((s) => s.plans)
  const planId = useBilling((s) => s.plan)
  const plan = plans.length ? planOf(plans, planId) : null
  const [help, setHelp] = useState(false)

  if (groups.length === 0)
    return (
      <Screen title="Guruhlarim" subtitle="Siz admin bo'lgan Telegram guruhlar shu yerda ko'rinadi.">
        <Onboarding />
      </Screen>
    )

  const over = plan ? groups.length > plan.groups : false
  const students = groups.reduce((s, g) => s + g.students, 0)

  return (
    <Screen
      title="Guruhlarim"
      subtitle={`${groups.length} ta guruh, ${students} ta o'quvchi`}
      actions={
        <Button size="icon" variant="secondary" aria-label="Guruh qo'shish" onClick={() => setHelp(true)}>
          <Plus size={20} strokeWidth={2.4} />
        </Button>
      }
    >
      {over && plan && (
        <Callout
          tone="danger"
          icon={<AlertTriangle size={18} />}
          action={
            <Button size="sm" variant="danger" onClick={() => navigate("/teacher/billing")}>
              Oshirish
            </Button>
          }
        >
          {plan.name} tarifida {plan.groups} ta guruh mumkin, sizda {groups.length} ta.
        </Callout>
      )}

      <Section
        title={plan ? `${groups.length} / ${plan.groups} guruh · ${plan.name}` : undefined}
        footer="A'zolar Telegram guruhning o'zida qo'shiladi yoki chiqariladi, ro'yxat shu yerda o'zi yangilanadi."
      >
        {groups.map((g) => (
          <Row
            key={g.id}
            chevron
            onClick={() => navigate(`/teacher/groups/${g.id}`)}
            leading={<Avatar name={(g.subject || "?") + " " + g.name} size={40} />}
            title={g.name}
            subtitle={g.subject || <span className="font-medium text-warning">Fan tanlanmagan</span>}
            trailing={<span className="tabular text-sm text-hint">{g.students} ta</span>}
          />
        ))}
      </Section>

      <Sheet open={help} onClose={() => setHelp(false)} title="Yangi guruh qo'shish">
        <div className="pb-4">
          <Onboarding bare />
        </div>
      </Sheet>
    </Screen>
  )
}
