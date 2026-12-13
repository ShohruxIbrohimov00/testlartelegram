import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Reorder, useDragControls } from "motion/react"
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom"
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  FileText,
  GripVertical,
  Image as ImageIcon,
  Music,
  Send,
  Video,
  X,
  Radio,
  CalendarClock,
  FolderPlus,
  Layers,
  ListChecks,
  Megaphone,
  NotebookPen,
  MoreHorizontal,
  Pencil,
  Plus,
  Route,
  SearchX,
  Settings2,
  Star,
  Timer,
  Trash2,
  Users,
} from "lucide-react"
import { Screen } from "@/components/Screen"
import { ConfirmModal } from "@/components/ConfirmModal"
import { ActionSheet } from "@/components/ui/action-sheet"
import { Button } from "@/components/ui/button"
import { Row, StatStrip } from "@/components/ui/card"
import { Callout, EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Field, Input, SearchInput } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { Progress } from "@/components/ui/progress"
import { Switch } from "@/components/ui/switch"
import { Checkbox } from "@/components/ui/switch"
import { ChipTabs, ChoiceChips } from "@/components/ui/tabs"
import { haptic, openTgLink } from "@/lib/telegram"
import { useKept } from "@/lib/nav"
import { matches } from "@/lib/search"
import { nextLesson } from "@/lib/week"
import { useMyGroups } from "@/store/teacherData"
import { courseTone } from "@/components/course/CourseKit"
import { CourseBadges, NextLessonLine, TAG_LABEL, TagPill, openHomework } from "@/components/course/HubKit"
import { ExamsTab, ScheduleTab } from "@/components/course/HubTabs"
import { LibraryTab } from "@/components/course/LibraryTab"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { DateTimeInput } from "@/components/ui/datetime"
import * as api from "@/lib/api"
import { fmtDateTime, toLocalInput } from "@/lib/exam"
import type { CatalogItem, Material, MaterialKind, CourseHub, CourseSection, CourseStep, CourseStudentRow, CourseSummary, StepTag, Test } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useDraft } from "@/store/draft"

const PASS_CHOICES = [0, 50, 60, 70, 80, 90, 100]
const TRIES_CHOICES = [0, 1, 2, 3, 5]

type Tab = "steps" | "exams" | "library" | "schedule" | "badges"
const TABS: Tab[] = ["steps", "exams", "library", "schedule", "badges"]
/** Dasturga qo'shiladigan topshiriq turi: oddiy test va flashcard aralashmaydi */
type TaskKind = "test" | "cards"
const LESSON_TAGS: StepTag[] = ["", "solution"]
const TEST_TAGS: StepTag[] = ["", "midterm", "mock", "final"]

/** /teacher/course/:id — kurs: dastur, imtihonlar, kutubxona (testlar va kitoblar), jadval, nishonlar */
export function CourseEditor() {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const [resp, setResp] = useState<api.CourseAdminResp | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [params, setParams] = useSearchParams()
  const asked = params.get("tab")
  // "books" — eski havola: kitoblar endi Kutubxona ichida
  const tab = TABS.find((t) => t === asked) ?? (asked === "books" ? "library" : "steps")
  const setTab = (t: Tab) => setParams(t === "steps" ? {} : { tab: t }, { replace: true })
  const [section, setSection] = useState<{ sec: CourseSection; index: number } | null>(null)
  const [pickInto, setPickInto] = useState<string | undefined>()
  const [saving, setSaving] = useState(false)
  const [edit, setEdit] = useState<{ step: CourseStep; index: number } | null>(null)
  const [pickOpen, setPickOpen] = useState(false)
  const [pickKind, setPickKind] = useState<TaskKind>("test")
  const [menuOpen, setMenuOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const draft = useDraft()

  const load = useCallback(() => {
    api
      .getCourse(id)
      .then((r) => {
        if (r.state === "admin") setResp(r)
        else if (r.state === "ok") navigate(`/course/${id}`, { replace: true })
        else setError("Bu kursni faqat uning admini tahrirlaydi")
      })
      .catch((e) => setError(e?.message || "Xatolik"))
  }, [id, navigate])
  useEffect(load, [load])

  const tests = useMemo(() => resp?.tests ?? [], [resp])
  const testMap = useMemo(() => Object.fromEntries(tests.map((t) => [t.id, t])), [tests])
  const myGroups = useMyGroups()
  const courseChats = useMemo(() => {
    const co = resp?.course.course
    if (!co) return []
    return [co.groupId, ...(co.linked ?? [])].map((gid) => {
      const g = myGroups.find((x) => x.id === gid)
      return { id: gid, name: g?.name ?? "Guruh", kind: g?.kind }
    })
  }, [resp, myGroups])

  // O'quvchilar endi alohida bo'lim
  if (asked === "students") return <Navigate to={`/teacher/students?course=${id}`} replace />
  if (error)
    return (
      <Screen back="/teacher">
        <EmptyState icon={<SearchX size={26} />} title="Kurs ochilmadi" text={error} />
      </Screen>
    )
  if (!resp)
    return (
      <Screen back="/teacher" title="Kurs">
        <PageSkeleton />
      </Screen>
    )

  const sum = resp.course
  const c = { ...sum.course, steps: sum.course.steps ?? [], sections: sum.course.sections ?? [] }
  const hub = resp.hub
  const setHub = (h: CourseHub) => setResp((x) => (x ? { ...x, hub: h } : x))
  const homework = openHomework(hub.books).length
  const backTo = "/teacher"

  const saveSteps = async (steps: CourseStep[] | undefined, msg?: string, sections?: CourseSection[]) => {
    setSaving(true)
    try {
      const s = await api.saveCourse(c.id, { steps, sections })
      setResp({ ...resp, course: s })
      if (msg) toast.success(msg)
      load() // nishonlar dastur tarkibiga qarab qayta tuziladi
      return true
    } catch (e: any) {
      toast.error("Saqlanmadi", e?.message)
      return false
    } finally {
      setSaving(false)
    }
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
  const scope = (kind: "test" | "cards" | "exam") => ({ id: c.id, groupId: c.groupId, title: c.title, kind })
  const create = (kind: "test" | "cards" | "exam") => {
    draft.reset()
    draft.set({ course: scope(kind) })
    navigate("/teacher/new")
  }
  const pickTask = (kind: TaskKind, sectionId?: string) => {
    setPickKind(kind)
    setPickInto(sectionId)
    setPickOpen(true)
  }
  const saveSection = async (title: string) => {
    const { sec, index } = section!
    const sections = [...c.sections]
    if (index >= 0) sections[index] = { ...sec, title }
    else sections.push({ ...sec, title })
    // Birinchi bo'lim mavjud bosqichlarni o'ziga oladi: bo'limsiz qolib ketmasin
    const steps = index < 0 && c.sections.length === 0 && c.steps.length ? c.steps.map((s) => ({ ...s, sectionId: sec.id })) : undefined
    if (await saveSteps(steps, index < 0 ? "Bo'lim qo'shildi" : "Saqlandi", sections)) setSection(null)
  }
  const newSection = () => setSection({ sec: { id: `m${Date.now().toString(36)}`, title: "" }, index: -1 })
  const newLesson = (sectionId?: string) =>
    setEdit({ step: { id: "", kind: "lesson", title: "", body: "", link: "", passPct: 0, sectionId: sectionId ?? c.sections[c.sections.length - 1]?.id }, index: -1 })
  const used = new Set(c.steps.map((s) => s.testId).filter(Boolean))
  const free = tests.filter((t) => !used.has(t.id))

  return (
    <Screen
      back={backTo}
      title={c.title}
      actions={
        <Button size="icon-sm" variant="quiet" aria-label="Yana" onClick={() => setMenuOpen(true)}>
          <MoreHorizontal size={18} />
        </Button>
      }
    >
      <section className="overflow-hidden rounded-card bg-card shadow-card">
        <div className={cn("relative bg-gradient-to-br px-5 pb-5 pt-4 text-white", courseTone(c.id))}>
          <Route size={110} strokeWidth={1} className="absolute -right-5 -top-3 opacity-15" />
          <button type="button" onClick={() => setTab("schedule")} className="block max-w-full text-left text-[18px] font-bold leading-tight">
            {nextLesson(hub.lessons) ? <NextLessonLine o={nextLesson(hub.lessons)} /> : "Dars jadvalini tuzing"}
          </button>
          {c.desc && <p className="mt-1.5 line-clamp-2 text-[13.5px] opacity-90">{c.desc}</p>}
          {/* Kurs qaysi guruh va kanalda o'tadi */}
          <div className="mt-3 flex flex-wrap gap-1.5 text-[12.5px] font-semibold">
            {hub.chats.map((x) => (
              <button key={x.id} type="button" disabled={!x.url} onClick={() => openTgLink(x.url!)} className="flex max-w-full items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-1 transition hover:bg-white/30">
                {x.kind === "channel" ? <Radio size={13} /> : <Users size={13} />} <span className="truncate">{x.name}</span>
              </button>
            ))}
            {hub.chats.length < 2 && (
              <button type="button" onClick={() => setSettingsOpen(true)} className="flex items-center gap-1 rounded-full border border-dashed border-white/60 px-2.5 py-1">
                <Plus size={13} /> Kanal yoki guruh ulash
              </button>
            )}
            {hub.space && (
              <button type="button" onClick={() => navigate(`/teacher/spaces/${hub.space!.id}`)} className={cn("rounded-full px-2.5 py-1", hub.space.pending ? "bg-amber-300 text-amber-950" : "bg-white/20")}>
                {hub.space.pending ? `${hub.space.pending} ta qo'shilish so'rovi` : "Kirish nazorati"}
              </button>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3 p-4">
          <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-[13px]", c.published ? "bg-success/12 text-success" : "bg-warning/14 text-warning")}>
            <Megaphone size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{c.published ? "E'lon qilingan" : "Qoralama"}</div>
            <div className="text-[13px] text-hint">
              {c.published ? "O'quvchilar ko'radi va o'tmoqda" : c.steps.length ? "Tayyor bo'lsa — e'lon qiling, guruhga xabar boradi" : "Avval bosqich qo'shing"}
            </div>
          </div>
          <Switch checked={c.published} onChange={publish} label="E'lon qilish" disabled={c.steps.length === 0} />
        </div>
        {!c.published && <Readiness steps={c.steps} />}
      </section>

      {c.published && (
        <StatStrip
          items={[
            { label: "Bosqich", value: c.steps.length },
            { label: "Boshlagan", value: sum.started ?? 0 },
            { label: "Tugatgan", value: sum.finishers ?? 0, tone: "green" },
            { label: "O'rtacha", value: `${sum.avgPct ?? 0}%` },
          ]}
        />
      )}

      <section className="space-y-2">
        <h2 className="px-1 text-[13px] font-semibold text-hint">Kursga qo'shish</h2>
        <div className="grid grid-cols-4 gap-2">
          <AddTile icon={<BookOpen size={20} />} label="Dars" onClick={() => newLesson()} />
          <AddTile icon={<ListChecks size={20} />} label="Test" onClick={() => pickTask("test")} />
          <AddTile icon={<Layers size={20} />} label="Flashcard" onClick={() => pickTask("cards")} />
          <AddTile icon={<Timer size={20} />} label="Imtihon" onClick={() => create("exam")} />
        </div>
      </section>

      <ChipTabs
        value={tab}
        onChange={setTab}
        items={[
          { value: "steps", label: "Dastur", count: c.steps.length },
          { value: "exams", label: "Imtihonlar" },
          { value: "library", label: "Kutubxona", count: homework || undefined },
          { value: "schedule", label: "Jadval" },
          { value: "badges", label: "Nishonlar" },
        ]}
      />

      {tab === "steps" && (
        <>
          {c.steps.length === 0 && c.sections.length === 0 ? (
            <div className="space-y-2">
              <p className="px-1 text-[13px] font-semibold text-hint">Dasturni bo'limlardan yoki birinchi darsdan boshlang</p>
              <StartTile icon={<FolderPlus size={20} />} title="Bo'lim" text="Masalan: 1-modul. Kasrlar. Dars va topshiriqlar bo'limlarga ajraladi" onClick={newSection} />
              <StartTile icon={<BookOpen size={20} />} title="Dars" text="Kanaldagi videodars, PDF yoki rasm, yoki matn" onClick={() => newLesson()} />
              <StartTile icon={<ListChecks size={20} />} title="Test" text="Kurs testlari, boshqa kurslaringiz yoki tayyor testlardan, yoki yangisini tuzing" onClick={() => pickTask("test")} />
              <StartTile icon={<Layers size={20} />} title="Flashcard" text="Atama, so'z va formulalarni yodlash uchun kartalar" onClick={() => pickTask("cards")} />
            </div>
          ) : (
            <StepList
              steps={c.steps}
              sections={c.sections}
              testMap={testMap}
              sequential={c.sequential}
              saving={saving}
              onEdit={(st, i) => (st.kind === "book" ? navigate(`/book/${st.bookId}`) : setEdit({ step: st, index: i }))}
              onReorder={(next) => void saveSteps(next, "Tartib saqlandi")}
              rows={resp.students}
              courseId={c.id}
              onLesson={newLesson}
              onTask={pickTask}
              onSection={(sec, index) => setSection({ sec, index })}
            />
          )}
          {(c.steps.length > 0 || c.sections.length > 0) && (
            <Button variant="secondary" className="w-full sm:w-auto" onClick={newSection}>
              <FolderPlus size={18} /> Yangi bo'lim
            </Button>
          )}
        </>
      )}
      {tab === "schedule" && <ScheduleTab courseId={c.id} hub={hub} onHub={setHub} />}
      {tab === "library" && <LibraryTab course={c} hub={hub} onReload={load} books={asked === "books"} />}
      {tab === "exams" && <ExamsTab hub={hub} steps={c.steps} course={scope("exam")} onNew={() => create("exam")} />}
      {tab === "badges" &&
        (hub.badges.length ? (
          <>
            <p className="px-1 text-[14px] leading-snug text-hint">Bu nishonlar shu kursning o'ziniki. Bo'lim, test va kitob qo'shganingizda yangilari o'zi paydo bo'ladi.</p>
            <CourseBadges list={hub.badges} teacher />
          </>
        ) : (
          <EmptyState icon={<Star size={24} />} title="Nishonlar hali yo'q" text="Dasturga birinchi bosqichni qo'shsangiz, kurs nishonlari o'zi tuziladi." />
        ))}

      <SectionSheet
        value={section}
        count={c.sections.length}
        saving={saving}
        onClose={() => setSection(null)}
        onSave={saveSection}
        onMove={async (dir) => {
          const list = [...c.sections]
          const k = section!.index
          ;[list[k], list[k + dir]] = [list[k + dir], list[k]]
          if (await saveSteps(undefined, "Bo'lim ko'chirildi", list)) setSection(null)
        }}
        onDelete={async () => {
          if (await saveSteps(undefined, "Bo'lim olib tashlandi", c.sections.filter((_, k) => k !== section!.index))) setSection(null)
        }}
      />

      <PickTestsSheet
        open={pickOpen}
        kind={pickKind}
        courseId={c.id}
        sectionId={pickInto}
        groupTests={free}
        onClose={() => setPickOpen(false)}
        onAdded={(sum2, n) => {
          setPickOpen(false)
          toast.success(`${n} ta topshiriq qo'shildi`, "Tartibni surib o'zgartiring")
          setResp({ ...resp, course: sum2 })
          load()
        }}
        onNew={() => {
          setPickOpen(false)
          create(pickKind)
        }}
      />

      <StepSheet
        value={edit}
        test={edit?.step.testId ? testMap[edit.step.testId] : undefined}
        chats={courseChats}
        sections={c.sections}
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
        text="O'quvchilarning kurs bo'yicha progressi o'chadi. Testlar o'chmaydi."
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
  if (s.tag) parts.push(TAG_LABEL[s.tag])
  if (s.kind === "lesson") {
    if (!s.tag) parts.push("Dars")
    if (s.media) parts.push(mediaLabel(s.media.kind, s.media.count))
    if (s.link) parts.push("havola")
  } else if (s.kind === "book") {
    parts.push("Kitobdan vazifa")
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
  chats,
  sections,
  saving,
  onClose,
  onSave,
  onDelete,
}: {
  value: { step: CourseStep; index: number } | null
  test?: Test
  chats: { id: string; name: string; kind?: string }[]
  sections: CourseSection[]
  saving: boolean
  onClose: () => void
  onSave: (s: CourseStep) => void
  onDelete: () => void
}) {
  const [s, setS] = useState<CourseStep | null>(null)
  // value yopilganda null bo'ladi, lekin oyna yopilish animatsiyasida hali chiziladi — tartib raqami alohida saqlanadi
  const [index, setIndex] = useState(-1)
  const [pickMedia, setPickMedia] = useState(false)
  const chatName = (id: string) => chats.find((c) => c.id === id)?.name ?? "kanal"
  const [dateOn, setDateOn] = useState(false)
  const [dateLocal, setDateLocal] = useState(() => toLocalInput(Date.now() + 24 * 3600 * 1000))
  useEffect(() => {
    if (!value) return
    setS(value.step)
    setIndex(value.index)
    setDateOn(!!value.step.opensAt)
    setDateLocal(toLocalInput(value.step.opensAt ?? Date.now() + 24 * 3600 * 1000))
  }, [value])
  if (!s) return <Sheet open={false} onClose={onClose} />
  const lesson = s.kind === "lesson"
  const cards = test?.mode === "cards"
  const dateMs = new Date(dateLocal).getTime()
  const err = !s.title.trim()
    ? "Nomini yozing"
    : lesson && !s.body?.trim() && !s.link?.trim() && !s.media
      ? "Matn, video/fayl yoki havola kerak"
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
      title={index < 0 ? (lesson ? "Yangi dars" : "Yangi bosqich") : `${index + 1}-bosqich`}
      footer={
        <div className="flex gap-2">
          {index >= 0 && (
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
        {(lesson || s.tag) && <Field label="Turi" hint={lesson ? (s.tag ? "Vazifa yoki test yechimi: video yoki matn" : undefined) : s.tag ? "O'quvchi dasturda bu bosqichni imtihon sifatida ko'radi" : undefined}>
          <ChoiceChips options={lesson ? LESSON_TAGS : TEST_TAGS} value={s.tag ?? ""} onChange={(tag) => setS({ ...s, tag })} render={(v) => (v ? TAG_LABEL[v] : lesson ? "Dars" : "Oddiy test")} />
        </Field>}
        {sections.length > 0 && (
          <Field label="Bo'lim">
            <ChoiceChips options={sections.map((x) => x.id)} value={s.sectionId ?? ""} onChange={(sectionId) => setS({ ...s, sectionId })} render={(v) => sections.find((x) => x.id === v)?.title} />
          </Field>
        )}
        {lesson ? (
          <>
            <div className="space-y-2">
              <h3 className="px-1 text-[13px] font-semibold text-hint">Video, PDF, rasm (kanal yoki guruhdan)</h3>
              {s.media ? (
                <div className="flex items-center gap-3 rounded-card bg-pen-soft p-3">
                  <MediaIcon kind={s.media.kind} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{s.media.title || "Kanal posti"}</p>
                    <p className="text-[13px] text-hint">{mediaLabel(s.media.kind, s.media.count)} · {chatName(s.media.groupId)}</p>
                  </div>
                  <button type="button" aria-label="Olib tashlash" className="grid h-9 w-9 place-items-center rounded-full text-hint active:bg-black/5" onClick={() => setS({ ...s, media: undefined })}>
                    <X size={18} />
                  </button>
                </div>
              ) : null}
              <Button variant="quiet" onClick={() => setPickMedia(true)}>
                <Clapperboard size={18} /> {s.media ? "Boshqasini tanlash" : "Kanaldan tanlash"}
              </Button>
            </div>
            <MaterialPicker
              open={pickMedia}
              chats={chats}
              onClose={() => setPickMedia(false)}
              onPick={(m) => {
                setPickMedia(false)
                // Post matnining birinchi qatori — dars nomi, qolgani — dars matni
                const rest = (m.text ?? "").split("\n").slice(1).join("\n").trim()
                setS({
                  ...s,
                  media: { groupId: m.groupId, msgId: m.msgId, kind: m.kind, title: m.title, count: m.msgs?.length },
                  title: s.title.trim() ? s.title : m.title,
                  body: s.body?.trim() ? s.body : rest,
                })
              }}
            />
            <Field label="Dars matni (ixtiyoriy)" hint="**qalin**, $formula$ va ro'yxatlar ishlaydi.">
              <Textarea rows={7} maxLength={8000} value={s.body ?? ""} onChange={(e) => setS({ ...s, body: e.target.value })} placeholder="Qoida, misollar, uy vazifasi..." />
            </Field>
            <Field label="Havola (ixtiyoriy)" hint="YouTube, maqola yoki kanal posti havolasi (t.me/c/...)" error={err?.startsWith("Havola") ? err : undefined}>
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
          {dateOn && <DateTimeInput value={dateLocal} onChange={setDateLocal} />}
        </div>
      </div>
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
  const [linked, setLinked] = useState<string[]>(course.linked ?? [])
  const [busy, setBusy] = useState(false)
  const mine = useMyGroups()
  // Kursga bitta guruh va bitta kanal: asosiysi guruh bo'lsa — kanal, kanal bo'lsa — guruh tanlanadi
  const mainChannel = mine.find((g) => g.id === course.groupId)?.kind === "channel"
  const chats = mine.filter((g) => g.id !== course.groupId && ((g.kind === "channel") !== mainChannel || course.linked?.includes(g.id)))
  useEffect(() => {
    if (open) {
      setTitle(course.title)
      setDesc(course.desc ?? "")
      setSeq(course.sequential)
      setLinked(course.linked ?? [])
    }
  }, [open, course])
  const save = async () => {
    setBusy(true)
    try {
      onSaved(await api.saveCourse(course.id, { title, desc, sequential: seq, linked }))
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
      <div className="mt-5 space-y-2">
        <h3 className="px-1 text-[13px] font-semibold text-hint">{mainChannel ? "Kurs guruhi" : "Kurs kanali"}</h3>
        {chats.length === 0 ? (
          <p className="px-1 text-[13px] leading-snug text-hint">
            {mainChannel
              ? "Botni guruhingizga admin qilib qo'shing, guruh shu yerda chiqadi."
              : "Botni kanalingizga admin qilib qo'shing, kanal shu yerda chiqadi. Kanal shart emas: kurs bitta guruhda ham to'liq ishlaydi."}
          </p>
        ) : (
          <>
            <div className="-mx-4">
              {chats.map((g) => {
                const on = linked.includes(g.id)
                return (
                  <Row
                    key={g.id}
                    onClick={() => setLinked(on ? linked.filter((x) => x !== g.id) : [g.id])}
                    leading={<Checkbox checked={on} />}
                    title={g.name}
                    subtitle={g.kind === "channel" ? "Kanal" : `Guruh · ${g.subject || "fan tanlanmagan"}`}
                    trailing={g.kind === "channel" ? <Radio size={16} className="text-pen" /> : undefined}
                  />
                )
              })}
            </div>
            <p className="px-1 text-[13px] leading-snug text-hint">Kursga bitta guruh va bitta kanal ulanadi. Ikkalasining a'zolari ham shu kurs o'quvchisi bo'ladi.</p>
          </>
        )}
      </div>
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

/** Dastur: har bo'lim alohida karta — nechta bosqich, guruh qancha o'tgani, shu bo'limga qo'shish tugmalari */
function StepList({
  steps,
  sections,
  testMap,
  rows,
  saving,
  courseId,
  sequential,
  onEdit,
  onReorder,
  onLesson,
  onTask,
  onSection,
}: {
  steps: CourseStep[]
  sections: CourseSection[]
  testMap: Record<string, Test>
  rows: CourseStudentRow[]
  saving: boolean
  courseId: string
  sequential: boolean
  onEdit: (s: CourseStep, i: number) => void
  onReorder: (next: CourseStep[]) => void
  onLesson: (sectionId?: string) => void
  onTask: (kind: TaskKind, sectionId?: string) => void
  onSection: (s: CourseSection, i: number) => void
}) {
  const [sorting, setSorting] = useState(false)
  const [closed, setClosed] = useKept<string[]>(`course-closed-${courseId}`, [])
  const n = rows.length
  const passed = steps.map((_, i) => rows.filter((r) => r.steps[i]?.state === "done").length)
  const index = new Map(steps.map((s, i) => [s.id, i]))
  const loose = steps.filter((s) => !s.sectionId || !sections.some((x) => x.id === s.sectionId))
  const parts: { sec?: CourseSection; k: number; list: CourseStep[] }[] = [
    ...(loose.length ? [{ k: -1, list: loose }] : []),
    ...sections.map((sec, k) => ({ sec, k, list: steps.filter((s) => s.sectionId === sec.id) })),
  ]
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 px-1">
        <p className="min-w-0 text-[13px] leading-snug text-hint">{sequential ? "Oldingi bosqich o'tilmaguncha keyingisi yopiq turadi." : "Hamma bosqich birdaniga ochiq."}</p>
        {(steps.length > 1 || sections.length > 1) && (
          <Button size="sm" variant={sorting ? "primary" : "quiet"} className="shrink-0" onClick={() => setSorting(!sorting)}>
            {sorting ? <Check size={16} /> : <ArrowUpDown size={15} />} {sorting ? "Tayyor" : "Tartiblash"}
          </Button>
        )}
      </div>
      {sorting ? (
        <ReorderList steps={steps} sections={sections} testMap={testMap} saving={saving} onReorder={onReorder} />
      ) : (
        parts.map(({ sec, k, list }) => {
          const id = sec?.id ?? "loose"
          const open = !closed.includes(id)
          const done = list.reduce((x, s) => x + passed[index.get(s.id)!], 0)
          const pct = n && list.length ? Math.round((done / (n * list.length)) * 100) : 0
          return (
            <section key={id} className="overflow-hidden rounded-card bg-card shadow-card">
              {sec && (
                <div className="flex items-center gap-1 py-2 pl-4 pr-2">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => {
                      haptic.select()
                      setClosed(open ? [...closed, id] : closed.filter((x) => x !== id))
                    }}
                    className="flex min-w-0 flex-1 items-center gap-3 py-1.5 text-left"
                  >
                    <span className="tabular grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-pen text-[15px] font-bold text-primary-fg">{k + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-[16.5px] font-bold leading-snug">{sec.title}</span>
                      <span className="block text-[13px] text-hint">{list.length ? `${list.length} ta bosqich${n ? `, o'quvchilar ${pct}% o'tgan` : ""}` : "Hali bo'sh"}</span>
                    </span>
                    <ChevronDown size={19} className={cn("shrink-0 text-hint transition-transform", open && "rotate-180")} />
                  </button>
                  <button type="button" aria-label={`«${sec.title}» bo'limini tahrirlash`} onClick={() => onSection(sec, k)} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-hint hover:bg-raised hover:text-pen">
                    <Pencil size={16} />
                  </button>
                </div>
              )}
              {open && (
                <>
                  {list.map((s) => {
                    const i = index.get(s.id)!
                    const t = s.testId ? testMap[s.testId] : undefined
                    const lesson = s.kind === "lesson"
                    const Icon = s.kind === "book" ? NotebookPen : lesson ? (s.media?.kind === "video" ? Video : BookOpen) : t?.mode === "cards" ? Layers : ListChecks
                    return (
                      <button key={s.id} type="button" disabled={saving} onClick={() => onEdit(s, i)} className="flex w-full items-center gap-3 border-t border-line px-4 py-3 text-left transition-colors hover:bg-raised/60 active:bg-raised">
                        <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", lesson ? "bg-[#0ea5e9]/12 text-[#0284c7] dark:text-[#38bdf8]" : "bg-pen-soft text-pen")}>
                          <Icon size={18} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 text-[15px] font-semibold leading-snug">
                            {i + 1}. {s.title}
                          </span>
                          <span className="mt-0.5 block truncate text-[13px] text-hint">{stepSummary(s, t)}</span>
                        </span>
                        {n > 0 && (
                          <span className="w-14 shrink-0 text-right" aria-label={`${n} o'quvchidan ${passed[i]} tasi o'tgan`}>
                            <span className="tabular block text-[13px] font-semibold">
                              {passed[i]}/{n}
                            </span>
                            <Progress value={(passed[i] / n) * 100} tone="success" className="mt-1 h-1" />
                          </span>
                        )}
                        <ChevronRight size={17} className="shrink-0 text-hint/60" />
                      </button>
                    )
                  })}
                  <div className="grid grid-cols-3 gap-1.5 border-t border-line p-2">
                    <Button size="sm" variant="quiet" onClick={() => onLesson(sec?.id)}>
                      <Plus size={16} /> Dars
                    </Button>
                    <Button size="sm" variant="quiet" onClick={() => onTask("test", sec?.id)}>
                      <Plus size={16} /> Test
                    </Button>
                    <Button size="sm" variant="quiet" className="px-1.5" onClick={() => onTask("cards", sec?.id)}>
                      <Plus size={16} /> Flashcard
                    </Button>
                  </div>
                </>
              )}
            </section>
          )
        })
      )}
    </div>
  )
}

/** Tartiblash rejimi: bo'lim va bosqichlar bitta ro'yxatda suriladi */
function ReorderList({
  steps,
  sections,
  testMap,
  saving,
  onReorder,
}: {
  steps: CourseStep[]
  sections: CourseSection[]
  testMap: Record<string, Test>
  saving: boolean
  onReorder: (next: CourseStep[]) => void
}) {
  // Bitta yassi ro'yxat: "m:bo'lim", "s:bosqich"
  const flat = useMemo(
    () => [...steps.filter((s) => !s.sectionId).map((s) => `s:${s.id}`), ...sections.flatMap((x) => [`m:${x.id}`, ...steps.filter((s) => s.sectionId === x.id).map((s) => `s:${s.id}`)])],
    [steps, sections],
  )
  const [order, setOrder] = useState(flat)
  const orderRef = useRef(order)
  orderRef.current = order
  useEffect(() => setOrder(flat), [flat])
  const byId = useMemo(() => new Map(steps.map((s) => [s.id, s])), [steps])
  const commit = () => {
    if (orderRef.current.join() === flat.join()) return
    let sec = ""
    const next: CourseStep[] = []
    for (const k of orderRef.current) {
      if (k.startsWith("m:")) sec = k.slice(2)
      else {
        const s = byId.get(k.slice(2))
        if (s) next.push({ ...s, sectionId: sec || undefined })
      }
    }
    onReorder(next)
  }
  let n = 0
  return (
    <section className="space-y-2">
      <Reorder.Group axis="y" values={order} onReorder={setOrder} className="overflow-hidden rounded-card bg-card shadow-card">
        {order.map((k) => {
          if (k.startsWith("m:")) {
            const i = sections.findIndex((x) => x.id === k.slice(2))
            const sec = sections[i]
            if (!sec) return null
            const count = steps.filter((s) => s.sectionId === sec.id).length
            return (
              <Reorder.Item key={k} value={k} dragListener={false} className="flex items-center gap-2 border-b border-line bg-raised/70 py-2 pl-4 pr-2">
                <span className="min-w-0 flex-1 truncate py-1 text-[15.5px] font-bold">
                  {i + 1}. {sec.title}
                </span>
                <span className="pr-2 text-[12.5px] text-hint">{count} ta</span>
              </Reorder.Item>
            )
          }
          const s = byId.get(k.slice(2))
          if (!s) return null
          return <StepItem key={k} value={k} step={s} index={n++} test={s.testId ? testMap[s.testId] : undefined} disabled={saving} onDrop={commit} />
        })}
      </Reorder.Group>
      <p className="px-1 text-[13px] leading-snug text-hint">Chapdagi tutqichdan ushlab suring. Bosqichni boshqa bo'lim ostiga ham o'tkazsa bo'ladi, har surishda o'zi saqlanadi.</p>
    </section>
  )
}

function SectionSheet({
  value,
  count,
  saving,
  onClose,
  onSave,
  onMove,
  onDelete,
}: {
  value: { sec: CourseSection; index: number } | null
  count: number
  saving: boolean
  onClose: () => void
  onSave: (title: string) => void
  onMove: (dir: -1 | 1) => void
  onDelete: () => void
}) {
  const [title, setTitle] = useState("")
  const [index, setIndex] = useState(-1)
  useEffect(() => {
    if (!value) return
    setTitle(value.sec.title)
    setIndex(value.index)
  }, [value])
  return (
    <Sheet
      open={!!value}
      onClose={() => !saving && onClose()}
      title={index < 0 ? "Yangi bo'lim" : `${index + 1}-bo'lim`}
      footer={
        <Button size="lg" disabled={!title.trim()} loading={saving} onClick={() => onSave(title.trim())}>
          Saqlash
        </Button>
      }
    >
      <div className="space-y-4 pb-2">
        <Field label="Bo'lim nomi" hint={index < 0 ? "Har bo'limni to'liq o'tgan o'quvchi alohida nishon oladi" : undefined}>
          <Input autoFocus value={title} maxLength={120} placeholder="Masalan: 1-modul. Kasrlar" onChange={(e) => setTitle(e.target.value)} />
        </Field>
        {index >= 0 && (
          <div className="flex flex-wrap gap-2">
            <Button variant="quiet" size="sm" disabled={saving || index === 0} onClick={() => onMove(-1)}>
              <ArrowUp size={16} /> Yuqoriga
            </Button>
            <Button variant="quiet" size="sm" disabled={saving || index >= count - 1} onClick={() => onMove(1)}>
              <ArrowDown size={16} /> Pastga
            </Button>
            <Button variant="danger-soft" size="sm" disabled={saving} onClick={onDelete}>
              <Trash2 size={16} /> Bo'limni olib tashlash
            </Button>
          </div>
        )}
        {index >= 0 && <p className="px-1 text-[13px] leading-snug text-hint">Bo'lim olib tashlansa, ichidagi darslar o'chmaydi: oldingi bo'limga o'tadi.</p>}
      </div>
    </Sheet>
  )
}

function StepItem({
  value,
  step: s,
  index: i,
  test: t,
  disabled,
  onDrop,
}: {
  value: string
  step: CourseStep
  index: number
  test?: Test
  disabled: boolean
  onDrop: () => void
}) {
  const controls = useDragControls()
  const Icon = s.kind === "book" ? NotebookPen : s.kind === "lesson" ? BookOpen : t?.mode === "cards" ? Layers : ListChecks
  return (
    <Reorder.Item
      value={value}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDrop}
      className="relative flex items-center gap-2 border-b border-line bg-card pl-1 pr-3 last:border-b-0"
      whileDrag={{ scale: 1.02, boxShadow: "0 12px 30px rgba(0,0,0,0.15)", zIndex: 10 }}
    >
      <button
        type="button"
        aria-label="Surib tartiblash"
        disabled={disabled}
        onPointerDown={(e) => {
          haptic.select()
          controls.start(e)
        }}
        className="grid h-12 w-9 shrink-0 cursor-grab touch-none place-items-center text-hint/70 active:cursor-grabbing"
      >
        <GripVertical size={18} />
      </button>
      <div className="flex min-w-0 flex-1 items-center gap-3 py-2.5">
        <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-full bg-pen-soft text-pen">
          <Icon size={18} />
          <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-card px-1 text-[11px] font-bold text-ink shadow">{i + 1}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{s.title}</span>
          <span className="block truncate text-[13px] text-hint">{stepSummary(s, t)}</span>
        </span>
        <TagPill tag={s.tag} className="max-sm:hidden" />
      </div>
    </Reorder.Item>
  )
}

type PickSource = "group" | "mine" | "catalog"

/** Bir nechta test yoki flashcard to'plamini birdan qo'shish: shu kurs, boshqa kurslarim, tayyor testlar bazasi */
function PickTestsSheet({
  open,
  kind,
  courseId,
  sectionId,
  groupTests,
  onClose,
  onAdded,
  onNew,
}: {
  open: boolean
  kind: TaskKind
  courseId: string
  sectionId?: string
  groupTests: Test[]
  onClose: () => void
  onAdded: (s: CourseSummary, n: number) => void
  onNew: () => void
}) {
  const [src, setSrc] = useState<PickSource>("group")
  const [mine, setMine] = useState<Test[] | null>(null)
  const [catalog, setCatalog] = useState<CatalogItem[] | null>(null)
  const [q, setQ] = useState("")
  const [sel, setSel] = useState<string[]>([])
  const [pass, setPass] = useState(70)
  const [tries, setTries] = useState(0)
  const [busy, setBusy] = useState(false)
  const cards = kind === "cards"

  useEffect(() => {
    if (!open) return
    // Tayyor testlar bazasida flashcard yo'q
    if (cards && src === "catalog") return setSrc("group")
    if (src === "mine" && !mine) api.getCourseSources(courseId).then((r) => setMine(r.tests)).catch(() => setMine([]))
    if (src === "catalog" && !catalog) api.getCatalog().then((r) => setCatalog(r.filter((x) => !x.format))).catch(() => setCatalog([]))
  }, [open, src, kind]) // eslint-disable-line react-hooks/exhaustive-deps
  // Manba almashganda tanlanganlar va qidiruv saqlanadi, oyna qayta ochilganda tozalanadi
  useEffect(() => {
    if (!open) return
    setSel([])
    setQ("")
    setPass(cards ? 80 : 70)
    setTries(0)
  }, [open, cards])

  const toggle = (k: string) => {
    haptic.select()
    setSel((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]))
  }
  const add = async () => {
    setBusy(true)
    try {
      const items = sel.map((k) => (k.startsWith("c:") ? { catalogId: k.slice(2) } : { testId: k.slice(2) }))
      const r = await api.addCourseSteps(courseId, items, pass, tries, sectionId)
      onAdded(r.course, r.added)
    } catch (e: any) {
      toast.error("Qo'shib bo'lmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }

  const fits = (t: Test) => (t.mode === "cards") === cards
  const unit = cards ? "karta" : "savol"
  const all: { key: string; title: string; sub: string; find?: string }[] =
    src === "group"
      ? groupTests.filter(fits).map((t) => ({ key: `t:${t.id}`, title: t.title, sub: `${t.questions} ta ${unit}`, find: t.subject }))
      : src === "mine"
        ? (mine ?? []).filter(fits).map((t) => ({ key: `t:${t.id}`, title: t.title, sub: `${t.subject} · ${t.questions} ta ${unit} · nusxa olinadi` }))
        : (catalog ?? []).map((x) => ({ key: `c:${x.id}`, title: x.title, sub: `${x.subject}${x.level ? ` · ${x.level}` : ""} · ${x.count} ta savol` }))
  const list = all.filter((it) => matches(q, it.title, it.sub, it.find))
  const loading = (src === "mine" && !mine) || (src === "catalog" && !catalog)

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={cards ? "Flashcard qo'shish" : "Test qo'shish"}
      footer={
        <div className="space-y-3">
          {sel.length > 0 && (
            <>
              <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
                <span className="shrink-0 text-[13px] font-semibold text-hint">O'tish:</span>
                <ChoiceChips options={PASS_CHOICES} value={pass} onChange={setPass} render={(v) => (v === 0 ? "Shartsiz" : `${v}%`)} className="flex-nowrap" />
              </div>
              {!cards && <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
                <span className="shrink-0 text-[13px] font-semibold text-hint">Urinish:</span>
                <ChoiceChips options={TRIES_CHOICES} value={tries} onChange={setTries} render={(v) => (v === 0 ? "Cheksiz" : String(v))} className="flex-nowrap" />
              </div>}
            </>
          )}
          <Button size="lg" disabled={sel.length === 0} loading={busy} onClick={add}>
            <Plus size={19} /> {sel.length ? `${sel.length} ta ${cards ? "to'plamni" : "testni"} qo'shish` : cards ? "To'plamni belgilang" : "Testlarni belgilang"}
          </Button>
        </div>
      }
    >
      <ChipTabs
        value={src}
        onChange={(v) => setSrc(v)}
        items={[
          { value: "group", label: "Shu kurs" },
          { value: "mine", label: "Boshqa kurslarim" },
          ...(cards ? [] : [{ value: "catalog" as const, label: "Tayyor testlar" }]),
        ]}
      />
      <div className="mt-3 flex gap-2">
        <SearchInput value={q} onChange={setQ} placeholder={cards ? "To'plam nomi yoki fan" : "Test nomi yoki fan"} className="min-w-0 flex-1" />
        <Button variant="secondary" className="shrink-0" onClick={onNew}>
          <Plus size={17} /> Yangi
        </Button>
      </div>
      <div className="-mx-4 mt-3 max-h-[46dvh] overflow-y-auto">
        {loading ? (
          <div className="px-4">
            <PageSkeleton />
          </div>
        ) : list.length === 0 ? (
          <EmptyState
            icon={<ListChecks size={22} />}
            title={q.trim() ? "Hech narsa topilmadi" : cards ? "Flashcard to'plami yo'q" : "Bu yerda mos test yo'q"}
            text={q.trim() ? `«${q.trim()}» bo'yicha natija yo'q. Boshqa manbadan ham qidirib ko'ring.` : src === "group" ? "Dasturga hali qo'shilmaganlari shu yerda chiqadi. «Yangi» tugmasi bilan tuzing." : "Boshqa manbani tanlang."}
          />
        ) : (
          list.map((it) => (
            <Row
              key={it.key}
              onClick={() => toggle(it.key)}
              highlight={sel.includes(it.key)}
              leading={<Checkbox checked={sel.includes(it.key)} />}
              title={it.title}
              subtitle={it.sub}
            />
          ))
        )}
      </div>
    </Sheet>
  )
}

const MEDIA_LABEL: Record<MaterialKind, string> = { video: "Video", document: "Fayl", audio: "Audio", photo: "Rasm", post: "Post" }

/** Rasmlar albomi bitta material: "5 ta rasm" */
const mediaLabel = (kind: MaterialKind, count?: number) => (kind === "photo" && (count ?? 0) > 1 ? `${count} ta rasm` : MEDIA_LABEL[kind])

function MediaIcon({ kind }: { kind: MaterialKind }) {
  const I = kind === "video" ? Video : kind === "document" ? FileText : kind === "audio" ? Music : kind === "photo" ? ImageIcon : Send
  return (
    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-card text-pen">
      <I size={19} />
    </span>
  )
}

function fmtDur(sec: number) {
  const m = Math.floor(sec / 60)
  const h = Math.floor(m / 60)
  return h ? `${h}:${String(m % 60).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}` : `${m}:${String(sec % 60).padStart(2, "0")}`
}

function fmtSize(b: number) {
  return b >= 1 << 20 ? `${(b / (1 << 20)).toFixed(b >= 100 << 20 ? 0 : 1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`
}

/** Kurs kanali/guruhidagi video, PDF, rasmlar — fayl serverga yuklanmaydi, o'quvchi Telegram'da ochadi */
function MaterialPicker({
  open,
  chats,
  onClose,
  onPick,
}: {
  open: boolean
  chats: { id: string; name: string; kind?: string }[]
  onClose: () => void
  onPick: (m: Material) => void
}) {
  const [gid, setGid] = useState(chats[0]?.id ?? "")
  const [data, setData] = useState<Record<string, { materials: Material[]; bot: string }>>({})
  const [kind, setKind] = useState<"all" | MaterialKind>("all")
  const [q, setQ] = useState("")
  useEffect(() => {
    if (!open || !gid || data[gid]) return
    api
      .getMaterials(gid)
      .then((r) => setData((d) => ({ ...d, [gid]: r })))
      .catch(() => setData((d) => ({ ...d, [gid]: { materials: [], bot: "" } })))
  }, [open, gid, data])
  useEffect(() => {
    if (open && !chats.some((c) => c.id === gid)) setGid(chats[0]?.id ?? "")
  }, [open, chats, gid])
  const cur = data[gid]
  const ofKind = (cur?.materials ?? []).filter((m) => kind === "all" || m.kind === kind)
  const list = ofKind.filter((m) => matches(q, m.title, m.text, m.fileName))
  return (
    <Sheet open={open} onClose={onClose} title="Materialni tanlang">
      {chats.length > 1 && (
        <ChipTabs value={gid} onChange={(v) => setGid(v)} items={chats.map((c) => ({ value: c.id, label: c.kind === "channel" ? `📢 ${c.name}` : c.name }))} />
      )}
      <div className="mt-2">
        <ChoiceChips
          options={["all", "video", "document", "photo", "audio"] as const}
          value={kind}
          onChange={setKind}
          render={(v) => (v === "all" ? "Hammasi" : MEDIA_LABEL[v])}
          className="no-scrollbar flex-nowrap overflow-x-auto [&>button]:shrink-0"
        />
      </div>
      <SearchInput value={q} onChange={setQ} placeholder="Nomi, post matni yoki fayl nomi" className="mt-3" />
      <div className="-mx-4 mt-3 max-h-[50dvh] overflow-y-auto">
        {!cur ? (
          <div className="px-4">
            <PageSkeleton />
          </div>
        ) : list.length === 0 && ofKind.length > 0 ? (
          <EmptyState icon={<SearchX size={22} />} title="Hech narsa topilmadi" text={`«${q.trim()}» bo'yicha material yo'q. Boshqa so'z bilan qidiring.`} />
        ) : list.length === 0 ? (
          <EmptyState
            icon={<Clapperboard size={22} />}
            title="Hali material yo'q"
            text={`Kanal yoki guruhga video, PDF yoki rasm joylang — shu yerda chiqadi. Bot qo'shilishidan oldingi eski postni ${cur.bot ? "@" + cur.bot : "botga"} ga forward qiling.`}
          />
        ) : (
          list.map((m) => (
            <Row
              key={m.msgId}
              onClick={() => onPick(m)}
              leading={<MediaIcon kind={m.kind} />}
              title={m.title}
              subtitle={[mediaLabel(m.kind, m.msgs?.length), m.duration ? fmtDur(m.duration) : "", m.size && (m.msgs?.length ?? 0) < 2 ? fmtSize(m.size) : "", fmtDateTime(m.at)].filter(Boolean).join(" · ")}
            />
          ))
        )}
      </div>
      <p className="mt-3 px-1 text-[13px] leading-snug text-hint">
        Fayl Telegram'da qoladi: o'quvchi darsni bosganda post Telegram pleyerida ochiladi. Yopiq kanalni faqat a'zolar ko'radi; "Kontentni saqlashni taqiqlash" yoqilsa, yuklab olinmaydi.
      </p>
    </Sheet>
  )
}

/** "Kursga qo'shish" qatoridagi tugma */
function AddTile({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={() => {
        haptic.tap()
        onClick()
      }}
      className="flex min-w-0 flex-col items-center gap-1.5 rounded-2xl bg-card px-1 py-3 text-[12.5px] font-semibold shadow-card transition hover:bg-raised active:scale-[0.97]"
    >
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-pen-soft text-pen">{icon}</span>
      <span className="max-w-full truncate">+ {label}</span>
    </button>
  )
}

/** Bo'sh kursda: aniq birinchi harakatlar */
function StartTile({ icon, title, text, onClick }: { icon: React.ReactNode; title: string; text: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={() => {
        haptic.tap()
        onClick()
      }}
      className="flex w-full items-center gap-3 rounded-card bg-card p-4 text-left shadow-card transition active:scale-[0.99]"
    >
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-pen-soft text-pen">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block text-[13px] leading-snug text-hint">{text}</span>
      </span>
      <Plus size={18} className="shrink-0 text-pen" />
    </button>
  )
}

/** E'longacha: kurs tayyorligi ro'yxati */
function Readiness({ steps }: { steps: CourseStep[] }) {
  const tasks = steps.filter((s) => s.kind !== "lesson").length
  const items = [
    { ok: steps.length > 0, t: "Kamida bitta bosqich" },
    { ok: tasks > 0, t: "Kamida bitta topshiriq (test yoki kartalar)" },
    { ok: steps.length >= 3, t: "3+ bosqich — o'quvchiga yo'l ko'rinadi" },
  ]
  return (
    <div className="space-y-1.5 border-t border-line px-4 py-3">
      <div className="text-[12px] font-semibold uppercase tracking-wide text-hint">Kurs tayyorligi</div>
      {items.map((x) => (
        <div key={x.t} className="flex items-center gap-2 text-[13.5px]">
          <span className={cn("grid h-5 w-5 place-items-center rounded-full", x.ok ? "bg-success text-white" : "bg-raised text-hint")}>
            {x.ok ? <Check size={12} strokeWidth={3} /> : null}
          </span>
          <span className={x.ok ? "text-ink" : "text-hint"}>{x.t}</span>
        </div>
      ))}
    </div>
  )
}
