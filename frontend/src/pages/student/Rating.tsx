import { useEffect, useMemo, useState } from "react"
import { Medal } from "lucide-react"
import { Screen } from "@/components/Screen"
import { RatingList } from "@/components/RatingList"
import { Card, CardText, CardTitle } from "@/components/ui/card"
import { Tabs } from "@/components/ui/tabs"
import * as api from "@/lib/api"
import type { Period } from "@/lib/types"
import { useSession } from "@/store/session"
import { useTests } from "@/store/tests"

/** O'quvchi reytingi: faqat o'zi a'zo bo'lgan guruh (kurs) ichida */
export function StudentRating() {
  const [period, setPeriod] = useState<Period>("month")
  const meId = useSession((s) => s.studentId)
  const allGroups = useTests((s) => s.groups)
  const adminIds = useTests((s) => s.adminGroupIds)
  const myGroups = useMemo(() => allGroups.filter((g) => !adminIds.includes(g.id)), [allGroups, adminIds])

  const [gid, setGid] = useState("")
  const groupId = gid || myGroups[0]?.id || ""

  const [data, setData] = useState<api.RatingResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!groupId) return
    setData(null)
    api.getRating(period, groupId).then(setData).catch((e) => setError(e?.message || "Xatolik"))
  }, [period, groupId])

  if (!groupId)
    return (
      <Screen title="Reyting">
        <Card className="py-10 text-center">
          <CardTitle>Hali guruhingiz yo'q</CardTitle>
          <CardText className="mt-2">Guruhingizdagi test tugmasini bosganingizdan keyin reyting shu yerda ko'rinadi.</CardText>
        </Card>
      </Screen>
    )

  const rows = data?.rows ?? []
  const meRow = rows.find((r) => r.student.id === meId)
  const groupName = myGroups.find((g) => g.id === groupId)?.name ?? ""

  return (
    <Screen title="Reyting" subtitle="Yakunlangan testlardagi foizlaringiz yig'iladi">
      {myGroups.length > 1 && (
        <select
          value={groupId}
          onChange={(e) => setGid(e.target.value)}
          className="h-11 w-full rounded-xl border border-border bg-bg px-3 md:w-72"
        >
          {myGroups.map((g) => (
            <option key={g.id} value={g.id}>{g.name}</option>
          ))}
        </select>
      )}
      <Tabs className="md:w-64" value={period} onChange={setPeriod} items={[{ value: "month", label: "Shu oy" }, { value: "all", label: "Umumiy" }]} />

      {error ? (
        <Card className="py-10 text-center text-danger">{error}</Card>
      ) : !data ? (
        <div className="grid place-items-center py-20 text-hint">Yuklanmoqda…</div>
      ) : (
        <>
          <Card className="flex items-center gap-4 bg-primary/10">
            <Medal className="shrink-0 text-primary" size={34} />
            <div>
              {meRow ? (
                <>
                  <p className="text-lg font-bold">{groupName}: {meRow.rank}-o'rin</p>
                  <p className="text-sm text-hint">{rows.length} ta qatnashchi · {meRow.points} ball · o'rtacha {meRow.avg}%</p>
                </>
              ) : (
                <>
                  <p className="text-lg font-bold">{groupName}</p>
                  <p className="text-sm text-hint">
                    {period === "month" ? "Bu oy" : "Hali"} yakunlangan testlarda natijangiz yo'q.
                  </p>
                </>
              )}
            </div>
          </Card>
          {rows.length === 0 ? (
            <Card className="py-10 text-center">
              <CardText>Reyting test yakunlangandan keyin paydo bo'ladi.</CardText>
            </Card>
          ) : (
            <RatingList rows={rows.slice(0, 10)} meId={meId} extra={meRow} />
          )}
        </>
      )}
    </Screen>
  )
}
