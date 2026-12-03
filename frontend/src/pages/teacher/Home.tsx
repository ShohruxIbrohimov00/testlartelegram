import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { CalendarClock, Copy, CopyPlus, Eye, Play, Plus, Trash2 } from "lucide-react"
import { Screen } from "@/components/Screen"
import { StatusBadge } from "@/components/StatusBadge"
import { ConfirmModal } from "@/components/ConfirmModal"
import { DemoToggle } from "@/components/DemoToggle"
import { Onboarding } from "@/components/Onboarding"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardText, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Tabs } from "@/components/ui/tabs"
import { fmtDateTime } from "@/lib/exam"
import { openInEditor } from "@/lib/actions"
import { groupName } from "@/lib/names"
import type { Test, TestStatus } from "@/lib/types"
import { useMyGroups, useMyTests, useTestLink } from "@/store/teacherData"
import { useTests } from "@/store/tests"

type Filter = "all" | TestStatus

const DEL_TEXT: Record<TestStatus, string> = {
  active: "Test hozir ishlanmoqda. O'chirsangiz, o'quvchilar javoblari ham yo'qoladi.",
  scheduled: "Rejalashtirilgan test bekor qilinadi.",
  finished: "Test va uning barcha natijalari o'chadi.",
  draft: "Qoralama o'chadi.",
}

export function TeacherHome() {
  const navigate = useNavigate()
  const tests = useMyTests()
  const groups = useMyGroups()
  const removeTest = useTests((s) => s.removeTest)
  const startNow = useTests((s) => s.startNow)

  const [copied, setCopied] = useState<string | null>(null)
  const testLink = useTestLink()
  const [filter, setFilter] = useState<Filter>("all")
  const [del, setDel] = useState<Test | null>(null)

  if (groups.length === 0 && tests.length === 0)
    return (
      <Screen title="Xush kelibsiz!" subtitle="Boshlash uchun guruhingizni ulang">
        <Onboarding />
        <DemoToggle />
      </Screen>
    )

  const active = tests.filter((t) => t.status === "active").length
  const finished = tests.filter((t) => t.status === "finished")
  const avg = Math.round(finished.reduce((s, t) => s + (t.avg ?? 0), 0) / (finished.length || 1))
  const students = groups.reduce((s, g) => s + g.students, 0)

  const copy = (id: string) => {
    navigator.clipboard?.writeText(testLink(id))
    setCopied(id)
    setTimeout(() => setCopied(null), 1500)
  }

  const stats = [
    { label: "Faol testlar", value: active },
    { label: "Yakunlangan", value: finished.length },
    { label: "O'rtacha natija", value: `${avg}%` },
    { label: "O'quvchilar", value: students },
  ]

  const shown = tests.filter((t) => filter === "all" || t.status === filter)

  return (
    <Screen
      title="Testlarim"
      subtitle="Faol, rejalashtirilgan, yakunlangan va qoralama testlar"
      actions={
        <Button onClick={() => navigate("/teacher/new")}>
          <Plus size={18} /> Test yaratish
        </Button>
      }
    >
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label}>
            <CardText>{s.label}</CardText>
            <p className="mt-1 text-3xl font-bold">{s.value}</p>
          </Card>
        ))}
      </section>

      {tests.length === 0 ? (
        <Card className="space-y-3 py-10 text-center">
          <CardTitle>Hali test yo'q</CardTitle>
          <CardText>Rasm, PDF yoki matndan birinchi testingizni 1 daqiqada yarating.</CardText>
          <div>
            <Button onClick={() => navigate("/teacher/new")}>
              <Plus size={18} /> Birinchi testni yaratish
            </Button>
          </div>
        </Card>
      ) : (
        <>
          <Tabs
            value={filter}
            onChange={setFilter}
            items={[
              { value: "all", label: "Hammasi" },
              { value: "active", label: "Faol" },
              { value: "scheduled", label: "Rejada" },
              { value: "finished", label: "Yakunlangan" },
              { value: "draft", label: "Qoralama" },
            ]}
          />
          {shown.length === 0 && <CardText className="py-6 text-center">Bu bo'limda test yo'q.</CardText>}
          <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {shown.map((t) => {
              const names = t.groupIds.map(groupName).join(", ")
              const pct = t.total ? Math.round((t.submitted / t.total) * 100) : 0
              return (
                <Card key={t.id} className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle>{t.title}</CardTitle>
                    <StatusBadge status={t.status} />
                  </div>
                  <CardText>
                    {t.subject} · {t.questions} ta savol · {t.durationMin} daqiqa
                  </CardText>
                  {names && <CardText>{names}</CardText>}
                  {t.mode === "sheet" && (
                    <div>
                      <Badge tone="primary">Javoblar varag'i</Badge>
                    </div>
                  )}
                  {t.status === "scheduled" && t.scheduledAt && (
                    <div className="mt-1 flex items-center gap-2 rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary">
                      <CalendarClock size={16} /> Boshlanadi: {fmtDateTime(t.scheduledAt)}
                    </div>
                  )}
                  {(t.status === "active" || t.status === "finished") && (
                    <div className="mt-1">
                      <div className="mb-1 flex justify-between text-xs text-hint">
                        <span>
                          Topshirdi: {t.submitted}/{t.total}
                        </span>
                        {t.status === "active" ? (
                          <span>{t.closesAt} da yopiladi</span>
                        ) : (
                          <span>O'rtacha {t.avg ?? "—"}%</span>
                        )}
                      </div>
                      <Progress value={pct} tone={t.status === "active" ? "primary" : "success"} />
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {t.status === "active" && (
                      <>
                        <Button size="sm" onClick={() => navigate(`/teacher/radar/${t.id}`)}>
                          Jonli radar
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => navigate(`/test/${t.id}`)}>
                          <Eye size={15} /> O'quvchi ko'rinishi
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => copy(t.id)}>
                          <Copy size={15} /> {copied === t.id ? "Nusxalandi" : "Havola"}
                        </Button>
                      </>
                    )}
                    {t.status === "scheduled" && (
                      <Button size="sm" onClick={() => startNow(t.id)}>
                        <Play size={15} /> Hozir boshlash
                      </Button>
                    )}
                    {t.status === "finished" && (
                      <Button size="sm" variant="secondary" onClick={() => navigate(`/teacher/results/${t.id}`)}>
                        Tahlil
                      </Button>
                    )}
                    {t.status === "draft" && (
                      <Button size="sm" variant="secondary" onClick={() => navigate(openInEditor(t.id, false))}>
                        Davom ettirish
                      </Button>
                    )}
                    {t.status !== "draft" && (
                      <Button size="sm" variant="outline" onClick={() => navigate(openInEditor(t.id, true))}>
                        <CopyPlus size={15} /> Qayta ishlatish
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" className="ml-auto text-danger" onClick={() => setDel(t)}>
                      <Trash2 size={16} />
                    </Button>
                  </div>
                </Card>
              )
            })}
          </section>
        </>
      )}

      <DemoToggle />

      <ConfirmModal
        open={!!del}
        onClose={() => setDel(null)}
        onConfirm={() => del && removeTest(del.id)}
        title={`"${del?.title ?? ""}" o'chirilsinmi?`}
        text={del ? DEL_TEXT[del.status] : ""}
        confirmLabel="O'chirish"
        danger
      />
    </Screen>
  )
}