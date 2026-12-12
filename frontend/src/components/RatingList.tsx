import { Avatar } from "@/components/Avatar"
import { Progress } from "@/components/ui/progress"
import { groupName } from "@/lib/names"
import type { Group, RatingRow } from "@/lib/types"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"

const MEDAL = ["#E9B21A", "#A3ADBD", "#C8803F"]

/** O'rin raqami: birinchi uchtalik medal rangida */
export function RankMark({ n }: { n: number }) {
  if (n >= 1 && n <= 3)
    return (
      <span
        className="tabular grid h-7 w-7 place-items-center rounded-full text-[13px] font-bold text-white"
        style={{ background: MEDAL[n - 1] }}
      >
        {n}
      </span>
    )
  return <span className="tabular grid h-7 w-7 place-items-center text-sm font-semibold text-hint">{n}</span>
}

function Item({ row, me, onSelect }: { row: RatingRow; me: boolean; onSelect?: (id: string) => void }) {
  const Comp = onSelect ? "button" : "div"
  return (
    <Comp
      type={onSelect ? "button" : undefined}
      className={cn(
        "relative flex w-full items-center gap-3 px-4 py-3 text-left",
        "[&:not(:last-child)]:after:absolute [&:not(:last-child)]:after:bottom-0 [&:not(:last-child)]:after:left-[104px] [&:not(:last-child)]:after:right-0 [&:not(:last-child)]:after:h-px [&:not(:last-child)]:after:bg-line",
        me && "bg-pen-soft",
        onSelect && "transition-colors active:bg-raised",
      )}
      onClick={
        onSelect
          ? () => {
              haptic.select()
              onSelect(row.student.id)
            }
          : undefined
      }
    >
      <RankMark n={row.rank} />
      <Avatar id={row.student.id} name={row.student.name} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {row.student.name}
          {me && <span className="ml-1.5 text-xs font-bold text-pen">siz</span>}
        </p>
        <p className="truncate text-[13px] text-hint">
          {groupName(row.student.groupId)} · {row.tests} ta test
        </p>
      </div>
      <div className="text-right">
        <p className="tabular font-bold">{row.points}</p>
        <p className="tabular text-xs text-hint">{row.avg}%</p>
      </div>
    </Comp>
  )
}

export function RatingList({
  rows,
  meId,
  extra,
  onSelect,
}: {
  rows: RatingRow[]
  meId?: string
  extra?: RatingRow
  onSelect?: (studentId: string) => void
}) {
  const showExtra = extra && !rows.some((r) => r.student.id === extra.student.id)
  return (
    <section>
    <div className={cn("overflow-hidden rounded-card bg-card shadow-card", rows.length > 5 && "rows-cols")}>
      {rows.map((r) => (
        <Item key={r.student.id} row={r} me={r.student.id === meId} onSelect={onSelect} />
      ))}
      {showExtra && (
        <>
          <div className="py-1 text-center tracking-[0.3em] text-hint">···</div>
          <Item row={extra} me onSelect={onSelect} />
        </>
      )}
    </div>
    </section>
  )
}

export function GroupBattle({
  items,
  myGroupId,
}: {
  items: { group: Group; avg: number; students: number }[]
  myGroupId?: string
}) {
  return (
    <div className="overflow-hidden rounded-card bg-card shadow-card">
      {items.map((it, i) => {
        const empty = it.students === 0 // bu davrda yakunlangan test yo'q — o'rin berilmaydi
        const mine = it.group.id === myGroupId
        return (
          <div
            key={it.group.id}
            className={cn(
              "relative px-4 py-3.5",
              "[&:not(:last-child)]:after:absolute [&:not(:last-child)]:after:bottom-0 [&:not(:last-child)]:after:left-4 [&:not(:last-child)]:after:right-0 [&:not(:last-child)]:after:h-px [&:not(:last-child)]:after:bg-line",
              mine && "bg-pen-soft",
              empty && "opacity-55",
            )}
          >
            <div className="mb-2.5 flex items-center gap-3">
              {empty ? <span className="grid h-7 w-7 place-items-center text-hint">—</span> : <RankMark n={i + 1} />}
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">
                  {it.group.name}
                  {mine && <span className="ml-1.5 text-xs font-bold text-pen">sizning guruh</span>}
                </p>
                <p className="truncate text-[13px] text-hint">
                  {empty ? "Bu davrda yakunlangan test yo'q" : `${it.group.subject} · ${it.students} ta qatnashchi`}
                </p>
              </div>
              <p className="tabular text-xl font-bold tracking-[-0.02em]">{empty ? "—" : `${it.avg}%`}</p>
            </div>
            <Progress value={it.avg} tone={i === 0 && !empty ? "success" : "primary"} className="ml-10 w-auto" />
          </div>
        )
      })}
    </div>
  )
}

/**
 * Kompyuter: birinchi uchtalik shohsupasi. 2-o'rin chapda, 1-o'rin o'rtada (balandroq), 3-o'rin o'ngda.
 */
export function Podium({ rows, onSelect }: { rows: RatingRow[]; onSelect?: (studentId: string) => void }) {
  const top = rows.slice(0, 3)
  if (top.length === 0) return null
  const order = [top[1], top[0], top[2]]
  const height = ["h-[92px]", "h-[124px]", "h-[72px]"]
  return (
    <div className="grid grid-cols-3 items-end gap-4 rounded-card bg-card px-6 pb-0 pt-6 shadow-card">
      {order.map((r, i) => {
        if (!r) return <div key={i} />
        const place = r.rank
        const Comp = onSelect ? "button" : "div"
        return (
          <Comp
            key={r.student.id}
            type={onSelect ? "button" : undefined}
            onClick={onSelect ? () => onSelect(r.student.id) : undefined}
            className="group flex min-w-0 flex-col items-center text-center"
          >
            <div className="relative">
              <Avatar id={r.student.id} name={r.student.name} size={i === 1 ? 64 : 52} />
              <span className="absolute -bottom-1 -right-1">
                <RankMark n={place} />
              </span>
            </div>
            <p className="mt-2.5 w-full truncate text-[15px] font-semibold group-hover:text-pen">{r.student.name}</p>
            <p className="w-full truncate text-[12.5px] text-hint">{groupName(r.student.groupId)}</p>
            <div
              className={cn("mt-3 flex w-full flex-col items-center justify-start rounded-t-2xl pt-3", height[i])}
              style={{ background: `color-mix(in srgb, ${MEDAL[Math.min(place, 3) - 1]} 16%, transparent)` }}
            >
              <span className="tabular text-[22px] font-bold leading-none tracking-[-0.02em]">{r.points}</span>
              <span className="tabular mt-1 text-[12px] text-hint">ball · {r.avg}%</span>
            </div>
          </Comp>
        )
      })}
    </div>
  )
}
