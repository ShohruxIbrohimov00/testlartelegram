import { useNavigate } from "react-router-dom"
import { BookOpen, ClipboardList, Sparkles } from "lucide-react"
import { Tabs } from "@/components/ui/tabs"

type Tab = "library" | "books" | "catalog"

const ABOUT: Record<Tab, string> = {
  library: "Siz tuzgan testlar. Guruhga yuborasiz yoki mashq uchun ochib qo'yasiz.",
  books: "Siz yuklagan darsliklar. O'quvchilar ularni faqat ilova ichida o'qiydi.",
  catalog: "TestAI jamoasi tuzgan testlar. Tanlab olasiz va o'zingizniki kabi ishlatasiz.",
}

/** Kutubxona bo'limi: testlarim, kitoblar va tayyor testlar — uchta teng sahifa, har biri nima ekani bir jumlada */
export function LibraryTabs({ value }: { value: Tab }) {
  const navigate = useNavigate()
  return (
    <div className="space-y-2">
    <Tabs<Tab>
      value={value}
      onChange={(v) => navigate(`/teacher/${v}`, { replace: true })}
      items={[
        { value: "library", label: "Testlarim", icon: <ClipboardList size={16} className="max-sm:hidden" /> },
        { value: "books", label: "Kitoblarim", icon: <BookOpen size={16} className="max-sm:hidden" /> },
        { value: "catalog", label: "Tayyor testlar", icon: <Sparkles size={16} className="max-sm:hidden" /> },
      ]}
    />
    <p className="px-1 text-[13.5px] leading-snug text-hint">{ABOUT[value]}</p>
    </div>
  )
}
