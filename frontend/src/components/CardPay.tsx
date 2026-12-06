import { useRef, useState } from "react"
import { Camera, Check, Copy, Hourglass } from "lucide-react"
import { Sheet } from "@/components/ui/modal"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { haptic } from "@/lib/telegram"
import type { CardInfo, Order } from "@/lib/types"

const fmtCard = (n: string) => n.replace(/\D/g, "").replace(/(.{4})/g, "$1 ").trim()
const sum = (n: number) => new Intl.NumberFormat("uz-UZ").format(n).replace(/,/g, " ") + " so'm"

/**
 * Kartaga qo'lda to'lov: rekvizit → o'tkazma → chek rasmini yuklash.
 * Admin tasdiqlagach obuna avtomatik yoqiladi (Payme/Click tez orada).
 */
export function CardPaySheet({
  order,
  card,
  onClose,
  onSent,
}: {
  order: Order | null
  card?: CardInfo
  onClose: () => void
  onSent: (o: Order) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const sent = !!order?.receiptAt && order.status === "pending"

  const copy = () => {
    if (!card) return
    void navigator.clipboard?.writeText(card.number.replace(/\D/g, ""))
    haptic.success()
    toast.success("Karta raqami nusxalandi")
  }

  const send = async () => {
    if (!order || !file) return
    setBusy(true)
    try {
      const o = await api.uploadReceipt(order.id, file)
      haptic.success()
      toast.success("Chek yuborildi", "Tasdiqlanishi bilan obuna yoqiladi")
      setFile(null)
      onSent(o)
      onClose()
    } catch (e: any) {
      toast.error("Chekni yuborib bo'lmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={!!order} onClose={onClose} title="Kartaga to'lash">
      {order && card && (
        <div className="space-y-4 pb-3">
          <div className="rounded-2xl bg-pen p-4 text-primary-fg shadow-card">
            <p className="text-[13px] opacity-80">To'lov summasi</p>
            <p className="tabular text-[26px] font-bold tracking-[-0.02em]">{sum(order.amount)}</p>
            <button
              type="button"
              onClick={copy}
              className="tabular mt-3 flex w-full items-center justify-between gap-3 rounded-xl bg-white/15 px-3 py-2.5 text-left text-[19px] font-semibold tracking-[0.04em] active:scale-[0.99]"
            >
              <span className="min-w-0 truncate">{fmtCard(card.number)}</span>
              <Copy size={18} className="shrink-0 opacity-80" />
            </button>
            {card.holder && <p className="mt-2 text-[14px] opacity-90">{card.holder}</p>}
          </div>

          <ol className="space-y-2 text-[15px] leading-snug">
            <li className="flex gap-2.5">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-pen-soft text-[13px] font-bold text-pen">1</span>
              Yuqoridagi kartaga {sum(order.amount)} o'tkazing (Click, Payme yoki bank ilovasi orqali).
            </li>
            <li className="flex gap-2.5">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-pen-soft text-[13px] font-bold text-pen">2</span>
              Chekning skrinshotini shu yerga yuklang.
            </li>
            <li className="flex gap-2.5">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-pen-soft text-[13px] font-bold text-pen">3</span>
              Tekshirilgach obuna yoqiladi, bot sizga xabar beradi.
            </li>
          </ol>

          {sent && (
            <p className="flex items-center gap-2 rounded-2xl bg-warning/12 px-4 py-3 text-sm font-medium text-warning">
              <Hourglass size={17} /> Chek yuborilgan, tasdiqlanishi kutilmoqda. Xohlasangiz, boshqa chek yuklashingiz mumkin.
            </p>
          )}

          <input
            ref={input}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="flex w-full items-center gap-3 rounded-2xl border-2 border-dashed border-line px-4 py-4 text-left transition active:bg-raised"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-pen-soft text-pen">
              {file ? <Check size={19} /> : <Camera size={19} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{file ? file.name : "Chek skrinshotini tanlang"}</span>
              <span className="block text-[13px] text-hint">JPG yoki PNG, 8 MB gacha</span>
            </span>
          </button>

          <Button size="lg" disabled={!file} loading={busy} onClick={send}>
            Chekni yuborish
          </Button>
          <p className="text-center text-[13px] text-hint">Payme va Click orqali qulay to'lov tez orada qo'shiladi.</p>
        </div>
      )}
    </Sheet>
  )
}
