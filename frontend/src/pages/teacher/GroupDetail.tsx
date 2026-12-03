import { useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { ArrowLeft, Info } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { Screen } from "@/components/Screen"
import { StatusBadge } from "@/components/StatusBadge"
import { Button } from "@/components/ui/button"
import { Card, CardText, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import * as api from "@/lib/api"
import { groupName } from "@/lib/names"

export function GroupDetail() {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const [q, setQ] = useState("")
  const [detail, setDetail] = useState<api.GroupDetail | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.getGroupDetail(id).then(setDetail).catch((e) => setError(e?.message || "Xatolik"))
  }, [id])

  if (error) return (
    <Screen title="Guruh topilmadi">
      <Card className="py-10 text-center">
        <CardText>{error}</CardText>
        <div className="mt-4"><Button onClick={() => navigate("/teacher/groups")}>Guruhlarga qaytish</Button></div>
      </Card>
    </Screen>
  )

  if (!detail) return (
    <Screen title="Guruh"><div className="grid place-items-center py-20 text-hint">Yuklanmoqda…</div></Screen>
  )

  const { group, avg, members, tests: gTests } = detail
  const shown = members.filter((m) => m.student.name.toLowerCase().includes(q.trim().toLowerCase()))

  return (
    <Screen title={group.name} subtitle={group.subject} actions={<Button variant="outline" onClick={() => navigate("/teacher/groups")}><ArrowLeft size={18} /> Guruhlar</Button>}>
      <section className="grid grid-cols-3 gap-3">
        <Card><CardText>A'zolar</CardText><p className="mt-1 text-3xl font-bold">{members.length}</p></Card>
        <Card><CardText>O'rtacha natija</CardText><p className="mt-1 text-3xl font-bold">{avg}%</p></Card>
        <Card><CardText>Testlar</CardText><p className="mt-1 text-3xl font-bold">{gTests.length}</p></Card>
      </section>

      <Card className="flex items-start gap-3 bg-primary/10">
        <Info className="mt-0.5 shrink-0 text-primary" size={20} />
        <CardText>A'zolarni Telegram guruhning o'zida qo'shasiz yoki chiqarasiz. Ro'yxat shu yerda avtomat yangilanadi.</CardText>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Card className="space-y-3 p-0">
          <div className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base">A'zolar ({shown.length})</CardTitle>
            <Input className="h-10 sm:w-60" placeholder="Ism bo'yicha qidirish" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="divide-y divide-border border-t border-border">
            {shown.map((m) => {
              const others = m.otherGroups ?? []
              return (
                <button key={m.student.id} onClick={() => navigate(`/teacher/students/${m.student.id}`)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-hint/10">
                  <Avatar name={m.student.name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{m.student.name}</p>
                    {others.length > 0 && <p className="truncate text-xs text-hint">Yana: {others.map(groupName).join(", ")}</p>}
                  </div>
                  <div className="text-right">
                    <p className="font-bold">{m.avg}%</p>
                    <p className="text-xs text-hint">{m.tests} ta test</p>
                  </div>
                </button>
              )
            })}
            {shown.length === 0 && <CardText className="p-6 text-center">O'quvchi topilmadi.</CardText>}
          </div>
        </Card>

        <Card className="space-y-3 self-start">
          <CardTitle className="text-base">Guruh testlari</CardTitle>
          {gTests.length === 0 && <CardText>Bu guruhga hali test berilmagan.</CardText>}
          {gTests.map((t) => (
            <div key={t.id} className="flex items-center justify-between gap-2 rounded-xl bg-surface p-3">
              <div className="min-w-0">
                <p className="truncate font-semibold">{t.title}</p>
                <p className="text-xs text-hint">{t.questions} ta savol</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <StatusBadge status={t.status} />
                {t.status === "finished" && <button className="text-xs font-semibold text-primary" onClick={() => navigate(`/teacher/results/${t.id}`)}>Tahlil</button>}
                {t.status === "active" && <button className="text-xs font-semibold text-primary" onClick={() => navigate(`/teacher/radar/${t.id}`)}>Radar</button>}
              </div>
            </div>
          ))}
        </Card>
      </div>
    </Screen>
  )
}