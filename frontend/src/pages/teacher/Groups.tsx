import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { AlertTriangle, Plus, Radio, Users } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Onboarding } from "@/components/Onboarding"
import { Avatar } from "@/components/Avatar"
import { Button } from "@/components/ui/button"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { DataTable, Pill } from "@/components/ui/table"
import { Callout } from "@/components/ui/feedback"
import { Sheet } from "@/components/ui/modal"
import { CreateSpaceSheet, SpaceCard, SpaceIntro } from "@/components/space/SpaceKit"
import * as api from "@/lib/api"
import { useBilling } from "@/store/billing"
import { useMyGroups } from "@/store/teacherData"
import type { BillingGroup, Group, SpaceOption, SpaceView } from "@/lib/types"

/** Guruh obunasi holati: jadvaldagi belgi */
function SubPill({ b }: { b?: BillingGroup }) {
  if (!b) return <span className="text-hint">—</span>
  if (b.mine) return <Pill tone="green">Obunada</Pill>
  if (b.byCenter) return <Pill tone="pen">Markaz: {b.byCenter}</Pill>
  if (b.byOther) return <Pill tone="muted">Boshqa admin</Pill>
  if (b.trialOpen) return <Pill tone="pen">7 kun bepul</Pill>
  return <Pill tone="amber">Obunasiz</Pill>
}

/** Sinf makonlari: yopiq kanal + muhokama guruhi (+ ochiq kanal) bitta kurs sifatida */
function Spaces() {
  const navigate = useNavigate()
  const [data, setData] = useState<{ spaces: SpaceView[]; options: SpaceOption[] } | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    api.getSpaces().then(setData).catch(() => setData({ spaces: [], options: [] }))
  }, [])
  if (!data) return null
  const canCreate = data.options.some((o) => o.group.kind === "channel") && data.options.some((o) => o.group.kind !== "channel")
  const sheet = (
    <CreateSpaceSheet
      open={open}
      onClose={() => setOpen(false)}
      options={data.options}
      onCreated={(s) => {
        setOpen(false)
        navigate(`/teacher/spaces/${s.id}`)
      }}
    />
  )
  if (data.spaces.length === 0)
    return (
      <>
        <SpaceIntro onCreate={() => setOpen(true)} disabled={!canCreate} />
        {!canCreate && (
          <p className="-mt-2 px-1 text-[13px] leading-snug text-hint">
            Makon uchun bot admin bo'lgan yopiq kanal va muhokama guruhi kerak — avval ikkalasiga botni qo'shing.
          </p>
        )}
        {sheet}
      </>
    )
  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between gap-3 px-1">
        <h2 className="text-[13px] font-semibold uppercase tracking-[0.05em] text-hint">Sinf makonlari</h2>
        {canCreate && (
          <Button size="sm" variant="quiet" onClick={() => setOpen(true)}>
            <Plus size={16} /> Yangi makon
          </Button>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {data.spaces.map((s) => (
          <SpaceCard key={s.id} s={s} onClick={() => navigate(`/teacher/spaces/${s.id}`)} />
        ))}
      </div>
      {sheet}
    </section>
  )
}

export function TeacherGroups() {
  const navigate = useNavigate()
  const groups = useMyGroups()
  const billing = useBilling((s) => s.view)
  const [help, setHelp] = useState(false)

  if (groups.length === 0)
    return (
      <Screen title="Guruh va kanal ulash" subtitle="Siz admin bo'lgan Telegram guruhlar shu yerda ko'rinadi.">
        <Onboarding />
      </Screen>
    )

  // Obunasiz guruhlar: ularga test chiqarib bo'lmaydi
  const uncovered = billing ? billing.groups.filter((g) => !g.mine && !g.byOther && !g.trialOpen) : []
  const students = groups.reduce((s, g) => s + g.students, 0)

  return (
    <Screen
      title="Guruh va kanal ulash"
      subtitle={`${groups.length} ta guruh, ${students} ta o'quvchi`}
      actions={
        <Button size="icon" variant="secondary" aria-label="Guruh qo'shish" onClick={() => setHelp(true)} className="lg:hidden">
          <Plus size={20} strokeWidth={2.4} />
        </Button>
      }
      aside={
        <div className="hidden flex-col gap-5 lg:flex">
          <StatStrip
            items={[
              { label: "Guruh", value: groups.filter((g) => g.kind !== "channel").length },
              { label: "Kanal", value: groups.filter((g) => g.kind === "channel").length },
              { label: "O'quvchi", value: students, tone: "pen" },
            ]}
          />
          <section className="rounded-card bg-card p-5 shadow-card">
            <h2 className="text-[16px] font-bold">Yangi guruh yoki kanal ulash</h2>
            <p className="mt-1 text-[13.5px] leading-snug text-hint">
              Botni guruh yoki kanalingizga admin qilib qo'shing — u shu ro'yxatda o'zi paydo bo'ladi.
            </p>
            <Button className="mt-4 w-full" onClick={() => setHelp(true)}>
              <Plus size={18} strokeWidth={2.4} /> Qanday ulanadi
            </Button>
          </section>
        </div>
      }
    >
      {uncovered.length > 0 && (
        <Callout
          tone="warning"
          icon={<AlertTriangle size={18} />}
          action={
            <Button size="sm" variant="secondary" onClick={() => navigate("/teacher/billing")}>
              Obuna
            </Button>
          }
        >
          {uncovered.length === 1
            ? `«${uncovered[0].name}» guruhi obunaga kirmagan — unga test chiqarib bo'lmaydi.`
            : `${uncovered.length} ta guruh obunaga kirmagan — ularga test chiqarib bo'lmaydi.`}
        </Callout>
      )}

      <Spaces />

      {/* Telefon (va planshet): ixcham ro'yxat */}
      <Section
        className="lg:hidden"
        title={`${groups.length} ta guruh`}
        footer="A'zolar Telegram guruhning o'zida qo'shiladi yoki chiqariladi, ro'yxat shu yerda o'zi yangilanadi."
      >
        {groups.map((g) => (
          <Row
            key={g.id}
            chevron
            onClick={() => navigate(`/teacher/groups/${g.id}`)}
            leading={<Avatar name={(g.subject || "?") + " " + g.name} size={40} />}
            title={g.name}
            subtitle={g.subject ? `${g.kind === "channel" ? "Kanal · " : ""}${g.subject}` : <span className="font-medium text-warning">Fan tanlanmagan</span>}
            trailing={<span className="tabular text-sm text-hint">{g.students} ta</span>}
          />
        ))}
      </Section>

      {/* Kompyuter: jadval — bir qarashda fan, a'zolar soni va obuna holati */}
      <div className="hidden space-y-2 lg:block">
        <DataTable<Group>
          rows={groups}
          rowKey={(g) => g.id}
          onRowClick={(g) => navigate(`/teacher/groups/${g.id}`)}
          columns={[
            {
              key: "name",
              label: "Guruh / kanal",
              width: "minmax(0,2.2fr)",
              render: (g) => (
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={(g.subject || "?") + " " + g.name} size={36} />
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{g.name}</div>
                    <div className="flex items-center gap-1 text-[12.5px] text-hint">
                      {g.kind === "channel" ? <Radio size={12} /> : <Users size={12} />}
                      {g.kind === "channel" ? "Kanal" : "Guruh"}
                    </div>
                  </div>
                </div>
              ),
            },
            {
              key: "subject",
              label: "Fan",
              width: "minmax(0,1fr)",
              render: (g) => (g.subject ? <span className="truncate">{g.subject}</span> : <span className="font-medium text-warning">Tanlanmagan</span>),
            },
            {
              key: "students",
              label: "O'quvchilar",
              width: "110px",
              align: "right",
              render: (g) => <span className="tabular font-semibold">{g.students}</span>,
            },
            {
              key: "sub",
              label: "Obuna",
              width: "170px",
              render: (g) => <SubPill b={billing?.groups.find((b) => b.id === g.id)} />,
            },
          ]}
        />
        <p className="px-1 text-[13px] leading-snug text-hint">
          A'zolar Telegram guruhning o'zida qo'shiladi yoki chiqariladi, ro'yxat shu yerda o'zi yangilanadi.
        </p>
      </div>

      <Sheet open={help} onClose={() => setHelp(false)} title="Yangi guruh qo'shish">
        <div className="pb-4">
          <Onboarding bare />
        </div>
      </Sheet>
    </Screen>
  )
}
