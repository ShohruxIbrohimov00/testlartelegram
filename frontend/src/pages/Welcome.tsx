import { useEffect } from "react"
import { useNavigate } from "react-router-dom"
import { Plus } from "lucide-react"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { WELCOME_SEEN } from "@/lib/init"
import { addBotToGroupLink, haptic, openTgLink } from "@/lib/telegram"
import { Landing } from "@/pages/public/Landing"
import { useBilling } from "@/store/billing"
import { useSession } from "@/store/session"
import { useTests } from "@/store/tests"

/** /welcome — ilova ichidagi tanishtiruv: o'qituvchi botni guruhiga qo'shadi, o'quvchi mashqqa o'tadi */
export function Welcome() {
  const navigate = useNavigate()
  const bot = useTests((s) => s.botUsername)
  const canTeach = useSession((s) => s.canTeach)
  const role = useSession((s) => s.role)

  const leave = (to: string) => {
    localStorage.setItem(WELCOME_SEEN, "1")
    navigate(to, { replace: true })
  }

  // Botni guruhga qo'shib qaytganda: guruh ulangan bo'lsa, o'qituvchi bo'limi o'zi ochiladi
  useEffect(() => {
    if (useSession.getState().canTeach) return
    let off = false
    let busy = false
    const check = async () => {
      if (document.visibilityState !== "visible" || busy) return
      busy = true
      try {
        const me = await api.getMe()
        if (off || me.adminGroups.length === 0) return
        await Promise.allSettled([useTests.getState().load(), useBilling.getState().load()])
        if (off) return
        const s = useSession.getState()
        s.setCanTeach(true)
        s.setRole("teacher")
        haptic.success()
        toast.success("Guruh ulandi", me.adminGroups[0].name)
        leave("/teacher")
      } catch {
        /* keyingi urinishda */
      } finally {
        busy = false
      }
    }
    const timer = setInterval(check, 5000)
    document.addEventListener("visibilitychange", check)
    return () => {
      off = true
      clearInterval(timer)
      document.removeEventListener("visibilitychange", check)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Landing
      keepTheme
      start={
        canTeach
          ? { label: "Kursga o'tish", onClick: () => leave("/teacher") }
          : { label: "Botni guruhimga qo'shish", icon: <Plus size={19} />, onClick: () => openTgLink(addBotToGroupLink(bot)) }
      }
      other={canTeach ? { label: "Yopish", onClick: () => leave(role === "teacher" ? "/teacher" : "/student") } : { label: "Men o'quvchiman", onClick: () => leave("/student") }}
    />
  )
}
