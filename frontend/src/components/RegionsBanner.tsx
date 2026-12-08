import { ChevronRight, MapPin } from "lucide-react"
import { useNavigate } from "react-router-dom"

/** Reyting sahifalaridan viloyatlar reytingiga o'tish */
export function RegionsBanner() {
  const navigate = useNavigate()
  return (
    <button
      type="button"
      onClick={() => navigate("/regions")}
      className="flex w-full items-center gap-3 rounded-card bg-gradient-to-br from-emerald-500 to-teal-600 p-4 text-left text-white shadow-card active:scale-[0.99]"
    >
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white/20">
        <MapPin size={22} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">Viloyatlar reytingi</span>
        <span className="block text-[13px] opacity-90">Haftalik XP: viloyatingiz nechanchi o'rinda?</span>
      </span>
      <ChevronRight size={20} className="opacity-80" />
    </button>
  )
}
