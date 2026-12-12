import { useNavigate } from "react-router-dom"
import { BellRing, BookOpen, Clock, FileImage, Layers, ListChecks, Zap } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { CheckinBanner } from "@/components/CheckinBanner"
import { Screen } from "@/components/Screen"
import { knownCount } from "@/components/question/Flashcards"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/feedback"
import { SearchInput } from "@/components/ui/input"
import { ChipTabs } from "@/components/ui/tabs"
import * as api from "@/lib/api"
import { closesText } from "@/lib/exam"
import { libraryHref, libraryOpen } from "@/lib/library"
import { groupName } from "@/lib/names"
import { useKept } from "@/lib/nav"
import type { PracticeStat, Test } from "@/lib/types"
import { MistakesBanner } from "@/pages/student/Mistakes"
import { OpenSubjects } from "@/pages/student/Open"
import { useTests } from "@/store/tests"

/** /student/tests — hozir ishlanadigan testlar, xatolar ustida ishlash va mashq testlari */
export function StudentTests() {
  const navigate = useNavigate()
  const tests = useTests((s) => s.tests)
  const practice = useTests((s) => s.practice)
  const [courseTests, setCourseTests] = useState<Set<string>>(new Set())
  const [subject, setSubject] = useKept("st-subject", "all")
  const [q, setQ] = useKept("st-q", "")
  useEffect(() => {
    api
      .getMyCourses()
      .then((r) => setCourseTests(new Set(r.courses.flatMap((c) => c.course.steps.map((s) => s.testId ?? "").filter(Boolean)))))
      .catch(() => {})
  }, [])
  // O'zim admin bo'lgan guruh testlari bu yerda emas (ular o'qituvchi bo'limida)
  const active = tests.filter((t) => t.status === "active" && !t.mine && !(t.mode === "cards" && t.library))
  // Kurs testlari bu ro'yxatda takrorlanmaydi: ular kurs yo'lida, navbati bilan ochiladi
  const library = tests.filter((t) => !t.mine && libraryOpen(t) && !courseTests.has(t.id))
  const subjects = useMemo(() => [...new Set(library.map((t) => t.subject).filter(Boolean))].sort(), [library])
  const sub = subjects.includes(subject) ? subject : "all"
  const s = q.trim().toLowerCase()
  const shown = library.filter((t) => (sub === "all" || t.subject === sub) && (!s || t.title.toLowerCase().includes(s)))

  return (
    <Screen title="Testlar">
      <CheckinBanner />
      {active.length > 0 ? (
        <section className="space-y-2">
          <h2 className="px-1 text-[13px] font-semibold text-hint">Hozir ishlanadigan testlar</h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[repeat(auto-fill,minmax(330px,1fr))] md:gap-4">
          {active.map((t) => (
            <article key={t.id} className="flex flex-col rounded-card bg-card p-5 shadow-card">
              <div className="flex items-center justify-between gap-2">
                {t.live ? (
                  <Badge tone="warning">
                    <Zap size={12} /> {t.liveAuto ? "Guruh tanlovi" : "Jonli musobaqa"}
                  </Badge>
                ) : (
                  <Badge tone="success" dot>
                    Faol
                  </Badge>
                )}
                {!t.live && closesText(t) && <span className="text-[13px] text-hint">{closesText(t)}</span>}
              </div>
              <h3 className="mt-2.5 text-[20px] font-bold leading-snug tracking-[-0.02em]">{t.title}</h3>
              <p className="mt-0.5 text-sm text-hint">
                {t.subject}
                {t.groupIds[0] ? ` · ${groupName(t.groupIds[0])}` : ""}
              </p>
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
                <span className="flex items-center gap-1.5">
                  {t.mode === "cards" ? <Layers size={16} className="text-hint" /> : <ListChecks size={16} className="text-hint" />}
                  {t.questions} ta {t.mode === "cards" ? "karta" : "savol"}
                </span>
                {t.mode !== "cards" && (
                  <span className="flex items-center gap-1.5">
                    <Clock size={16} className="text-hint" /> {t.live ? `har savolga ${t.liveSec} soniya` : t.deadlineAt ? `boshlagach ${t.durationMin} daqiqa` : `${t.durationMin} daqiqa`}
                  </span>
                )}
                {t.mode === "sheet" && (
                  <span className="flex items-center gap-1.5">
                    <FileImage size={16} className="text-hint" /> Javoblar varag'i
                  </span>
                )}
              </div>
              <div className="mt-auto pt-5"><Button size="lg" className="w-full" onClick={() => navigate(t.live ? `/live/${t.id}` : `/test/${t.id}`)}>
                {t.mode === "cards" ? "Kartalarni ochish" : t.live ? "Musobaqaga kirish" : "Testni boshlash"}
              </Button></div>
            </article>
          ))}
        </div>
        </section>
      ) : (
        <EmptyState
          icon={<BellRing size={24} />}
          title="Hozircha faol test yo'q"
          text={library.length ? "O'qituvchingiz test boshlaganda xabar keladi. Ungacha quyida mashq qiling." : "O'qituvchingiz test boshlaganda xabar keladi. Ungacha istalgan fandan mashq qiling."}
        />
      )}
      <MistakesBanner />
      <OpenSubjects />
      {library.length > 6 && <SearchInput value={q} onChange={setQ} placeholder="Test nomi" />}
      {subjects.length > 1 && <ChipTabs value={sub} onChange={setSubject} items={[{ value: "all", label: "Hamma fanlar" }, ...subjects.map((x) => ({ value: x, label: x }))]} />}
      {shown.length > 0 ? <LibraryList tests={shown} practice={practice} /> : library.length > 0 && <p className="py-6 text-center text-sm text-hint">Bunday test topilmadi.</p>}
    </Screen>
  )
}

/** Guruh kutubxonasi: istalgan vaqtda mashq, reytingga ta'sir qilmaydi */
function LibraryList({ tests, practice }: { tests: Test[]; practice: Record<string, PracticeStat> }) {
  const navigate = useNavigate()
  // Hali mashq qilinmaganlar tepada
  const sorted = [...tests].sort((a, b) => Number(!!practice[a.id]) - Number(!!practice[b.id]))
  const [all, setAll] = useKept("st-lib-all", false)
  const shown = all ? sorted : sorted.slice(0, 12)
  return (
    <>
    <Section title="O'qituvchim ochgan mashqlar" footer="Istalgan vaqtda, istalgancha ishlang. Natija reytingga ta'sir qilmaydi.">
      {shown.map((t) => {
        const st = practice[t.id]
        const cards = t.mode === "cards"
        return (
          <Row
            key={t.id}
            chevron
            onClick={() => navigate(libraryHref(t))}
            leading={
              <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
                {cards ? <Layers size={18} /> : <BookOpen size={18} />}
              </span>
            }
            title={t.title}
            subtitle={`${t.subject}${t.groupIds[0] ? ` · ${groupName(t.groupIds[0])}` : ""} · ${t.questions} ta ${cards ? "karta" : "savol"}`}
            trailing={
              cards ? (
                <CardsProgress id={t.id} total={t.questions} />
              ) : st ? (
                <span className="tabular font-semibold">{st.best}%</span>
              ) : (
                <Badge tone="primary">Yangi</Badge>
              )
            }
          />
        )
      })}
    </Section>
      {shown.length < sorted.length && (
        <Button variant="quiet" onClick={() => setAll(true)}>
          Yana {sorted.length - shown.length} tasini ko'rsatish
        </Button>
      )}
    </>
  )
}

/** Flesh-kartalar: shu qurilmada nechta karta o'rganilgan */
function CardsProgress({ id, total }: { id: string; total: number }) {
  const n = Math.min(knownCount(`cards:${id}`), total)
  if (n === 0) return <Badge tone="primary">Yangi</Badge>
  if (n >= total) return <Badge tone="success">✓ O'rganildi</Badge>
  return (
    <span className="tabular font-semibold">
      {n}/{total}
    </span>
  )
}
