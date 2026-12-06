import { createContext, useContext, useEffect, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { useNavigate } from "react-router-dom"
import { ChevronLeft } from "lucide-react"
import { cn } from "@/lib/utils"
import { haptic, tgBackButton } from "@/lib/telegram"

/**
 * Asosiy bo'limlarda (Testlar, Guruhlar, Reyting...) sarlavha va tugmalar AppShell'ning
 * ixcham yuqori qatorida turadi: Screen o'z sarlavhasini chizmaydi, tugmalarini o'sha qatorga o'tkazadi.
 */
export const ShellSlot = createContext<HTMLElement | null>(null)

/** Telegram ichida tizimning "Orqaga" tugmasini, brauzerda o'zimiznikini ishlatamiz */
export function useBack(to?: string | true) {
  const navigate = useNavigate()
  const bb = tgBackButton()
  useEffect(() => {
    if (!to || !bb) return
    const go = () => (to === true ? navigate(-1) : navigate(to))
    bb.onClick(go)
    bb.show()
    return () => {
      bb.offClick(go)
      bb.hide()
    }
  }, [to, bb, navigate])
  return { native: !!bb, go: () => (to === true ? navigate(-1) : to && navigate(to)) }
}

export function Screen({
  title,
  subtitle,
  back,
  actions,
  bottom,
  children,
  className,
}: {
  title?: ReactNode
  subtitle?: ReactNode
  /** Orqaga qaytish manzili; true — tarix bo'yicha */
  back?: string | true
  actions?: ReactNode
  /** Pastda yopishib turadigan asosiy harakat(lar) */
  bottom?: ReactNode
  children: ReactNode
  className?: string
}) {
  const { native, go } = useBack(back)
  const slot = useContext(ShellSlot)
  // Ixcham rejim: sarlavha qatori AppShell'da
  if (slot && !back) {
    return (
      <div className={cn("mx-auto flex w-full max-w-[640px] flex-col", bottom && "pb-28")}>
        {actions && createPortal(actions, slot)}
        {subtitle && <p className="px-4 pb-3 pt-1 text-[14px] leading-snug text-hint">{subtitle}</p>}
        <div className={cn("flex flex-col gap-5 px-4 pb-6 pt-1", className)}>{children}</div>
        {bottom && (
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/90 backdrop-blur-xl">
            <div className="safe-bottom mx-auto flex max-w-[640px] flex-col gap-2 px-4 pt-3">{bottom}</div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className={cn("mx-auto flex w-full max-w-[640px] flex-col", bottom && "pb-28")}>
      {(title || actions || (back && !native)) && (
        <header className="px-4 pb-4 pt-4">
          {back && !native && (
            <button
              type="button"
              onClick={() => {
                haptic.tap()
                go()
              }}
              className="-ml-2 mb-1 flex h-9 items-center gap-0.5 rounded-full pl-1 pr-3 text-[15px] font-medium text-pen transition hover:bg-pen-soft"
            >
              <ChevronLeft size={22} />
              Orqaga
            </button>
          )}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              {title && (
                <h1 className="text-[28px] font-bold leading-[1.1] tracking-[-0.03em] text-balance">{title}</h1>
              )}
              {subtitle && <p className="mt-1.5 text-[15px] leading-snug text-hint">{subtitle}</p>}
            </div>
            {actions && <div className="flex shrink-0 items-center gap-2 pt-0.5">{actions}</div>}
          </div>
        </header>
      )}
      <div className={cn("flex flex-col gap-5 px-4 pb-6", className)}>{children}</div>

      {bottom && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/90 backdrop-blur-xl">
          <div className="safe-bottom mx-auto flex max-w-[640px] flex-col gap-2 px-4 pt-3">{bottom}</div>
        </div>
      )}
    </div>
  )
}
