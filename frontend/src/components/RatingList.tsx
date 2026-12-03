import { Avatar } from "@/components/Avatar"
import { Card } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { groupName } from "@/lib/names"
import type { Group, RatingRow } from "@/lib/types"
import { cn } from "@/lib/utils"

const medal = (n: number) => (n === 1 ? "🥇" : n === 2 ? "🥈" : n === 3 ? "🥉" : String(n))

function Item({ row, me, onSelect }: { row: RatingRow; me: boolean; onSelect?: (id: string) => void }) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 px-4 py-3",
        me && "bg-primary/10",
        onSelect && "cursor-pointer hover:bg-hint/10",
      )}
      onClick={onSelect ? () => onSelect(row.student.id) : undefined}
    >
      <div className="w-8 shrink-0 text-center text-lg font-bold">{medal(row.rank)}</div>
      <Avatar name={row.student.name} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">
          {row.student.name}
          {me && <span className="ml-2 text-xs font-bold text-primary">Siz</span>}
        </p>
        <p className="truncate text-xs text-hint">{groupName(row.student.groupId)}</p>
      </div>
      <div className="text-right">
        <p className="font-bold">{row.points}</p>
        <p className="text-xs text-hint">
          {row.tests} ta test · {row.avg}%
        </p>
      </div>
    </div>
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
    <Card className="divide-y divide-border overflow-hidden p-0">
      {rows.map((r) => (
        <Item key={r.student.id} row={r} me={r.student.id === meId} onSelect={onSelect} />
      ))}
      {showExtra && (
        <>
          <div className="py-1 text-center text-hint">···</div>
          <Item row={extra} me onSelect={onSelect} />
        </>
      )}
    </Card>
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
    <Card className="divide-y divide-border overflow-hidden p-0">
      {items.map((it, i) => {
        const empty = it.students === 0 // bu davrda yakunlangan test yo'q — o'rin berilmaydi
        return (
        <div key={it.group.id} className={cn("px-4 py-3", it.group.id === myGroupId && "bg-primary/10", empty && "opacity-60")}>
          <div className="mb-2 flex items-center gap-3">
            <div className="w-8 text-center text-lg font-bold">{empty ? "—" : medal(i + 1)}</div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">
                {it.group.name}
                {it.group.id === myGroupId && <span className="ml-2 text-xs font-bold text-primary">Sizning guruh</span>}
              </p>
              <p className="text-xs text-hint">
                {empty ? "Bu davrda yakunlangan test yo'q" : `${it.group.subject} · ${it.students} ta qatnashchi`}
              </p>
            </div>
            <p className="text-xl font-bold">{empty ? "—" : `${it.avg}%`}</p>
          </div>
          <Progress value={it.avg} tone={i === 0 ? "success" : "primary"} />
        </div>
        )
      })}
    </Card>
  )
}