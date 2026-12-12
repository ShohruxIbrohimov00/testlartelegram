import * as React from "react"
import { ArrowDown, ArrowUp, ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"

export interface Column<T> {
  key: string
  label: React.ReactNode
  /** CSS grid ustun kengligi, masalan "minmax(0,1fr)" yoki "120px" */
  width: string
  align?: "left" | "right" | "center"
  render: (row: T, index: number) => React.ReactNode
  /** Berilsa — sarlavhani bosib shu ustun bo'yicha saralash mumkin */
  sortValue?: (row: T) => number | string
}

/**
 * Kompyuter uchun jadval: ustun sarlavhalari, bir xil to'r bo'yicha qatorlar, bosiladigan qator.
 * Telefonda ishlatilmaydi — u yerda Section/Row ro'yxati qoladi.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  highlight,
  className,
  footer,
}: {
  columns: Column<T>[]
  rows: T[]
  rowKey: (row: T) => string
  onRowClick?: (row: T) => void
  highlight?: (row: T) => boolean
  className?: string
  footer?: React.ReactNode
}) {
  const [sort, setSort] = React.useState<{ key: string; desc: boolean } | null>(null)
  const sorted = React.useMemo(() => {
    const col = sort && columns.find((c) => c.key === sort.key)
    if (!col?.sortValue) return rows
    const v = col.sortValue
    const out = [...rows].sort((a, b) => {
      const x = v(a)
      const y = v(b)
      return typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "uz")
    })
    return sort!.desc ? out.reverse() : out
  }, [rows, columns, sort])
  const toggle = (c: Column<T>) => {
    if (!c.sortValue) return
    // Birinchi bosish: sonlar — kattadan kichikka, matn — A dan Z ga; ikkinchisi — teskari; uchinchisi — asl tartib
    const firstDesc = typeof c.sortValue(rows[0] ?? ({} as T)) === "number"
    setSort((s) => (s?.key !== c.key ? { key: c.key, desc: firstDesc } : s.desc === firstDesc ? { key: c.key, desc: !firstDesc } : null))
  }
  const template = columns.map((c) => c.width).join(" ") + (onRowClick ? " 20px" : "")
  const align = (a?: Column<T>["align"]) => (a === "right" ? "text-right justify-self-end" : a === "center" ? "text-center justify-self-center" : "")
  return (
    <div className={cn("overflow-hidden rounded-card bg-card shadow-card", className)}>
      <div
        className="dt-row border-b border-line bg-raised/50 px-5 py-2.5 text-[12px] font-semibold uppercase tracking-[0.04em] text-hint"
        style={{ gridTemplateColumns: template }}
        role="row"
      >
        {columns.map((c) =>
          c.sortValue ? (
            <button
              key={c.key}
              type="button"
              role="columnheader"
              onClick={() => toggle(c)}
              className={cn(
                "flex min-w-0 items-center gap-1 uppercase transition-colors hover:text-ink",
                c.align === "right" && "justify-self-end",
                c.align === "center" && "justify-self-center",
                sort?.key === c.key && "text-pen",
              )}
            >
              <span className="truncate">{c.label}</span>
              {sort?.key === c.key && (sort.desc ? <ArrowDown size={13} /> : <ArrowUp size={13} />)}
            </button>
          ) : (
            <div key={c.key} className={cn("min-w-0 truncate", align(c.align))} role="columnheader">
              {c.label}
            </div>
          ),
        )}
        {onRowClick && <div />}
      </div>
      <div role="rowgroup">
        {sorted.map((r, i) => {
          const Comp = onRowClick ? "button" : "div"
          return (
            <Comp
              key={rowKey(r)}
              type={onRowClick ? "button" : undefined}
              role="row"
              onClick={
                onRowClick
                  ? () => {
                      haptic.select()
                      onRowClick(r)
                    }
                  : undefined
              }
              className={cn(
                "dt-row group w-full px-5 py-3 text-left text-[14.5px]",
                "[&:not(:last-child)]:border-b [&:not(:last-child)]:border-line",
                onRowClick && "transition-colors hover:bg-raised/70",
                highlight?.(r) && "bg-pen-soft hover:bg-pen-soft",
              )}
              style={{ gridTemplateColumns: template }}
            >
              {columns.map((c) => (
                <div key={c.key} className={cn("min-w-0", align(c.align))} role="cell">
                  {c.render(r, i)}
                </div>
              ))}
              {onRowClick && <ChevronRight size={18} className="text-hint/50 transition group-hover:translate-x-0.5 group-hover:text-hint" />}
            </Comp>
          )
        })}
      </div>
      {footer && <div className="border-t border-line px-5 py-3 text-[13px] text-hint">{footer}</div>}
    </div>
  )
}

/** Jadval katagidagi kichik holat belgisi */
export function Pill({ tone = "muted", children }: { tone?: "green" | "amber" | "red" | "pen" | "muted"; children: React.ReactNode }) {
  const cls = {
    green: "bg-success/12 text-success",
    amber: "bg-warning/14 text-warning",
    red: "bg-danger/10 text-danger",
    pen: "bg-pen-soft text-pen",
    muted: "bg-raised text-hint",
  }[tone]
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12.5px] font-semibold", cls)}>{children}</span>
}
