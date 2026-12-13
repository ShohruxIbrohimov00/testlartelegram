import { useCallback, useEffect, useRef, useState } from "react"
import { useParams, useSearchParams } from "react-router-dom"
import { Camera, Check, CheckCircle2, Copy, CreditCard, Hourglass, SearchX, XCircle } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { Callout, EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Pill } from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { PAY_STATUS, cardText, dateText } from "@/lib/coursePay"
import { sum } from "@/lib/crm"
import { haptic } from "@/lib/telegram"
import type { MyCoursePay } from "@/lib/types"

/** /course/:id/pay — o'quvchi kursga to'laydi: karta raqami, o'tkazma, chek rasmi */
export function CoursePayPage() {
  const { id = "" } = useParams()
  const [params] = useSearchParams()
  const child = params.get("student") ?? undefined // ota-ona farzandi uchun to'laydi
  const [data, setData] = useState<MyCoursePay | null>(null)
  const [error, setError] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState("")
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const load = useCallback(() => {
    api
      .getMyCoursePay(id, child)
      .then(setData)
      .catch((e) => setError((e as Error).message))
  }, [id, child])
  useEffect(load, [load])
  useEffect(() => {
    if (!file) return setPreview("")
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const back = child ? undefined : `/course/${id}`
  if (error || (data && !data.pay?.price))
    return (
      <Screen back={back} title="Kurs to'lovi">
        <EmptyState icon={<SearchX size={24} />} title={error ? "Sahifa ochilmadi" : "To'lov yoqilmagan"} text={error || "O'qituvchi bu kurs uchun narx belgilamagan."} />
      </Screen>
    )
  if (!data?.pay)
    return (
      <Screen back={back} title="Kurs to'lovi">
        <PageSkeleton />
      </Screen>
    )

  const { pay, state, payments } = data
  const rejected = payments[0]?.status === "rejected" ? payments[0] : null
  const done = state.state === "paid" && !pay.monthly

  const copy = async (n: string) => {
    try {
      await navigator.clipboard.writeText(n)
      haptic.success()
      toast.success("Karta raqami nusxalandi")
    } catch {
      toast.error("Nusxalab bo'lmadi", "Raqamni qo'lda ko'chiring")
    }
  }
  const send = async () => {
    if (!file) return
    setBusy(true)
    try {
      setData(await api.sendCourseReceipt(id, file, child))
      setFile(null)
      if (input.current) input.current.value = ""
      haptic.success()
      toast.success("Chek yuborildi", "O'qituvchi tekshirgach, bot xabar beradi")
    } catch (e) {
      toast.error("Chek yuborilmadi", (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen
      back={back}
      title="Kurs to'lovi"
      subtitle={child && data.student ? `${data.student} · ${data.title}` : data.title}
      aside={
        payments.length > 0 && (
          <Section title="To'lovlar">
            {payments.map((p) => (
              <Row
                key={p.id}
                title={sum(p.amount)}
                subtitle={`${dateText(p.createdAt)}${p.status === "paid" && p.until ? ` · ${dateText(p.until)} gacha` : ""}${p.note ? ` · ${p.note}` : ""}`}
                trailing={<Pill tone={PAY_STATUS[p.status].tone}>{PAY_STATUS[p.status].label}</Pill>}
              />
            ))}
          </Section>
        )
      }
    >
      {state.wait ? (
        <Callout tone="warning" icon={<Hourglass size={18} />}>
          Chekingiz yuborilgan, o'qituvchi tekshirmoqda. Xato rasm yuborgan bo'lsangiz, yangisini yuklang: eskisining o'rniga o'tadi.
        </Callout>
      ) : state.state === "paid" ? (
        <Callout tone="success" icon={<CheckCircle2 size={18} />}>
          {state.until ? `${dateText(state.until)} gacha to'langan. Keyingi oyga oldindan to'lasangiz, muddat shu kundan uzayadi.` : "Kurs to'langan. Rahmat!"}
        </Callout>
      ) : (
        rejected && (
          <Callout tone="danger" icon={<XCircle size={18} />}>
            Oxirgi chek qabul qilinmadi{rejected.note ? `: ${rejected.note}` : "."} To'g'ri chekni qayta yuklang.
          </Callout>
        )
      )}

      {!done && (
        <div className="grid items-start gap-5 xl:grid-cols-2">
          <section className="rounded-card bg-pen p-5 text-primary-fg shadow-card">
            <p className="text-[14px] opacity-85">{pay.monthly ? "Bir oy uchun" : "Kurs uchun"}</p>
            <p className="tabular text-[30px] font-bold tracking-[-0.02em]">{sum(pay.price)}</p>
            <div className="mt-4 space-y-2">
              {pay.cards.map((c) => (
                <button
                  key={c.number}
                  type="button"
                  aria-label="Karta raqamini nusxalash"
                  onClick={() => copy(c.number)}
                  className="flex w-full items-center gap-3 rounded-2xl bg-white/15 px-4 py-3 text-left transition hover:bg-white/20 active:scale-[0.99]"
                >
                  <CreditCard size={20} className="shrink-0 opacity-85" />
                  <span className="min-w-0 flex-1">
                    <span className="tabular block whitespace-nowrap text-[17px] font-semibold tracking-[0.02em]">{cardText(c.number)}</span>
                    <span className="block truncate text-[13px] opacity-85">{c.holder}</span>
                  </span>
                  <Copy size={18} className="shrink-0 opacity-85" />
                </button>
              ))}
            </div>
            {pay.note && <p className="mt-3 whitespace-pre-line text-[14px] leading-snug opacity-90">{pay.note}</p>}
          </section>

          <section className="space-y-4 rounded-card bg-card p-5 shadow-card">
            <p className="text-[15px] leading-snug">
              Pulni kartaga o'tkazing (Click, Payme yoki bank ilovasi orqali), keyin chekning rasmini shu yerga yuklang.
            </p>
            <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <button
              type="button"
              onClick={() => input.current?.click()}
              className="flex w-full items-center gap-3 rounded-2xl border-2 border-dashed border-ink/15 px-4 py-4 text-left transition hover:bg-raised/60 active:bg-raised"
            >
              {preview ? (
                <img src={preview} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
              ) : (
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-pen-soft text-pen">
                  <Camera size={20} />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{file ? file.name : "Chek rasmini tanlang"}</span>
                <span className="block text-[13px] text-hint">{file ? "Boshqasini tanlash uchun bosing" : "JPG yoki PNG, 8 MB gacha"}</span>
              </span>
              {file && <Check size={20} className="shrink-0 text-success" />}
            </button>
            <Button size="lg" disabled={!file} loading={busy} onClick={send}>
              Chekni yuborish
            </Button>
          </section>
        </div>
      )}
    </Screen>
  )
}
