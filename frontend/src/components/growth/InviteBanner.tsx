import { useNavigate } from "react-router-dom"
import { Gift, UserPlus } from "lucide-react"
import { PromoRow } from "@/components/ui/card"

/** Bosh sahifadagi taklif qatori: o'qituvchiga — bepul kunlar, o'quvchiga — do'stlar va XP */
export function InviteBanner({ teacher }: { teacher?: boolean }) {
  const navigate = useNavigate()
  return (
    <PromoRow
      tone={teacher ? "amber" : "violet"}
      icon={teacher ? <Gift size={21} /> : <UserPlus size={21} />}
      title={teacher ? "Hamkasbni taklif qiling — +30 kun bepul" : "Do'stingizni TestAI'ga taklif qiling"}
      text={teacher ? "Har bir to'lov qilgan hamkasb uchun bir oy" : "Qo'shilgan har bir do'stingiz uchun XP olasiz"}
      onClick={() => navigate("/invite")}
    />
  )
}
