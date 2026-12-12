import { useCallback, useEffect, useState, type ReactNode } from "react"
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom"
import { Building2, Check, CreditCard, Link2, Plus, RefreshCw, SearchX, Trophy, Unlink, UserCog, UserPlus, Users } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { InviteSheet } from "@/components/center/MemberActions"
import { AttendanceTab } from "@/components/center/Attendance"
import { FinanceTab } from "@/components/center/Finance"
import { LeadsTab } from "@/components/center/Leads"
import { OverviewTab } from "@/components/center/Overview"
import { ScheduleTab } from "@/components/center/Schedule"
import { Screen } from "@/components/Screen"
import { ActionSheet } from "@/components/ui/action-sheet"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { Callout, EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Field, Input, SearchInput } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { ChoiceChips, Tabs } from "@/components/ui/tabs"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { addBotToGroupLink, haptic, openTgLink } from "@/lib/telegram"
import { cn } from "@/lib/utils"
import { useTests } from "@/store/tests"
import type { CenterBrief, CenterGroupView, CenterRole, CenterView, GroupOption, StaffMember } from "@/lib/types"

const ROLE_LABEL: Record<CenterRole, string> = { owner: "Ega", admin: "Admin", teacher: "O'qituvchi" }

/* ================= /teacher/center — markazlarim yoki yangi markaz ================= */

export function CenterHome() {
  const navigate = useNavigate()
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getCenters>> | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    api.getCenters().then(setData).catch((e) => setError(e?.message || "Xatolik"))
  }, [])
  useEffect(load, [load])
  // Foydalanuvchi botni guruhga qo'shib qaytganda ro'yxat yangilansin
  useEffect(() => {
    const onVis = () => document.visibilityState === "visible" && load()
    document.addEventListener("visibilitychange", onVis)
    return () => document.removeEventListener("visibilitychange", onVis)
  }, [load])

  if (error)
    return (
      <Screen title="O'quv markaz" back="/teacher">
        <EmptyState icon={<SearchX size={26} />} title="Yuklab bo'lmadi" text={error} />
      </Screen>
    )
  if (!data)
    return (
      <Screen title="O'quv markaz" back="/teacher">
        <PageSkeleton />
      </Screen>
    )
  if (data.centers.length === 1) return <Navigate replace to={`/teacher/center/${data.centers[0].id}`} />

  return (
    <Screen
      title="O'quv markaz"
      back="/teacher"
      subtitle="Bir nechta o'qituvchi va guruhlarni bitta markazda boshqaring."
    >
      {data.centers.length > 1 && (
        <Section title="Markazlarim">
          {data.centers.map((c) => (
            <Row
              key={c.id}
              chevron
              onClick={() => navigate(`/teacher/center/${c.id}`)}
              leading={<CenterIcon />}
              title={c.name}
              subtitle={`${ROLE_LABEL[c.role]} · ${c.groups} ta guruh`}
            />
          ))}
        </Section>
      )}
      <CreateCenter
        candidates={data.staffCandidates}
        ineligible={data.ineligible ?? []}
        onRefresh={load}
        onCreated={(c) => navigate(`/teacher/center/${c.id}`)}
      />
    </Screen>
  )
}

function CenterIcon() {
  return (
    <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
      <Building2 size={19} />
    </span>
  )
}

const STEPS = [
  "Telegram'da xodimlar uchun yangi guruh oching (o'quvchilarsiz, masalan «Markaz xodimlari»).",
  "Pastdagi «Botni guruhga qo'shish» tugmasi bilan botni shu guruhga admin qilib qo'shing.",
  "Ilovaga qayting — guruh ro'yxatda chiqadi. Nom yozib, markazni oching.",
  "O'qituvchilarni xodimlar guruhiga taklif qiling — ular o'z sinf guruhlarini markazga ulaydi.",
]

function CreateCenter({
  candidates,
  ineligible,
  onRefresh,
  onCreated,
}: {
  candidates: GroupOption[]
  ineligible: (GroupOption & { reason: string })[]
  onRefresh: () => void
  onCreated: (c: CenterBrief) => void
}) {
  const bot = useTests((s) => s.botUsername)
  const [name, setName] = useState("")
  const [groupId, setGroupId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const ok = name.trim().length >= 2 && !!groupId

  return (
    <section className="space-y-3">
      <Section title="Yangi markaz qanday ochiladi">
        <ol className="space-y-3 p-4">
          {STEPS.map((s, i) => (
            <li key={s} className="flex gap-3 text-[15px] leading-snug">
              <span className="tabular grid h-6 w-6 shrink-0 place-items-center rounded-full bg-pen-soft text-[13px] font-bold text-pen">
                {i + 1}
              </span>
              {s}
            </li>
          ))}
        </ol>
      </Section>

      <Field label="Markaz nomi">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Masalan: Bilim markazi" maxLength={60} />
      </Field>

      <Section
        title="Xodimlar guruhi"
        footer="Ro'yxatda siz admin bo'lgan, testlari yo'q va hech qaysi markazga ulanmagan guruhlar. Tanlangan guruh sinf guruhi bo'lmay qoladi."
      >
        {candidates.length === 0 ? (
          <p className="px-4 py-4 text-sm text-hint">
            Mos guruh yo'q. Xodimlar uchun yangi guruh oching va botni unga admin qilib qo'shing.
          </p>
        ) : (
          candidates.map((g) => (
            <PickRow key={g.id} on={groupId === g.id} onClick={() => setGroupId(g.id)} title={g.name} />
          ))
        )}
        {ineligible.map((g) => (
          <Row key={g.id} className="opacity-60" title={g.name} subtitle={g.reason} />
        ))}
      </Section>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <Button variant="secondary" onClick={() => openTgLink(addBotToGroupLink(bot))}>
          <Plus size={18} /> Botni guruhga qo'shish
        </Button>
        <Button variant="secondary" aria-label="Yangilash" onClick={onRefresh}>
          <RefreshCw size={18} />
        </Button>
      </div>

      <Button
        size="lg"
        disabled={!ok}
        loading={busy}
        onClick={async () => {
          if (!groupId) return
          setBusy(true)
          try {
            const c = await api.createCenter(groupId, name.trim())
            haptic.success()
            toast.success("Markaz ochildi", "Xodimlar guruhiga xabar yuborildi")
            onCreated(c)
          } catch (e) {
            toast.error("Markazni ochib bo'lmadi", (e as Error)?.message)
            setBusy(false)
          }
        }}
      >
        <Building2 size={19} /> Markazni ochish
      </Button>
    </section>
  )
}

function PickRow({ on, title, subtitle, onClick }: { on: boolean; title: string; subtitle?: string; onClick: () => void }) {
  return (
    <Row
      onClick={onClick}
      leading={
        <span
          className={cn(
            "grid h-[22px] w-[22px] place-items-center rounded-full border-2 transition",
            on ? "border-pen bg-pen text-primary-fg" : "border-line",
          )}
        >
          {on && <Check size={14} strokeWidth={3} />}
        </span>
      }
      title={title}
      subtitle={subtitle}
    />
  )
}

/* ================= /teacher/center/:id ================= */

type Tab = "overview" | "leads" | "finance" | "attendance" | "groups" | "students" | "schedule" | "staff"

export function CenterDetail() {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const [view, setView] = useState<CenterView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [params] = useSearchParams()
  const [tab, setTab] = useState<Tab | null>((params.get("tab") as Tab) || null)
  const qTab = params.get("tab") as Tab | null
  useEffect(() => {
    if (qTab) setTab(qTab)
  }, [qTab])

  const load = useCallback(() => {
    api.getCenter(id).then(setView).catch((e) => setError(e?.message || "Xatolik"))
  }, [id])
  useEffect(load, [load])

  if (error)
    return (
      <Screen back="/teacher">
        <EmptyState
          icon={<SearchX size={26} />}
          title="Markaz ochilmadi"
          text={error}
          action={<Button onClick={() => navigate("/teacher")}>Bosh sahifa</Button>}
        />
      </Screen>
    )
  if (!view)
    return (
      <Screen back="/teacher" title="O'quv markaz">
        <PageSkeleton />
      </Screen>
    )

  const manager = view.role === "owner" || view.role === "admin"
  const studentCount = view.students?.length ?? view.groups.reduce((s, g) => s + g.students, 0)
  const tabs: { value: Tab; label: string }[] = [
    ...(manager ? [{ value: "overview" as Tab, label: "Umumiy" }] : []),
    ...(manager ? [{ value: "finance" as Tab, label: "Moliya" }] : []),
    ...(manager ? [{ value: "leads" as Tab, label: "Mijozlar" }] : []),
    { value: "attendance", label: "Davomat" },
    { value: "groups", label: "Guruhlar" },
    ...(manager ? [{ value: "students" as Tab, label: "O'quvchilar" }] : []),
    { value: "schedule", label: "Jadval" },
    { value: "staff", label: "Xodimlar" },
  ]
  const cur: Tab = tab && tabs.some((t) => t.value === tab) ? tab : tabs[0].value

  return (
    <Screen back="/teacher" title={view.center.name} subtitle={`O'quv markaz · siz: ${ROLE_LABEL[view.role].toLowerCase()}`}>
      <StatStrip
        className={cn(cur !== "overview" && "lg:hidden")}
        items={[
          { label: "Guruhlar", value: view.groups.length },
          { label: "O'quvchilar", value: studentCount },
          { label: "O'rtacha", value: view.avg != null ? `${view.avg}%` : "—" },
        ]}
      />
      {manager && (
        <div className={cn("grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start", cur !== "overview" && "lg:hidden")}>
          <PlanRow view={view} onClick={() => navigate(`/teacher/center/${view.center.id}/billing`)} />
          {cur === "overview" && <LeagueVisibility view={view} />}
        </div>
      )}
      <Tabs value={cur} onChange={setTab} items={tabs} />
      {cur === "overview" && <OverviewTab view={view} />}
      {cur === "finance" && manager && <FinanceTab centerId={view.center.id} />}
      {cur === "leads" && manager && <LeadsTab centerId={view.center.id} />}
      {cur === "attendance" && <AttendanceTab centerId={view.center.id} />}
      {cur === "groups" && <GroupsTab view={view} onChanged={load} />}
      {cur === "students" && manager && <StudentsTab view={view} />}
      {cur === "schedule" && <ScheduleTab centerId={view.center.id} />}
      {cur === "staff" && <StaffTab view={view} onChanged={load} />}
    </Screen>
  )
}

/* ---------------- Ligada markaz nomi (ega va admin) ---------------- */

function LeagueVisibility({ view }: { view: CenterView }) {
  const [on, setOn] = useState(!!view.center.leaguePublic)
  const [busy, setBusy] = useState(false)
  const change = async (v: boolean) => {
    setBusy(true)
    setOn(v)
    try {
      await api.setCenterLeague(view.center.id, v)
      haptic.success()
      toast.success(v ? "Markaz nomi ligada ko'rinadi" : "Markaz nomi yashirildi")
    } catch (e: any) {
      setOn(!v)
      toast.error("Saqlanmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Section
      footer={
        on
          ? `Boshqa guruhlar fan ligasida sizni «${view.center.name} · Fan» deb ko'radi. Guruh nomlari va o'quvchilar ko'rinmaydi.`
          : "Hozir boshqa guruhlar sizni taxallus bilan ko'radi (masalan, «Lochinlar #412»)."
      }
    >
      <Row
        leading={
          <span className="grid h-10 w-10 place-items-center rounded-full bg-amber-500/15 text-amber-600">
            <Trophy size={18} />
          </span>
        }
        title="Ligada markaz nomi"
        subtitle="G'alabalaringiz hammaga ko'rinadi"
        trailing={<Switch checked={on} onChange={change} disabled={busy} />}
      />
    </Section>
  )
}

/* ---------------- Markaz tarifi (ega va admin) ---------------- */

function PlanRow({ view, onClick }: { view: CenterView; onClick: () => void }) {
  const p = view.plan
  let subtitle = "Olinmagan — o'qituvchilar o'z obunasi bilan ishlaydi"
  let badge: ReactNode = null
  if (p?.active) {
    subtitle = `${p.daysLeft} kun qoldi · ${p.groups}/${p.maxGroups} guruh`
    badge = <Badge tone={p.daysLeft <= 3 ? "warning" : "success"}>{p.name}</Badge>
  } else if (p) {
    subtitle = `${p.name} tarifi tugagan — uzaytiring`
    badge = <Badge tone="danger">Tugagan</Badge>
  }
  return (
    <Section>
      <Row
        chevron
        onClick={onClick}
        leading={
          <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
            <CreditCard size={19} />
          </span>
        }
        title="Markaz tarifi"
        subtitle={subtitle}
        trailing={badge}
      />
    </Section>
  )
}

/* ---------------- Guruhlar ---------------- */

function GroupsTab({ view, onChanged }: { view: CenterView; onChanged: () => void }) {
  const navigate = useNavigate()
  const meId = useTests((s) => s.meId)
  const myGroups = useTests((s) => s.groups)
  const [linkOpen, setLinkOpen] = useState(false)
  const [menu, setMenu] = useState<CenterGroupView | null>(null)
  const [teacherFor, setTeacherFor] = useState<CenterGroupView | null>(null)
  const manager = view.role === "owner" || view.role === "admin"

  const unlink = async (g: CenterGroupView) => {
    try {
      await api.unlinkCenterGroup(view.center.id, g.group.id)
      toast.success("Guruh markazdan ajratildi", g.group.name)
      onChanged()
    } catch (e) {
      toast.error("Ajratib bo'lmadi", (e as Error)?.message)
    }
  }

  return (
    <div className="space-y-3">
      {view.groups.length === 0 ? (
        <EmptyState
          icon={<Users size={24} />}
          title="Markazda hali guruh yo'q"
          text="O'qituvchilar o'zi admin bo'lgan sinf guruhlarini markazga ulaydi."
        />
      ) : (
        <Section footer="O'rtacha — markazdagi yakunlangan testlar bo'yicha.">
          {view.groups.map((g) => (
            <Row
              key={g.group.id}
              onClick={() => setMenu(g)}
              leading={<Avatar name={(g.group.subject || "?") + " " + g.group.name} />}
              title={g.group.name}
              subtitle={
                view.plan?.active && !g.covered
                  ? `${g.teacher || "—"} · tarifdan tashqari`
                  : `${g.group.subject || "Fan tanlanmagan"} · ${g.teacher || "—"} · ${g.students} o'quvchi`
              }
              trailing={<span className="tabular font-semibold">{g.avg != null ? `${g.avg}%` : "—"}</span>}
            />
          ))}
        </Section>
      )}
      <Button size="lg" variant="secondary" onClick={() => setLinkOpen(true)}>
        <Link2 size={18} /> Guruhimni ulash
      </Button>

      <LinkSheet
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        centerId={view.center.id}
        options={view.linkable}
        onLinked={onChanged}
      />
      <ActionSheet
        open={!!menu}
        onClose={() => setMenu(null)}
        title={menu?.group.name}
        actions={[
          {
            label: "Guruhni ochish",
            icon: <Users size={18} />,
            hidden: !menu || !myGroups.some((x) => x.id === menu.group.id),
            onSelect: () => menu && navigate(`/teacher/groups/${menu.group.id}`),
          },
          {
            label: "O'qituvchini almashtirish",
            icon: <UserCog size={18} />,
            hidden: !manager,
            onSelect: () => setTeacherFor(menu),
          },
          {
            label: "Markazdan ajratish",
            icon: <Unlink size={18} />,
            danger: true,
            hidden: !menu || !(manager || menu.teacherId === meId),
            onSelect: () => menu && void unlink(menu),
          },
        ]}
      />
      <TeacherSheet view={view} group={teacherFor} onClose={() => setTeacherFor(null)} onChanged={onChanged} />
    </div>
  )
}

function TeacherSheet({
  view,
  group,
  onClose,
  onChanged,
}: {
  view: CenterView
  group: CenterGroupView | null
  onClose: () => void
  onChanged: () => void
}) {
  const [pick, setPick] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => setPick(group?.teacherId ?? ""), [group])
  const save = async () => {
    if (!group) return
    setBusy(true)
    try {
      await api.setGroupTeacher(view.center.id, group.group.id, pick)
      haptic.success()
      toast.success("O'qituvchi almashtirildi", group.group.name)
      onChanged()
      onClose()
    } catch (e) {
      toast.error("Saqlab bo'lmadi", (e as Error)?.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={!!group}
      onClose={() => !busy && onClose()}
      title="Guruh o'qituvchisi"
      description={`«${group?.group.name ?? ""}» guruhi qaysi xodimga biriktirilsin?`}
      footer={
        <Button size="lg" disabled={!pick || pick === group?.teacherId} loading={busy} onClick={save}>
          Saqlash
        </Button>
      }
    >
      <Section>
        {view.staff.map((st) => (
          <PickRow
            key={st.student.id}
            on={pick === st.student.id}
            onClick={() => setPick(st.student.id)}
            title={st.student.name}
            subtitle={[ROLE_LABEL[st.role], st.subject].filter(Boolean).join(" · ")}
          />
        ))}
      </Section>
    </Sheet>
  )
}

function LinkSheet({
  open,
  onClose,
  centerId,
  options,
  onLinked,
}: {
  open: boolean
  onClose: () => void
  centerId: string
  options: GroupOption[]
  onLinked: () => void
}) {
  const bot = useTests((s) => s.botUsername)
  const [pick, setPick] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Guruhni markazga ulash"
      description="Siz admin bo'lgan va boshqa markazga ulanmagan guruhlar. Guruh o'qituvchisi sifatida siz ko'rinasiz."
      footer={
        options.length > 0 && (
          <Button
            size="lg"
            disabled={!pick}
            loading={busy}
            onClick={async () => {
              if (!pick) return
              setBusy(true)
              try {
                await api.linkCenterGroup(centerId, pick)
                haptic.success()
                toast.success("Guruh markazga ulandi")
                setPick(null)
                onClose()
                onLinked()
              } catch (e) {
                toast.error("Ulab bo'lmadi", (e as Error)?.message)
              } finally {
                setBusy(false)
              }
            }}
          >
            Ulash
          </Button>
        )
      }
    >
      {options.length === 0 ? (
        <div className="space-y-3 pb-4">
          <p className="text-sm text-hint">
            Ulash uchun guruh yo'q. Botni sinf guruhingizga admin qilib qo'shing — guruh shu yerda paydo bo'ladi.
          </p>
          <Button variant="secondary" onClick={() => openTgLink(addBotToGroupLink(bot))}>
            <Plus size={18} /> Botni guruhga qo'shish
          </Button>
        </div>
      ) : (
        <div className="-mx-4 overflow-hidden">
          {options.map((g) => (
            <PickRow key={g.id} on={pick === g.id} onClick={() => setPick(g.id)} title={g.name} />
          ))}
        </div>
      )}
    </Sheet>
  )
}

/* ---------------- O'quvchilar (ega/admin) ---------------- */

function StudentsTab({ view }: { view: CenterView }) {
  const navigate = useNavigate()
  const [q, setQ] = useState("")
  const [invite, setInvite] = useState(0) // 0 — yopiq; har ochilishda yangi kalit
  const all = view.students ?? []
  const shown = all.filter((s) => s.student.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <div className="space-y-3">
      <Button size="lg" variant="secondary" onClick={() => setInvite(Date.now())}>
        <UserPlus size={18} /> Yangi o'quvchini taklif qilish
      </Button>
      <InviteSheet
        key={invite}
        open={invite > 0}
        onClose={() => setInvite(0)}
        centerId={view.center.id}
        groups={view.groups.map((g) => ({ id: g.group.id, name: g.group.name }))}
      />
      {all.length > 6 && <SearchInput value={q} onChange={setQ} placeholder="Ism bo'yicha qidirish" />}
      {shown.length === 0 ? (
        <EmptyState icon={<Users size={24} />} title="O'quvchi topilmadi" text="Markaz guruhlaridagi o'quvchilar shu yerda ko'rinadi." />
      ) : (
        <Section footer="Har bir o'quvchi markazdagi barcha fanlar bo'yicha. Bosing — batafsil tahlil ochiladi.">
          {shown.map((s) => (
            <Row
              key={s.student.id}
              chevron
              onClick={() => navigate(`/teacher/center/${view.center.id}/student/${s.student.id}`)}
              leading={<Avatar name={s.student.name} />}
              title={s.student.name}
              subtitle={
                s.subjects.length
                  ? s.subjects.map((x) => `${x.subject} ${x.avg}%`).join(" · ")
                  : `${s.groups.join(", ")} · hali test yo'q`
              }
              trailing={<span className="tabular font-semibold">{s.avg != null ? `${s.avg}%` : "—"}</span>}
            />
          ))}
        </Section>
      )}
    </div>
  )
}

/* ---------------- Xodimlar ---------------- */

function StaffTab({ view, onChanged }: { view: CenterView; onChanged: () => void }) {
  const manager = view.role === "owner" || view.role === "admin"
  const [edit, setEdit] = useState<StaffMember | null>(null)
  return (
    <div className="space-y-3">
      <Section
        footer={
          manager
            ? "Xodim xodimlar guruhiga kirgach yoki ilovani ochgach ro'yxatda paydo bo'ladi. Bosing — fanini belgilang."
            : "Xodimlar ro'yxati xodimlar guruhidan olinadi."
        }
      >
        {view.staff.map((m) => (
          <Row
            key={m.student.id}
            onClick={manager ? () => setEdit(m) : undefined}
            leading={<Avatar name={m.student.name} />}
            title={m.student.name}
            subtitle={`${m.subject || "Fan belgilanmagan"} · ${m.groups} ta guruh`}
            trailing={<Badge tone={m.role === "teacher" ? "neutral" : "primary"}>{ROLE_LABEL[m.role]}</Badge>}
          />
        ))}
      </Section>
      {!manager && (
        <Callout tone="info" icon={<Building2 size={18} />}>
          Fanlarni markaz egasi yoki admini belgilaydi.
        </Callout>
      )}
      <SubjectEditor
        key={edit?.student.id ?? "none"}
        member={edit}
        subjects={view.subjects}
        centerId={view.center.id}
        onClose={() => setEdit(null)}
        onSaved={onChanged}
      />
    </div>
  )
}

function SubjectEditor({
  member,
  subjects,
  centerId,
  onClose,
  onSaved,
}: {
  member: StaffMember | null
  subjects: string[]
  centerId: string
  onClose: () => void
  onSaved: () => void
}) {
  const [value, setValue] = useState(member?.subject ?? "")
  const save = async (subject: string) => {
    if (!member) return
    try {
      await api.setTeacherSubject(centerId, member.student.id, subject)
      toast.success(subject ? `Fan: ${subject}` : "Fan olib tashlandi", member.student.name)
      onClose()
      onSaved()
    } catch (e) {
      toast.error("Saqlab bo'lmadi", (e as Error)?.message)
    }
  }
  return (
    <Sheet
      open={!!member}
      onClose={onClose}
      title={member?.student.name}
      description="Bu xodim qaysi fanni o'qitadi?"
      footer={
        <div className="flex gap-2">
          {member?.subject && (
            <Button size="lg" variant="quiet" className="w-auto px-4" onClick={() => save("")}>
              Olib tashlash
            </Button>
          )}
          <Button size="lg" className="flex-1" disabled={!value || value === member?.subject} onClick={() => save(value)}>
            Saqlash
          </Button>
        </div>
      }
    >
      <ChoiceChips options={subjects} value={value} onChange={setValue} className="pb-2" />
    </Sheet>
  )
}
