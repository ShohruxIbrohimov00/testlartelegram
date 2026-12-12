import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { BookOpen, CalendarClock, ClipboardList, Copy, CopyPlus, Eye, Layers, MoreHorizontal, Play, Plus, Radar, Trash2, Zap } from "lucide-react"
import { LibraryTabs } from "@/components/LibraryTabs"
import { Screen } from "@/components/Screen"
import { StatusBadge } from "@/components/StatusBadge"
import { ConfirmModal } from "@/components/ConfirmModal"
import { DemoToggle } from "@/components/DemoToggle"
import { ActionSheet } from "@/components/ui/action-sheet"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/feedback"
import { Progress } from "@/components/ui/progress"
import { Select } from "@/components/ui/select"
import { ChipTabs } from "@/components/ui/tabs"
import { SearchInput } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { closesText, fmtDateTime } from "@/lib/exam"
import { openInEditor } from "@/lib/actions"
import { teacherTestHref } from "@/lib/testHref"
import { libraryOnly, practiceOpen } from "@/lib/library"
import { groupName } from "@/lib/names"
import { useKept } from "@/lib/nav"
import type { Test, TestStatus } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useMyGroups, useMyTests, useTestLink } from "@/store/teacherData"
import { useTests } from "@/store/tests"

type Filter = "all" | TestStatus | "library"

/** "Hammasi" ko'rinishida testlar holatiga qarab shu tartibda guruhlanadi */
const PARTS: { id: Exclude<Filter, "all">; title: string }[] = [
  { id: "active", title: "Hozir ketmoqda" },
  { id: "scheduled", title: "Rejalashtirilgan" },
  { id: "draft", title: "Qoralamalar: hali yuborilmagan" },
  { id: "library", title: "Faqat mashq uchun" },
  { id: "finished", title: "Tugagan" },
]

const DEL_TEXT: Record<TestStatus, string> = {
  active: "Test hozir ishlanmoqda. O'chirsangiz, o'quvchilar javoblari ham yo'qoladi.",
  scheduled: "Rejalashtirilgan test bekor qilinadi.",
  finished: "Test va uning barcha natijalari o'chadi.",
  draft: "Qoralama o'chadi.",
}

/** /teacher/library — Kutubxona: o'qituvchining hamma testlari */
export function TeacherTests() {
  const navigate = useNavigate()
  const tests = useMyTests()
  const groups = useMyGroups()
  const removeTest = useTests((s) => s.removeTest)
  const startNow = useTests((s) => s.startNow)
  const setLibrary = useTests((s) => s.setLibrary)
  const testLink = useTestLink()

  const [filter, setFilter] = useKept<Filter>("lib-filter", "all")
  const [pickedGroup, setGroup] = useKept("lib-group", "all")
  const [query, setQuery] = useKept("lib-q", "")
  const [del, setDel] = useState<Test | null>(null)
  const [menu, setMenu] = useState<Test | null>(null)
  const [starting, setStarting] = useState<string | null>(null)

  const group = groups.some((g) => g.id === pickedGroup) ? pickedGroup : "all"
  // Guruh tanlangan bo'lsa — hamma hisob va ro'yxat shu guruh bo'yicha
  const inGroup = group === "all" ? tests : tests.filter((t) => t.groupIds.includes(group))
  // Faqat kutubxona uchun yaratilganlar "Qoralama" emas — alohida "Kutubxona" bo'limida
  const statusOf = (t: Test): Filter => (libraryOnly(t) ? "library" : t.status)
  const count = (s: TestStatus) => inGroup.filter((t) => statusOf(t) === s).length
  const libCount = inGroup.filter((t) => t.library).length

  const toggleLibrary = async (t: Test) => {
    try {
      const u = await setLibrary(t.id, !t.library)
      if (!u.library) toast.success("Mashq yopildi")
      else if (u.mode === "questions" && !practiceOpen(u))
        toast.success("Mashq uchun ochildi", "Test yopilgach o'quvchilar mashq qila oladi")
      else toast.success("Mashq uchun ochildi", "O'quvchilar istalgan vaqtda mashq qila oladi")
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

  const q = query.trim().toLowerCase()
  const shown = inGroup.filter(
    (t) =>
      (filter === "all" || (filter === "library" ? t.library : statusOf(t) === filter)) &&
      (!q || t.title.toLowerCase().includes(q) || t.subject.toLowerCase().includes(q)),
  )

  return (
    <Screen
      title="Testlarim"
    >
      <LibraryTabs value="library" />
      <button
        type="button"
        onClick={() => navigate("/teacher/new")}
        className="flex w-full items-center gap-3 rounded-card bg-pen p-4 text-left text-primary-fg shadow-card transition hover:brightness-110 active:scale-[0.99] lg:hidden"
      >
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white/18">
          <Plus size={22} strokeWidth={2.4} />
        </span>
        <span className="min-w-0">
          <span className="block text-[16.5px] font-bold">Yangi test</span>
          <span className="block text-[13px] opacity-85">Matndan, rasm yoki PDF'dan, imtihon, flesh-karta</span>
        </span>
      </button>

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
          {(tests.length > 4 || groups.length > 1) && (
            <div className="flex flex-col gap-2 sm:flex-row">
              {tests.length > 4 && <SearchInput value={query} onChange={setQuery} placeholder="Test nomi yoki fan" className="min-w-0 flex-1" />}
              {groups.length > 1 && (
                <Select
                  title="Qaysi guruh testlari?"
                  className="bg-card shadow-card sm:w-[280px]"
                  value={group}
                  onChange={setGroup}
                  options={[
                    { value: "all", label: "Barcha guruhlar", hint: `${tests.length} ta test` },
                    ...groups.map((g) => ({ value: g.id, label: g.name, hint: `${tests.filter((t) => t.groupIds.includes(g.id)).length} ta test` })),
                  ]}
                />
              )}
            </div>
          )}
          <ChipTabs
            value={filter}
            onChange={setFilter}
            items={[
              { value: "all", label: "Hammasi", count: inGroup.length },
              { value: "active", label: "Ketmoqda", count: count("active") },
              { value: "scheduled", label: "Rejada", count: count("scheduled") },
              { value: "finished", label: "Tugagan", count: count("finished") },
              { value: "draft", label: "Qoralama", count: count("draft") },
              { value: "library", label: "Mashqda ochiq", count: libCount },
            ].filter((x) => x.value === "all" || x.count > 0) as { value: Filter; label: string; count: number }[]}
          />

          {shown.length === 0 && (
            <p className="py-8 text-center text-sm text-hint">{q ? `«${query.trim()}» bo'yicha test topilmadi.` : "Bu bo'limda test yo'q."}</p>
          )}

          {PARTS.map((part) => {
            const list = filter === "all" ? shown.filter((t) => statusOf(t) === part.id) : part.id === filter ? shown : []
            if (!list.length) return null
            return (
              <section key={part.id} className="space-y-2 pt-1">
                {filter === "all" && (
                  <h2 className="px-1 text-[13px] font-semibold text-hint">
                    {part.title} <span className="tabular font-medium">({list.length})</span>
                  </h2>
                )}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-[repeat(auto-fill,minmax(300px,1fr))] lg:gap-4">
                  {list.map((t) => (
                    <TestCard
                      key={t.id}
                      t={t}
                      starting={starting === t.id}
                      onOpen={() => {
                        const href = teacherTestHref(t)
                        if (href) navigate(href)
                      }}
                      onStart={() => start(t)}
                      onMenu={() => setMenu(t)}
                    />
                  ))}
                </div>
              </section>
            )
          })}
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
                  label: menu.library ? "Mashqni yopish" : "Mashq uchun ochish",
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

  const accent =
    t.status === "active"
      ? "before:bg-success"
      : t.status === "scheduled"
        ? "before:bg-pen"
        : t.library
          ? "before:bg-pen/40"
          : t.status === "finished"
            ? "before:bg-hint/30"
            : "before:bg-transparent"
  const clickable = !!cta
  return (
    <article
      onClick={clickable ? onOpen : undefined}
      className={cn(
        "relative flex flex-col overflow-hidden rounded-card bg-card p-4 pl-5 shadow-card transition-[transform,box-shadow] duration-200",
        "before:absolute before:inset-y-3 before:left-0 before:w-1 before:rounded-r-full",
        accent,
        clickable && "cursor-pointer hover:shadow-float active:scale-[0.99]",
      )}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
            {libraryOnly(t) ? <Badge tone="primary">Faqat mashq</Badge> : <StatusBadge status={t.status} />}
            {t.library && !libraryOnly(t) && (
              <Badge tone="primary">
                <BookOpen size={12} /> Mashqda ochiq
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
          onClick={(e) => {
            e.stopPropagation()
            onMenu()
          }}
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
            <Button
              className="w-full"
              variant="secondary"
              loading={starting}
              onClick={(e) => {
                e.stopPropagation()
                onStart()
              }}
            >
              <Play size={16} /> Hozir boshlash
            </Button>
          ) : (
            cta && (
              <Button
                className="w-full"
                variant={cta.variant}
                onClick={(e) => {
                  e.stopPropagation()
                  onOpen()
                }}
              >
                {cta.icon} {cta.label}
              </Button>
            )
          )}
        </div>
      )}
    </article>
  )
}
