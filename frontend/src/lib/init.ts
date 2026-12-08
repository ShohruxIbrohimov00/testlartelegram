import { initTelegram } from "./telegram"
import * as api from "./api"
import { useSession } from "@/store/session"
import { useTests } from "@/store/tests"
import { useBilling } from "@/store/billing"

export async function initApp(): Promise<void> {
  // 1. Telegram sessiyasi (brauzerda — demo rejim, backend DEV_AUTH=1)
  const tg = await initTelegram()
  const session = useSession.getState()
  session.setIsMock(tg.isMock)

  if (tg.isMock) {
    // Demo: X-Role sarlavhasi uchun rol URL'dan (?role=) yoki saqlangan holatdan
    session.setRole(tg.mockRole ?? session.role)
  } else {
    api.setInitData(tg.initData)
  }

  // 2. Rollarni FAQAT server aniqlaydi: guruh admini = o'qituvchi, a'zo = o'quvchi
  const me = await api.getMe()
  const canTeach = me.adminGroups.length > 0
  // Oldin admin bo'lmagan, endi admin bo'lgan bo'lsa — saqlangan "student" rolini yangilaymiz
  const becameTeacher = canTeach && !session.canTeach
  session.setCanTeach(canTeach)
  session.setPlatformAdmin(!!me.platformAdmin)
  if (me.studentId) session.setStudentId(me.studentId)
  if (me.name) session.setStudentName(me.name)
  if (!tg.isMock) {
    // Telegram'da: admin bo'lsa o'qituvchi ko'rinishidan boshlaymiz (keyin almashtirsa — saqlanadi)
    if (!canTeach) session.setRole("student")
    else if (becameTeacher || !localStorage.getItem("session")) session.setRole("teacher")
  } else if (!canTeach) {
    session.setRole("student")
  }

  // 3. Ma'lumotlarni yuklash (billing faqat adminlarga)
  const results = await Promise.allSettled([
    useTests.getState().load(),
    canTeach ? useBilling.getState().load() : Promise.resolve(),
  ])
  for (const r of results) {
    if (r.status === "rejected") console.warn("[init] Yuklashda xatolik:", r.reason)
  }

  // 4. Tugmadan ochilgan: startapp=test_<id>, practice_<id> yoki billing — darhol shu sahifani ochamiz
  if (tg.startPath) {
    window.history.replaceState(null, "", tg.startPath)
  }
}
