import { FlaskConical } from "lucide-react"
import { Row, Section } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { useSession } from "@/store/session"

export function DemoToggle() {
  const emptyDemo = useSession((s) => s.emptyDemo)
  const setEmptyDemo = useSession((s) => s.setEmptyDemo)
  const isMock = useSession((s) => s.isMock)
  if (!isMock) return null // faqat brauzerdagi demo rejimda
  return (
    <Section title="Demo rejimi" footer="Faqat brauzerda ko'rinadi. Telegram ichida bu sozlama yo'q.">
      <Row
        leading={
          <span className="grid h-10 w-10 place-items-center rounded-full bg-raised text-hint">
            <FlaskConical size={19} />
          </span>
        }
        title="Yangi o'qituvchi holati"
        subtitle="Guruh va testsiz ekranni ko'rish"
        trailing={<Switch checked={emptyDemo} onChange={setEmptyDemo} label="Yangi o'qituvchi holati" />}
      />
    </Section>
  )
}
