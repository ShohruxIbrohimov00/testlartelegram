import { useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { BookOpen, CalendarDays, ClipboardCheck, GraduationCap, ListChecks, Plus, Radar, Radio, Sparkles, Trophy, Users } from "lucide-react"
import { useMyCourses } from "@/components/course/CourseScope"
import { CourseCard, CreateCourseSheet } from "@/components/course/CourseKit"
import { WeekBoard, type WeekItem } from "@/components/course/HubKit"
import { DemoToggle } from "@/components/DemoToggle"
import { InviteBanner } from "@/components/growth/InviteBanner"
import { Onboarding } from "@/components/Onboarding"
import { Screen } from "@/components/Screen"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { ListSkeleton } from "@/components/ui/feedback"
import { closesText, fmtDateTime } from "@/lib/exam"
import { teacherTestHref } from "@/lib/testHref"
import { useMyGroups, useMyTests } from "@/store/teacherData"

/** /teacher — o'qituvchining bosh sahifasi: dars jadvali va kurs(lar)i. Bitta guruh va kanal — bitta kurs. */
export function TeacherHome() {
  const navigate = useNavigate()
  const tests = useMyTests()
  const myGroups = useMyGroups()
  const { loading, courses, free } = useMyCourses()
  const [create, setCreate] = useState<{ groupId?: string } | null>(null)
  const lessons = useMemo<WeekItem[]>(
    () => courses.flatMap((s) => (s.lessons ?? []).map((o) => ({ ...o, course: s.course.title, courseId: s.course.id }))).sort((a, b) => a.at - b.at),
    [courses],
  )
  const running = tests.filter((t) => t.status === "active" || t.status === "scheduled").sort((a, b) => Number(b.status === "active") - Number(a.status === "active"))

  if (myGroups.length === 0 && tests.length === 0)
    return (
      <Screen title="Xush kelibsiz" subtitle="Kurs ochishdan oldin bitta ish qoldi: guruhingizni ulang.">
        <Onboarding />
        <DemoToggle />
      </Screen>
    )

  const freeList = free.length > 0 && courses.length > 0 && (
    <Section title="Kursi yo'q guruh va kanallar">
      {free.map((g) => (
        <Row
          key={g.id}
          onClick={() => (g.subject ? setCreate({ groupId: g.id }) : navigate(`/teacher/groups/${g.id}`))}
          leading={<span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">{g.kind === "channel" ? <Radio size={18} /> : <Users size={18} />}</span>}
          title={g.name}
          subtitle={g.subject ? "Kurs ochish" : "Avval guruh fanini tanlang"}
          trailing={g.subject ? <Plus size={18} className="text-pen" /> : undefined}
          chevron={!g.subject}
        />
      ))}
    </Section>
  )
  const exams = running.length > 0 && (
    <Section
      title="Hozirgi imtihonlar"
      action={
        <button type="button" className="text-[13px] font-semibold text-pen" onClick={() => navigate("/teacher/library")}>
          Hammasi
        </button>
      }
    >
      {running.slice(0, 5).map((t) => {
        const href = teacherTestHref(t)
        return (
          <Row
            key={t.id}
            chevron={!!href}
            onClick={() => navigate(href ?? "/teacher/library")}
            leading={
              <span className={t.status === "active" ? "grid h-10 w-10 place-items-center rounded-full bg-success/12 text-success" : "grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen"}>
                {t.status === "active" ? <Radar size={18} /> : <CalendarDays size={18} />}
              </span>
            }
            title={t.title}
            subtitle={t.status === "active" ? [`${t.submitted}/${t.total} topshirdi`, closesText(t)].filter(Boolean).join(", ") : t.scheduledAt ? `${fmtDateTime(t.scheduledAt)} da boshlanadi` : "Rejada"}
          />
        )
      })}
    </Section>
  )

  return (
    <Screen
      title="Kurs"
      actions={
        courses.length > 0 && free.some((g) => g.subject) ? (
          <Button size="icon" variant="secondary" aria-label="Yangi kurs" onClick={() => setCreate({})}>
            <Plus size={20} strokeWidth={2.4} />
          </Button>
        ) : undefined
      }
      aside={
        <>
          {exams}
          {freeList}
          <InviteBanner teacher />
        </>
      }
    >
      {loading ? (
        <ListSkeleton rows={3} />
      ) : courses.length === 0 ? (
        <Intro ready={free.some((g) => g.subject)} onCreate={() => setCreate({})} onGroups={() => navigate("/teacher/groups")} />
      ) : (
        <>
          <section className="space-y-2">
            <h2 className="px-1 text-[13px] font-semibold text-hint">Dars jadvali</h2>
            <WeekBoard summary lessons={lessons} onPick={(o) => navigate(`/teacher/course/${o.courseId}?tab=schedule`)} />
            {courses.some((s) => !(s.course.lessons?.length || s.lessons?.length)) && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => navigate(`/teacher/course/${courses.find((s) => !(s.course.lessons?.length || s.lessons?.length))!.course.id}?tab=schedule`)}
              >
                <CalendarDays size={16} /> Dars kunlarini belgilash
              </Button>
            )}
          </section>
          <section className="space-y-2">
            <h2 className="px-1 text-[13px] font-semibold text-hint">{courses.length > 1 ? "Kurslarim" : "Kursim"}</h2>
            <div className="grid gap-3 md:grid-cols-[repeat(auto-fit,minmax(340px,1fr))] lg:gap-4">
              {courses.map((s) => (
                <CourseCard
                  key={s.course.id}
                  s={s}
                  onClick={() => navigate(`/teacher/course/${s.course.id}`)}
                  onTab={(tab) => navigate(`/teacher/course/${s.course.id}?tab=${tab}`)}
                />
              ))}
            </div>
          </section>
        </>
      )}
      <DemoToggle />
      <CreateCourseSheet open={!!create} groups={free} groupId={create?.groupId} onClose={() => setCreate(null)} />
    </Screen>
  )
}

/** Kurs hali yo'q: kurs nimalardan iboratligi va bitta aniq harakat */
function Intro({ ready, onCreate, onGroups }: { ready: boolean; onCreate: () => void; onGroups: () => void }) {
  const items = [
    { icon: <CalendarDays size={18} />, t: "Dars jadvali", d: "Hafta kunlari bir marta belgilanadi, guruhga darsdan oldin eslatma boradi" },
    { icon: <BookOpen size={18} />, t: "Darslar va kitob", d: "Kanaldagi videodarslar, yechimlar va ilova ichida o'qiladigan darslik" },
    { icon: <ClipboardCheck size={18} />, t: "Uyga vazifa", d: "Kitob betlarini belgilaysiz, muddati keyingi dars kuniga o'zi qo'yiladi" },
    { icon: <ListChecks size={18} />, t: "Test va imtihonlar", d: "Mavzu testlari, oraliq nazorat, mock va yakuniy imtihon" },
    { icon: <Trophy size={18} />, t: "Kurs nishonlari", d: "Har bo'lim, vazifa va natija uchun o'quvchi nishon yig'adi" },
  ]
  return (
    <section className="rounded-card bg-card p-5 shadow-card lg:p-7">
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-pen text-primary-fg">
        <GraduationCap size={26} />
      </span>
      <h2 className="mt-3 text-[23px] font-bold leading-tight tracking-[-0.02em]">Guruh va kanalingiz uchun kurs oching</h2>
      <p className="mt-1.5 max-w-[60ch] text-[14.5px] leading-snug text-hint">Bitta guruh va unga bog'langan kanal bitta kurs bo'ladi. O'quvchi hammasini bitta sahifada tartib bilan ko'radi.</p>
      <div className="mt-5 grid gap-x-8 gap-y-4 md:grid-cols-2">
        {items.map((x) => (
          <div key={x.t} className="flex gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-pen-soft text-pen">{x.icon}</span>
            <div>
              <div className="text-[15px] font-semibold">{x.t}</div>
              <div className="text-[13.5px] leading-snug text-hint">{x.d}</div>
            </div>
          </div>
        ))}
      </div>
      {ready ? (
        <Button size="lg" className="mt-6" onClick={onCreate}>
          <Sparkles size={18} /> Kurs yaratish
        </Button>
      ) : (
        <Button size="lg" className="mt-6" onClick={onGroups}>
          <Users size={18} /> Avval guruh fanini tanlang
        </Button>
      )}
    </section>
  )
}
