import { useEffect, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Sheet } from "@/components/ui/modal"
import { ChoiceChips } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import type { Group } from "@/lib/types"
import { haptic } from "@/lib/telegram"
import { useMyGroups } from "@/store/teacherData"
import { useTests } from "@/store/tests"

/** Guruh fanini tanlash varag'i. Bir guruh — bitta fan; test fani guruhdan olinadi. */
export function SubjectSheet({
  group,
  open,
  onClose,
  later,
}: {
  group: Group | null
  open: boolean
  onClose: () => void
  /** "Keyinroq" tugmasi (avtomatik so'raganda) */
  later?: boolean
}) {
  const subjects = useTests((s) => s.subjects)
  const save = useTests((s) => s.setGroupSubject)
  const [value, setValue] = useState("")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) setValue(group?.subject ?? "")
  }, [open, group?.id, group?.subject])

  const submit = async () => {
    if (!group || !value) return
    setBusy(true)
    try {
      await save(group.id, value)
      haptic.success()
      toast.success("Guruh fani saqlandi", `${group.name}: ${value}`)
      onClose()
    } catch (e: any) {
      toast.error("Saqlab bo'lmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      title={group?.subject ? "Guruh fanini o'zgartirish" : "Guruh fanini tanlang"}
      description={
        <>
          <b className="font-semibold text-ink">{group?.name}</b> qaysi fan bo'yicha? Guruhga beriladigan testlar shu fanga
          bog'lanadi.
        </>
      }
      footer={
        <>
          <Button size="lg" disabled={!value || value === group?.subject} loading={busy} onClick={submit}>
            Saqlash
          </Button>
          {later && (
            <Button size="lg" variant="quiet" disabled={busy} onClick={onClose}>
              Keyinroq
            </Button>
          )}
        </>
      }
    >
      <div className="pb-3">
        <ChoiceChips options={subjects} value={value} onChange={setValue} />
      </div>
    </Sheet>
  )
}

/**
 * Bot yangi guruhga qo'shilgach, admin ilovani ochganda fanni so'raydi.
 * Fani tanlanmagan guruhlar birin-ketin chiqadi; "Keyinroq" — shu sessiya davomida so'ramaydi.
 */
export function SubjectGate() {
  const groups = useMyGroups()
  const [skipped, setSkipped] = useState<string[]>([])
  const next = useMemo(() => groups.find((g) => !g.subject && !skipped.includes(g.id)) ?? null, [groups, skipped])

  return <SubjectSheet group={next} open={!!next} later onClose={() => next && setSkipped((s) => [...s, next.id])} />
}

/** Fani tanlanmagan guruhlar soni — ogohlantirish uchun */
export function useGroupsWithoutSubject(): Group[] {
  const groups = useMyGroups()
  return useMemo(() => groups.filter((g) => !g.subject), [groups])
}
