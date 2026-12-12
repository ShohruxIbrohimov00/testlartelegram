import { createContext, useContext, useEffect, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { useNavigate } from "react-router-dom"
import { ChevronLeft } from "lucide-react"
import { cn } from "@/lib/utils"
import { goBack } from "@/lib/nav"
import { haptic, tgBackButton } from "@/lib/telegram"

/**
 * Asosiy bo'limlarda (Testlar, Guruhlar, Reyting...) sarlavha va tugmalar AppShell'ning
 * ixcham yuqori qatorida turadi: Screen o'z sarlavhasini chizmaydi, tugmalarini o'sha qatorga o'tkazadi.
 */
export const ShellSlot = createContext<HTMLElement | null>(null)

/**
 * Telegram ichida tizimning "Orqaga" tugmasini, brauzerda o'zimiznikini ishlatamiz.
 * to — zaxira manzil: ilova ichidan kelgan odam kelgan joyiga qaytadi (lib/nav.ts).
 */
export function useBack(to?: string | true) {
  const navigate = useNavigate()
  const bb = tgBackButton()
  useEffect(() => {
    if (!to || !bb) return
    const go = () => goBack(navigate, to)
    bb.onClick(go)
    bb.show()
    return () => {
      bb.offClick(go)
      bb.hide()
    }
  }, [to, bb, navigate])
  return { native: !!bb, go: () => to && goBack(navigate, to) }
}

export function Screen({
  title,
  subtitle,
  back,
  actions,
  bottom,
  children,
  className,
  aside,
  asideFirst,
  board,
  wide,
}: {
  /** Kompyuterda keng ish maydoni (CRM, jadval sahifalari): --page-w-wide */
  wide?: boolean
  /** Telefonda aside kontentdan oldin turadi */
  asideFirst?: boolean
  /** Kompyuterda bo'limlar 2–3 ustunga taqsimlanadi (to'liq kenglikdagisi — span-all) */
  board?: boolean
  /** Kompyuterda o'ng tomonda yopishib turadigan ustun (telefonda — kontent ostida) */
  aside?: ReactNode
  title?: ReactNode
  subtitle?: ReactNode
  /** Tarix bo'lmasa qaytiladigan manzil */
  back?: string | true
  actions?: ReactNode
  /** Pastda yopishib turadigan asosiy harakat(lar) */
  bottom?: ReactNode
  children: ReactNode
  className?: string
}) {
  const { native, go } = useBack(back)
  const slot = useContext(ShellSlot)
  const width = wide ? "max-w-[640px] md:max-w-[var(--page-w-wide)]" : "max-w-[640px] md:max-w-[var(--page-w)]"
  const bar = bottom && (
    <div className="fixed bottom-0 left-[var(--side-w,0px)] right-0 z-30 border-t border-line bg-card/90 backdrop-blur-xl">
      <div className={cn("safe-bottom mx-auto flex flex-col gap-2 px-4 pt-3 md:flex-row md:items-center md:justify-end md:px-8 md:pb-3 2xl:px-10 md:[&>button]:w-auto md:[&>button]:min-w-[240px] md:[&>div]:min-w-[440px]", width)}>
        {bottom}
      </div>
    </div>
  )
  const content = (cls?: string) =>
    aside ? (
      <div className={cn("flex flex-col gap-5 px-4 pb-6 md:px-8 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-6 2xl:grid-cols-[minmax(0,1fr)_400px] 2xl:gap-8 2xl:px-10", cls)}>
        <div className={cn("page-col flex min-w-0 flex-col gap-5", board && "board", className)}>{children}</div>
        <div className={cn("page-aside flex min-w-0 flex-col gap-5 lg:sticky lg:top-6", asideFirst && "order-first lg:order-none")}>{aside}</div>
      </div>
    ) : (
      <div className={cn("px-4 pb-6 md:px-8 2xl:px-10", cls)}>
        <div className={cn("page-col flex flex-col gap-5", board && "board", className)}>{children}</div>
      </div>
    )
  // Ixcham rejim: sarlavha qatori AppShell'da
  if (slot && !back) {
    return (
      <div className={cn("mx-auto flex w-full flex-col", width, bottom && "pb-28")}>
        {actions && createPortal(actions, slot)}
        {subtitle && <p className="px-4 pb-3 pt-1 text-[14px] leading-snug text-hint md:px-8 md:text-[15px] 2xl:px-10">{subtitle}</p>}
        {content("pt-1")}
        {bar}
      </div>
    )
  }

  return (
    <div className={cn("mx-auto flex w-full flex-col", width, bottom && "pb-28")}>
      {(title || actions || (back && !native)) && (
        <header className="px-4 pb-4 pt-4 md:px-8 md:pb-6 md:pt-7 2xl:px-10">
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
                <h1 className="text-[28px] font-bold leading-[1.1] tracking-[-0.03em] text-balance md:text-[32px]">{title}</h1>
              )}
              {subtitle && <p className="mt-1.5 text-[15px] leading-snug text-hint">{subtitle}</p>}
            </div>
            {actions && <div className="flex shrink-0 items-center gap-2 pt-0.5">{actions}</div>}
          </div>
        </header>
      )}
      {content()}
      {bar}
    </div>
  )
}
