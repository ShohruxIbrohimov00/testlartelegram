import { useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { BarChart3, Bot, CheckCircle2, FileText, Gift, Sparkles, Users } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Button } from "@/components/ui/button"
import { PageSkeleton } from "@/components/ui/feedback"
import * as api from "@/lib/api"
import { haptic, openTgLink } from "@/lib/telegram"
import type { ClaimResult } from "@/lib/types"
import { useSession } from "@/store/session"

const PERKS = [
  { icon: <FileText size={18} />, title: "Test bir daqiqada", text: "Rasm, PDF yoki matndan — AI savollarni o'zi ajratadi" },
  { icon: <Users size={18} />, title: "Telegram guruhingizda", text: "O'quvchilar tugmani bosib ishlaydi, hech narsa o'rnatmaydi" },
  { icon: <BarChart3 size={18} />, title: "Avtomatik tekshirish", text: "Reyting, xatolar tahlili va ota-onaga hisobot" },
  { icon: <Sparkles size={18} />, title: "DTM, sertifikat, IELTS", text: "Asl imtihonga o'xshash format va baholash" },
]

/** Taklif havolasidan (startapp=ref_KOD) kelgan foydalanuvchi */
export function Join() {
  const { code = "" } = useParams()
  const navigate = useNavigate()
  const canTeach = useSession((s) => s.canTeach)
  const [r, setR] = useState<ClaimResult | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    api
      .claimReferral(code)
      .then((x) => {
        setR(x)
        if (x.claimed) haptic.success()
      })
      .catch(() => setFailed(true))
  }, [code])

  if (failed) {
    navigate("/", { replace: true })
    return null
  }
  if (!r)
    return (
      <Screen title="TestAI">
        <PageSkeleton />
      </Screen>
    )
  return (
    <Screen title="TestAI">
      <section className="overflow-hidden rounded-card bg-gradient-to-br from-hero to-hero-2 p-6 text-white shadow-card">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/15">
          <Gift size={24} />
        </span>
        <h1 className="mt-4 text-[26px] font-black leading-tight tracking-[-0.02em]">{r.by} sizni TestAI'ga taklif qildi</h1>
        <p className="mt-2 text-[15px] leading-snug opacity-90">
          O'quvchilar test ishlab, reyting va nishon yig'adi. O'qituvchilar testni guruhiga yuboradi, tekshirish avtomatik.
        </p>
        {r.claimed && (
          <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-[13px] font-semibold">
            <CheckCircle2 size={15} /> Taklif bonusi faollashdi
          </div>
        )}
      </section>

      <div className="space-y-2">
        {PERKS.map((p) => (
          <div key={p.title} className="flex gap-3 rounded-card bg-card p-4 shadow-card">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-pen-soft text-pen">{p.icon}</span>
            <div className="min-w-0">
              <div className="font-semibold">{p.title}</div>
              <p className="text-[13px] leading-snug text-hint">{p.text}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-2 pb-4">
        <Button
          size="lg"
          onClick={() => {
            haptic.tap()
            openTgLink(r.groupLink)
          }}
        >
          <Bot size={18} /> O'qituvchiman: botni guruhimga qo'shaman
        </Button>
        {r.claimed && <p className="text-center text-[13px] text-hint">O'qituvchilarga {r.trialDays} kun bepul</p>}
        <Button size="lg" variant="secondary" onClick={() => navigate(canTeach ? "/teacher" : "/student", { replace: true })}>
          O'quvchiman: ilovani ochaman
        </Button>
      </div>
    </Screen>
  )
}
