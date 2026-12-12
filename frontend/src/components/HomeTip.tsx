import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Flame, Target, UserPlus, X } from "lucide-react"
import * as api from "@/lib/api"
import { useGame } from "@/store/game"

type Tip = { kind: "streak" | "mistakes" | "invite"; icon: typeof Flame; title: string; text: string; to: string }

const H = 3_600_000
/** Har eslatma shuncha vaqtda bir marta; orasida ham kamida bir kun o'tadi */
const REST: Record<Tip["kind"], number> = { streak: 20 * H, mistakes: 72 * H, invite: 240 * H }
const seen = (k: string) => Number(localStorage.getItem(`tip:${k}`) || 0)

/**
 * Bosh sahifadagi yagona eslatma: faqat kerak paytda va kamdan-kam chiqadi.
 * Doimiy joylari: seriya va XP — Reyting bo'limida, xatolar — Testlar bo'limida, taklif — profil oynasida.
 */
export function HomeTip() {
  const navigate = useNavigate()
  const { profile, load } = useGame()
  const [tip, setTip] = useState<Tip | null>(null)
  const [done, setDone] = useState(false)
  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    if (!profile || done || tip) return
    const free = (k: Tip["kind"]) => Date.now() - seen(k) > REST[k]
    const show = (t: Tip) => {
      localStorage.setItem(`tip:${t.kind}`, String(Date.now()))
      localStorage.setItem("tip:last", String(Date.now()))
      setTip(t)
    }
    if (Date.now() - seen("last") < 20 * H) return
    if (profile.atRisk && profile.streak >= 3 && new Date().getHours() >= 16 && free("streak"))
      return show({ kind: "streak", icon: Flame, title: `${profile.streak} kunlik seriyangizni saqlab qoling`, text: "Bugun bitta mashq ishlasangiz kifoya", to: "/student/tests" })
    let off = false
    api
      .getMistakes()
      .then((m) => {
        if (off) return
        if (m.total >= 5 && free("mistakes")) show({ kind: "mistakes", icon: Target, title: `${m.total} ta xatoyingiz to'planib qoldi`, text: "Bir necha daqiqada qayta ishlab chiqing", to: "/student/mistakes" })
        else if (profile.xp >= 150 && free("invite")) show({ kind: "invite", icon: UserPlus, title: "Do'stingizni TestAI'ga taklif qiling", text: "Qo'shilgan har bir do'stingiz uchun XP olasiz", to: "/invite" })
      })
      .catch(() => {})
    return () => {
      off = true
    }
  }, [profile, done, tip])

  if (!tip || done) return null
  const Icon = tip.icon
  return (
    <div className="flex items-center gap-3 rounded-card bg-card p-3 pl-4 shadow-card">
      <button type="button" onClick={() => navigate(tip.to)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-warning/14 text-warning">
          <Icon size={19} />
        </span>
        <span className="min-w-0">
          <span className="block font-semibold leading-snug">{tip.title}</span>
          <span className="block text-[13px] text-hint">{tip.text}</span>
        </span>
      </button>
      <button type="button" aria-label="Yopish" onClick={() => setDone(true)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-hint hover:bg-raised">
        <X size={18} />
      </button>
    </div>
  )
}
