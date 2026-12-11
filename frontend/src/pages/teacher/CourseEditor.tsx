import { useCallback, useEffect, useMemo, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CalendarClock,
  Layers,
  ListChecks,
  Megaphone,
  MoreHorizontal,
  Pencil,
  Plus,
  Route,
  SearchX,
  Settings2,
  Sparkles,
  Star,
  Trash2,
  Users,
} from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { Screen } from "@/components/Screen"
import { ConfirmModal } from "@/components/ConfirmModal"
import { ActionSheet } from "@/components/ui/action-sheet"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { Callout, EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Field, Input } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { Progress } from "@/components/ui/progress"
import { Switch } from "@/components/ui/switch"
import { ChoiceChips, Tabs } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { fmtDateTime, toLocalInput } from "@/lib/exam"
import type { CourseStep, CourseStudentRow, StepState, Test } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useDraft } from "@/store/draft"
import { Stars } from "@/pages/student/Course"

const PASS_CHOICES = [0, 50, 60, 70, 80, 90, 100]
const TRIES_CHOICES = [0, 1, 2, 3, 5]

/** /teacher/course/:id — kurs tuzilmasi va o'quvchilar progressi */
export function CourseEditor() {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const [resp, setResp] = useState<api.CourseAdminResp | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<"steps" | "students">("steps")
  const [saving, setSaving] = useState(false)
  const [edit, setEdit] = useState<{ step: CourseStep; index: number } | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [pickOpen, setPickOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [student, setStudent] = useState<CourseStudentRow | null>(null)
  const draft = useDraft()

  const load = useCallback(() => {
    api
      .getCourse(id)
      .then((r) => {
        if (r.state === "admin") setResp(r)
        else if (r.state === "ok") navigate(`/course/${id}`, { replace: true })
        else setError("Bu kursni faqat guruh admini tahrirlaydi")
      })
      .catch((e) => setError(e?.message || "Xatolik"))
  }, [id, navigate])
  useEffect(load, [load])

  const tests = useMemo(() => resp?.tests ?? [], [resp])
  const testMap = useMemo(() => Object.fromEntries(tests.map((t) => [t.id, t])), [tests])

  if (error)
    return (
      <Screen back="/teacher/groups">
        <EmptyState icon={<SearchX size={26} />} title="Kurs ochilmadi" text={error} />
      </Screen>
    )
  if (!resp)
    return (
      <Screen back="/teacher/groups" title="Kurs">
        <PageSkeleton />
      </Screen>
    )

  const sum = resp.course
  const c = sum.course
  const backTo = `/teacher/groups/${c.groupId}?tab=courses`

  const saveSteps = async (steps: CourseStep[], msg?: string) => {
    setSaving(true)
    try {
      const s = await api.saveCourse(c.id, { steps })
      setResp({ ...resp, course: s })
      if (msg) toast.success(msg)
      return true
    } catch (e: any) {
      toast.error("Saqlanmadi", e?.message)
      return false
    } finally {
      setSaving(false)
    }
  }
  const move = (i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= c.steps.length) return
    const next = [...c.steps]
    ;[next[i], next[j]] = [next[j], next[i]]
    void saveSteps(next)
  }
  const publish = async (on: boolean) => {
    try {
      const s = await api.publishCourse(c.id, on)
      setResp({ ...resp, course: s })
      toast.success(on ? "Kurs e'lon qilindi" : "Kurs yashirildi", on ? "Guruhga xabar yuborildi" : "O'quvchilar ko'rmaydi")
    } catch (e: any) {
      toast.error("Bo'lmadi", e?.message)
    }
  }
  const newTask = () => {
    draft.reset()
    draft.set({ course: { id: c.id, groupId: c.groupId, title: c.title } })
    navigate("/teacher/new")
  }
  const used = new Set(c.steps.map((s) => s.testId).filter(Boolean))
  const free = tests.filter((t) => !used.has(t.id))

  return (
    <Screen
      back={backTo}
      title={c.title}
      subtitle={resp.group}
      actions={
        <Button size="icon-sm" variant="quiet" aria-label="Yana" onClick={() => setMenuOpen(true)}>
          <MoreHorizontal size={18} />
        </Button>
      }
    >
      <div className="flex items-center gap-3 rounded-card bg-card p-4 shadow-card">
        <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-[14px]", c.published ? "bg-success/12 text-success" : "bg-warning/14 text-warning")}>
          <Megaphone size={21} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{c.published ? "E'lon qilingan" : "Qoralama"}</div>
          <div className="text-[13px] text-hint">{c.published ? "O'quvchilar ko'radi va o'tmoqda" : "Tayyor bo'lsa — e'lon qiling, guruhga xabar boradi"}</div>
        </div>
        <Switch checked={c.published} onChange={publish} label="E'lon qilish" disabled={c.steps.length === 0} />
      </div>

      <StatStrip
        items={[
          { label: "Bosqich", value: c.steps.length },
          { label: "Boshlagan", value: sum.started ?? 0 },
          { label: "Tugatgan", value: sum.finishers ?? 0, tone: "green" },
          { label: "O'rtacha", value: `${sum.avgPct ?? 0}%` },
        ]}
      />

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: "steps", label: "Bosqichlar" },
          { value: "students", label: "O'quvchilar" },
        ]}
      />

      {tab === "steps" ? (
        <>
          {c.steps.length === 0 ? (
            <EmptyState
              icon={<Route size={24} />}
              title="Kursga bosqich qo'shing"
              text="Dars (matn yoki video havola), savolli test (bir/ko'p javobli, yozma, juftlash, bo'sh joy...) yoki flesh-kartalar."
            />
          ) : (
            <Section footer={c.sequential ? "Bosqichma-bosqich: oldingisi o'tilmaguncha keyingisi qulf." : "Erkin tartib: hamma bosqich birdaniga ochiq."}>
              {c.steps.map((s, i) => {
                const t = s.testId ? testMap[s.testId] : undefined
                const Icon = s.kind === "lesson" ? BookOpen : t?.mode === "cards" ? Layers : ListChecks
                return (
                  <Row
                    key={s.id}
                    onClick={() => setEdit({ step: s, index: i })}
                    leading={
                      <span className="relative grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
                        <Icon size={18} />
                        <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-card px-1 text-[11px] font-bold text-ink shadow">{i + 1}</span>
                      </span>
                    }
                    title={s.title}
                    subtitle={stepSummary(s, t)}
                    trailing={
                      <span className="flex items-center gap-0.5">
                        <Button size="icon-sm" variant="ghost" aria-label="Yuqoriga" disabled={i === 0 || saving} onClick={(e) => { e.stopPropagation(); move(i, -1) }}>
                          <ArrowUp size={16} />
                        </Button>
                        <Button size="icon-sm" variant="ghost" aria-label="Pastga" disabled={i === c.steps.length - 1 || saving} onClick={(e) => { e.stopPropagation(); move(i, 1) }}>
                          <ArrowDown size={16} />
                        </Button>
                      </span>
                    }
                  />
                )
              })}
            </Section>
          )}
          <Button size="lg" variant="secondary" onClick={() => setAddOpen(true)}>
            <Plus size={19} /> Bosqich qo'shish
          </Button>
        </>
      ) : (
        <StudentsTab rows={resp.students} steps={c.steps} onOpen={setStudent} />
      )}

      <ActionSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Qanday bosqich?"
        actions={[
          { label: "Yangi topshiriq yaratish (test yoki kartalar)", icon: <Sparkles size={20} />, onSelect: newTask },
          { label: `Guruhdagi testdan tanlash${free.length ? ` (${free.length})` : ""}`, icon: <ListChecks size={20} />, onSelect: () => setPickOpen(true) },
          {
            label: "Dars: matn yoki video havola",
            icon: <BookOpen size={20} />,
            onSelect: () => setEdit({ step: { id: "", kind: "lesson", title: "", body: "", link: "", passPct: 0 }, index: -1 }),
          },
        ]}
      />

      <PickTestSheet
        open={pickOpen}
        tests={free}
        onClose={() => setPickOpen(false)}
        onPick={(t) => {
          setPickOpen(false)
          setEdit({ step: { id: "", kind: "test", title: t.title, testId: t.id, passPct: t.mode === "cards" ? 80 : 70 }, index: -1 })
        }}
        onNew={() => {
          setPickOpen(false)
          newTask()
        }}
      />

      <StepSheet
        value={edit}
        test={edit?.step.testId ? testMap[edit.step.testId] : undefined}
        saving={saving}
        onClose={() => setEdit(null)}
        onSave={async (s) => {
          const next = [...c.steps]
          if (edit!.index < 0) next.push(s)
          else next[edit!.index] = s
          if (await saveSteps(next, edit!.index < 0 ? "Bosqich qo'shildi" : "Saqlandi")) setEdit(null)
        }}
        onDelete={async () => {
          if (await saveSteps(c.steps.filter((_, k) => k !== edit!.index), "Bosqich olib tashlandi")) setEdit(null)
        }}
      />

      <SettingsSheet
        open={settingsOpen}
        course={c}
        onClose={() => setSettingsOpen(false)}
        onSaved={(s) => {
          setResp({ ...resp, course: s })
          setSettingsOpen(false)
        }}
      />

      <StudentSheet
        courseId={c.id}
        row={student}
        steps={c.steps}
        onClose={() => setStudent(null)}
        onGranted={() => {
          setStudent(null)
          load()
        }}
      />

      <ActionSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        actions={[
          { label: "Nomi, tavsifi va tartibi", icon: <Settings2 size={20} />, onSelect: () => setSettingsOpen(true) },
          {
            label: "Guruhga qayta eslatish",
            icon: <Megaphone size={20} />,
            hidden: !c.published,
            onSelect: () =>
              void api
                .publishCourse(c.id, true, true)
                .then(() => toast.success("Guruhga yuborildi"))
                .catch((e) => toast.error("Bo'lmadi", e?.message)),
          },
          { label: "Kursni o'chirish", icon: <Trash2 size={20} />, danger: true, onSelect: () => setConfirmDel(true) },
        ]}
      />
      <ConfirmModal
        open={confirmDel}
        onClose={() => setConfirmDel(false)}
        title="Kursni o'chirasizmi?"
        text="O'quvchilarning kurs bo'yicha progressi o'chadi. Testlar guruh kutubxonasida qoladi."
        confirmLabel="O'chirish"
        danger
        onConfirm={async () => {
          try {
            await api.deleteCourse(c.id)
            toast.success("Kurs o'chirildi")
            navigate(backTo)
          } catch (e: any) {
            toast.error("O'chirilmadi", e?.message)
          }
        }}
      />
    </Screen>
  )
}

function stepSummary(s: CourseStep, t?: Test): string {
  const parts: string[] = []
  if (s.kind === "lesson") {
    parts.push("Dars")
    if (s.link) parts.push("havola")
  } else if (!t) {
    parts.push("⚠️ test o'chirilgan")
  } else {
    parts.push(t.mode === "cards" ? `${t.questions} ta karta` : `${t.questions} ta savol`)
    parts.push(s.passPct > 0 ? `o'tish ${s.passPct}%` : "shartsiz")
    if (s.maxTries) parts.push(`${s.maxTries} urinish`)
  }
  if (s.opensAt) parts.push(`ochiladi ${fmtDateTime(s.opensAt)}`)
  return parts.join(" · ")
}

/** Bosqich: nomi, cheklovlar; dars — matn va havola */
function StepSheet({
  value,
  test,
  saving,
  onClose,
  onSave,
  onDelete,
}: {
  value: { step: CourseStep; index: number } | null
  test?: Test
  saving: boolean
  onClose: () => void
  onSave: (s: CourseStep) => void
  onDelete: () => void
}) {
  const [s, setS] = useState<CourseStep | null>(null)
  const [dateOn, setDateOn] = useState(false)
  const [dateLocal, setDateLocal] = useState(() => toLocalInput(Date.now() + 24 * 3600 * 1000))
  useEffect(() => {
    if (!value) return
    setS(value.step)
    setDateOn(!!value.step.opensAt)
    setDateLocal(toLocalInput(value.step.opensAt ?? Date.now() + 24 * 3600 * 1000))
  }, [value])
  if (!s) return <Sheet open={false} onClose={onClose} />
  const lesson = s.kind === "lesson"
  const cards = test?.mode === "cards"
  const dateMs = new Date(dateLocal).getTime()
  const err = !s.title.trim()
    ? "Nomini yozing"
    : lesson && !s.body?.trim() && !s.link?.trim()
      ? "Matn yoki havola kerak"
      : lesson && s.link && !/^https?:\/\/\S+$/i.test(s.link.trim())
        ? "Havola https:// bilan boshlansin"
        : dateOn && !Number.isFinite(dateMs)
          ? "Sanani tanlang"
          : null
  const save = () => onSave({ ...s, title: s.title.trim(), opensAt: dateOn ? dateMs : undefined })

  return (
    <Sheet
      open={!!value}
      onClose={onClose}
      title={value!.index < 0 ? (lesson ? "Yangi dars" : "Yangi bosqich") : `${value!.index + 1}-bosqich`}
      footer={
        <div className="flex gap-2">
          {value!.index >= 0 && (
            <Button size="lg" variant="danger-soft" className="w-auto px-4" aria-label="O'chirish" disabled={saving} onClick={onDelete}>
              <Trash2 size={18} />
            </Button>
          )}
          <Button size="lg" className="flex-1" disabled={!!err} loading={saving} onClick={save}>
            Saqlash
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field label="Nomi" error={s.title.trim() ? undefined : err}>
          <Input value={s.title} maxLength={120} placeholder={lesson ? "Masalan: Kirish. Kvadrat tenglama nima?" : test?.title} onChange={(e) => setS({ ...s, title: e.target.value })} />
        </Field>
        {lesson ? (
          <>
            <Field label="Dars matni" hint="**qalin**, $formula$ va ro'yxatlar ishlaydi.">
              <Textarea rows={7} maxLength={8000} value={s.body ?? ""} onChange={(e) => setS({ ...s, body: e.target.value })} placeholder="Qoida, misollar, uy vazifasi..." />
            </Field>
            <Field label="Havola (ixtiyoriy)" hint="YouTube video, Telegram post, maqola..." error={err?.startsWith("Havola") ? err : undefined}>
              <Input value={s.link ?? ""} inputMode="url" placeholder="https://" onChange={(e) => setS({ ...s, link: e.target.value })} />
            </Field>
          </>
        ) : (
          <>
            {test && (
              <Callout icon={cards ? <Layers size={18} /> : <ListChecks size={18} />}>
                {test.title} · {test.questions} ta {cards ? "karta" : "savol"}
              </Callout>
            )}
            <Field
              label="O'tish chegarasi"
              hint={cards ? "O'rganilgan kartalar ulushi." : "O'quvchining eng yaxshi natijasi shu foizga yetsa — bosqich o'tiladi."}
            >
              <ChoiceChips options={PASS_CHOICES} value={s.passPct} onChange={(v) => setS({ ...s, passPct: v })} render={(v) => (v === 0 ? "Shartsiz" : `${v}%`)} />
            </Field>
            {!cards && (
              <Field label="Urinishlar soni" hint="Tugasa, bosqich qulflanadi — siz qo'shimcha urinish berasiz.">
                <ChoiceChips options={TRIES_CHOICES} value={s.maxTries ?? 0} onChange={(v) => setS({ ...s, maxTries: v })} render={(v) => (v === 0 ? "Cheksiz" : String(v))} />
              </Field>
            )}
          </>
        )}
        <div className="space-y-2 rounded-2xl bg-raised/60 p-3">
          <div className="flex items-center gap-3">
            <CalendarClock size={18} className="text-hint" />
            <span className="flex-1 text-[14px] font-medium">Belgilangan vaqtda ochilsin</span>
            <Switch checked={dateOn} onChange={setDateOn} label="Vaqtda ochilsin" />
          </div>
          {dateOn && <Input type="datetime-local" value={dateLocal} onChange={(e) => setDateLocal(e.target.value)} />}
        </div>
      </div>
    </Sheet>
  )
}

function PickTestSheet({
  open,
  tests,
  onClose,
  onPick,
  onNew,
}: {
  open: boolean
  tests: Test[]
  onClose: () => void
  onPick: (t: Test) => void
  onNew: () => void
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Guruh testlari" description="Yakunlangan, kutubxonadagi testlar va flesh-kartalar. Faol testlar yakunlangach qo'shiladi.">
      {tests.length === 0 ? (
        <EmptyState
          icon={<ListChecks size={22} />}
          title="Mos test yo'q"
          text="Kurs uchun yangi topshiriq yarating."
          action={<Button onClick={onNew}>Yangi topshiriq</Button>}
        />
      ) : (
        <div className="-mx-4 max-h-[60dvh] overflow-y-auto">
          {tests.map((t) => (
            <Row
              key={t.id}
              onClick={() => onPick(t)}
              leading={
                <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
                  {t.mode === "cards" ? <Layers size={18} /> : <ListChecks size={18} />}
                </span>
              }
              title={t.title}
              subtitle={`${t.questions} ta ${t.mode === "cards" ? "karta" : "savol"}${t.library ? " · kutubxonada" : ""}`}
              chevron
            />
          ))}
        </div>
      )}
    </Sheet>
  )
}

function SettingsSheet({
  open,
  course,
  onClose,
  onSaved,
}: {
  open: boolean
  course: api.Course
  onClose: () => void
  onSaved: (s: import("@/lib/types").CourseSummary) => void
}) {
  const [title, setTitle] = useState(course.title)
  const [desc, setDesc] = useState(course.desc ?? "")
  const [seq, setSeq] = useState(course.sequential)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) {
      setTitle(course.title)
      setDesc(course.desc ?? "")
      setSeq(course.sequential)
    }
  }, [open, course])
  const save = async () => {
    setBusy(true)
    try {
      onSaved(await api.saveCourse(course.id, { title, desc, sequential: seq }))
      toast.success("Saqlandi")
    } catch (e: any) {
      toast.error("Saqlanmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Kurs sozlamalari"
      footer={
        <Button size="lg" disabled={!title.trim()} loading={busy} onClick={save}>
          Saqlash
        </Button>
      }
    >
      <CourseFields title={title} setTitle={setTitle} desc={desc} setDesc={setDesc} seq={seq} setSeq={setSeq} />
    </Sheet>
  )
}

export function CourseFields({
  title,
  setTitle,
  desc,
  setDesc,
  seq,
  setSeq,
}: {
  title: string
  setTitle: (v: string) => void
  desc: string
  setDesc: (v: string) => void
  seq: boolean
  setSeq: (v: boolean) => void
}) {
  return (
    <div className="space-y-4">
      <Field label="Kurs nomi">
        <Input value={title} maxLength={120} placeholder="Masalan: Algebra 0 dan" onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="Tavsif (ixtiyoriy)">
        <Textarea rows={3} maxLength={1000} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Kurs kim uchun, nimani o'rganadi" />
      </Field>
      <div className="flex items-center gap-3 rounded-2xl bg-raised/60 p-3">
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold">Bosqichma-bosqich ochilsin</div>
          <div className="text-[13px] text-hint">Oldingi bosqich o'tilmaguncha keyingisi qulf</div>
        </div>
        <Switch checked={seq} onChange={setSeq} label="Bosqichma-bosqich" />
      </div>
    </div>
  )
}

const CELL: Record<StepState, string> = {
  done: "bg-success",
  open: "bg-pen/70",
  blocked: "bg-danger",
  locked: "bg-line",
  soon: "bg-line",
}

function StudentsTab({ rows, steps, onOpen }: { rows: CourseStudentRow[]; steps: CourseStep[]; onOpen: (r: CourseStudentRow) => void }) {
  if (rows.length === 0) return <EmptyState icon={<Users size={24} />} title="Guruhda hali o'quvchi yo'q" text="O'quvchilar guruhga qo'shilganda shu yerda ko'rinadi." />
  const blocked = rows.filter((r) => r.steps.some((s) => s.state === "blocked")).length
  return (
    <div className="space-y-3">
      {blocked > 0 && <Callout tone="danger">{blocked} o'quvchining urinishlari tugagan — ularni bosib, qo'shimcha urinish bering.</Callout>}
      <Section footer="Yashil — o'tilgan, ko'k — navbatdagi, qizil — urinishlar tugagan.">
        {rows.map((r) => (
          <Row
            key={r.student.id}
            onClick={() => onOpen(r)}
            leading={<Avatar name={r.student.name} />}
            title={r.student.name}
            subtitle={
              <span className="mt-1 flex gap-[3px]">
                {r.steps.map((s, i) => (
                  <span key={i} className={cn("h-1.5 flex-1 rounded-full", CELL[s.state])} />
                ))}
              </span>
            }
            trailing={
              <span className="flex flex-col items-end">
                <span className="tabular font-semibold">
                  {r.done}/{steps.length}
                </span>
                {r.stars > 0 && (
                  <span className="flex items-center gap-0.5 text-[12px] text-amber-500">
                    <Star size={11} className="fill-amber-400 text-amber-400" />
                    {r.stars}
                  </span>
                )}
              </span>
            }
            chevron
          />
        ))}
      </Section>
    </div>
  )
}

function StudentSheet({
  courseId,
  row,
  steps,
  onClose,
  onGranted,
}: {
  courseId: string
  row: CourseStudentRow | null
  steps: CourseStep[]
  onClose: () => void
  onGranted: () => void
}) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState<string | null>(null)
  const grant = async (stepId: string) => {
    if (!row) return
    setBusy(stepId)
    try {
      await api.grantCourseTries(courseId, row.student.id, stepId, 1)
      toast.success("+1 urinish berildi", "O'quvchiga xabar yuborildi")
      onGranted()
    } catch (e: any) {
      toast.error("Bo'lmadi", e?.message)
    } finally {
      setBusy(null)
    }
  }
  return (
    <Sheet open={!!row} onClose={onClose} title={row?.student.name} description={row ? `${row.done}/${steps.length} bosqich o'tilgan` : undefined}>
      {row && (
        <div className="space-y-3">
          <Progress value={steps.length ? (row.done / steps.length) * 100 : 0} tone="success" className="h-2" />
          <div className="-mx-4">
            {steps.map((s, i) => {
              const cell = row.steps[i]
              if (!cell) return null
              return (
                <Row
                  key={s.id}
                  leading={<span className="tabular w-6 text-center text-[13px] font-bold text-hint">{i + 1}</span>}
                  title={s.title}
                  subtitle={
                    cell.state === "done"
                      ? `O'tildi · ${cell.best}%${cell.tries ? ` · ${cell.tries} urinish` : ""}`
                      : cell.state === "blocked"
                        ? `Urinishlar tugadi · eng yaxshisi ${cell.best}%`
                        : cell.state === "open"
                          ? cell.tries
                            ? `Ishlayapti · ${cell.best}% · ${cell.tries} urinish`
                            : "Navbatdagi"
                          : cell.state === "soon"
                            ? "Vaqti kelmagan"
                            : "Qulf"
                  }
                  trailing={
                    cell.state === "done" ? (
                      <Stars n={cell.best >= 100 ? 3 : cell.best >= 90 ? 2 : 1} size={12} />
                    ) : cell.state === "blocked" || (cell.state === "open" && s.maxTries) ? (
                      <Button size="sm" variant={cell.state === "blocked" ? "primary" : "quiet"} loading={busy === s.id} onClick={() => grant(s.id)}>
                        +1 urinish
                      </Button>
                    ) : (
                      <Badge>{cell.state === "open" ? "ochiq" : "—"}</Badge>
                    )
                  }
                />
              )
            })}
          </div>
          <Button variant="quiet" className="w-full" onClick={() => navigate(`/teacher/students/${row.student.id}`)}>
            <Pencil size={16} /> Barcha natijalari
          </Button>
        </div>
      )}
    </Sheet>
  )
}
