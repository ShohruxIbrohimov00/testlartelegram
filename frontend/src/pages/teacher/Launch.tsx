import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { CalendarClock, Check, Rocket, Save, Users } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardText, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Tabs } from "@/components/ui/tabs"
import { fmtDateTime, hhmm, toLocalInput } from "@/lib/exam"
import type { Test } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useDraft } from "@/store/draft"
import { useMyGroups } from "@/store/teacherData"
import { useTests } from "@/store/tests"

const DURATIONS = [10, 15, 20, 30, 45, 60, 90]

export function Launch() {
  const navigate = useNavigate()
  const draft = useDraft()
  const groups = useMyGroups()
  const addTest = useTests((s) => s.addTest)

  const isSheet = draft.mode === "sheet"
  const qCount = isSheet ? draft.sheetKeys.length : draft.questions.length

  const [selected, setSelected] = useState<string[]>([])
  const [duration, setDuration] = useState(30)
  const [antiCheat, setAntiCheat] = useState(!isSheet)
  const [when, setWhen] = useState<"now" | "later">("now")
  const [local, setLocal] = useState(() => toLocalInput(Date.now() + 60 * 60000))
  const [loading, setLoading] = useState(false)

  if (qCount === 0)
    return (
      <Screen title="Testni boshlash">
        <Card className="space-y-3 py-10 text-center">
          <CardTitle>Avval test yarating</CardTitle>
          <CardText>Hali savollar yo'q.</CardText>
          <div>
            <Button onClick={() => navigate("/teacher/new")}>Test yaratish</Button>
          </div>
        </Card>
      </Screen>
    )

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  const chosen = groups.filter((g) => selected.includes(g.id))
  const totalStudents = chosen.reduce((s, g) => s + g.students, 0)
  const safeDuration = Math.max(5, Math.min(180, Number.isFinite(duration) ? duration : 30))

  const scheduledMs = new Date(local).getTime()
  const laterOk = Number.isFinite(scheduledMs) && scheduledMs > Date.now()
  const startMs = when === "later" ? scheduledMs : Date.now()
  const closes = Number.isFinite(startMs) ? hhmm(new Date(startMs + safeDuration * 60000)) : "—"

  const base = (): Omit<Test, "id"> => ({
    title: draft.title || "Nomsiz test",
    subject: draft.subject,
    groupIds: selected,
    questions: qCount,
    durationMin: safeDuration,
    status: "draft",
    submitted: 0,
    total: totalStudents,
    mode: draft.mode,
    antiCheat: isSheet ? false : antiCheat,
  })

  const payload = () => ({
    bank: isSheet ? undefined : draft.questions,
    sheet: isSheet ? { imageUrl: draft.sheetImage, keys: draft.sheetKeys } : undefined,
  })

  const finishUp = (to: string) => {
    navigate(to)
    setTimeout(draft.reset, 0)
  }

  const saveDraft = async () => {
    setLoading(true)
    try {
      const { bank, sheet } = payload()
      await addTest({ ...base(), id: "" } as Test, bank, sheet, draft.draftId ?? undefined)
      finishUp("/teacher")
    } catch (e: any) {
      alert(e?.message || "Saqlashda xatolik")
      setLoading(false)
    }
  }

  const start = async () => {
    setLoading(true)
    try {
      const { bank, sheet } = payload()
      const t: Test = {
        ...base(),
        id: "",
        status: when === "now" ? "active" : "scheduled",
        startedAt: when === "now" ? Date.now() : undefined,
        scheduledAt: when === "later" ? scheduledMs : undefined,
        closesAt: closes,
      } as Test
      const created = await addTest(t, bank, sheet, draft.draftId ?? undefined)
      finishUp(when === "now" ? `/teacher/radar/${created.id}` : "/teacher")
    } catch (e: any) {
      alert(e?.message || "Boshlashda xatolik")
      setLoading(false)
    }
  }

  const canStart = selected.length > 0 && (when === "now" || laterOk) && !loading

  return (
    <Screen title="Testni boshlash" subtitle={`${draft.title || "Nomsiz test"} · ${qCount} ta savol`}>
      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <Card className="space-y-3">
            <div>
              <CardTitle className="text-base">Qaysi guruhlar uchun?</CardTitle>
              <CardText>
                Bir nechtasini tanlang. Test shu guruhlardan kamida bittasida a'zo har bir o'quvchiga ochiladi.
              </CardText>
            </div>
            {groups.length === 0 ? (
              <div className="rounded-xl bg-surface p-4 text-center">
                <CardText>Hali guruh ulanmagan. Avval botni guruhingizga qo'shing.</CardText>
                <Link to="/teacher/groups" className="mt-2 inline-block font-semibold text-primary">
                  Guruhlar sahifasi
                </Link>
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {groups.map((g) => {
                  const on = selected.includes(g.id)
                  return (
                    <button
                      key={g.id}
                      onClick={() => toggle(g.id)}
                      className={cn(
                        "flex items-center gap-3 rounded-2xl border-2 p-3 text-left transition",
                        on ? "border-primary bg-primary/10" : "border-border",
                      )}
                    >
                      <span
                        className={cn(
                          "grid h-6 w-6 shrink-0 place-items-center rounded-md border",
                          on ? "border-primary bg-primary text-primary-fg" : "border-border",
                        )}
                      >
                        {on && <Check size={16} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{g.name}</span>
                        <span className="text-xs text-hint">{g.subject}</span>
                      </span>
                      <Badge tone="primary">
                        <Users size={12} className="mr-1" />
                        {g.students}
                      </Badge>
                    </button>
                  )
                })}
              </div>
            )}
            <CardText>
              Jami: {chosen.length} ta guruh, {totalStudents} ta o'quvchi. Ikki guruhda bo'lgan o'quvchi bir marta
              hisoblanadi.
            </CardText>
          </Card>

          <Card className="space-y-3">
            <CardTitle className="text-base">Qachon boshlanadi?</CardTitle>
            <Tabs
              value={when}
              onChange={setWhen}
              items={[
                { value: "now", label: "Hozir" },
                { value: "later", label: "Keyinroq", icon: <CalendarClock size={16} /> },
              ]}
            />
            {when === "later" && (
              <div className="space-y-2">
                <Input type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} />
                {!laterOk && <p className="text-sm text-danger">Boshlanish vaqti kelajakda bo'lishi kerak.</p>}
                <CardText>Vaqti kelganda bot guruhlarga postni o'zi tashlaydi.</CardText>
              </div>
            )}
          </Card>

          <Card className="space-y-3">
            <CardTitle className="text-base">Qancha vaqt beriladi?</CardTitle>
            <div className="flex flex-wrap gap-2">
              {DURATIONS.map((d) => (
                <button
                  key={d}
                  onClick={() => setDuration(d)}
                  className={cn(
                    "rounded-full px-4 py-2 text-sm font-semibold",
                    safeDuration === d ? "bg-primary text-primary-fg" : "bg-hint/15 text-hint",
                  )}
                >
                  {d} daq
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <Input
                type="number"
                className="w-32"
                min={5}
                max={180}
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
              />
              <span className="text-sm text-hint">daqiqa (5-180)</span>
            </div>
          </Card>

          <Card className="divide-y divide-border p-0">
            <div className="flex items-center justify-between gap-4 p-4">
              <div>
                <p className="font-semibold">Anti-cheat</p>
                <p className="text-sm text-hint">
                  {isSheet
                    ? "Javoblar varag'i rejimida savollar rasmda, shuning uchun aralashtirib bo'lmaydi."
                    : "Savol va variantlar tartibi har bir o'quvchida har xil. Telegramdan chiqish sanaladi."}
                </p>
              </div>
              <Switch checked={antiCheat && !isSheet} disabled={isSheet} onChange={setAntiCheat} />
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="space-y-3 lg:sticky lg:top-6">
            <CardTitle className="text-base">Guruhga tushadigan post</CardTitle>
            <div className="rounded-2xl bg-surface p-4 text-sm leading-relaxed">
              <p className="font-bold">
                🔥 DIQQAT! &quot;{draft.title || "Nomsiz test"}&quot; bo'yicha TEST BOSHLANDI!
              </p>
              <p className="mt-2">👥 Guruh: {chosen.length ? chosen.map((g) => g.name).join(", ") : "—"}</p>
              {when === "later" && laterOk && <p>🗓 Boshlanish: {fmtDateTime(scheduledMs)}</p>}
              <p>
                ⏳ Vaqt: {safeDuration} daqiqa ({closes} da avtomat yopiladi)
              </p>
              <p>📝 Savollar soni: {qCount} ta</p>
              <div className="mt-3 rounded-xl bg-primary py-2 text-center font-semibold text-primary-fg">
                🏁 TESTGA KIRISH
              </div>
            </div>
            <CardText>Post tanlangan guruhlarning har biriga alohida tashlanadi.</CardText>
            <Button size="lg" disabled={!canStart} onClick={start}>
              {when === "now" ? (
                <>
                  <Rocket size={20} /> {loading ? "Yaratilmoqda…" : "Testni boshlash"}
                </>
              ) : (
                <>
                  <CalendarClock size={20} /> {loading ? "Yaratilmoqda…" : "Rejalashtirish"}
                </>
              )}
            </Button>
            <Button variant="outline" disabled={loading} onClick={saveDraft}>
              <Save size={18} /> Qoralamaga saqlash
            </Button>
          </Card>
        </div>
      </div>
    </Screen>
  )
}