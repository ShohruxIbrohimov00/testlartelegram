import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { BookOpen, CalendarClock, Zap, ClipboardList, Copy, CopyPlus, Eye, Layers, MoreHorizontal, Play, Plus, Radar, Trash2 } from "lucide-react"
import { Screen } from "@/components/Screen"
import { StatusBadge } from "@/components/StatusBadge"
import { ConfirmModal } from "@/components/ConfirmModal"
import { DemoToggle } from "@/components/DemoToggle"
import { Onboarding } from "@/components/Onboarding"
import { ActionSheet } from "@/components/ui/action-sheet"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { StatStrip } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/feedback"
import { Progress } from "@/components/ui/progress"
import { ChipTabs } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { closesText, fmtDateTime } from "@/lib/exam"
import { openInEditor } from "@/lib/actions"
import { libraryOnly, practiceOpen } from "@/lib/library"
import { groupName } from "@/lib/names"
import type { Test, TestStatus } from "@/lib/types"
import { useMyGroups, useMyTests, useTestLink } from "@/store/teacherData"
import { useTests } from "@/store/tests"

type Filter = "all" | TestStatus

const DEL_TEXT: Record<TestStatus, string> = {
  active: "Test hozir ishlanmoqda. O'chirsangiz, o'quvchilar javoblari ham yo'qoladi.",
  scheduled: "Rejalashtirilgan test bekor qilinadi.",
  finished: "Test va uning barcha natijalari o'chadi.",
  draft: "Qoralama o'chadi.",
}

export function TeacherHome() {
  const navigate = useNavigate()
  const tests = useMyTests()
  const groups = useMyGroups()
  const removeTest = useTests((s) => s.removeTest)
  const startNow = useTests((s) => s.startNow)
  const setLibrary = useTests((s) => s.setLibrary)
  const testLink = useTestLink()

  const [filter, setFilter] = useState<Filter>("all")
  const [del, setDel] = useState<Test | null>(null)
  const [menu, setMenu] = useState<Test | null>(null)
  const [starting, setStarting] = useState<string | null>(null)

  if (groups.length === 0 && tests.length === 0)
    return (
      <Screen title="Xush kelibsiz" subtitle="Birinchi testdan oldin bitta ish qoldi: guruhingizni ulang.">
        <Onboarding />
        <DemoToggle />
      </Screen>
    )

  const count = (s: TestStatus) => tests.filter((t) => t.status === s).length
  const finished = tests.filter((t) => t.status === "finished")
  const avg = Math.round(finished.reduce((s, t) => s + (t.avg ?? 0), 0) / (finished.length || 1))
  const students = groups.reduce((s, g) => s + g.students, 0)

  const toggleLibrary = async (t: Test) => {
    try {
      const u = await setLibrary(t.id, !t.library)
      if (!u.library) toast.success("Kutubxonadan olindi")
      else if (u.mode === "questions" && !practiceOpen(u))
        toast.success("Kutubxonaga qo'shildi", "Test yopilgach o'quvchilar mashq qila oladi")
      else toast.success("Kutubxonaga qo'shildi", "O'quvchilar istalgan vaqtda mashq qila oladi")
    } catch (e: any) {
      toast.error("Bo'lmadi", e?.message)
    }
  }

  const copy = (id: string) => {
    navigator.clipboard?.writeText(testLink(id))
    toast.success("Havola nusxalandi", "Guruhga yoki o'quvchiga yuboring")
  }

  const start = async (t: Test) => {
    setStarting(t.id)
    try {
      await startNow(t.id)
      if (t.live) {
        toast.success("Musobaqa ochildi", "O'quvchilar kirib turibdi")
        navigate(`/teacher/live/${t.id}`)
      } else toast.success("Test boshlandi", "Guruhlarga post yuborildi")
    } catch (e: any) {
      toast.error("Testni boshlab bo'lmadi", e?.message)
    } finally {
      setStarting(null)
    }
  }

  const shown = tests.filter((t) => filter === "all" || t.status === filter)

  return (
    <Screen
      title="Testlarim"
      actions={
        <Button size="icon" aria-label="Yangi test" onClick={() => navigate("/teacher/new")}>
          <Plus size={21} strokeWidth={2.5} />
        </Button>
      }
    >
      <StatStrip
        items={[
          { label: "Faol", value: count("active"), tone: count("active") ? "green" : undefined },
          { label: "O'rtacha natija", value: `${avg}%` },
          { label: "O'quvchilar", value: students },
        ]}
      />

      {tests.length === 0 ? (
        <EmptyState
          icon={<ClipboardList size={26} />}
          title="Hali test yo'q"
          text="Rasm, PDF yoki tayyor matndan birinchi testingizni bir daqiqada yarating."
          action={
            <Button size="lg" onClick={() => navigate("/teacher/new")}>
              <Plus size={18} /> Test yaratish
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          <ChipTabs
            value={filter}
            onChange={setFilter}
            items={[
              { value: "all", label: "Hammasi", count: tests.length },
              { value: "active", label: "Faol", count: count("active") },
              { value: "scheduled", label: "Rejada", count: count("scheduled") },
              { value: "finished", label: "Yakunlangan", count: count("finished") },
              { value: "draft", label: "Qoralama", count: count("draft") },
            ].filter((x) => x.value === "all" || x.count > 0) as { value: Filter; label: string; count: number }[]}
          />

          {shown.length === 0 && <p className="py-8 text-center text-sm text-hint">Bu bo'limda test yo'q.</p>}

          {shown.map((t) => (
            <TestCard
              key={t.id}
              t={t}
              starting={starting === t.id}
              onOpen={() =>
                t.mode === "cards" && t.status !== "draft" && t.status !== "scheduled"
                  ? navigate(`/teacher/cards/${t.id}`)
                  : t.live && t.status === "active"
                  ? navigate(`/teacher/live/${t.id}`)
                  : t.status === "active"
                  ? navigate(`/teacher/radar/${t.id}`)
                  : t.status === "finished"
                    ? navigate(`/teacher/results/${t.id}`)
                    : t.status === "draft"
                      ? navigate(openInEditor(t.id, false))
                      : undefined
              }
              onStart={() => start(t)}
              onMenu={() => setMenu(t)}
            />
          ))}
        </div>
      )}

      <DemoToggle />

      <ActionSheet
        open={!!menu}
        onClose={() => setMenu(null)}
        title={menu?.title}
        actions={
          menu
            ? [
                {
                  label: "O'quvchi ko'rinishi",
                  icon: <Eye size={18} />,
                  hidden: menu.status !== "active",
                  onSelect: () => navigate(`/test/${menu.id}`),
                },
                {
                  label: "Havolani nusxalash",
                  icon: <Copy size={18} />,
                  hidden: menu.status !== "active" && menu.status !== "scheduled",
                  onSelect: () => copy(menu.id),
                },
                {
                  label: menu.library ? "Kutubxonadan olish" : "Guruh kutubxonasiga qo'shish",
                  icon: <BookOpen size={18} />,
                  hidden: menu.mode === "sheet" || menu.questions === 0,
                  onSelect: () => toggleLibrary(menu),
                },
                {
                  label: "Nusxa olib, qayta ishlatish",
                  icon: <CopyPlus size={18} />,
                  hidden: menu.status === "draft",
                  onSelect: () => navigate(openInEditor(menu.id, true)),
                },
                { label: "O'chirish", icon: <Trash2 size={18} />, danger: true, onSelect: () => setDel(menu) },
              ]
            : []
        }
      />

      <ConfirmModal
        open={!!del}
        onClose={() => setDel(null)}
        onConfirm={async () => {
          if (!del) return
          await removeTest(del.id)
          toast.success("Test o'chirildi")
        }}
        title={`"${del?.title ?? ""}" o'chirilsinmi?`}
        text={del ? DEL_TEXT[del.status] : ""}
        confirmLabel="O'chirish"
        danger
      />
    </Screen>
  )
}

function TestCard({
  t,
  starting,
  onOpen,
  onStart,
  onMenu,
}: {
  t: Test
  starting: boolean
  onOpen: () => void
  onStart: () => void
  onMenu: () => void
}) {
  const names = t.groupIds.map(groupName).join(", ")
  const pct = t.total ? Math.round((t.submitted / t.total) * 100) : 0
  const isCards = t.mode === "cards"
  const cta =
    isCards && t.status === "active"
      ? { label: "Kartalar tahlili", icon: <Layers size={16} />, variant: "secondary" as const }
      : t.live && t.status === "active"
      ? { label: "Musobaqani boshqarish", icon: <Zap size={16} />, variant: "primary" as const }
      : t.status === "active"
      ? { label: "Jonli kuzatish", icon: <Radar size={16} />, variant: "primary" as const }
      : t.status === "finished"
        ? { label: "Tahlilni ochish", variant: "secondary" as const }
        : t.status === "draft"
          ? { label: "Davom ettirish", variant: "secondary" as const }
          : null

  return (
    <article className="rounded-card bg-card p-4 shadow-card">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
            {libraryOnly(t) ? <Badge tone="primary">Faqat mashq</Badge> : <StatusBadge status={t.status} />}
            {t.library && !libraryOnly(t) && (
              <Badge tone="primary">
                <BookOpen size={12} /> Kutubxonada
              </Badge>
            )}
            {t.live && (
              <Badge tone="warning">
                <Zap size={12} /> {t.liveAuto ? "Guruh tanlovi" : "Jonli"}
              </Badge>
            )}
            {t.mode === "sheet" && <Badge>Javoblar varag'i</Badge>}
            {isCards && <Badge tone="success">Flesh-kartalar</Badge>}
          </div>
          <h3 className="text-[17px] font-semibold leading-snug tracking-[-0.01em]">{t.title}</h3>
          <p className="mt-0.5 text-[13px] text-hint">
            {isCards
              ? `${t.subject} · ${t.questions} ta karta`
              : t.live
                ? `${t.subject} · ${t.questions} savol · har biriga ${t.liveSec} s`
                : `${t.subject} · ${t.questions} savol · ${t.durationMin} daq`}
          </p>
          {names && <p className="mt-0.5 truncate text-[13px] text-hint">{names}</p>}
        </div>
        <button
          type="button"
          aria-label="Boshqa amallar"
          onClick={onMenu}
          className="-mr-1.5 -mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-hint transition hover:bg-raised active:bg-raised"
        >
          <MoreHorizontal size={20} />
        </button>
      </div>

      {t.status === "scheduled" && t.scheduledAt && (
        <div className="mt-3 flex items-center gap-2 text-sm font-medium text-pen">
          <CalendarClock size={16} /> {fmtDateTime(t.scheduledAt)} da boshlanadi
        </div>
      )}

      {!isCards && (t.status === "active" || t.status === "finished") && (
        <div className="mt-3.5">
          <div className="mb-1.5 flex justify-between text-[13px]">
            <span className="tabular font-medium">
              {t.submitted}
              <span className="text-hint">/{t.total} topshirdi</span>
            </span>
            {t.status === "active" ? (
              <span className="text-hint">{t.live ? (t.liveAuto ? "o'zi davom etadi" : "o'qituvchi boshqaradi") : closesText(t)}</span>
            ) : (
              <span className="tabular text-hint">
                o'rtacha <span className="font-semibold text-ink">{t.avg ?? "—"}%</span>
              </span>
            )}
          </div>
          <Progress value={pct} tone={t.status === "active" ? "primary" : "success"} />
        </div>
      )}

      {(cta || t.status === "scheduled") && (
        <div className="mt-4">
          {t.status === "scheduled" ? (
            <Button className="w-full" variant="secondary" loading={starting} onClick={onStart}>
              <Play size={16} /> Hozir boshlash
            </Button>
          ) : (
            cta && (
              <Button className="w-full" variant={cta.variant} onClick={onOpen}>
                {cta.icon} {cta.label}
              </Button>
            )
          )}
        </div>
      )}
    </article>
  )
}
