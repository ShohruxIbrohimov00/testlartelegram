import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton rounded-xl", className)} />
}

/** Ro'yxat yuklanayotganda ko'rsatiladigan qatorlar */
export function ListSkeleton({ rows = 5, avatar = true }: { rows?: number; avatar?: boolean }) {
  return (
    <div className="overflow-hidden rounded-card bg-card shadow-card" aria-busy>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3.5">
          {avatar && <Skeleton className="h-10 w-10 rounded-full" />}
          <div className="flex-1 space-y-2">
            <Skeleton className={cn("h-3.5", ["w-2/3", "w-1/2", "w-3/5"][i % 3])} />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-5 w-10" />
        </div>
      ))}
    </div>
  )
}

export function PageSkeleton() {
  return (
    <div className="space-y-4" aria-busy>
      <Skeleton className="h-[74px] rounded-card" />
      <ListSkeleton rows={4} />
    </div>
  )
}

/** Bo'sh holat: nima bo'lganini va keyin nima qilishni aytadi */
export function EmptyState({
  icon,
  title,
  text,
  action,
  className,
}: {
  icon?: ReactNode
  title: string
  text?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn("flex flex-col items-center rounded-card bg-card px-6 py-10 text-center shadow-card", className)}>
      {icon && <div className="mb-4 grid h-14 w-14 place-items-center rounded-full bg-pen-soft text-pen">{icon}</div>}
      <p className="text-[17px] font-semibold">{title}</p>
      {text && <p className="mt-1.5 max-w-[32ch] text-sm leading-relaxed text-hint">{text}</p>}
      {action && <div className="mt-5 flex w-full max-w-[280px] flex-col gap-2">{action}</div>}
    </div>
  )
}

/** Ma'lumot / ogohlantirish qutisi */
export function Callout({
  icon,
  tone = "info",
  children,
  action,
  className,
}: {
  icon?: ReactNode
  tone?: "info" | "warning" | "danger" | "success"
  children: ReactNode
  action?: ReactNode
  className?: string
}) {
  const t = {
    info: "bg-pen-soft text-pen",
    warning: "bg-warning/12 text-warning",
    danger: "bg-danger/10 text-danger",
    success: "bg-success/10 text-success",
  }[tone]
  return (
    <div className={cn("flex items-start gap-3 rounded-2xl px-4 py-3", t, className)}>
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0 flex-1 text-sm leading-snug font-medium">{children}</div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  )
}
