import { useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Screen } from "@/components/Screen"
import { GroupBattle, RatingList } from "@/components/RatingList"
import { Button } from "@/components/ui/button"
import { Tabs } from "@/components/ui/tabs"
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
    api.getRating(period, gid).then(setData).catch(() => {})
  }, [period, gid])

  const rows = useMemo(() => data?.rows ?? [], [data])
  const stats = useMemo(() => data?.groupStats ?? [], [data])

  return (
    <Screen title="Reyting" subtitle="Guruhlaringiz bo'yicha, yakunlangan testlar natijasidan. O'quvchini bossangiz profili ochiladi">
      <div className="flex flex-col gap-2 md:flex-row">
        <Tabs
          className="md:flex-1"
          value={tab}
          onChange={setTab}
          items={[
            { value: "students", label: "O'quvchilar" },
            { value: "groups", label: "Guruhlar jangi" },
          ]}
        />
        <Tabs
          className="md:w-64"
          value={period}
          onChange={setPeriod}
          items={[
            { value: "month", label: "Shu oy" },
            { value: "all", label: "Umumiy" },
          ]}
        />
      </div>

      {tab === "students" ? (
        <>
          <select
            value={gid}
            onChange={(e) => {
              setGid(e.target.value)
              setLimit(30)
            }}
            className="h-11 w-full rounded-xl border border-border bg-bg px-3 md:w-72"
          >
            <option value="all">Barcha guruhlarim</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          {data && rows.length === 0 ? (
            <p className="py-10 text-center text-hint">Bu davrda yakunlangan testlar yo'q.</p>
          ) : (
            <RatingList rows={rows.slice(0, limit)} onSelect={(id) => navigate(`/teacher/students/${id}`)} />
          )}
          {limit < rows.length && (
            <Button variant="outline" onClick={() => setLimit(limit + 30)}>
              Yana ko'rsatish
            </Button>
          )}
        </>
      ) : (
        <GroupBattle items={stats} />
      )}
    </Screen>
  )
}