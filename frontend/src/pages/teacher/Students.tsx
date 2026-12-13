import { useCallback, useEffect, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { BellRing, ChartNoAxesColumn, CreditCard, SearchX, Send, UserMinus, UserPlus, Users } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { ConfirmModal } from "@/components/ConfirmModal"
import { CoursePicker, NoCourse, useCoursePick, useMyCourses } from "@/components/course/CourseScope"
import { InviteSheet, PaySetupSheet, ReceiptSheet } from "@/components/course/CrmSheets"
import { ParentsSection } from "@/components/ParentsSection"
import { Screen } from "@/components/Screen"
import { Button } from "@/components/ui/button"
import { PromoRow, Row, Section, StatStrip } from "@/components/ui/card"
import { EmptyState, ListSkeleton } from "@/components/ui/feedback"
import { Field, Input, SearchInput } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { Select } from "@/components/ui/select"
import { Pill } from "@/components/ui/table"
import { ChipTabs, Tabs } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { PAY_STATUS, dateText, priceText } from "@/lib/coursePay"
import { sum, sumShort } from "@/lib/crm"
import { useKept } from "@/lib/nav"
import { matches } from "@/lib/search"
import { haptic, openTgLink } from "@/lib/telegram"
import type { CourseCrm, CoursePayment, CrmRow } from "@/lib/types"

type Filter = "all" | "unpaid" | "paid"

function PayPill({ r }: { r: CrmRow }) {
  if (r.pay.wait) return <Pill tone="amber">Chek keldi</Pill>
  if (r.pay.state === "paid") return <Pill tone="green">{r.pay.until ? `${dateText(r.pay.until).slice(0, 5)} gacha` : "To'lagan"}</Pill>
  return <Pill tone="red">To'lamagan</Pill>
}

/** /teacher/students — kurs CRM: havola bilan qo'shish, to'lovlar, cheklar, kursdan chiqarish */
export function TeacherStudents() {
  const [params, setParams] = useSearchParams()
  const { loading, courses } = useMyCourses()
  const { current, setPicked } = useCoursePick(courses, params.get("course"))
  const id = current?.course.id
  const [crm, setCrm] = useState<CourseCrm | null>(null)
  const [error, setError] = useState("")
  const [q, setQ] = useState("")
  const [filter, setFilter] = useState<Filter>("all")
  const [sheet, setSheet] = useState<"" | "invite" | "pay">("")
  const [sid, setSid] = useState("")
  const [receipt, setReceipt] = useState<CoursePayment | null>(null)
  const [askAll, setAskAll] = useState(false)
  const [busy, setBusy] = useState("")

  const load = useCallback(() => {
    if (!id) return
    let live = true
    setError("")
    api
      .getCourseCrm(id)
      .then((r) => live && setCrm(r))
      .catch((e) => live && setError((e as Error).message))
    return () => {
      live = false
    }
  }, [id])
  useEffect(() => {
    setCrm(null)
    return load()
  }, [load])

  if (!loading && !id)
    return (
      <Screen title="O'quvchilar">
        <NoCourse text="Kurs ochsangiz, o'quvchilarni shu yerdan qo'shasiz va to'lovlarini kuzatasiz." />
      </Screen>
    )

  const decideRequest = async (studentId: string, action: "approve" | "decline") => {
    if (!crm?.spaceId) return
    setBusy(studentId + action)
    try {
      const r = await api.spaceMemberAction(crm.spaceId, studentId, action)
      if (r.warnings?.length) toast.warning("Telegram xabari", r.warnings[0])
      else haptic.success()
      load()
    } catch (e) {
      toast.error("Bajarib bo'lmadi", (e as Error).message)
    } finally {
      setBusy("")
    }
  }

  const rows = crm?.rows ?? []
  const payOn = !!crm?.pay?.price
  const unpaid = rows.filter((r) => r.pay.state === "unpaid")
  const remindable = unpaid.filter((r) => !r.pay.wait)
  const paid = rows.filter((r) => r.pay.state === "paid")
  const waiting = crm?.payments.filter((p) => p.status === "pending") ?? []
  const list = payOn && filter !== "all" ? (filter === "paid" ? paid : unpaid) : rows
  const shown = list.filter((r) => matches(q, r.student.name, r.username ?? ""))

  return (
    <Screen
      title="O'quvchilar"
      actions={
        crm && (
          <Button size="sm" onClick={() => setSheet("invite")}>
            <UserPlus size={16} /> Qo'shish
          </Button>
        )
      }
    >
      <CoursePicker
        courses={courses}
        value={id ?? ""}
        onChange={(v) => {
          setParams({}, { replace: true })
          setPicked(v)
          setFilter("all")
        }}
      />
      {error ? (
        <EmptyState icon={<SearchX size={24} />} title="Ro'yxat ochilmadi" text={error} action={<Button onClick={load}>Qayta urinish</Button>} />
      ) : !crm ? (
        <ListSkeleton rows={6} />
      ) : (
        <>
          {payOn ? (
            <>
              <StatStrip
                items={[
                  { label: "O'quvchi", value: rows.length },
                  { label: "To'lagan", value: paid.length, tone: "green" },
                  { label: "To'lamagan", value: unpaid.length, tone: unpaid.length ? "red" : undefined },
                  { label: "Shu oy", value: sumShort(crm.month) },
                ]}
              />
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button variant="outline" onClick={() => setSheet("pay")}>
                  <CreditCard size={17} /> {priceText(crm.pay!)}
                </Button>
                {remindable.length > 0 && (
                  <Button variant="secondary" onClick={() => setAskAll(true)}>
                    <BellRing size={17} /> To'lamaganlarga xabar
                  </Button>
                )}
              </div>
            </>
          ) : (
            <PromoRow
              icon={<CreditCard size={21} />}
              title="Kurs to'lovini yoqing"
              text="Narx va karta raqamini bir marta yozasiz. O'quvchi chekini yuklaydi, siz tasdiqlaysiz."
              onClick={() => setSheet("pay")}
            />
          )}

          {crm.requests.length > 0 && (
            <Section title={`Qo'shilish so'rovlari: ${crm.requests.length}`}>
              {crm.requests.map((m) => (
                <Row
                  key={m.studentId}
                  leading={<Avatar id={m.studentId} name={m.name} />}
                  title={m.name}
                  subtitle={m.username ? `@${m.username}` : undefined}
                  trailing={
                    <span className="flex gap-1.5">
                      <Button size="sm" variant="quiet" loading={busy === m.studentId + "decline"} disabled={!!busy} onClick={() => decideRequest(m.studentId, "decline")}>
                        Rad etish
                      </Button>
                      <Button size="sm" loading={busy === m.studentId + "approve"} disabled={!!busy} onClick={() => decideRequest(m.studentId, "approve")}>
                        Qabul
                      </Button>
                    </span>
                  }
                />
              ))}
            </Section>
          )}
          {waiting.length > 0 && (
            <Section title={`Tekshiriladigan cheklar: ${waiting.length}`}>
              {waiting.map((p) => (
                <Row
                  key={p.id}
                  chevron
                  onClick={() => setReceipt(p)}
                  leading={<Avatar id={p.studentId} name={p.name ?? ""} />}
                  title={p.name}
                  subtitle={`${sum(p.amount)} · ${dateText(p.createdAt)}`}
                  trailing={<span className="text-[14px] font-semibold text-pen">Ko'rish</span>}
                />
              ))}
            </Section>
          )}

          {rows.length === 0 ? (
            <EmptyState
              icon={<Users size={24} />}
              title="Kursda hali o'quvchi yo'q"
              text="Havolani tarqating: o'quvchilar kanal va guruhga shu havola orqali qo'shiladi."
              action={<Button onClick={() => setSheet("invite")}>Havola olish</Button>}
            />
          ) : (
            <div className="space-y-3">
              <SearchInput value={q} onChange={setQ} placeholder="O'quvchi ismi" />
              {payOn && (
                <ChipTabs
                  value={filter}
                  onChange={setFilter}
                  items={[
                    { value: "all", label: "Hammasi", count: rows.length },
                    { value: "unpaid", label: "To'lamagan", count: unpaid.length },
                    { value: "paid", label: "To'lagan", count: paid.length },
                  ]}
                />
              )}
              {shown.length === 0 ? (
                <p className="py-8 text-center text-sm text-hint">Bunday o'quvchi topilmadi.</p>
              ) : (
                <Section>
                  {shown.map((r) => (
                    <Row
                      key={r.student.id}
                      chevron
                      onClick={() => setSid(r.student.id)}
                      leading={<Avatar id={r.student.id} name={r.student.name} />}
                      title={r.student.name}
                      subtitle={r.username ? `@${r.username}` : r.joinedAt ? `${dateText(r.joinedAt)} dan beri` : undefined}
                      trailing={payOn && <PayPill r={r} />}
                    />
                  ))}
                </Section>
              )}
            </div>
          )}

          <InviteSheet open={sheet === "invite"} crm={crm} onClose={() => setSheet("")} onChange={setCrm} />
          <PaySetupSheet open={sheet === "pay"} crm={crm} onClose={() => setSheet("")} onChange={setCrm} />
          <ReceiptSheet courseId={crm.courseId} payment={receipt} onClose={() => setReceipt(null)} onChange={setCrm} />
          <CrmStudentSheet crm={crm} row={rows.find((r) => r.student.id === sid) ?? null} onClose={() => setSid("")} onChange={setCrm} onReceipt={setReceipt} />
          <RemindSheet open={askAll} crm={crm} rows={remindable} onClose={() => setAskAll(false)} />
        </>
      )}
    </Screen>
  )
}

const PAY_TO: { value: api.PayTo; label: string }[] = [
  { value: "student", label: "O'quvchiga" },
  { value: "parent", label: "Ota-onasiga" },
  { value: "both", label: "Ikkalasiga" },
]

/** To'lov xabari: kimga yuborilishi tanlanadi */
function RemindSheet({ open, crm, rows, onClose }: { open: boolean; crm: CourseCrm; rows: CrmRow[]; onClose: () => void }) {
  const [to, setTo] = useKept<api.PayTo>("pay-to", "both")
  const [busy, setBusy] = useState(false)
  const linked = rows.filter((r) => r.parents > 0).length
  const one = rows.length === 1
  const note =
    to === "student"
      ? ""
      : one
        ? linked
          ? ""
          : "Ota-onasi hali ulanmagan. O'quvchini bosib, «Ota-onani ulash» orqali havola yuboring."
        : `${rows.length} o'quvchidan ${linked} tasining ota-onasi ulangan.`
  const send = async () => {
    setBusy(true)
    try {
      const r = await api.remindCoursePay(
        crm.courseId,
        to,
        rows.map((x) => x.student.id),
      )
      const parts = [r.sent && `${r.sent} o'quvchiga`, r.parents && `${r.parents} ota-onaga`].filter(Boolean)
      if (parts.length) toast.success("To'lov xabari yuborildi", parts.join(", "))
      else toast.warning("Xabar yuborilmadi", "Telegram hisobi ulangan odam yo'q")
      onClose()
    } catch (e) {
      toast.error("Yuborilmadi", (e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="To'lov xabari"
      description={`${one ? rows[0].student.name : `To'lamagan ${rows.length} o'quvchi`}. Xabarda narx${crm.pay ? ` (${priceText(crm.pay)})` : ""} va to'lov sahifasi tugmasi bo'ladi.`}
      footer={
        <Button size="lg" loading={busy} disabled={!rows.length || (to === "parent" && !linked)} onClick={send}>
          <Send size={17} /> Yuborish
        </Button>
      }
    >
      <div className="space-y-3 pb-3">
        <Tabs value={to} onChange={setTo} items={PAY_TO} />
        {note && <p className="px-1 text-[13px] leading-snug text-hint">{note}</p>}
      </div>
    </Sheet>
  )
}

/** Bitta o'quvchi: to'lovlari, xabar, kursdan chiqarish */
function CrmStudentSheet({
  crm,
  row,
  onClose,
  onChange,
  onReceipt,
}: {
  crm: CourseCrm
  row: CrmRow | null
  onClose: () => void
  onChange: (c: CourseCrm) => void
  onReceipt: (p: CoursePayment) => void
}) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState("")
  const [manual, setManual] = useState(false)
  const [amount, setAmount] = useState("")
  const [months, setMonths] = useState("1")
  const [kick, setKick] = useState<CrmRow | null>(null)
  const [remind, setRemind] = useState<CrmRow | null>(null)
  const [parents, setParents] = useState<number | null>(null)
  const [cancel, setCancel] = useState<CoursePayment | null>(null)
  const sid = row?.student.id
  useEffect(() => {
    setManual(false)
    setParents(null)
    setMonths("1")
    setAmount(String(crm.pay?.price ?? ""))
  }, [sid]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key)
    try {
      await fn()
    } catch (e) {
      toast.error("Bajarib bo'lmadi", (e as Error).message)
    } finally {
      setBusy("")
    }
  }
  const payOn = !!crm.pay?.price
  const mine = crm.payments.filter((p) => p.studentId === sid)
  const where = crm.chats.length > 1 ? "kanal va guruhdan" : "kurs chatidan"
  return (
    <>
      <Sheet open={!!row && !kick && !cancel && !remind} onClose={onClose} title={row?.student.name} description={row?.username ? `@${row.username}` : undefined}>
        {row && (
          <div className="space-y-4 pb-3">
            {payOn && (
              <>
                <div className="flex items-center justify-between gap-3 rounded-2xl bg-raised px-4 py-3">
                  <div>
                    <p className="text-[13px] text-hint">Jami to'lagan</p>
                    <p className="tabular text-[18px] font-bold">{sum(row.pay.total)}</p>
                  </div>
                  <PayPill r={row} />
                </div>
                {manual ? (
                  <div className="space-y-3 rounded-2xl border border-line p-4">
                    <Field label="Olingan summa, so'm">
                      <Input
                        inputMode="numeric"
                        value={amount ? Number(amount).toLocaleString("ru-RU") : ""}
                        onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 9))}
                      />
                    </Field>
                    {crm.pay!.monthly && (
                      <Field label="Necha oyga?">
                        <Select
                          title="Necha oyga?"
                          value={months}
                          onChange={(v) => {
                            setMonths(v)
                            setAmount(String(crm.pay!.price * Number(v)))
                          }}
                          options={[1, 2, 3, 6, 9, 12].map((n) => ({ value: String(n), label: `${n} oy` }))}
                        />
                      </Field>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <Button variant="quiet" onClick={() => setManual(false)}>
                        Bekor qilish
                      </Button>
                      <Button
                        loading={busy === "manual"}
                        onClick={() =>
                          run("manual", async () => {
                            onChange(await api.addCoursePayment(crm.courseId, { studentId: row.student.id, amount: Number(amount), months: crm.pay!.monthly ? Number(months) : 0 }))
                            setManual(false)
                            toast.success("To'lov yozildi")
                          })
                        }
                      >
                        Saqlash
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button variant="secondary" onClick={() => setManual(true)}>
                      <CreditCard size={17} /> To'lov oldim
                    </Button>
                    <Button variant="secondary" onClick={() => setRemind(row)}>
                      <BellRing size={17} /> To'lov xabari
                    </Button>
                  </div>
                )}
                {mine.length > 0 && (
                  <div className="-mx-4">
                    {mine.map((p) => (
                      <Row
                        key={p.id}
                        onClick={
                          p.ext
                            ? () => {
                                onClose()
                                onReceipt(p)
                              }
                            : undefined
                        }
                        title={sum(p.amount)}
                        subtitle={`${dateText(p.createdAt)} · ${p.manual ? "qo'lda yozilgan" : p.payerTg ? "ota-onasi yuborgan chek" : "chek bilan"}${p.status === "paid" && p.until ? ` · ${dateText(p.until)} gacha` : ""}`}
                        trailing={<Pill tone={PAY_STATUS[p.status].tone}>{PAY_STATUS[p.status].label}</Pill>}
                      />
                    ))}
                    {mine.some((p) => p.status === "paid") && (
                      <Button variant="ghost" size="sm" className="ml-2 text-danger" onClick={() => setCancel(mine.find((p) => p.status === "paid") ?? null)}>
                        Oxirgi to'lovni bekor qilish
                      </Button>
                    )}
                  </div>
                )}
              </>
            )}
            <ParentsSection key={row.student.id} studentId={row.student.id} studentName={row.student.name} onCount={setParents} />
            <div className="space-y-2">
              {row.username && (
                <Button variant="quiet" className="w-full" onClick={() => openTgLink(`https://t.me/${row.username}`)}>
                  <Send size={16} /> Telegram'da yozish
                </Button>
              )}
              <Button variant="quiet" className="w-full" onClick={() => navigate(`/teacher/students/${row.student.id}`)}>
                <ChartNoAxesColumn size={16} /> Natijalari
              </Button>
              <Button variant="danger-soft" className="w-full" onClick={() => setKick(row)}>
                <UserMinus size={16} /> Kursdan chiqarish
              </Button>
            </div>
          </div>
        )}
      </Sheet>
      <RemindSheet open={!!remind} crm={crm} rows={remind ? [{ ...remind, parents: parents ?? remind.parents }] : []} onClose={() => setRemind(null)} />
      <ConfirmModal
        danger
        open={!!kick}
        onClose={() => setKick(null)}
        title={`${kick?.student.name ?? ""} kursdan chiqarilsinmi?`}
        text={`Bot o'quvchini ${where} birdan chiqaradi, kurs unga yopiladi. To'lov tarixi va natijalari saqlanib qoladi, keyin havola orqali yana qo'shilishi mumkin.`}
        confirmLabel="Chiqarish"
        onConfirm={async () => {
          if (!kick) return
          onChange(await api.removeCourseStudent(crm.courseId, kick.student.id))
          toast.success("Kursdan chiqarildi")
          onClose()
        }}
      />
      <ConfirmModal
        danger
        open={!!cancel}
        onClose={() => setCancel(null)}
        title="To'lov bekor qilinsinmi?"
        text={cancel ? `${sum(cancel.amount)}, ${dateText(cancel.createdAt)}. O'quvchining to'langan muddati qayta hisoblanadi.` : ""}
        confirmLabel="Bekor qilish"
        cancelLabel="Yopish"
        onConfirm={async () => {
          if (cancel) onChange(await api.decideCoursePayment(crm.courseId, cancel.id, "void"))
        }}
      />
    </>
  )
}
