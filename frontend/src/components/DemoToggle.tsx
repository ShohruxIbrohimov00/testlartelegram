import { Card } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { useSession } from "@/store/session"

export function DemoToggle() {
  const emptyDemo = useSession((s) => s.emptyDemo)
  const setEmptyDemo = useSession((s) => s.setEmptyDemo)
  const isMock = useSession((s) => s.isMock)
  if (!isMock) return null // faqat brauzerdagi demo rejimda
  return (
    <Card className="flex items-center justify-between gap-4">
      <div>
        <p className="font-semibold">Demo: yangi o'qituvchi holati</p>
        <p className="text-sm text-hint">Guruh va testi yo'q, birinchi marta kirgan o'qituvchi ekranini ko'rish.</p>
      </div>
      <Switch checked={emptyDemo} onChange={setEmptyDemo} />
    </Card>
  )
}