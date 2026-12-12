import { useNavigate } from "react-router-dom"
import { Medal, Trophy } from "lucide-react"
import { Tabs } from "@/components/ui/tabs"

type Tab = "rating" | "achievements"

/** O'quvchi: guruhdagi o'rni va shaxsiy yutuqlari bitta bo'limda */
export function RatingTabs({ value }: { value: Tab }) {
  const navigate = useNavigate()
  return (
    <Tabs<Tab>
      value={value}
      onChange={(v) => v !== value && navigate(`/student/${v}`, { replace: true })}
      items={[
        { value: "rating", label: "Reytingim", icon: <Trophy size={16} /> },
        { value: "achievements", label: "Yutuqlarim", icon: <Medal size={16} /> },
      ]}
    />
  )
}
