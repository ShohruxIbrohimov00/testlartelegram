import { Badge } from "@/components/ui/badge"
import type { TestStatus } from "@/lib/types"

const map: Record<TestStatus, { label: string; tone: "success" | "neutral" | "warning" | "primary" }> = {
  active: { label: "Faol", tone: "success" },
  finished: { label: "Yakunlangan", tone: "neutral" },
  draft: { label: "Qoralama", tone: "warning" },
  scheduled: { label: "Rejada", tone: "primary" },
}

export function StatusBadge({ status }: { status: TestStatus }) {
  const s = map[status]
  return (
    <Badge tone={s.tone} dot={status === "active"}>
      {s.label}
    </Badge>
  )
}
