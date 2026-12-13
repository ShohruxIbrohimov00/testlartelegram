import { useCallback, useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { BellRing, CalendarPlus, ClipboardList, SearchX, SlidersHorizontal } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { lessonWhen } from "@/components/course/HubKit"
import { StudentSheet } from "@/components/course/Students"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { Callout, EmptyState, ListSkeleton } from "@/components/ui/feedback"
import { SearchInput } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { Progress } from "@/components/ui/progress"
import { Select } from "@/components/ui/select"
import { Checkbox } from "@/components/ui/switch"
import { Pill } from "@/components/ui/table"
import { ChipTabs } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { dateText } from "@/lib/coursePay"
import { matches } from "@/lib/search"
import type { CourseOcc, ReadyItem, ReadyRow, ReadyView } from "@/lib/types"
import { cn } from "@/lib/utils"

type State = ReadyRow["state"]
const STATE: Record<State, { label: string; tone: "green" | "pen" | "amber" | "red" }> = {
  ready: { label: "Tayyor", tone: "green" },
  near: { label: "Oz qoldi", tone: "pen" },
  going: { label: "Boshlagan", tone: "amber" },
  idle: { label: "Boshlamagan", tone: "red" },
}
const CELL = { done: "bg-success", late: "bg-warning", part: "bg-pen/60", blocked: "bg-danger", todo: "bg-line" } as const
const KIND: Record<ReadyItem["kind"], string> = { lesson: "Dars", test: "Test", cards: "So'z kartochkalari", homework: "Uyga vazifa" }

const DAYS = ["", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba", "Yakshanba"]
const occText = (o: CourseOcc) => `${DAYS[o.day]}, ${dateText(o.at).slice(0, 5)}, ${o.start}`

/** Natijalar → Keyingi dars: shu darsgacha berilgan ishlarni kim qildi, kim tugatay deb qoldi, kim boshlamadi */
export function NextLesson({ courseId }: { courseId: string }) {
  const navigate = useNavigate()
  const [view, setView] = useState<ReadyView | null>(null)
  const [error, setError] = useState("")
  const [at, setAt] = useState(0)
  const [filter, setFilter] = useState<State | "all">("all")
  const [q, setQ] = useState("")
  const [choose, setChoose] = useState<string[] | null>(null)
  const [busy, setBusy] = useState("")
  const [admin, setAdmin] = useState<api.CourseAdminResp | null>(null)
  const [sid, setSid] = useState("")

  const load = useCallback(() => {
    let live = true
    setError("")
    api
      .getReadiness(courseId, at || undefined)
      .then((v) => live && setView(v))
      .catch((e) => live && setError((e as Error).message))
    return () => {
      live = false
    }
  }, [courseId, at])
  useEffect(load, [load])

  const loadAdmin = useCallback(async () => {
    const r = await api.getCourse(courseId)
    if (r.state === "admin") setAdmin(r)
  }, [courseId])

  if (error) return <EmptyState icon={<SearchX size={24} />} title="Ma'lumot ochilmadi" text={error} action={<Button onClick={load}>Qayta urinish</Button>} />
  if (!view) return <ListSkeleton rows={6} />

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key)
    try {
      await fn()
    } catch (e) {
      toast.error("Bajarib bo'lmadi", (e as Error).message)
    } finally {
      setBusy("")
    }
  }
  const save = (items: string[]) =>
    run("save", async () => {
      if (!view.lesson) return
      setView(await api.setReadinessItems(courseId, view.lesson.at, items))
      setChoose(null)
    })
  const remind = () =>
    run("remind", async () => {
      const r = await api.remindReadiness(courseId)
      if (r.sent) toast.success("Eslatma yuborildi", `${r.sent} o'quvchiga shaxsiy xabar bordi`)
      else toast.warning("Yuboriladigan o'quvchi yo'q", "Ular botni hali ochmagan bo'lishi mumkin")
      load()
    })
  const open = (r: ReadyRow) => {
    setSid(r.student.id)
    if (!admin) loadAdmin().catch((e) => toast.error("O'quvchi ochilmadi", (e as Error).message))
  }

  const { lesson, items, rows } = view
  const count = (s: State) => rows.filter((r) => r.state === s).length
  const ready = count("ready")
  const shown = rows.filter((r) => (filter === "all" || r.state === filter) && matches(q, r.student.name))
  const future = view.lessons.filter((o) => o.at > Date.now() || o.endAt > Date.now())
  const row = admin?.students.find((x) => x.student.id === sid) ?? null

  return (
    <div className="space-y-5">
      {view.lessons.length > 0 && lesson && (
        <Select
          title="Qaysi darsgacha?"
          className="bg-card shadow-card md:max-w-[380px]"
          value={String(lesson.at)}
          onChange={(v) => {
            setAt(Number(v))
            setFilter("all")
          }}
          options={view.lessons.map((o) => ({
            value: String(o.at),
            label: o.at === future[0]?.at ? `Keyingi dars: ${lessonWhen(o)}` : occText(o),
            hint: o.at === future[0]?.at ? occText(o) : "O'tgan dars",
          }))}
        />
      )}
      {view.source === "none" && (
        <Callout
          icon={<CalendarPlus size={18} />}
          action={
            <Button size="sm" onClick={() => navigate(`/teacher/course/${courseId}?tab=schedule`)}>
              Jadval
            </Button>
          }
        >
          Dars kunlarini yozing: shunda har darsgacha kim tayyor ekani ko'rinadi.
        </Callout>
      )}

      {items.length === 0 ? (
        <EmptyState
          icon={<ClipboardList size={24} />}
          title={view.past ? "Bu darsga vazifa berilmagan" : "Keyingi darsga hali vazifa yo'q"}
          text={view.opensTitle ? `«${view.opensTitle}» ${view.opensAt ? `${dateText(view.opensAt).slice(0, 5)} kuni ` : ""}ochiladi.` : "Kursga dars, test yoki uyga vazifa qo'shsangiz, shu yerda ko'rinadi."}
          action={
            view.choices.length > 0 && lesson ? (
              <Button onClick={() => setChoose([])}>Vazifani tanlash</Button>
            ) : (
              <Button onClick={() => navigate(`/teacher/course/${courseId}`)}>Kursni ochish</Button>
            )
          }
        />
      ) : (
        <>
          <section className="rounded-card bg-card p-5 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
              <div>
                <p className="text-[14px] text-hint">{view.past ? "Shu darsga tayyor bo'lgan" : "Keyingi darsga tayyor"}</p>
                <p className="tabular text-[28px] font-bold leading-tight tracking-[-0.02em]">
                  {ready}
                  <span className="text-[17px] text-hint"> / {rows.length} o'quvchi</span>
                </p>
              </div>
              {!view.past && ready < rows.length && (
                <Button loading={busy === "remind"} onClick={remind} className="max-sm:w-full">
                  <BellRing size={17} /> Qilmaganlarga eslatish
                </Button>
              )}
            </div>
            <Progress value={rows.length ? (ready / rows.length) * 100 : 0} tone="success" className="mt-3 h-2" />
            {view.opensTitle && view.opensAt && (
              <p className="mt-3 text-[13px] text-hint">
                Keyin ochiladi: {view.opensTitle}, {dateText(view.opensAt).slice(0, 5)}
              </p>
            )}
          </section>

          <Section
            title={view.mode === "current" ? "Ko'pchilik hozir shu mavzuda" : "Shu darsgacha qilinadigan ishlar"}
            action={
              lesson &&
              view.choices.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => setChoose(items.map((x) => x.key))}>
                  <SlidersHorizontal size={15} /> O'zgartirish
                </Button>
              )
            }
          >
            {items.map((x) => (
              <Row
                key={x.key}
                title={x.title}
                subtitle={KIND[x.kind]}
                trailing={
                  <span className={cn("tabular font-semibold", x.done === rows.length ? "text-success" : "text-ink")}>
                    {x.done}/{rows.length}
                  </span>
                }
              />
            ))}
          </Section>

          {rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-hint">Kursda hali o'quvchi yo'q.</p>
          ) : (
            <div className="space-y-3">
              <ChipTabs
                value={filter}
                onChange={setFilter}
                items={[
                  { value: "all" as const, label: "Hammasi", count: rows.length },
                  ...(["idle", "going", "near", "ready"] as State[]).filter((s) => count(s) > 0 || s === filter).map((s) => ({ value: s, label: STATE[s].label, count: count(s) })),
                ]}
              />
              {rows.length > 8 && <SearchInput value={q} onChange={setQ} placeholder="O'quvchi ismi" />}
              {shown.length === 0 ? (
                <p className="py-8 text-center text-sm text-hint">Bunday o'quvchi topilmadi.</p>
              ) : (
                <Section>
                  {shown.map((r) => (
                    <Row
                      key={r.student.id}
                      onClick={() => open(r)}
                      leading={<Avatar id={r.student.id} name={r.student.name} />}
                      title={r.student.name}
                      subtitle={
                        <>
                          {r.blocked ? (
                            <span className="text-danger">Urinishi tugagan, yordam kerak</span>
                          ) : r.behind && r.state !== "ready" ? (
                            `Orqada: ${r.behind}`
                          ) : r.late ? (
                            "Darsdan keyin bajargan"
                          ) : null}
                          {items.length > 1 && (
                            <span className="mt-1 flex gap-[3px]">
                              {r.cells.map((c, i) => (
                                <span key={i} title={items[i]?.title} className={cn("h-1.5 flex-1 rounded-full", CELL[c.state])} />
                              ))}
                            </span>
                          )}
                        </>
                      }
                      trailing={<Pill tone={STATE[r.state].tone}>{STATE[r.state].label}</Pill>}
                    />
                  ))}
                </Section>
              )}
            </div>
          )}
        </>
      )}

      <Sheet
        open={!!choose}
        onClose={() => setChoose(null)}
        title="Shu darsgacha nima qilinadi?"
        description="O'zingiz tanlamasangiz, oxirgi darsdan keyin ochilgan ishlar olinadi."
        footer={
          <div className="flex flex-col gap-2">
            <Button size="lg" disabled={!choose?.length} loading={busy === "save"} onClick={() => choose && save(choose)}>
              Saqlash
            </Button>
            {view.mode === "custom" && (
              <Button variant="ghost" disabled={!!busy} onClick={() => save([])}>
                Avtomatik tanlashga qaytarish
              </Button>
            )}
          </div>
        }
      >
        <div className="-mx-4 pb-3">
          {view.choices.map((x) => {
            const on = !!choose?.includes(x.key)
            return (
              <Row
                key={x.key}
                onClick={() => setChoose((l) => (on ? (l ?? []).filter((k) => k !== x.key) : [...(l ?? []), x.key]))}
                leading={<Checkbox checked={on} />}
                title={x.title}
                subtitle={KIND[x.kind]}
              />
            )
          })}
        </div>
      </Sheet>
      <StudentSheet
        courseId={courseId}
        row={row}
        steps={admin?.course.course.steps ?? []}
        onClose={() => setSid("")}
        onGranted={() => {
          setSid("")
          void loadAdmin()
          load()
        }}
      />
    </div>
  )
}
