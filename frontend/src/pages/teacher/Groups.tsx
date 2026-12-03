import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { Bot, ChevronRight, Users } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Onboarding } from "@/components/Onboarding"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardText, CardTitle } from "@/components/ui/card"
import { Modal } from "@/components/ui/modal"
import { planOf, useBilling } from "@/store/billing"
import { useMyGroups } from "@/store/teacherData"

export function TeacherGroups() {
  const navigate = useNavigate()
  const groups = useMyGroups()
  const plans = useBilling((s) => s.plans)
  const planId = useBilling((s) => s.plan)
  const plan = planOf(plans, planId)
  const [help, setHelp] = useState(false)

  if (groups.length === 0) return (
    <Screen title="Guruhlarim" subtitle="Siz admin bo'lgan Telegram guruhlar">
      <Onboarding />
    </Screen>
  )

  const over = groups.length > plan.groups

  return (
    <Screen title="Guruhlarim" subtitle="Siz admin bo'lgan va bot qo'shilgan Telegram guruhlar" actions={<Badge tone={over ? "danger" : "primary"}>{groups.length} / {plan.groups} guruh · {plan.name}</Badge>}>
      <Card className="flex items-start gap-3 bg-primary/10">
        <Bot className="mt-0.5 shrink-0 text-primary" />
        <div className="flex-1">
          <CardTitle className="text-base">Yangi guruh qo'shish</CardTitle>
          <CardText className="mt-1">Botni Telegram guruhingizga qo'shing va admin qiling. Guruh shu yerda o'zi paydo bo'ladi.</CardText>
          <Button size="sm" variant="secondary" className="mt-3" onClick={() => setHelp(true)}>Yo'riqnoma</Button>
        </div>
      </Card>

      {over && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border border-danger/40">
          <CardText className="text-danger">Tarifingizdagi guruhlar limitidan oshdingiz.</CardText>
          <Button size="sm" onClick={() => navigate("/teacher/billing")}>Tarifni oshirish</Button>
        </Card>
      )}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {groups.map((g) => (
          <Card key={g.id} role="button" onClick={() => navigate(`/teacher/groups/${g.id}`)} className="flex cursor-pointer items-center justify-between gap-3 transition hover:shadow-md active:scale-[0.99]">
            <div className="min-w-0">
              <CardTitle className="truncate text-base">{g.name}</CardTitle>
              <CardText>{g.subject}</CardText>
            </div>
            <div className="flex items-center gap-2">
              <Badge tone="primary"><Users size={12} className="mr-1" /> {g.students}</Badge>
              <ChevronRight size={18} className="text-hint" />
            </div>
          </Card>
        ))}
      </section>

      <Modal open={help} onClose={() => setHelp(false)} title="Guruh qo'shish" wide>
        <Onboarding title="Botni yangi guruhga ulash" />
        <Button className="mt-4 w-full" variant="outline" onClick={() => setHelp(false)}>Yopish</Button>
      </Modal>
    </Screen>
  )
}