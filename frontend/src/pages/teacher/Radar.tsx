import { useCallback, useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { AlertTriangle, Clock, Flag, Trash2 } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { ConfirmModal } from "@/components/ConfirmModal"
import { Screen } from "@/components/Screen"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardText, CardTitle } from "@/components/ui/card"
import { Modal } from "@/components/ui/modal"
import { Progress } from "@/components/ui/progress"
import { Tabs } from "@/components/ui/tabs"
import * as api from "@/lib/api"
import type { RadarResponse } from "@/lib/api"
import { fmtClock } from "@/lib/exam"
import type { LiveRow } from "@/lib/types"
import { useTests } from "@/store/tests"
import { groupName } from "@/lib/names"

type Filter = "all" | "working" | "done" | "warn"

export function Radar() {
  const { id = "" } = useParams()
  const navigate = useNavigate()

  const [data, setData] = useState<RadarResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  const removeTest = useTests((s) => s.removeTest)
  const finishTest = useTests((s) => s.finishTest)
  const extendTest = useTests((s) => s.extendTest)

  const load = useCallback(() => {
    api
      .getRadar(id)
      .then(setData)
      .catch((e) => setError(e?.message || "Xatolik"))
  }, [id])

  useEffect(() => {
    load()
    const t = setInterval(load, 2500) // polling
    return () => clearInterval(t)
  }, [load])

  if (error)
    return (
      <Screen title="Jonli radar">
        <Card className="py-10 text-center">
          <CardTitle>{error}</CardTitle>
          <div className="mt-4">
            <Button onClick={() => navigate("/teacher")}>Testlarga qaytish</Button>
          </div>
        </Card>
      </Screen>
    )

  if (!data)
    return (
      <Screen title="Jonli radar">
        <div className="grid place-items-center py-20 text-hint">Yuklanmoqda…</div>
      </Screen>
    )

  return (
    <RadarInner
      data={data}
      onFinish={async () => {
        await finishTest(id)
        navigate(`/teacher/results/${id}`)
      }}
      onCancel={async () => {
        await removeTest(id)
        navigate("/teacher")
      }}
      onExtend={async (m) => {
        await extendTest(id, m)
        load()
      }}
    />
  )
}

function RadarInner({
  data,
  onFinish,
  onCancel,
  onExtend,
}: {
  data: RadarResponse
  onFinish: () => void
  onCancel: () => void
  onExtend: (m: number) => void
}) {
  const test = data.test
  const rows = data.rows
  const total = test.questions

  const [filter, setFilter] = useState<Filter>("all")
  const [confirm, setConfirm] = useState(false)
  const [cancel, setCancel] = useState(false)
  const [extend, setExtend] = useState(false)
  const [now, setNow] = useState(Date.now())

  const endsAt = (test.startedAt ?? Date.now()) + test.durationMin * 60000
  const remaining = Math.max(0, Math.ceil((endsAt - now) / 1000))

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const joined = rows.filter((r) => r.joined).length
  const done = rows.filter((r) => r.finished).length
  const working = rows.filter((r) => r.joined && !r.finished).length
  const warn = rows.filter((r) => r.left > 0).length

  const shown = rows
    .filter((r) =>
      filter === "all"
        ? true
        : filter === "working"
          ? r.joined && !r.finished
          : filter === "done"
            ? r.finished
            : r.left > 0,
    )
    .sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1
      if (a.finished && b.finished) return b.correct - a.correct
      if (a.joined !== b.joined) return a.joined ? -1 : 1
      return b.answered - a.answered
    })

  return (
    <Screen
      title="Jonli radar"
      subtitle={`${test.title} · ${test.groupIds.map(groupName).join(", ")}`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-xl bg-primary/10 px-4 py-2 text-xl font-bold tabular-nums text-primary">
            {fmtClock(remaining)}
          </div>
          <Button variant="outline" onClick={() => setExtend(true)}>
            <Clock size={18} /> Vaqt qo'shish
          </Button>
          <Button variant="danger" onClick={() => setConfirm(true)}>
            <Flag size={18} /> Yakunlash
          </Button>
          <Button variant="ghost" className="text-danger" onClick={() => setCancel(true)}>
            <Trash2 size={18} /> Bekor qilish
          </Button>
        </div>
      }
    >
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardText>Kirdi</CardText>
          <p className="mt-1 text-3xl font-bold">
            {joined}
            <span className="text-lg text-hint">/{rows.length}</span>
          </p>
        </Card>
        <Card>
          <CardText>Ishlayapti</CardText>
          <p className="mt-1 text-3xl font-bold text-primary">{working}</p>
        </Card>
        <Card>
          <CardText>Tugatdi</CardText>
          <p className="mt-1 text-3xl font-bold text-success">{done}</p>
        </Card>
        <Card>
          <CardText>Ogohlantirish</CardText>
          <p className="mt-1 text-3xl font-bold text-warning">{warn}</p>
        </Card>
      </section>

      <Tabs
        value={filter}
        onChange={setFilter}
        items={[
          { value: "all", label: "Hammasi" },
          { value: "working", label: "Ishlayapti" },
          { value: "done", label: "Tugatgan" },
          { value: "warn", label: "Ogohlantirish" },
        ]}
      />

      <section className="grid gap-2 xl:grid-cols-2">
        {shown.map((l: LiveRow) => {
          const pct = total ? Math.round((l.answered / total) * 100) : 0
          return (
            <Card key={l.student.id} className="flex items-center gap-3 p-3">
              <Avatar name={l.student.name} />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate font-semibold">{l.student.name}</p>
                  {l.finished ? (
                    <Badge tone="success">
                      Tugatdi {total ? Math.round((l.correct / total) * 100) : 0}%
                    </Badge>
                  ) : l.joined ? (
                    <span className="text-sm font-semibold">
                      {l.answered}/{total} <span className="text-hint">({l.correct} ✓)</span>
                    </span>
                  ) : (
                    <Badge>Kirmagan</Badge>
                  )}
                </div>
                <Progress value={pct} tone={l.finished ? "success" : "primary"} className="h-1.5" />
                <div className="flex items-center justify-between text-xs text-hint">
                  <span className="truncate">{groupName(l.student.groupId)}</span>
                  {l.left > 0 && (
                    <span className="flex items-center gap-1 font-semibold text-warning">
                      <AlertTriangle size={12} /> Telegramdan {l.left} marta chiqdi
                    </span>
                  )}
                </div>
              </div>
            </Card>
          )
        })}
      </section>
      {shown.length === 0 && <CardText className="py-8 text-center">Bu filtr bo'yicha o'quvchi yo'q.</CardText>}

      <Modal open={confirm} onClose={() => setConfirm(false)} title="Testni yakunlaysizmi?">
        <p className="text-hint">
          Hozircha {done} ta o'quvchi topshirgan, {working} tasi hali ishlayapti. Yakunlasangiz, ishlayotganlarning
          javoblari avtomat topshiriladi va guruhga reyting yuboriladi.
        </p>
        <div className="mt-5 flex flex-col gap-2">
          <Button variant="danger" size="lg" onClick={onFinish}>
            Yakunlash
          </Button>
          <Button variant="outline" onClick={() => setConfirm(false)}>
            Bekor qilish
          </Button>
        </div>
      </Modal>

      <Modal open={extend} onClose={() => setExtend(false)} title="Vaqtni uzaytirish">
        <p className="text-hint">Barcha o'quvchilar uchun test yopilish vaqti shuncha ortadi.</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {[5, 10, 15, 30].map((m) => (
            <Button key={m} variant="secondary" size="lg" onClick={() => { onExtend(m); setExtend(false) }}>
              +{m} daqiqa
            </Button>
          ))}
        </div>
        <Button className="mt-3 w-full" variant="outline" onClick={() => setExtend(false)}>
          Yopish
        </Button>
      </Modal>

      <ConfirmModal
        open={cancel}
        onClose={() => setCancel(false)}
        onConfirm={onCancel}
        title="Testni bekor qilasizmi?"
        text="Test o'chadi, o'quvchilarning javoblari va natijalari yo'qoladi. Buni qaytarib bo'lmaydi."
        confirmLabel="Bekor qilish va o'chirish"
        danger
      />
    </Screen>
  )
}