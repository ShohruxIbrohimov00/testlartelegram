import { useNavigate } from "react-router-dom"
import { Clock, FileImage, ListChecks } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Card, CardText, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { useTests } from "@/store/tests"

export function StudentHome() {
  const navigate = useNavigate()
  const tests = useTests((s) => s.tests)
  // O'zim admin bo'lgan guruh testlari bu yerda emas (ular o'qituvchi bo'limida)
  const active = tests.filter((t) => t.status === "active" && !t.mine)

  return (
    <Screen title="Testlar" subtitle="Hozir ishlash mumkin bo'lgan testlar">
      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {active.map((t) => (
          <Card key={t.id} className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <CardTitle>{t.title}</CardTitle>
              <Badge tone="success">Faol</Badge>
            </div>
            <div className="flex flex-wrap gap-4 text-sm text-hint">
              <span className="flex items-center gap-1.5">
                <ListChecks size={16} /> {t.questions} ta savol
              </span>
              <span className="flex items-center gap-1.5">
                <Clock size={16} /> {t.durationMin} daqiqa
              </span>
              {t.mode === "sheet" && (
                <span className="flex items-center gap-1.5">
                  <FileImage size={16} /> Varaq rejimi
                </span>
              )}
            </div>
            {t.closesAt && <CardText>{t.closesAt} da avtomat yopiladi</CardText>}
            <Button onClick={() => navigate(`/test/${t.id}`)}>Boshlash</Button>
          </Card>
        ))}
      </section>

      {active.length === 0 && (
        <Card className="py-10 text-center">
          <CardTitle>Hozircha faol test yo'q</CardTitle>
          <CardText className="mt-2">
            O'qituvchi test boshlaganda guruhingizga xabar keladi — xabardagi tugmani bosing.
          </CardText>
        </Card>
      )}
    </Screen>
  )
}