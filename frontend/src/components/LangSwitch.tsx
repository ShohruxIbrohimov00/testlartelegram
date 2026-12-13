import { Languages } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Section } from "@/components/ui/card"
import { Tabs } from "@/components/ui/tabs"
import { lang, setLang, type Lang } from "@/lib/i18n"

export const LANGS: { value: Lang; label: string }[] = [
  { value: "uz", label: "O'zbekcha" },
  { value: "ru", label: "Русский" },
]

/** Profil oynasidagi til tanlovi */
export function LangSection() {
  return (
    <Section title="Til · Язык">
      <div className="p-2">
        <Tabs value={lang} onChange={setLang} items={LANGS} />
      </div>
    </Section>
  )
}

/** Kirishsiz sahifalar uchun: bosilganda ikkinchi tilga o'tadi */
export function LangButton({ className }: { className?: string }) {
  const other = LANGS.find((l) => l.value !== lang)!
  return (
    <Button variant="ghost" className={className} onClick={() => setLang(other.value)}>
      <Languages size={18} /> {other.label}
    </Button>
  )
}
