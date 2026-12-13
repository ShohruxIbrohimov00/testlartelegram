import { useEffect, useState } from "react"
import { Copy, Plus, RefreshCw, Send, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/feedback"
import { Field, Input } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Tabs } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { cardText, dateText } from "@/lib/coursePay"
import { sum } from "@/lib/crm"
import { haptic, shareToChat } from "@/lib/telegram"
import type { CourseCrm, CoursePayment, PayCard } from "@/lib/types"

const fail = (title: string) => (e: unknown) => toast.error(title, (e as Error)?.message)

/** Bitta havola: bot orqali kurs kanali va guruhiga qo'shilish */
export function InviteSheet({ open, crm, onClose, onChange }: { open: boolean; crm: CourseCrm; onClose: () => void; onChange: (c: CourseCrm) => void }) {
  const [busy, setBusy] = useState(false)
  const call = async (body?: Parameters<typeof api.courseInvite>[1]) => {
    setBusy(true)
    try {
      onChange(await api.courseInvite(crm.courseId, body))
    } catch (e) {
      fail("Havola olinmadi")(e)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (open) void call()
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const both = crm.chats.length > 1
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(crm.link ?? "")
      haptic.success()
      toast.success("Havola nusxalandi")
    } catch {
      toast.error("Nusxalab bo'lmadi", "Havolani qo'lda belgilab oling")
    }
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="O'quvchi qo'shish"
      description={
        both
          ? "Havolani tarqating. O'quvchi botni ochadi va kanal bilan guruhga qo'shilish tugmalarini oladi."
          : "Havolani tarqating. O'quvchi botni ochadi va qo'shilish tugmasini oladi."
      }
    >
      <div className="space-y-4 pb-3">
        {crm.link ? (
          <>
            <p className="select-all break-all rounded-2xl bg-raised px-4 py-3 text-[15px] font-medium">{crm.link}</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={copy}>
                <Copy size={17} /> Nusxalash
              </Button>
              <Button onClick={() => shareToChat(crm.link!, `«${crm.title}» kursiga qo'shiling`)}>
                <Send size={17} /> Ulashish
              </Button>
            </div>
            <div className="flex items-center gap-3 rounded-2xl bg-raised px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">So'rovlarni o'zim tasdiqlayman</p>
                <p className="text-[13px] leading-snug text-hint">O'chiq bo'lsa, havola bilan kelgan hamma darrov qabul qilinadi</p>
              </div>
              <Switch label="So'rovlarni o'zim tasdiqlayman" checked={crm.policy === "manual"} disabled={busy} onChange={(on) => call({ policy: on ? "manual" : "auto" })} />
            </div>
            <Button variant="ghost" className="w-full" disabled={busy} onClick={() => call({ rotate: true })}>
              <RefreshCw size={16} /> Yangi havola olish
            </Button>
            <p className="px-1 text-center text-[13px] text-hint">Yangisini olsangiz, eski havola ishlamay qoladi.</p>
          </>
        ) : (
          busy && (
            <div className="grid place-items-center py-8 text-pen">
              <Spinner size={26} />
            </div>
          )
        )}
        {crm.warnings?.map((w) => (
          <Callout key={w} tone="warning">
            {w}
          </Callout>
        ))}
      </div>
    </Sheet>
  )
}

/** Narx va kartalar: bir marta sozlanadi */
export function PaySetupSheet({ open, crm, onClose, onChange }: { open: boolean; crm: CourseCrm; onClose: () => void; onChange: (c: CourseCrm) => void }) {
  const [price, setPrice] = useState("")
  const [monthly, setMonthly] = useState(true)
  const [cards, setCards] = useState<PayCard[]>([])
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    const p = crm.pay
    setPrice(p?.price ? String(p.price) : "")
    setMonthly(p?.monthly ?? true)
    setCards(p?.cards.length ? p.cards : [{ number: "", holder: "" }])
    setNote(p?.note ?? "")
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const edit = (i: number, patch: Partial<PayCard>) => setCards((l) => l.map((c, n) => (n === i ? { ...c, ...patch } : c)))
  const save = async (sumValue: number) => {
    setBusy(true)
    try {
      onChange(await api.setCoursePay(crm.courseId, { price: sumValue, monthly, cards, note }))
      haptic.success()
      toast.success(sumValue ? "To'lov sozlandi" : "To'lov o'chirildi")
      onClose()
    } catch (e) {
      fail("Saqlanmadi")(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Kurs to'lovi"
      description="Pul to'g'ridan-to'g'ri sizning kartangizga tushadi. O'quvchi chekini yuklaydi, siz tasdiqlaysiz."
      footer={
        <Button size="lg" loading={busy} disabled={!Number(price)} onClick={() => save(Number(price))}>
          Saqlash
        </Button>
      }
    >
      <div className="space-y-4 pb-4">
        <Tabs
          value={monthly ? "month" : "once"}
          onChange={(v) => setMonthly(v === "month")}
          items={[
            { value: "month", label: "Har oy" },
            { value: "once", label: "Bir marta" },
          ]}
        />
        <Field label={monthly ? "Bir oylik narx, so'm" : "Kurs narxi, so'm"}>
          <Input
            inputMode="numeric"
            placeholder="300 000"
            value={price ? Number(price).toLocaleString("ru-RU") : ""}
            onChange={(e) => setPrice(e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 9))}
          />
        </Field>
        {cards.map((c, i) => (
          <Field
            key={i}
            label={cards.length > 1 ? `${i + 1}-karta` : "Karta"}
            action={
              cards.length > 1 && (
                <Button size="icon-sm" variant="ghost" aria-label="Kartani olib tashlash" onClick={() => setCards((l) => l.filter((_, n) => n !== i))}>
                  <Trash2 size={16} />
                </Button>
              )
            }
          >
            <div className="space-y-2">
              <Input inputMode="numeric" aria-label="Karta raqami" placeholder="8600 0000 0000 0000" value={cardText(c.number)} onChange={(e) => edit(i, { number: e.target.value.replace(/\D/g, "").slice(0, 16) })} />
              <Input aria-label="Karta egasi" placeholder="Karta egasining ismi" maxLength={60} value={c.holder} onChange={(e) => edit(i, { holder: e.target.value })} />
            </div>
          </Field>
        ))}
        {cards.length < 4 && (
          <Button variant="ghost" className="w-full" onClick={() => setCards((l) => [...l, { number: "", holder: "" }])}>
            <Plus size={17} /> Yana karta qo'shish
          </Button>
        )}
        <Field label="Izoh (ixtiyoriy)">
          <Textarea maxLength={300} placeholder="Masalan: to'lov har oyning 5-sanasigacha" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {!!crm.pay?.price && (
          <Button variant="ghost" className="w-full text-danger" disabled={busy} onClick={() => save(0)}>
            To'lovni o'chirish
          </Button>
        )}
      </div>
    </Sheet>
  )
}

/** Chek rasmi va qaror */
export function ReceiptSheet({ courseId, payment, onClose, onChange }: { courseId: string; payment: CoursePayment | null; onClose: () => void; onChange: (c: CourseCrm) => void }) {
  const [url, setUrl] = useState("")
  const [failed, setFailed] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState("")
  const pid = payment?.id
  useEffect(() => {
    setUrl("")
    setFailed(false)
    setNote(null)
    if (!pid) return
    let live = true
    let made = ""
    api
      .courseReceiptUrl(courseId, pid)
      .then((u) => {
        made = u
        if (live) setUrl(u)
        else URL.revokeObjectURL(u)
      })
      .catch(() => live && setFailed(true))
    return () => {
      live = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [courseId, pid])
  const decide = async (action: "approve" | "reject") => {
    if (!pid) return
    setBusy(action)
    try {
      onChange(await api.decideCoursePayment(courseId, pid, action, note ?? ""))
      haptic.success()
      toast.success(action === "approve" ? "To'lov tasdiqlandi" : "Chek rad etildi", "O'quvchiga xabar yuborildi")
      onClose()
    } catch (e) {
      fail("Bajarib bo'lmadi")(e)
    } finally {
      setBusy("")
    }
  }
  return (
    <Sheet
      open={!!payment}
      onClose={onClose}
      title={payment?.name}
      description={payment ? `${sum(payment.amount)} · ${dateText(payment.createdAt)}` : undefined}
      footer={
        payment?.status === "pending" &&
        (note === null ? (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="danger-soft" onClick={() => setNote("")}>
              Rad etish
            </Button>
            <Button loading={busy === "approve"} onClick={() => decide("approve")}>
              Tasdiqlash
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <Input autoFocus placeholder="Sababi (ixtiyoriy)" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="grid grid-cols-2 gap-2">
              <Button variant="quiet" onClick={() => setNote(null)}>
                Orqaga
              </Button>
              <Button variant="danger" loading={busy === "reject"} onClick={() => decide("reject")}>
                Rad etish
              </Button>
            </div>
          </div>
        ))
      }
    >
      <div className="pb-3">
        {url ? (
          <img src={url} alt="To'lov cheki" className="mx-auto max-h-[60vh] rounded-2xl object-contain" />
        ) : failed ? (
          <Callout tone="danger">Chek rasmi ochilmadi.</Callout>
        ) : (
          <div className="grid h-48 place-items-center text-pen">
            <Spinner size={26} />
          </div>
        )}
        {payment?.status === "pending" && <p className="mt-3 text-center text-[13px] text-hint">Pul kartangizga tushganini tekshirib, keyin tasdiqlang.</p>}
      </div>
    </Sheet>
  )
}
