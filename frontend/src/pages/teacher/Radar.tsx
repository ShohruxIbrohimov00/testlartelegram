import { useCallback, useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { AlertTriangle, Clock, Eye, Flag, MoreHorizontal, Radio, SearchX, Trash2 } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { ConfirmModal } from "@/components/ConfirmModal"
import { Screen } from "@/components/Screen"
import { ActionSheet } from "@/components/ui/action-sheet"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Sheet } from "@/components/ui/modal"
import { Progress } from "@/components/ui/progress"
import { ChipTabs } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import type { RadarResponse } from "@/lib/api"
import { closesText, fmtLeft } from "@/lib/exam"
import type { LiveRow } from "@/lib/types"
import { cn } from "@/lib/utils"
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
      <Screen back="/teacher/library">
        <EmptyState
          icon={<SearchX size={26} />}
          title="Testni kuzatib bo'lmadi"
          text={error}
          action={<Button onClick={() => navigate("/teacher/library")}>Testlarga qaytish</Button>}
        />
      </Screen>
    )

  if (!data)
    return (
      <Screen back="/teacher/library" title="Jonli kuzatuv">
        <PageSkeleton />
      </Screen>
    )

  return (
    <RadarInner
      data={data}
      onFinish={async () => {
        await finishTest(id)
        toast.success("Test yakunlandi", "Guruhga reyting yuborildi")
        navigate(`/teacher/results/${id}`)
      }}
      onCancel={async () => {
        await removeTest(id)
        toast.success("Test bekor qilindi")
        navigate("/teacher/library")
      }}
      onExtend={async (m) => {
        await extendTest(id, m)
        toast.success(`Vaqt ${m} daqiqaga uzaytirildi`)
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
  onFinish: () => Promise<void>
  onCancel: () => Promise<void>
  onExtend: (m: number) => Promise<void>
}) {
  const navigate = useNavigate()
  const test = data.test
  const rows = data.rows
  const total = test.questions

  const [filter, setFilter] = useState<Filter>("all")
  const [confirm, setConfirm] = useState(false)
  const [cancel, setCancel] = useState(false)
  const [extend, setExtend] = useState(false)
  const [menu, setMenu] = useState(false)
  const [extending, setExtending] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())

  const startedAt = test.startedAt ?? Date.now()
  // Muddatli testda yopilish — muddat, oddiy testda — boshlanish + davomiylik
  const endsAt = test.deadlineAt ?? startedAt + test.durationMin * 60000
  const span = Math.max(1, (endsAt - startedAt) / 1000)
  const remaining = Math.max(0, Math.ceil((endsAt - now) / 1000))
  const elapsedPct = Math.min(100, ((span - remaining) / span) * 100)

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
      filter === "all" ? true : filter === "working" ? r.joined && !r.finished : filter === "done" ? r.finished : r.left > 0,
    )
    .sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1
      if (a.finished && b.finished) return b.correct - a.correct
      if (a.joined !== b.joined) return a.joined ? -1 : 1
      return b.answered - a.answered
    })

  return (
    <Screen
      back="/teacher/library"
      title={test.title}
      subtitle={test.groupIds.length > 1 ? test.groupIds.map(groupName).join(", ") : test.subject}
      actions={
        <Button size="icon" variant="quiet" aria-label="Boshqa amallar" onClick={() => setMenu(true)}>
          <MoreHorizontal size={20} />
        </Button>
      }
      bottom={
        <div className="flex gap-2">
          <Button size="lg" variant="quiet" className="flex-1" onClick={() => setExtend(true)}>
            <Clock size={18} /> Vaqt qo'shish
          </Button>
          <Button size="lg" variant="danger" className="flex-1" onClick={() => setConfirm(true)}>
            <Flag size={18} /> Yakunlash
          </Button>
        </div>
      }
    >
      {/* Taymer va jonli holat */}
      <section className="rounded-card bg-card p-5 shadow-card">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[13px] font-semibold text-success">
            <Radio size={15} className="animate-pulse" /> Jonli
          </span>
          <span className="text-[13px] text-hint">{closesText(test)}</span>
        </div>
        <p
          className={cn(
            "tabular mt-2 text-[56px] font-bold leading-none tracking-[-0.04em]",
            remaining < 60 && "text-danger",
          )}
        >
          {fmtLeft(remaining)}
        </p>
        <Progress value={elapsedPct} className="mt-4" tone={remaining < 60 ? "danger" : "primary"} />

        <div className="mt-5 grid grid-cols-4 gap-2 text-center">
          {[
            { label: "Kirdi", value: `${joined}/${rows.length}`, c: "" },
            { label: "Ishlayapti", value: working, c: "text-pen" },
            { label: "Tugatdi", value: done, c: "text-success" },
            { label: "Chiqqan", value: warn, c: warn ? "text-warning" : "" },
          ].map((s) => (
            <div key={s.label}>
              <p className={cn("tabular text-xl font-bold tracking-[-0.02em]", s.c)}>{s.value}</p>
              <p className="text-xs text-hint">{s.label}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="space-y-3">
        <ChipTabs
          value={filter}
          onChange={setFilter}
          items={[
            { value: "all", label: "Hammasi", count: rows.length },
            { value: "working", label: "Ishlayapti", count: working },
            { value: "done", label: "Tugatgan", count: done },
            { value: "warn", label: "Chiqib ketgan", count: warn },
          ]}
        />

        {shown.length === 0 ? (
          <p className="py-8 text-center text-sm text-hint">Bu filtr bo'yicha o'quvchi yo'q.</p>
        ) : (
          <div className="overflow-hidden rounded-card bg-card shadow-card md:grid md:grid-cols-[repeat(auto-fill,minmax(300px,1fr))] md:gap-3 md:overflow-visible md:rounded-none md:bg-transparent md:shadow-none">
            {shown.map((l: LiveRow) => {
              // topshirganlarda answered = jami ball (server), qolganlarda — javob berilgan savollar soni
              const pct = l.finished ? 100 : total ? Math.min(100, Math.round((l.answered / total) * 100)) : 0
              return (
                <div
                  key={l.student.id}
                  className="relative flex items-center gap-3 px-4 py-3 md:rounded-2xl md:bg-card md:shadow-card md:after:!hidden [&:not(:last-child)]:after:absolute [&:not(:last-child)]:after:bottom-0 [&:not(:last-child)]:after:left-[68px] [&:not(:last-child)]:after:right-0 [&:not(:last-child)]:after:h-px [&:not(:last-child)]:after:bg-line"
                >
                  <div className={cn(!l.joined && "opacity-50")}>
                    <Avatar id={l.student.id} name={l.student.name} />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className={cn("truncate font-medium", !l.joined && "text-hint")}>{l.student.name}</p>
                      {l.finished ? (
                        <Badge tone="success">{l.answered ? Math.round((l.correct / l.answered) * 100) : 0}%</Badge>
                      ) : l.joined ? (
                        <span className="tabular text-[13px] font-semibold">
                          {l.answered}
                          <span className="text-hint">/{total}</span>
                        </span>
                      ) : (
                        <span className="text-xs text-hint">kirmagan</span>
                      )}
                    </div>
                    {l.joined && <Progress value={pct} tone={l.finished ? "success" : "primary"} className="h-1" />}
                    <div className="flex items-center justify-between gap-2 text-xs text-hint">
                      {test.groupIds.length > 1 && <span className="truncate">{groupName(l.student.groupId)}</span>}
                      {l.left > 0 && (
                        <span className="flex shrink-0 items-center gap-1 font-semibold text-warning">
                          <AlertTriangle size={12} /> {l.left} marta chiqdi
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <ActionSheet
        open={menu}
        onClose={() => setMenu(false)}
        actions={[
          { label: "O'quvchi ko'rinishi", icon: <Eye size={18} />, onSelect: () => navigate(`/test/${test.id}`) },
          { label: "Testni bekor qilish", icon: <Trash2 size={18} />, danger: true, onSelect: () => setCancel(true) },
        ]}
      />

      <ConfirmModal
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={onFinish}
        title="Testni yakunlaysizmi?"
        text={`${done} ta o'quvchi topshirgan, ${working} tasi hali ishlayapti. Ishlayotganlarning javoblari avtomat topshiriladi va guruhga reyting yuboriladi.`}
        confirmLabel="Yakunlash"
        cancelLabel="Davom etsin"
        danger
      />

      <Sheet
        open={extend}
        onClose={() => setExtend(false)}
        title="Vaqtni uzaytirish"
        description="Barcha o'quvchilar uchun yopilish vaqti shuncha suriladi."
      >
        <div className="grid grid-cols-2 gap-2 pb-4">
          {[5, 10, 15, 30].map((m) => (
            <Button
              key={m}
              variant="secondary"
              size="lg"
              loading={extending === m}
              disabled={extending !== null}
              onClick={async () => {
                setExtending(m)
                try {
                  await onExtend(m)
                  setExtend(false)
                } catch (e: any) {
                  toast.error("Vaqtni uzaytirib bo'lmadi", e?.message)
                } finally {
                  setExtending(null)
                }
              }}
            >
              +{m} daqiqa
            </Button>
          ))}
        </div>
      </Sheet>

      <ConfirmModal
        open={cancel}
        onClose={() => setCancel(false)}
        onConfirm={onCancel}
        title="Testni bekor qilasizmi?"
        text="Test o'chadi, o'quvchilarning javoblari va natijalari yo'qoladi. Buni qaytarib bo'lmaydi."
        confirmLabel="Bekor qilish va o'chirish"
        cancelLabel="Ortga"
        danger
      />
    </Screen>
  )
}
