import { Modal } from "@/components/ui/modal"
import { Button } from "@/components/ui/button"

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  text,
  confirmLabel = "Tasdiqlash",
  danger,
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  title: string
  text: string
  confirmLabel?: string
  danger?: boolean
}) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <p className="text-hint">{text}</p>
      <div className="mt-5 flex flex-col gap-2">
        <Button
          size="lg"
          variant={danger ? "danger" : "primary"}
          onClick={() => {
            onConfirm()
            onClose()
          }}
        >
          {confirmLabel}
        </Button>
        <Button variant="outline" onClick={onClose}>
          Bekor qilish
        </Button>
      </div>
    </Modal>
  )
}