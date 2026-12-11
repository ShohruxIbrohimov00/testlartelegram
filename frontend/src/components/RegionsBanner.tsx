import { MapPin } from "lucide-react"
import { useNavigate } from "react-router-dom"
import { PromoRow } from "@/components/ui/card"

/** Reyting sahifalaridan viloyatlar reytingiga o'tish */
export function RegionsBanner() {
  const navigate = useNavigate()
  return (
    <PromoRow
      tone="green"
      icon={<MapPin size={21} />}
      title="Viloyatlar reytingi"
      text="Haftalik XP: viloyatingiz nechanchi o'rinda?"
      onClick={() => navigate("/regions")}
    />
  )
}
