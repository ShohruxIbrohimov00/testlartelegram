import { useNavigate } from "react-router-dom"
import { BellRing, Clock, FileImage, Layers, ListChecks } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { EmptyState } from "@/components/ui/feedback"
import { groupName } from "@/lib/names"
import { useTests } from "@/store/tests"

export function StudentHome() {
  const navigate = useNavigate()
  const tests = useTests((s) => s.tests)
  // O'zim admin bo'lgan guruh testlari bu yerda emas (ular o'qituvchi bo'limida)
  const active = tests.filter((t) => t.status === "active" && !t.mine)

  return (
    <Screen title="Testlar" subtitle={active.length ? "Hozir ishlash mumkin bo'lgan testlar" : undefined}>
      {active.length === 0 ? (
        <EmptyState
          icon={<BellRing size={24} />}
          title="Hozircha faol test yo'q"
          text="O'qituvchi test boshlaganda guruhingizga xabar keladi. Xabardagi tugmani bossangiz, test shu yerda ochiladi."
        />
      ) : (
        <div className="space-y-3">
          {active.map((t) => (
            <article key={t.id} className="rounded-card bg-card p-5 shadow-card">
              <div className="flex items-center justify-between gap-2">
                <Badge tone="success" dot>
                  Faol
                </Badge>
                {t.closesAt && <span className="text-[13px] text-hint">{t.closesAt} da yopiladi</span>}
              </div>
              <h3 className="mt-2.5 text-[20px] font-bold leading-snug tracking-[-0.02em]">{t.title}</h3>
              <p className="mt-0.5 text-sm text-hint">
                {t.subject}
                {t.groupIds[0] ? ` · ${groupName(t.groupIds[0])}` : ""}
              </p>
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
                <span className="flex items-center gap-1.5">
                  {t.mode === "cards" ? <Layers size={16} className="text-hint" /> : <ListChecks size={16} className="text-hint" />}
                  {t.questions} ta {t.mode === "cards" ? "karta" : "savol"}
                </span>
                {t.mode !== "cards" && (
                  <span className="flex items-center gap-1.5">
                    <Clock size={16} className="text-hint" /> {t.durationMin} daqiqa
                  </span>
                )}
                {t.mode === "sheet" && (
                  <span className="flex items-center gap-1.5">
                    <FileImage size={16} className="text-hint" /> Javoblar varag'i
                  </span>
                )}
              </div>
              <Button size="lg" className="mt-5" onClick={() => navigate(`/test/${t.id}`)}>
                {t.mode === "cards" ? "Kartalarni ochish" : "Testni boshlash"}
              </Button>
            </article>
          ))}
        </div>
      )}
    </Screen>
  )
}
