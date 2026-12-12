import { useCallback, useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { BookOpen, GraduationCap, Library, Layers, Lock, Plus, Radio, Route, Sparkles, Trophy, Users } from "lucide-react"
import { Screen } from "@/components/Screen"
import { CourseCard, CreateCourseSheet } from "@/components/course/CourseKit"
import { Button } from "@/components/ui/button"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { ListSkeleton } from "@/components/ui/feedback"
import * as api from "@/lib/api"
import type { CourseSummary, Group } from "@/lib/types"

type Item = { group: Group; courses: CourseSummary[] }

/** /teacher/courses — o'qituvchining barcha kurslari (guruh va kanallar bo'yicha) */
export function TeacherCourses() {
  const navigate = useNavigate()
  const [data, setData] = useState<Item[] | null>(null)
  const [create, setCreate] = useState<{ groupId?: string } | null>(null)
  const load = useCallback(() => {
    api
      .getTeacherCourses()
      .then((r) => setData(r.groups))
      .catch(() => setData([]))
  }, [])
  useEffect(load, [load])

  const all = useMemo(() => (data ?? []).flatMap((x) => x.courses), [data])
  const groups = useMemo(() => (data ?? []).map((x) => x.group), [data])
  const withCourses = (data ?? []).filter((x) => x.courses.length > 0)
  const empty = (data ?? []).filter((x) => x.courses.length === 0)
  const stat = {
    courses: all.length,
    live: all.filter((s) => s.course.published).length,
    started: all.reduce((n, s) => n + (s.started ?? 0), 0),
    finished: all.reduce((n, s) => n + (s.finishers ?? 0), 0),
  }

  const hasCourses = !!data && all.length > 0
  // Kursi yo'q guruhlar — bitta ixcham ro'yxat: har biri uchun alohida bo'sh quti sahifani uzaytirmasin
  const emptyList = empty.length > 0 && (
    <Section title="Hali kursi yo'q — bosib, kurs oching">
      {empty.map(({ group: g }) => (
        <Row
          key={g.id}
          onClick={() => (g.subject ? setCreate({ groupId: g.id }) : navigate(`/teacher/groups/${g.id}`))}
          leading={g.kind === "channel" ? <Radio size={18} className="text-pen" /> : <Users size={18} className="text-pen" />}
          title={g.name}
          subtitle={g.subject || "Avval guruh fanini tanlang"}
          trailing={g.subject ? <Plus size={18} className="text-pen" /> : undefined}
          chevron={!g.subject}
        />
      ))}
    </Section>
  )

  // Kompyuter: statistika, "Yangi kurs" va kursi yo'q guruhlar o'ng ustunda
  const aside = hasCourses ? (
    <div className="hidden flex-col gap-5 lg:flex">
      <section className="space-y-4 rounded-card bg-card p-5 shadow-card">
        <StatStrip
          className="bg-raised/60 shadow-none"
          items={[
            { label: "kurs", value: stat.courses },
            { label: "e'londa", value: stat.live, tone: "green" },
          ]}
        />
        <StatStrip
          className="bg-raised/60 shadow-none"
          items={[
            { label: "boshlagan", value: stat.started, tone: "pen" },
            { label: "tugatgan", value: stat.finished },
          ]}
        />
        <Button className="w-full" onClick={() => setCreate({})}>
          <Plus size={18} /> Yangi kurs
        </Button>
      </section>
      {emptyList}
    </div>
  ) : undefined

  return (
    <Screen subtitle="Telegram guruh va kanallaringiz uchun bosqichma-bosqich onlayn kurslar." aside={aside}>
      <Section className="lg:hidden">
        <Row
          chevron
          onClick={() => navigate("/teacher/books")}
          leading={
            <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
              <Library size={19} />
            </span>
          }
          title="Kitoblar"
          subtitle="Darslikni himoyalangan holda bering: izoh, vazifa, kim qancha o'qidi"
        />
      </Section>
      {!data ? (
        <ListSkeleton rows={3} />
      ) : all.length === 0 ? (
        <Intro hasGroups={groups.length > 0} onCreate={() => setCreate({})} />
      ) : (
        <>
          <section className="rounded-card bg-gradient-to-br from-indigo-600 lg:hidden via-violet-600 to-fuchsia-600 p-5 text-white shadow-card">
            <div className="grid grid-cols-4 gap-2 text-center">
              <Stat v={stat.courses} l="kurs" />
              <Stat v={stat.live} l="e'londa" />
              <Stat v={stat.started} l="boshlagan" />
              <Stat v={stat.finished} l="tugatgan" />
            </div>
            <Button size="lg" className="mt-4 bg-white text-indigo-700 hover:brightness-100" onClick={() => setCreate({})}>
              <Plus size={19} /> Yangi kurs
            </Button>
          </section>

          {withCourses.map(({ group: g, courses }) => (
            <section key={g.id} className="space-y-2.5">
              <div className="flex items-center gap-2 px-1">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-pen-soft text-pen">{g.kind === "channel" ? <Radio size={14} /> : <Users size={14} />}</span>
                <h2 className="min-w-0 flex-1 truncate text-[15px] font-bold">{g.name}</h2>
                <button type="button" className="text-[13px] font-semibold text-pen" onClick={() => setCreate({ groupId: g.id })} disabled={!g.subject}>
                  + Kurs
                </button>
              </div>
              <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-2 lg:gap-4">
                {courses.map((s) => (
                  <CourseCard key={s.course.id} s={s} onClick={() => navigate(`/teacher/course/${s.course.id}`)} />
                ))}
              </div>
            </section>
          ))}

          {emptyList && <div className="lg:hidden">{emptyList}</div>}
        </>
      )}

      <CreateCourseSheet open={!!create} groups={groups} groupId={create?.groupId} onClose={() => setCreate(null)} />
    </Screen>
  )
}

function Stat({ v, l }: { v: number; l: string }) {
  return (
    <div>
      <div className="text-[24px] font-black leading-none tabular">{v}</div>
      <div className="mt-1 text-[11.5px] font-medium opacity-85">{l}</div>
    </div>
  )
}

/** Kurs hali yo'q: nima qilish mumkinligi va bitta aniq harakat */
function Intro({ hasGroups, onCreate }: { hasGroups: boolean; onCreate: () => void }) {
  const items = [
    { icon: <BookOpen size={18} />, t: "Darslar", d: "Kanalingizdagi videodars, PDF va rasmlar — Telegram'da ochiladi" },
    { icon: <Layers size={18} />, t: "Topshiriqlar", d: "Testlar, yozma javob, moslashtirish, flesh-kartalar" },
    { icon: <Lock size={18} />, t: "Tartib va cheklov", d: "Masalan, 80% to'plamaguncha keyingi bosqich ochilmaydi" },
    { icon: <Trophy size={18} />, t: "Musobaqa", d: "Yulduzlar, XP, nishonlar va guruh peshqadamlari" },
  ]
  return (
    <section className="overflow-hidden rounded-card bg-card shadow-card">
      <div className="relative bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 px-5 pb-6 pt-5 text-white">
        <Route size={120} strokeWidth={1} className="absolute -right-6 -top-4 opacity-15" />
        <GraduationCap size={30} />
        <h2 className="mt-2 text-[22px] font-bold leading-tight">Guruhingizni onlayn kursga aylantiring</h2>
        <p className="mt-1 text-[14px] opacity-90">O'quvchilar /test_ishlaylik yoki kurs tugmasi orqali kirib, bosqichma-bosqich o'tadi.</p>
      </div>
      <div className="space-y-3 p-5 lg:grid lg:grid-cols-2 lg:gap-x-8 lg:gap-y-5 lg:space-y-0 lg:p-6">
        {items.map((x) => (
          <div key={x.t} className="flex gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-pen-soft text-pen">{x.icon}</span>
            <div>
              <div className="text-[15px] font-semibold">{x.t}</div>
              <div className="text-[13px] leading-snug text-hint">{x.d}</div>
            </div>
          </div>
        ))}
        <Button size="lg" className="mt-2 lg:col-span-2 lg:mt-1" disabled={!hasGroups} onClick={onCreate}>
          <Sparkles size={18} /> Birinchi kursni yaratish
        </Button>
        {!hasGroups && <p className="text-center lg:col-span-2 lg:text-left text-[13px] text-hint">Avval botni guruh yoki kanalingizga admin qilib qo'shing.</p>}
      </div>
    </section>
  )
}
