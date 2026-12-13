import { useCallback, useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { courseChats, useMyCourses } from "@/components/course/CourseScope"
import { BookOpen, Route, SearchX, Swords, Target, Trophy, Users } from "lucide-react"
import { AskSettingsSheet, GoalSettingsSheet, askLabel } from "@/components/AskSettings"
import { Avatar } from "@/components/Avatar"
import { Screen } from "@/components/Screen"
import { GroupLibrary } from "@/components/GroupLibrary"
import { SubjectSheet } from "@/components/SubjectPicker"
import { Button } from "@/components/ui/button"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { SearchInput } from "@/components/ui/input"
import { Tabs } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { LANGS } from "@/components/LangSwitch"
import { Progress } from "@/components/ui/progress"
import { DataTable } from "@/components/ui/table"
import * as api from "@/lib/api"
import { groupName } from "@/lib/names"
import { useTests } from "@/store/tests"

export function GroupDetail() {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const [q, setQ] = useState("")
  const { courses } = useMyCourses()
  const course = courses.find((c) => courseChats(c).includes(id))
  const [tab, setTab] = useState<"members" | "library">("members")
  const [detail, setDetail] = useState<api.GroupDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [subjectOpen, setSubjectOpen] = useState(false)
  const [askOpen, setAskOpen] = useState(false)
  const [goalOpen, setGoalOpen] = useState(false)
  // Fan o'zgarsa — store yangilanadi, sahifani qayta yuklash shart emas
  const storeSubject = useTests((s) => s.groups.find((g) => g.id === id)?.subject)

  const load = useCallback(() => {
    api.getGroupDetail(id).then(setDetail).catch((e) => setError(e?.message || "Xatolik"))
  }, [id])
  useEffect(load, [load])

  if (error)
    return (
      <Screen back="/teacher/groups">
        <EmptyState
          icon={<SearchX size={26} />}
          title="Guruh topilmadi"
          text={error}
          action={<Button onClick={() => navigate("/teacher/groups")}>Guruhlarga qaytish</Button>}
        />
      </Screen>
    )

  if (!detail)
    return (
      <Screen back="/teacher/groups" title="Guruh">
        <PageSkeleton />
      </Screen>
    )

  const { group, avg, members, tests: gTests, library = [] } = detail
  const subject = storeSubject ?? group.subject
  const shown = members.filter((m) => m.student.name.toLowerCase().includes(q.trim().toLowerCase()))

  return (
    <Screen
      back="/teacher/groups"
      title={group.name}
      subtitle={subject || "Fan tanlanmagan"}
      asideFirst
      aside={
        <>
          <StatStrip
            items={[
              { label: "A'zolar", value: members.length },
              { label: "O'rtacha", value: `${avg}%` },
              { label: "Testlar", value: gTests.length },
            ]}
          />

          <Section>
            <Row
              onClick={() => navigate(course ? `/teacher/course/${course.course.id}` : "/teacher")}
              leading={<Route size={20} className="text-pen" />}
              title={course ? course.course.title : "Kurs ochish"}
              subtitle={course ? "Shu yerda o'tadigan kurs" : "Bu yerda hali kurs yo'q"}
              chevron
            />
            <Row
              onClick={() => navigate(`/league/${group.id}`)}
              leading={<Trophy size={20} className="text-amber-500" />}
              title="Haftalik liga"
              subtitle="Guruh o'rni va eng faol o'quvchilar"
              chevron
            />
            <Row
              onClick={() => setGoalOpen(true)}
              leading={<Target size={20} className="text-pen" />}
              title="Haftalik guruh maqsadi"
              subtitle={group.weekGoal ? `${group.weekGoal} XP` : `Avtomatik — ${Math.max(150, (group.students || members.length) * 40)} XP`}
              chevron
            />
            <Row
              onClick={() => setAskOpen(true)}
              leading={<Swords size={20} className="text-pen" />}
              title="Musobaqani o'quvchilar boshlashi"
              subtitle={askLabel(group.askPct ?? 0, group.students || members.length)}
              chevron
            />
          </Section>
          <Section title="Bot xabarlari tili" footer="Bot shu guruhga e'lon va natijalarni shu tilda yozadi.">
            <div className="p-2">
              <Tabs
                value={group.lang || "uz"}
                onChange={async (v) => {
                  const prev = group.lang
                  setDetail((d) => d && { ...d, group: { ...d.group, lang: v } })
                  try {
                    await api.setGroupSettings(group.id, { lang: v })
                  } catch (e) {
                    setDetail((d) => d && { ...d, group: { ...d.group, lang: prev } })
                    toast.error((e as Error).message)
                  }
                }}
                items={LANGS}
              />
            </div>
          </Section>
        </>
      }
      actions={
        <Button size="sm" variant={subject ? "secondary" : "primary"} onClick={() => setSubjectOpen(true)}>
          <BookOpen size={16} /> {subject ? "Fan" : "Fanni tanlash"}
        </Button>
      }
    >
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: "members", label: `A'zolar` },
          { value: "library", label: "Mashq" },
        ]}
      />

      {tab === "library" ? (
        <GroupLibrary items={library} tests={gTests} onChanged={load} />
      ) : (
        <div className="space-y-3">
          {members.length > 6 && <SearchInput value={q} onChange={setQ} placeholder="Ism bo'yicha qidirish" />}
          {shown.length === 0 ? (
            <EmptyState icon={<Users size={24} />} title="O'quvchi topilmadi" text="Boshqa ism bilan qidirib ko'ring." />
          ) : (
            <>
            <div className="hidden lg:block">
              <DataTable
                rows={shown}
                rowKey={(m) => m.student.id}
                onRowClick={(m) => navigate(`/teacher/students/${m.student.id}`)}
                footer="Sarlavhani bosib saralang. O'quvchini bossangiz, uning barcha natijalari ochiladi."
                columns={[
                  {
                    key: "name",
                    label: "O'quvchi",
                    width: "minmax(0,2fr)",
                    sortValue: (m) => m.student.name,
                    render: (m) => (
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar id={m.student.id} name={m.student.name} size={34} />
                        <span className="truncate font-semibold">{m.student.name}</span>
                      </div>
                    ),
                  },
                  {
                    key: "other",
                    label: "Boshqa guruhlari",
                    width: "minmax(0,1.4fr)",
                    render: (m) => <span className="block truncate text-hint">{(m.otherGroups ?? []).map(groupName).join(", ") || "—"}</span>,
                  },
                  { key: "tests", label: "Testlar", width: "90px", align: "right", sortValue: (m) => m.tests, render: (m) => <span className="tabular">{m.tests}</span> },
                  {
                    key: "avg",
                    label: "O'rtacha",
                    width: "170px",
                    sortValue: (m) => m.avg,
                    render: (m) => (
                      <div className="flex items-center gap-2.5">
                        <Progress value={m.avg} tone={m.avg >= 80 ? "success" : m.avg < 50 ? "warning" : "primary"} className="h-1.5 flex-1" />
                        <span className="tabular w-10 text-right font-semibold">{m.avg}%</span>
                      </div>
                    ),
                  },
                ]}
              />
            </div>
            <Section className="lg:hidden" footer="O'quvchini bossangiz, uning barcha natijalari ochiladi.">
              {shown.map((m) => {
                const others = m.otherGroups ?? []
                return (
                  <Row
                    key={m.student.id}
                    onClick={() => navigate(`/teacher/students/${m.student.id}`)}
                    leading={<Avatar id={m.student.id} name={m.student.name} />}
                    title={m.student.name}
                    subtitle={others.length > 0 ? `Yana: ${others.map(groupName).join(", ")}` : `${m.tests} ta test`}
                    trailing={<span className="tabular font-semibold">{m.avg}%</span>}
                  />
                )
              })}
            </Section>
            </>
          )}
        </div>
      )}

      <GoalSettingsSheet
        groupId={group.id}
        students={group.students || members.length}
        value={group.weekGoal ?? 0}
        open={goalOpen}
        onClose={() => setGoalOpen(false)}
        onSaved={(weekGoal) => setDetail({ ...detail, group: { ...group, weekGoal } })}
      />
      <AskSettingsSheet
        groupId={group.id}
        students={group.students || members.length}
        value={group.askPct ?? 0}
        open={askOpen}
        onClose={() => setAskOpen(false)}
        onSaved={(askPct) => setDetail({ ...detail, group: { ...group, askPct } })}
      />

      <SubjectSheet
        group={{ ...group, subject }}
        open={subjectOpen}
        onClose={() => setSubjectOpen(false)}
      />
    </Screen>
  )
}
