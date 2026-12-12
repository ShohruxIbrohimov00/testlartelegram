import * as React from "react"
import { ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"

/** Oddiy oq varaq */
export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-card bg-card p-4 shadow-card", className)} {...props} />
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn("text-[17px] font-semibold leading-snug tracking-[-0.01em]", className)} {...props} />
}

export function CardText({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-sm text-hint", className)} {...props} />
}

/**
 * Telegram uslubidagi guruhlangan ro'yxat:
 * tepada kichik sarlavha, ichida qatorlar, pastda izoh.
 */
export function Section({
  title,
  action,
  footer,
  className,
  ranked,
  cols,
  children,
}: {
  /** Ichida Row'dan boshqa qator bo'lsa ham ustunlarga bo'lish */
  cols?: boolean
  /** Reyting: keng ekranda ustun bo'ylab yuqoridan pastga (1, 2, 3 ketma-ket) */
  ranked?: boolean
  title?: React.ReactNode
  action?: React.ReactNode
  footer?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  // Faqat qatorlardan iborat ro'yxat keng ustunda 2–3 ga bo'linadi (index.css: rows-grid)
  const items = React.Children.toArray(children)
  const list = cols ||
    items.length > 3 && items.every((c) => React.isValidElement(c) && c.type === Row)
  return (
    <section className={cn("space-y-2", className)}>
      {(title || action) && (
        <div className="flex items-end justify-between gap-3 px-1">
          {title && <h2 className="text-[13px] font-semibold text-hint">{title}</h2>}
          {action}
        </div>
      )}
      <div className={cn("overflow-hidden rounded-card bg-card shadow-card", list && (ranked ? "rows-cols" : "rows-grid"))}>{children}</div>
      {footer && <p className="px-1 text-[13px] leading-snug text-hint">{footer}</p>}
    </section>
  )
}

export function Row({
  leading,
  title,
  subtitle,
  trailing,
  onClick,
  chevron,
  className,
  highlight,
}: {
  leading?: React.ReactNode
  title: React.ReactNode
  subtitle?: React.ReactNode
  trailing?: React.ReactNode
  onClick?: () => void
  chevron?: boolean
  className?: string
  highlight?: boolean
}) {
  const Comp = onClick ? "button" : "div"
  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={
        onClick
          ? () => {
              haptic.select()
              onClick()
            }
          : undefined
      }
      className={cn(
        "relative flex w-full items-center gap-3 px-4 py-3 text-left",
        "[&:not(:last-child)]:after:absolute [&:not(:last-child)]:after:inset-x-0 [&:not(:last-child)]:after:bottom-0 [&:not(:last-child)]:after:h-px [&:not(:last-child)]:after:bg-line",
        leading ? "[&:not(:last-child)]:after:left-[64px]" : "[&:not(:last-child)]:after:left-4",
        onClick && "transition-colors active:bg-raised hover:bg-raised/60",
        highlight && "bg-pen-soft hover:bg-pen-soft active:bg-pen-soft",
        className,
      )}
    >
      {leading && <div className="shrink-0">{leading}</div>}
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{title}</div>
        {subtitle && <div className="truncate text-[13px] text-hint">{subtitle}</div>}
      </div>
      {trailing && <div className="shrink-0 text-right">{trailing}</div>}
      {chevron && <ChevronRight size={18} className="shrink-0 text-hint/70" />}
    </Comp>
  )
}

/** Bir kartada bir nechta ko'rsatkich: ingichka chiziq bilan bo'lingan */
export function StatStrip({
  items,
  className,
}: {
  items: { label: string; value: React.ReactNode; tone?: "pen" | "green" | "amber" | "red" }[]
  className?: string
}) {
  const tone = { pen: "text-pen", green: "text-success", amber: "text-warning", red: "text-danger" }
  return (
    <div
      className={cn("grid divide-x divide-line rounded-card bg-card py-3.5 shadow-card", className)}
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      {items.map((it) => (
        <div key={it.label} className="min-w-0 px-3 text-center">
          <div className={cn("tabular text-[22px] font-bold leading-tight tracking-[-0.02em]", it.tone && tone[it.tone])}>
            {it.value}
          </div>
          <div className="mt-0.5 truncate text-xs text-hint">{it.label}</div>
        </div>
      ))}
    </div>
  )
}

const PROMO_TONE = {
  pen: "bg-pen-soft text-pen",
  green: "bg-success/12 text-success",
  amber: "bg-warning/12 text-warning",
  red: "bg-danger/10 text-danger",
  violet: "bg-[#8b5cf6]/12 text-[#7c3aed] dark:text-[#a78bfa]",
} as const

/**
 * Tinch taklif/havola qatori: oq karta, rangli belgi, sarlavha va izoh.
 * Baqiroq gradient bannerlar o'rniga — sahifani shovqinsiz qoldiradi.
 */
export function PromoRow({
  icon,
  title,
  text,
  tone = "pen",
  trailing,
  onClick,
  disabled,
  className,
}: {
  icon: React.ReactNode
  title: React.ReactNode
  text?: React.ReactNode
  tone?: keyof typeof PROMO_TONE
  trailing?: React.ReactNode
  onClick?: () => void
  disabled?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        haptic.tap()
        onClick?.()
      }}
      className={cn(
        "group flex w-full items-center gap-3 rounded-card bg-card p-3.5 text-left shadow-card transition-[transform,background-color] duration-150 hover:bg-raised/50 active:scale-[0.99] disabled:opacity-60",
        className,
      )}
    >
      <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-[14px]", PROMO_TONE[tone])}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-tight tracking-[-0.01em]">{title}</span>
        {text && <span className="mt-0.5 block text-[13px] leading-snug text-hint">{text}</span>}
      </span>
      {trailing ?? <ChevronRight size={18} className="shrink-0 text-hint/70 transition-transform group-hover:translate-x-0.5" />}
    </button>
  )
}
