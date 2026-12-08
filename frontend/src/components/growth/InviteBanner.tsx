import { useNavigate } from "react-router-dom"
import { ChevronRight, Gift, UserPlus } from "lucide-react"
import { haptic } from "@/lib/telegram"
import { cn } from "@/lib/utils"

/** Bosh sahifadagi taklif kartasi: o'qituvchiga — bepul kunlar, o'quvchiga — do'stlar va XP */
export function InviteBanner({ teacher }: { teacher?: boolean }) {
  const navigate = useNavigate()
  return (
    <button
      type="button"
      onClick={() => {
        haptic.tap()
        navigate("/invite")
      }}
      className={cn(
        "flex w-full items-center gap-3 rounded-card p-3.5 text-left text-white shadow-card transition-transform active:scale-[0.985]",
        teacher ? "bg-gradient-to-r from-amber-500 to-orange-600" : "bg-gradient-to-r from-violet-600 to-fuchsia-600",
      )}
    >
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/20">
        {teacher ? <Gift size={20} /> : <UserPlus size={20} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold leading-tight">
          {teacher ? "Hamkasbni taklif qiling — +30 kun bepul" : "Do'stingni guruhga chaqir — +100 XP"}
        </span>
        <span className="block truncate text-[12px] opacity-85">
          {teacher ? "Har bir to'lov qilgan hamkasb uchun bir oy" : "Havolangni yubor, birga test ishlanglar"}
        </span>
      </span>
      <ChevronRight size={18} className="shrink-0 opacity-80" />
    </button>
  )
}
