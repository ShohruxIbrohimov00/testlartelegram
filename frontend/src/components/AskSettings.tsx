import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Sheet } from "@/components/ui/modal"
import { ChoiceChips } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { haptic } from "@/lib/telegram"

/** Backend askThreshold jadvali bilan bir xil */
export function autoAskNeed(n: number) {
  const pct = (p: number) => Math.ceil((n * p) / 100)
  if (n > 40) return 11
  if (n > 30) return pct(25)
  if (n > 20) return pct(30)
  if (n >= 10) return pct(40)
  if (n < 1) return 1
  return pct(50)
}

/** Guruh sozlamasi bo'yicha nechta so'rov kerak. 0 — o'quvchilar so'rovi o'chirilgan. */
export function askNeed(pct: number, n: number) {
  if (pct < 0) return 0
  if (pct === 0) return autoAskNeed(n)
  return Math.max(1, Math.ceil((n * Math.min(pct, 100)) / 100))
}

export function askLabel(pct: number, n: number) {
  const need = askNeed(pct, n)
  if (need === 0) return "Faqat admin boshlaydi"
  return `${pct === 0 ? "Avtomatik" : `${pct}%`} — ${need} kishi so'rasa`
}

const OPTIONS = [0, 10, 20, 30, 40, 50, 75, 100, -1]
const optLabel = (v: number) => (v === 0 ? "Avtomatik" : v < 0 ? "O'chirilgan" : `${v}%`)

/** /test_ishlaylik chegarasini guruh admini tanlaydi */
export function AskSettingsSheet({
  groupId,
  students,
  value,
  open,
  onClose,
  onSaved,
}: {
  groupId: string
  students: number
  value: number
  open: boolean
  onClose: () => void
  onSaved: (pct: number) => void
}) {
  const [pct, setPct] = useState(value)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) setPct(value)
  }, [open, value])

  const options = OPTIONS.includes(value) ? OPTIONS : [...OPTIONS.slice(0, -1), value, -1]
  const need = askNeed(pct, students)

  const submit = async () => {
    setBusy(true)
    try {
      await api.setGroupSettings(groupId, { askPct: pct })
      haptic.success()
      toast.success("Saqlandi", askLabel(pct, students))
      onSaved(pct)
      onClose()
    } catch (e: any) {
      toast.error("Saqlab bo'lmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      title="/test_ishlaylik chegarasi"
      description="O'quvchilar guruhda /test_ishlaylik yozadi. Belgilangan ulushdagi o'quvchi so'rasa, bot kutubxonadagi testlardan ovoz berish ochadi va g'olib test jonli musobaqa bo'lib boshlanadi."
      footer={
        <Button size="lg" disabled={pct === value} loading={busy} onClick={submit}>
          Saqlash
        </Button>
      }
    >
      <div className="space-y-4 pb-3">
        <ChoiceChips options={options} value={pct} onChange={setPct} render={optLabel} />
        <div className="rounded-2xl bg-raised p-4 text-sm">
          {need === 0 ? (
            <>O'quvchilar so'rovi hisobga olinmaydi — musobaqani faqat admin /test_ishlaylik bilan boshlaydi.</>
          ) : (
            <>
              Guruhda <b className="tabular">{students}</b> o'quvchi — <b className="tabular">{need}</b> kishi so'rasa ovoz
              berish boshlanadi.
              {pct === 0 && (
                <div className="mt-1 text-hint">Avtomatik: kichik guruhda 50%, katta guruhda kamroq (40 dan ortiqda 11 kishi).</div>
              )}
            </>
          )}
        </div>
      </div>
    </Sheet>
  )
}
