import { useMemo } from "react"
import type { Group } from "@/lib/types"
import { useSession } from "@/store/session"
import { useTests } from "@/store/tests"

const NONE: Group[] = []

/** Men admin bo'lgan Telegram guruhlar */
export function useMyGroups(): Group[] {
  const empty = useSession((s) => s.emptyDemo)
  const groups = useTests((s) => s.groups)
  const adminIds = useTests((s) => s.adminGroupIds)
  return useMemo(
    () => (empty ? NONE : groups.filter((g) => adminIds.includes(g.id))),
    [empty, groups, adminIds],
  )
}

/** Men admin bo'lgan guruhlar testlari */
export function useMyTests() {
  const empty = useSession((s) => s.emptyDemo)
  const tests = useTests((s) => s.tests)
  return useMemo(() => (empty ? [] : tests.filter((t) => t.mine)), [empty, tests])
}

/** Guruhga ulashiladigan havola: Telegram ichida Mini App'ni shu test bilan ochadi */
export function useTestLink() {
  const link = useTests((s) => s.miniAppLink)
  return (id: string) => (link ? `${link}?startapp=test_${id}` : `${window.location.origin}/test/${id}`)
}