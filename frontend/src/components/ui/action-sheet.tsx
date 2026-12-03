import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"
import { Sheet } from "./modal"

export interface Action {
  label: string
  icon?: ReactNode
  onSelect: () => void
  danger?: boolean
  hidden?: boolean
}

/** "Yana" menyusi: pastdan chiqadigan harakatlar ro'yxati */
export function ActionSheet({
  open,
  onClose,
  title,
  actions,
}: {
  open: boolean
  onClose: () => void
  title?: string
  actions: Action[]
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="-mx-2 pb-2">
        {actions
          .filter((a) => !a.hidden)
          .map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={() => {
                haptic.tap()
                onClose()
                a.onSelect()
              }}
              className={cn(
                "flex w-full items-center gap-3.5 rounded-2xl px-3 py-3.5 text-left text-[16px] font-medium transition-colors active:bg-raised",
                a.danger ? "text-danger" : "text-ink",
              )}
            >
              {a.icon && (
                <span
                  className={cn(
                    "grid h-9 w-9 shrink-0 place-items-center rounded-full",
                    a.danger ? "bg-danger/10" : "bg-raised text-hint",
                  )}
                >
                  {a.icon}
                </span>
              )}
              {a.label}
            </button>
          ))}
      </div>
    </Sheet>
  )
}
