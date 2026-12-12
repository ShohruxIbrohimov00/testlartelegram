import { RegionsBanner } from "@/components/RegionsBanner"
import { useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Check, Trophy } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Avatar } from "@/components/Avatar"
import { GroupBattle, Podium, RankMark, RatingList } from "@/components/RatingList"
import { Button } from "@/components/ui/button"
import { EmptyState, ListSkeleton } from "@/components/ui/feedback"
import { Progress } from "@/components/ui/progress"
import { Select } from "@/components/ui/select"
import { ChipTabs, Tabs } from "@/components/ui/tabs"
import { DataTable } from "@/components/ui/table"
import * as api from "@/lib/api"
import { groupName } from "@/lib/names"
import { useKept } from "@/lib/nav"
import type { Period, RatingRow } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useMyGroups } from "@/store/teacherData"

export function TeacherRating() {
  const navigate = useNavigate()
  const [tab, setTab] = useKept<"students" | "groups">("tr-tab", "students")
  const [period, setPeriod] = useKept<Period>("tr-period", "month")
  const [pickedGid, setGid] = useKept("tr-group", "all")
  const [limit, setLimit] = useState(30)

  // Faqat men admin bo'lgan guruhlar
  const groups = useMyGroups()
  const gid = groups.some((g) => g.id === pickedGid) ? pickedGid : "all"

  const [data, setData] = useState<api.RatingResponse | null>(null)

  useEffect(() => {
    setData(null)
    api.getRating(period, gid).then(setData).catch(() => setData({ rows: [], groupStats: [] } as any))
  }, [period, gid])

  const rows = useMemo(() => data?.rows ?? [], [data])
  const stats = useMemo(() => data?.groupStats ?? [], [data])
  const open = (id: string) => navigate(`/teacher/students/${id}`)
  const pickGroup = (v: string) => {
    setGid(v)
    setLimit(30)
  }

  const periodTabs = (
    <ChipTabs
      className="mx-0 flex-none px-0"
      value={period}
      onChange={setPeriod}
      items={[
        { value: "month", label: "Shu oy" },
        { value: "all", label: "Umumiy" },
      ]}
    />
  )

  const more = limit < rows.length && (
    <Button variant="quiet" onClick={() => setLimit(limit + 30)}>
      Yana {Math.min(30, rows.length - limit)} tasini ko'rsatish
    </Button>
  )

  const empty = (
    <EmptyState
      icon={<Trophy size={24} />}
      title="Reyting hali bo'sh"
      text="Bu davrda yakunlangan test yo'q. Test yakunlanganda o'quvchilar shu yerda saflanadi."
    />
  )

  // Kompyuter: o'ng ustun — davr, guruh filtri va viloyatlar reytingi
  const aside = (
    <div className="hidden flex-col gap-5 lg:flex">
      <section className="space-y-4 rounded-card bg-card p-5 shadow-card">
        <div>
          <h2 className="mb-2 text-[13px] font-semibold text-hint">Davr</h2>
          {periodTabs}
        </div>
        {tab === "students" && groups.length > 1 && (
          <div>
            <h2 className="mb-1.5 text-[13px] font-semibold text-hint">Guruh</h2>
            <div className="-mx-2 flex flex-col">
              {[{ id: "all", name: "Barcha guruhlarim", subject: "" }, ...groups].map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => pickGroup(g.id)}
                  className={cn(
                    "flex items-center gap-2 rounded-xl px-2 py-2 text-left text-[14px] transition-colors",
                    gid === g.id ? "bg-pen-soft font-semibold text-pen" : "hover:bg-raised",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{g.name}</span>
                  {g.subject && <span className="shrink-0 text-[12px] text-hint">{g.subject}</span>}
                  {gid === g.id && <Check size={16} className="shrink-0" />}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
      {tab === "students" && stats.length > 1 && (
        <section className="space-y-2">
          <h2 className="px-1 text-[13px] font-semibold text-hint">Guruhlar bellashuvi</h2>
          <GroupBattle items={stats.slice(0, 4)} />
        </section>
      )}
      <RegionsBanner />
    </div>
  )

  return (
    <Screen title="Reyting" subtitle="Yakunlangan testlar natijasidan hisoblanadi." aside={aside}>
      <div className="lg:hidden">
        <RegionsBanner />
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: "students", label: "O'quvchilar" },
          { value: "groups", label: "Guruhlar bellashuvi" },
        ]}
      />

      {/* Telefon: filtrlar kontent ustida */}
      <div className="space-y-3 lg:hidden">
        <div className="flex gap-2">{periodTabs}</div>
        {tab === "students" && groups.length > 1 && (
          <Select
            title="Guruhni tanlang"
            value={gid}
            onChange={pickGroup}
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
          empty
        ) : (
          <>
            <div className="lg:hidden">
              <RatingList rows={rows.slice(0, limit)} onSelect={open} />
            </div>
            <div className="hidden flex-col gap-5 lg:flex">
              {rows.length >= 3 && <Podium rows={rows} onSelect={open} />}
              <RatingTable rows={rows.slice(0, limit)} onSelect={open} />
            </div>
            {more}
          </>
        )
      ) : stats.length === 0 ? (
        empty
      ) : (
        <GroupBattle items={stats} />
      )}
    </Screen>
  )
}

function RatingTable({ rows, onSelect }: { rows: RatingRow[]; onSelect: (id: string) => void }) {
  return (
    <DataTable<RatingRow>
      rows={rows}
      rowKey={(r) => r.student.id}
      onRowClick={(r) => onSelect(r.student.id)}
      columns={[
        { key: "rank", label: "#", width: "40px", render: (r) => <RankMark n={r.rank} /> },
        {
          key: "name",
          label: "O'quvchi",
          width: "minmax(0,2fr)",
          render: (r) => (
            <div className="flex min-w-0 items-center gap-3">
              <Avatar id={r.student.id} name={r.student.name} size={34} />
              <span className="truncate font-semibold">{r.student.name}</span>
            </div>
          ),
        },
        { key: "group", label: "Guruh", width: "minmax(0,1.3fr)", render: (r) => <span className="block truncate text-hint">{groupName(r.student.groupId)}</span> },
        { key: "tests", label: "Testlar", width: "80px", align: "right", render: (r) => <span className="tabular">{r.tests}</span> },
        {
          key: "avg",
          label: "O'rtacha",
          width: "150px",
          render: (r) => (
            <div className="flex items-center gap-2.5">
              <Progress value={r.avg} tone={r.avg >= 80 ? "success" : r.avg < 50 ? "warning" : "primary"} className="h-1.5 flex-1" />
              <span className="tabular w-9 text-right text-[13px] text-hint">{r.avg}%</span>
            </div>
          ),
        },
        { key: "pts", label: "Ball", width: "70px", align: "right", render: (r) => <span className="tabular font-bold">{r.points}</span> },
      ]}
    />
  )
}
