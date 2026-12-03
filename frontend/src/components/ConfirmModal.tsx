import { useState } from "react"
import { Sheet } from "@/components/ui/modal"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"

/**
 * Tasdiqlash oynasi. onConfirm Promise qaytarsa, tugma kutib turadi;
 * xatolik bo'lsa toast chiqadi va oyna ochiq qoladi.
 */
export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  text,
  confirmLabel = "Tasdiqlash",
  cancelLabel = "Bekor qilish",
  danger,
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void | Promise<unknown>
  title: string
  text: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      await onConfirm()
      onClose()
    } catch (e: any) {
      toast.error("Bajarib bo'lmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      title={title}
      description={text}
      footer={
        <>
          <Button size="lg" variant={danger ? "danger" : "primary"} loading={busy} onClick={run}>
            {confirmLabel}
          </Button>
          <Button size="lg" variant="quiet" disabled={busy} onClick={onClose}>
            {cancelLabel}
          </Button>
        </>
      }
    />
  )
}
