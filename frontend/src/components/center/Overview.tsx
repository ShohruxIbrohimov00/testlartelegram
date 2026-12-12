import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { AlertTriangle, Megaphone, TrendingDown, TrendingUp } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Sheet } from "@/components/ui/modal"
import { Switch } from "@/components/ui/switch"
import { ChoiceChips } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { sumShort } from "@/lib/crm"
import { haptic } from "@/lib/telegram"
import type { CenterOverview, CenterView } from "@/lib/types"

const ROLE: Record<string, string> = { owner: "Ega", admin: "Admin", teacher: "O'qituvchi" }

/** Markaz egasi va adminlari uchun umumiy panel */
export function OverviewTab({ view }: { view: CenterView }) {
  const navigate = useNavigate()
  const [ov, setOv] = useState<CenterOverview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [announce, setAnnounce] = useState(false)
  const id = view.center.id

  useEffect(() => {
    api.getCenterOverview(id).then(setOv).catch((e) => setError(e?.message || "Xatolik"))
  }, [id])

  if (error) return <EmptyState title="Panel yuklanmadi" text={error} />
  if (!ov) return <PageSkeleton />

  const { week } = ov
  const delta = week.avg != null && week.prevAvg != null ? week.avg - week.prevAvg : null

  return (
    <div className="space-y-3 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:space-y-0">
      <div className="space-y-3">
      <StatStrip
        items={[
          { label: "Bu hafta testlar", value: week.tests },
          { label: "Hafta o'rtachasi", value: week.avg != null ? `${week.avg}%` : "—" },
          { label: "Hozir ochiq", value: ov.active },
        ]}
      />
      {delta != null && delta !== 0 && (
        <div className={`flex items-center gap-2 px-1 text-sm ${delta > 0 ? "text-success" : "text-danger"}`}>
          {delta > 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
          O'tgan haftaga nisbatan {delta > 0 ? "+" : ""}
          {delta}%
        </div>
      )}
      </div>

      {(ov.money || ov.att != null) && (
        <button
          onClick={() => navigate(`/teacher/center/${id}?tab=${ov.money ? "finance" : "attendance"}`)}
          className="grid w-full grid-cols-3 gap-2 rounded-card bg-card p-4 text-left shadow-card"
        >
          <div>
            <div className="text-[12px] text-hint">Shu oy yig'ildi</div>
            <div className="tabular text-[17px] font-bold">{ov.money ? sumShort(ov.money.collected) : "—"}</div>
            {ov.money && ov.money.expected > 0 && (
              <div className="text-[12px] text-hint tabular">{Math.round((ov.money.collected / ov.money.expected) * 100)}% rejadan</div>
            )}
          </div>
          <div>
            <div className="text-[12px] text-hint">Qarz</div>
            <div className="tabular text-[17px] font-bold text-danger">{ov.money ? sumShort(ov.money.debt) : "—"}</div>
            {ov.money && <div className="text-[12px] text-hint">{ov.money.debtors} kishi</div>}
          </div>
          <div>
            <div className="text-[12px] text-hint">Davomat</div>
            <div className="tabular text-[17px] font-bold">{ov.att != null ? `${ov.att}%` : "—"}</div>
            <div className="text-[12px] text-hint">30 kun</div>
          </div>
        </button>
      )}

      <div className="lg:col-span-2">
        <Button size="lg" variant="secondary" onClick={() => setAnnounce(true)}>
          <Megaphone size={18} /> E'lon yuborish
        </Button>
      </div>

      <Section
        className="lg:col-span-2"
        title="O'qituvchilar"
        footer="O'rtacha — guruh o'quvchilarining barcha yakunlangan testlari; qatnashish va testlar — oxirgi 30 kun."
      >
        {ov.teachers.length === 0 ? (
          <p className="px-4 py-4 text-sm text-hint">Hali hech bir o'qituvchi guruh ulamagan.</p>
        ) : (
          ov.teachers.map((t) => (
            <Row
              key={t.student.id}
              leading={<Avatar name={t.student.name} />}
              title={
                <span className="flex items-center gap-2">
                  <span className="truncate">{t.student.name}</span>
                  {t.role !== "teacher" && <Badge>{ROLE[t.role]}</Badge>}
                </span>
              }
              subtitle={`${t.subject || "Fan yo'q"} · ${t.groups} guruh · ${t.students} o'q. · ${t.tests30} test`}
              trailing={
                <>
                  <div className={`tabular font-semibold ${t.avg != null && t.avg < 50 ? "text-danger" : ""}`}>
                    {t.avg != null ? `${t.avg}%` : "—"}
                  </div>
                  {t.participation != null && (
                    <div className={`tabular text-[12px] ${t.participation < 60 ? "text-danger" : "text-hint"}`}>
                      qatn. {t.participation}%
                    </div>
                  )}
                </>
              }
            />
          ))
        )}
      </Section>

      <Section
        className="lg:col-span-2"
        title="E'tibor talab qiladi"
        footer="Oxirgi 3 testdan 2 tasini topshirmagan yoki oxirgi natijalari o'rtachasi 50% dan past o'quvchilar."
      >
        {ov.risk.length === 0 ? (
          <p className="px-4 py-4 text-sm text-hint">Hammasi joyida — xavf ostidagi o'quvchi yo'q 👏</p>
        ) : (
          ov.risk.slice(0, 30).map((r) => (
            <Row
              key={r.student.id}
              chevron
              onClick={() => navigate(`/teacher/center/${id}/student/${r.student.id}`)}
              leading={
                <span className="grid h-10 w-10 place-items-center rounded-full bg-danger/10 text-danger">
                  <AlertTriangle size={18} />
                </span>
              }
              title={r.student.name}
              subtitle={`${r.reason} · ${r.groups.join(", ")}`}
            />
          ))
        )}
      </Section>

      <AnnounceSheet view={view} open={announce} onClose={() => setAnnounce(false)} />
    </div>
  )
}

const ALL = "__all__"

export function AnnounceSheet({ view, open, onClose }: { view: CenterView; open: boolean; onClose: () => void }) {
  const [text, setText] = useState("")
  const [target, setTarget] = useState<string>(ALL)
  const [parents, setParents] = useState(false)
  const [staff, setStaff] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setTarget(ALL)
      setParents(false)
      setStaff(false)
    }
  }, [open])

  const names = new Map(view.groups.map((g) => [g.group.id, g.group.name]))
  const options = [ALL, ...view.groups.map((g) => g.group.id)]
  const ok = text.trim().length >= 3

  const send = async () => {
    setBusy(true)
    try {
      const r = await api.announceCenter(view.center.id, {
        text: text.trim(),
        groupIds: target === ALL ? [] : [target],
        parents,
        staff,
      })
      haptic.success()
      toast.success("E'lon yuborildi", `${r.groups} guruh${parents ? ` · ${r.parents} ota-ona` : ""}`)
      setText("")
      onClose()
    } catch (e: any) {
      toast.error("Yuborib bo'lmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      title="E'lon yuborish"
      description="Bot e'lonni markaz nomi bilan guruhlarga yuboradi."
      footer={
        <Button size="lg" disabled={!ok} loading={busy} onClick={send}>
          <Megaphone size={18} /> Yuborish
        </Button>
      }
    >
      <div className="space-y-4 pb-3">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Masalan: Ertaga, 9-dekabr kuni darslar bo'lmaydi. Dushanba kuni odatdagidek."
          rows={5}
          maxLength={3000}
        />
        <div>
          <div className="mb-2 text-sm font-medium text-hint">Qaysi guruhlarga</div>
          <ChoiceChips
            options={options}
            value={target}
            onChange={setTarget}
            render={(v) => (v === ALL ? `Hammasi (${view.groups.length})` : names.get(v) || v)}
          />
        </div>
        <label className="flex items-center justify-between gap-3">
          <span>
            <div className="font-medium">Ota-onalarga ham</div>
            <div className="text-[13px] text-hint">Botga ulangan ota-onalarga shaxsan</div>
          </span>
          <Switch checked={parents} onChange={setParents} />
        </label>
        <label className="flex items-center justify-between gap-3">
          <span>
            <div className="font-medium">Xodimlar guruhiga ham</div>
          </span>
          <Switch checked={staff} onChange={setStaff} />
        </label>
      </div>
    </Sheet>
  )
}
