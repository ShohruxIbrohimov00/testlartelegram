import { useNavigate } from "react-router-dom"
import { BookOpen, ClipboardList, Sparkles } from "lucide-react"
import { Tabs } from "@/components/ui/tabs"

type Tab = "library" | "books" | "catalog"

/** Kutubxona bo'limi: testlarim, kitoblar va tayyor testlar — uchta teng sahifa */
export function LibraryTabs({ value }: { value: Tab }) {
  const navigate = useNavigate()
  return (
    <Tabs<Tab>
      value={value}
      onChange={(v) => navigate(`/teacher/${v}`, { replace: true })}
      items={[
        { value: "library", label: "Testlarim", icon: <ClipboardList size={16} className="max-sm:hidden" /> },
        { value: "books", label: "Kitoblar", icon: <BookOpen size={16} className="max-sm:hidden" /> },
        { value: "catalog", label: "Tayyor testlar", icon: <Sparkles size={16} className="max-sm:hidden" /> },
      ]}
    />
  )
}
