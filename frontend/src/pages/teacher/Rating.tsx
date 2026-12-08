import { RegionsBanner } from "@/components/RegionsBanner"
import { useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Trophy } from "lucide-react"
import { Screen } from "@/components/Screen"
import { GroupBattle, RatingList } from "@/components/RatingList"
import { Button } from "@/components/ui/button"
import { EmptyState, ListSkeleton } from "@/components/ui/feedback"
import { Select } from "@/components/ui/select"
import { ChipTabs, Tabs } from "@/components/ui/tabs"
import * as api from "@/lib/api"
import type { Period } from "@/lib/types"
import { useMyGroups } from "@/store/teacherData"

export function TeacherRating() {
  const navigate = useNavigate()
  const [tab, setTab] = useState<"students" | "groups">("students")
  const [period, setPeriod] = useState<Period>("month")
  const [gid, setGid] = useState("all")
  const [limit, setLimit] = useState(30)

  // Faqat men admin bo'lgan guruhlar
  const groups = useMyGroups()

  const [data, setData] = useState<api.RatingResponse | null>(null)

  useEffect(() => {
    setData(null)
    api.getRating(period, gid).then(setData).catch(() => setData({ rows: [], groupStats: [] } as any))
  }, [period, gid])

  const rows = useMemo(() => data?.rows ?? [], [data])
  const stats = useMemo(() => data?.groupStats ?? [], [data])

  return (
    <Screen title="Reyting" subtitle="Yakunlangan testlar natijasidan hisoblanadi.">
      <RegionsBanner />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: "students", label: "O'quvchilar" },
          { value: "groups", label: "Guruhlar bellashuvi" },
        ]}
      />

      <div className="space-y-3">
        <div className="flex gap-2">
          <ChipTabs
            className="mx-0 flex-none px-0"
            value={period}
            onChange={setPeriod}
            items={[
              { value: "month", label: "Shu oy" },
              { value: "all", label: "Umumiy" },
            ]}
          />
        </div>
        {tab === "students" && groups.length > 1 && (
          <Select
            title="Guruhni tanlang"
            value={gid}
            onChange={(v) => {
              setGid(v)
              setLimit(30)
            }}
            options={[
              { value: "all", label: "Barcha guruhlarim" },
              ...groups.map((g) => ({ value: g.id, label: g.name, hint: g.subject })),
            ]}
          />
        )}
      </div>

      {!data ? (
        <ListSkeleton rows={6} />
      ) : tab === "students" ? (
        rows.length === 0 ? (
          <EmptyState
            icon={<Trophy size={24} />}
            title="Reyting hali bo'sh"
            text="Bu davrda yakunlangan test yo'q. Test yakunlanganda o'quvchilar shu yerda saflanadi."
          />
        ) : (
          <>
            <RatingList rows={rows.slice(0, limit)} onSelect={(id) => navigate(`/teacher/students/${id}`)} />
            {limit < rows.length && (
              <Button variant="quiet" onClick={() => setLimit(limit + 30)}>
                Yana {Math.min(30, rows.length - limit)} tasini ko'rsatish
              </Button>
            )}
          </>
        )
      ) : (
        <GroupBattle items={stats} />
      )}
    </Screen>
  )
}
