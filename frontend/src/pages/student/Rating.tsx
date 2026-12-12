import { RegionsBanner } from "@/components/RegionsBanner"
import { useEffect, useMemo, useState } from "react"
import { RatingTabs } from "@/components/RatingTabs"
import { useKept } from "@/lib/nav"
import { Trophy, Users } from "lucide-react"
import { Screen } from "@/components/Screen"
import { RatingList } from "@/components/RatingList"
import { EmptyState, ListSkeleton } from "@/components/ui/feedback"
import { Select } from "@/components/ui/select"
import { Tabs } from "@/components/ui/tabs"
import * as api from "@/lib/api"
import type { Period } from "@/lib/types"
import { useSession } from "@/store/session"
import { useTests } from "@/store/tests"

/** O'quvchi reytingi: faqat o'zi a'zo bo'lgan guruh (kurs) ichida */
export function StudentRating() {
  const [period, setPeriod] = useKept<Period>("st-period", "month")
  const meId = useSession((s) => s.studentId)
  const allGroups = useTests((s) => s.groups)
  const adminIds = useTests((s) => s.adminGroupIds)
  const myGroups = useMemo(() => allGroups.filter((g) => !adminIds.includes(g.id)), [allGroups, adminIds])

  const [gid, setGid] = useKept("st-rating-group", "")
  const groupId = (myGroups.some((g) => g.id === gid) && gid) || myGroups[0]?.id || ""

  const [data, setData] = useState<api.RatingResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!groupId) return
    setData(null)
    setError(null)
    api.getRating(period, groupId).then(setData).catch((e) => setError(e?.message || "Xatolik"))
  }, [period, groupId])

  if (!groupId)
    return (
      <Screen title="Reyting">
        <RatingTabs value="rating" />
        <EmptyState
          icon={<Users size={24} />}
          title="Hali guruhingiz yo'q"
          text="Guruhingizdagi test tugmasini bosganingizdan keyin reyting shu yerda ko'rinadi."
        />
      </Screen>
    )

  const rows = data?.rows ?? []
  const meRow = rows.find((r) => r.student.id === meId)
  const groupName = myGroups.find((g) => g.id === groupId)?.name ?? ""

  return (
    <Screen title="Reyting">
      <RatingTabs value="rating" />
      {myGroups.length > 1 && (
        <Select
          title="Guruhni tanlang"
          value={groupId}
          onChange={setGid}
          options={myGroups.map((g) => ({ value: g.id, label: g.name, hint: g.subject }))}
        />
      )}
      <Tabs
        value={period}
        onChange={setPeriod}
        items={[
          { value: "month", label: "Shu oy" },
          { value: "all", label: "Umumiy" },
        ]}
      />

      {error ? (
        <EmptyState title="Reytingni yuklab bo'lmadi" text={error} />
      ) : !data ? (
        <ListSkeleton rows={6} />
      ) : (
        <>
          {/* Mening o'rnim */}
          <section className="flex items-center gap-4 rounded-card bg-pen p-5 text-primary-fg shadow-card">
            <div className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-white/15">
              {meRow ? (
                <span className="tabular text-2xl font-bold">{meRow.rank}</span>
              ) : (
                <Trophy size={24} />
              )}
            </div>
            <div className="min-w-0">
              {meRow ? (
                <>
                  <p className="text-[19px] font-bold leading-tight">
                    {meRow.rank}-o'rin, {rows.length} kishidan
                  </p>
                  <p className="mt-0.5 text-sm opacity-80">
                    {meRow.points} ball · o'rtacha {meRow.avg}% · {groupName}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-[17px] font-bold leading-tight">{groupName}</p>
                  <p className="mt-0.5 text-sm opacity-80">
                    {period === "month" ? "Bu oy" : "Hali"} yakunlangan testlarda natijangiz yo'q.
                  </p>
                </>
              )}
            </div>
          </section>

          {rows.length === 0 ? (
            <EmptyState title="Reyting hali bo'sh" text="Birinchi test yakunlangandan keyin ro'yxat paydo bo'ladi." />
          ) : (
            <RatingList rows={rows.slice(0, 10)} meId={meId} extra={meRow} />
          )}
          <RegionsBanner />
        </>
      )}
    </Screen>
  )
}
