import { useNavigate } from "react-router-dom"
import { Gift, UserPlus } from "lucide-react"
import { PromoRow } from "@/components/ui/card"

/** Bosh sahifadagi taklif qatori: o'qituvchiga — bepul hafta, o'quvchiga — do'stlar va XP */
export function InviteBanner({ teacher }: { teacher?: boolean }) {
  const navigate = useNavigate()
  return (
    <PromoRow
      tone={teacher ? "amber" : "violet"}
      icon={teacher ? <Gift size={21} /> : <UserPlus size={21} />}
      title={teacher ? "Hamkasbni taklif qiling, 7 kun bepul oling" : "Do'stingizni TestAI'ga taklif qiling"}
      text={teacher ? "Taklif qilgan hamkasbingiz to'lov qilsa, obunangizga bir hafta qo'shiladi" : "Qo'shilgan har bir do'stingiz uchun XP olasiz"}
      onClick={() => navigate("/invite")}
    />
  )
}
