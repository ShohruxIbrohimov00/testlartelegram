import { initTelegram } from "./telegram"
import * as api from "./api"
import { useSession } from "@/store/session"
import { useTests } from "@/store/tests"
import { useBilling } from "@/store/billing"

export const WEB_SESSION_KEY = "webSession"
/** Tanishtiruv sahifasi ko'rilgan (localStorage) */
export const WELCOME_SEEN = "welcomeSeen"

/** Brauzerda, kirilmagan: sahifa kirish oynasini ko'rsatadi */
export class NeedLoginError extends Error {
  constructor() {
    super("Kirish kerak")
  }
}

function readWebSession(): string {
  try {
    return localStorage.getItem(WEB_SESSION_KEY) || ""
  } catch {
    return ""
  }
}

export function saveWebSession(token: string) {
  try {
    localStorage.setItem(WEB_SESSION_KEY, token)
  } catch {
    /* maxfiy oyna — faqat shu sahifa uchun */
  }
  api.setSessionToken(token)
}

export function clearWebSession() {
  try {
    localStorage.removeItem(WEB_SESSION_KEY)
  } catch {
    /* yo'q */
  }
  api.setSessionToken("")
}

export async function initApp(): Promise<void> {
  // 1. Telegram sessiyasi. Brauzerda: bot orqali kirilgan sessiya, bo'lmasa — demo (backend DEV_AUTH=1) yoki kirish oynasi
  const tg = await initTelegram()
  const session = useSession.getState()
  const webToken = tg.isMock ? readWebSession() : ""
  const isMock = tg.isMock && !webToken
  session.setIsMock(isMock)

  if (!tg.isMock) {
    api.setInitData(tg.initData)
  } else if (webToken) {
    api.setSessionToken(webToken)
  } else {
    // Demo: X-Role sarlavhasi uchun rol URL'dan (?role=) yoki saqlangan holatdan
    session.setRole(tg.mockRole ?? session.role)
  }

  // 2. Rollarni FAQAT server aniqlaydi: guruh admini = o'qituvchi, a'zo = o'quvchi
  let me: api.Me
  try {
    me = await api.getMe()
  } catch (e) {
    // Brauzerda sessiya yo'q yoki tugagan (productionda demo rejim o'chiq) — kirish oynasi
    if (tg.isMock && e instanceof api.ApiError && e.status === 401) {
      clearWebSession()
      throw new NeedLoginError()
    }
    throw e
  }
  const canTeach = me.adminGroups.length > 0
  // Oldin admin bo'lmagan, endi admin bo'lgan bo'lsa — saqlangan "student" rolini yangilaymiz
  const becameTeacher = canTeach && !session.canTeach
  session.setCanTeach(canTeach)
  session.setPlatformAdmin(!!me.platformAdmin)
  if (me.studentId) session.setStudentId(me.studentId)
  if (me.name) session.setStudentName(me.name)
  if (!isMock) {
    // Telegram'da (yoki brauzerda bot orqali kirilgan): admin bo'lsa o'qituvchi ko'rinishidan boshlaymiz (keyin almashtirsa — saqlanadi)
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
