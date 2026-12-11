import { useEffect, useId, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { AnimatePresence, m as motion, useDragControls, useReducedMotion } from "motion/react"
import { X } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * Pastdan chiqadigan varaq (telefon) yoki markazdagi oyna (keng ekran).
 * Pastga surib yopish mumkin.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  wide,
  className,
}: {
  open: boolean
  onClose: () => void
  title?: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  wide?: boolean
  className?: string
}) {
  const id = useId()
  const reduce = useReducedMotion()
  const controls = useDragControls()

  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", h)
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      window.removeEventListener("keydown", h)
      document.body.style.overflow = prev
    }
  }, [open, onClose])

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <div className="absolute inset-0 bg-overlay backdrop-blur-[2px]" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? id : undefined}
            className={cn(
              "relative flex max-h-[92dvh] w-full flex-col rounded-t-[28px] bg-card shadow-float sm:rounded-[28px]",
              wide ? "sm:max-w-2xl" : "sm:max-w-[440px]",
              className,
            )}
            initial={reduce ? { opacity: 0 } : { y: "100%" }}
            animate={reduce ? { opacity: 1 } : { y: 0 }}
            exit={reduce ? { opacity: 0 } : { y: "100%" }}
            transition={{ type: "spring", stiffness: 420, damping: 40 }}
            drag={reduce ? false : "y"}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            dragListener={false}
            dragControls={controls}
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 600) onClose()
            }}
          >
            {/* Surish dastagi */}
            <div
              className="flex shrink-0 cursor-grab touch-none justify-center pb-1 pt-2.5 active:cursor-grabbing sm:hidden"
              onPointerDown={(e) => controls.start(e)}
            >
              <span className="h-1.5 w-10 rounded-full bg-hint/30" />
            </div>

            {(title || description) && (
              <div className="flex shrink-0 items-start gap-3 px-5 pb-2 pt-2 sm:pt-5">
                <div className="min-w-0 flex-1">
                  {title && (
                    <h2 id={id} className="text-[19px] font-bold leading-snug tracking-[-0.015em]">
                      {title}
                    </h2>
                  )}
                  {description && <p className="mt-1 text-[15px] leading-snug text-hint">{description}</p>}
                </div>
                <button
                  type="button"
                  aria-label="Yopish"
                  onClick={onClose}
                  className="-mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-raised text-hint transition hover:text-ink"
                >
                  <X size={17} />
                </button>
              </div>
            )}

            {children && <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-2">{children}</div>}

            {footer && <div className="safe-bottom flex shrink-0 flex-col gap-2 px-5 pt-3">{footer}</div>}
            {!footer && <div className="safe-bottom shrink-0" />}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/** Eski nom — sahifalar uchun */
export const Modal = Sheet
