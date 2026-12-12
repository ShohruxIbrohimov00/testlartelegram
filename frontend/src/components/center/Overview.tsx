import { useEffect, useState, type ReactNode } from "react"
import { useNavigate } from "react-router-dom"
import { AlertTriangle, Megaphone, TrendingDown, TrendingUp } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { DataTable } from "@/components/ui/table"
import type { TeacherStat } from "@/lib/types"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Sheet } from "@/components/ui/modal"
import { Switch } from "@/components/ui/switch"
import { ChoiceChips } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { sumShort } from "@/lib/crm"
import { haptic } from "@/lib/telegram"
import { cn } from "@/lib/utils"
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
    <>
    {/* Kompyuter: boshqaruv paneli */}
    <div className="hidden flex-col gap-5 lg:flex">
      <div className="grid grid-cols-3 gap-4 xl:grid-cols-6">
        <Tile label="Bu hafta testlar" value={week.tests} />
        <Tile
          label="Hafta o'rtachasi"
          value={week.avg != null ? `${week.avg}%` : "—"}
          note={delta != null && delta !== 0 ? `${delta > 0 ? "+" : ""}${delta}% o'tgan haftaga` : undefined}
          tone={delta != null && delta < 0 ? "red" : delta ? "green" : undefined}
        />
        <Tile label="Hozir ochiq testlar" value={ov.active} />
        <Tile
          label="Shu oy yig'ildi"
          value={ov.money ? sumShort(ov.money.collected) : "—"}
          note={ov.money && ov.money.expected > 0 ? `${Math.round((ov.money.collected / ov.money.expected) * 100)}% rejadan` : undefined}
          onClick={ov.money ? () => navigate(`/teacher/center/${id}?tab=finance`) : undefined}
        />
        <Tile
          label="Qarz"
          value={ov.money ? sumShort(ov.money.debt) : "—"}
          valueTone="red"
          note={ov.money ? `${ov.money.debtors} kishi` : undefined}
          onClick={ov.money ? () => navigate(`/teacher/center/${id}?tab=finance`) : undefined}
        />
        <Tile
          label="Davomat (30 kun)"
          value={ov.att != null ? `${ov.att}%` : "—"}
          onClick={() => navigate(`/teacher/center/${id}?tab=attendance`)}
        />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_340px] items-start gap-5 2xl:grid-cols-[minmax(0,1fr)_380px]">
        <section className="min-w-0 space-y-2">
          <div className="flex items-end justify-between px-1">
            <h3 className="text-[13px] font-semibold text-hint">O'qituvchilar</h3>
            <button type="button" className="flex items-center gap-1.5 text-[13px] font-semibold text-pen" onClick={() => setAnnounce(true)}>
              <Megaphone size={15} /> E'lon yuborish
            </button>
          </div>
          {ov.teachers.length === 0 ? (
            <p className="rounded-card bg-card px-4 py-4 text-sm text-hint shadow-card">Hali hech bir o'qituvchi guruh ulamagan.</p>
          ) : (
            <TeacherTable rows={ov.teachers} />
          )}
        </section>
        <Section
          title={`E'tibor talab qiladi${ov.risk.length ? ` · ${ov.risk.length}` : ""}`}
          footer="Oxirgi 3 testdan 2 tasini topshirmagan yoki oxirgi natijalari o'rtachasi 50% dan past."
        >
          {ov.risk.length === 0 ? (
            <p className="px-4 py-4 text-sm text-hint">Hammasi joyida — xavf ostidagi o'quvchi yo'q 👏</p>
          ) : (
            ov.risk.slice(0, 12).map((r) => (
              <Row
                key={r.student.id}
                chevron
                onClick={() => navigate(`/teacher/center/${id}/student/${r.student.id}`)}
                leading={<Avatar id={r.student.id} name={r.student.name} size={34} />}
                title={r.student.name}
                subtitle={<span className="text-danger">{r.reason}</span>}
              />
            ))
          )}
        </Section>
      </div>
    </div>

    {/* Telefon */}
    <div className="space-y-3 lg:hidden">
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

      <div>
        <Button size="lg" variant="secondary" onClick={() => setAnnounce(true)}>
          <Megaphone size={18} /> E'lon yuborish
        </Button>
      </div>

      <Section
        
        title="O'qituvchilar"
        footer="O'rtacha — guruh o'quvchilarining barcha yakunlangan testlari; qatnashish va testlar — oxirgi 30 kun."
      >
        {ov.teachers.length === 0 ? (
          <p className="px-4 py-4 text-sm text-hint">Hali hech bir o'qituvchi guruh ulamagan.</p>
        ) : (
          ov.teachers.map((t) => (
            <Row
              key={t.student.id}
              leading={<Avatar id={t.student.id} name={t.student.name} />}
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

    </div>
      <AnnounceSheet view={view} open={announce} onClose={() => setAnnounce(false)} />
    </>
  )
}

function Tile({
  label,
  value,
  note,
  tone,
  valueTone,
  onClick,
}: {
  label: string
  value: ReactNode
  note?: string
  tone?: "green" | "red"
  valueTone?: "red"
  onClick?: () => void
}) {
  const Comp = onClick ? "button" : "div"
  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn("min-w-0 rounded-card bg-card p-4 text-left shadow-card", onClick && "transition-shadow hover:shadow-float")}
    >
      <div className="truncate text-[12.5px] font-medium text-hint">{label}</div>
      <div className={cn("tabular mt-1 truncate text-[24px] font-bold leading-tight tracking-[-0.02em]", valueTone === "red" && "text-danger")}>{value}</div>
      {note && <div className={cn("mt-0.5 truncate text-[12px]", tone === "red" ? "text-danger" : tone === "green" ? "text-success" : "text-hint")}>{note}</div>}
    </Comp>
  )
}

function TeacherTable({ rows }: { rows: TeacherStat[] }) {
  return (
    <DataTable<TeacherStat>
      rows={rows}
      rowKey={(t) => t.student.id}
      footer="O'rtacha — guruh o'quvchilarining barcha yakunlangan testlari; qatnashish va testlar — oxirgi 30 kun."
      columns={[
        {
          key: "name",
          label: "O'qituvchi",
          width: "minmax(0,1.7fr)",
          sortValue: (t) => t.student.name,
          render: (t) => (
            <div className="flex min-w-0 items-center gap-3">
              <Avatar id={t.student.id} name={t.student.name} size={34} />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate font-semibold">{t.student.name}</span>
                  {t.role !== "teacher" && <Badge>{ROLE[t.role]}</Badge>}
                </div>
                <div className="truncate text-[12.5px] text-hint">{t.subject || "Fan yo'q"}</div>
              </div>
            </div>
          ),
        },
        { key: "groups", label: "Guruh", width: "70px", align: "right", sortValue: (t) => t.groups, render: (t) => <span className="tabular">{t.groups}</span> },
        { key: "students", label: "O'quvchi", width: "84px", align: "right", sortValue: (t) => t.students, render: (t) => <span className="tabular">{t.students}</span> },
        { key: "tests", label: "Test (30 k)", width: "92px", align: "right", sortValue: (t) => t.tests30, render: (t) => <span className="tabular">{t.tests30}</span> },
        {
          key: "part",
          label: "Qatnashish",
          width: "100px",
          align: "right",
          sortValue: (t) => t.participation ?? -1,
          render: (t) =>
            t.participation != null ? <span className={cn("tabular", t.participation < 60 && "font-semibold text-danger")}>{t.participation}%</span> : <span className="text-hint">—</span>,
        },
        {
          key: "avg",
          label: "O'rtacha",
          width: "150px",
          sortValue: (t) => t.avg ?? -1,
          render: (t) =>
            t.avg == null ? (
              <span className="text-hint">—</span>
            ) : (
              <div className="flex items-center gap-2.5">
                <Progress value={t.avg} tone={t.avg >= 80 ? "success" : t.avg < 50 ? "warning" : "primary"} className="h-1.5 flex-1" />
                <span className="tabular w-10 text-right font-semibold">{t.avg}%</span>
              </div>
            ),
        },
      ]}
    />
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
