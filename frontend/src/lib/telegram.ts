export type Role = "teacher" | "student"

export interface TgUser {
  id: number
  first_name: string
  last_name?: string
  username?: string
}

interface TgWebApp {
  initData: string
  initDataUnsafe: { user?: TgUser; start_param?: string }
  colorScheme: "light" | "dark"
  ready: () => void
  expand: () => void
  setHeaderColor?: (c: string) => void
  setBackgroundColor?: (c: string) => void
  disableVerticalSwipes?: () => void
  openLink?: (url: string) => void
  openTelegramLink?: (url: string) => void
  onEvent?: (e: string, cb: () => void) => void
  BackButton?: {
    show: () => void
    hide: () => void
    onClick: (cb: () => void) => void
    offClick: (cb: () => void) => void
  }
  HapticFeedback?: {
    impactOccurred: (s: "light" | "medium" | "heavy") => void
    notificationOccurred: (t: "error" | "success" | "warning") => void
    selectionChanged: () => void
  }
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp }
  }
}

export interface Session {
  isMock: boolean
  user: TgUser
  initData: string
  /** Mini App ochilganda o'tiladigan sahifa (start_param dan) */
  startPath: string | null
  /** Faqat demo rejimda: ?role= parametri (yo'q bo'lsa — saqlangan rol) */
  mockRole: Role | null
}

function loadTelegramScript(timeoutMs = 1500): Promise<void> {
    return new Promise((resolve) => {
      if (window.Telegram?.WebApp) return resolve()
      const s = document.createElement("script")
      s.src = "https://telegram.org/js/telegram-web-app.js"
      s.onerror = () => {
        console.warn("[Telegram] Script yuklanmadi (demo rejimi)")
        resolve()
      }
      s.onload = () => resolve()
      document.head.appendChild(s)
      setTimeout(() => {
        if (!window.Telegram?.WebApp) {
          console.warn("[Telegram] Timeout (demo rejimi)")
          resolve()
        }
      }, timeoutMs)
    })
}

/** start_param: test_<id> — test, practice_<id> — kutubxona mashqi, billing — obuna, schedule_<markaz> — dars jadvali. Ochiladigan sahifa manzilini qaytaradi. */
function parseStartParam(p?: string | null): string | null {
  if (!p) return null
  if (p === "billing") return "/teacher/billing"
  if (p === "admin") return "/admin/payments"
  if (p === "achievements") return "/student/achievements"
  const lg = /^league_(.+)$/.exec(p)
  if (lg) return `/league/${encodeURIComponent(lg[1])}`
  const sch = /^schedule_(.+)$/.exec(p)
  if (sch) return `/teacher/center/${encodeURIComponent(sch[1])}?tab=schedule`
  const m = /^(test|practice)_(.+)$/.exec(p)
  return m ? `/${m[1]}/${encodeURIComponent(m[2])}` : null
}

export async function initTelegram(): Promise<Session> {
  await loadTelegramScript()
  const wa = window.Telegram?.WebApp

  if (wa && wa.initData) {
    applyTheme(wa.colorScheme)
    wa.onEvent?.("themeChanged", () => applyTheme(window.Telegram?.WebApp?.colorScheme ?? "light"))
    wa.ready()
    wa.expand()
    wa.disableVerticalSwipes?.()
    return {
      isMock: false,
      user: wa.initDataUnsafe.user!,
      initData: wa.initData,
      startPath: parseStartParam(wa.initDataUnsafe.start_param),
      // Haqiqiy rolni backend (/api/me) aniqlaydi
      mockRole: null,
    }
  }

  // Brauzerda: tizim temasiga ergashamiz
  const mq = window.matchMedia?.("(prefers-color-scheme: dark)")
  applyTheme(mq?.matches ? "dark" : "light")
  mq?.addEventListener?.("change", (e) => applyTheme(e.matches ? "dark" : "light"))

  // Brauzerda ishlab chiqish rejimi: ?role=teacher|student&test=12
  const q = new URLSearchParams(window.location.search)
  return {
    isMock: true,
    user: { id: 1, first_name: "Shohrux", last_name: "Test", username: "mock" },
    initData: "",
    startPath: q.get("test") ? `/test/${encodeURIComponent(q.get("test")!)}` : null,
    mockRole: q.get("role") === "teacher" ? "teacher" : q.get("role") === "student" ? "student" : null,
  }
}

export const haptic = {
  tap: () => window.Telegram?.WebApp?.HapticFeedback?.impactOccurred("light"),
  select: () => window.Telegram?.WebApp?.HapticFeedback?.selectionChanged(),
  success: () => window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred("success"),
  error: () => window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred("error"),
  warning: () => window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred("warning"),
}

/** Ilova temasini qo'llaydi va Telegram sarlavha/fon rangini moslaydi */
export function applyTheme(scheme: "light" | "dark") {
  const root = document.documentElement
  root.dataset.theme = scheme
  const css = getComputedStyle(root)
  const paper = css.getPropertyValue("--c-paper").trim()
  const wa = window.Telegram?.WebApp
  try {
    wa?.setHeaderColor?.(paper)
    wa?.setBackgroundColor?.(paper)
  } catch {
    /* eski Telegram versiyalari */
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", paper)
}

export const tgBackButton = () => window.Telegram?.WebApp?.initData ? window.Telegram.WebApp.BackButton : undefined

/** Tashqi havola (to'lov sahifasi): Telegram ichida — tizim brauzerida, demo'da — yangi oynada */
export function openLink(url: string) {
  const wa = window.Telegram?.WebApp
  if (wa?.openLink && wa.initData) wa.openLink(url)
  else window.open(url, "_blank", "noopener")
}

/** t.me havolasi: Telegram ichida — shu ilovada, demo'da — yangi oynada */
export function openTgLink(url: string) {
  const wa = window.Telegram?.WebApp
  if (wa?.openTelegramLink && wa.initData) wa.openTelegramLink(url)
  else window.open(url, "_blank", "noopener")
}

/** Botni guruhga admin qilib qo'shish havolasi (kerakli huquqlar bilan) */
export function addBotToGroupLink(botUsername: string) {
  const u = botUsername.replace(/^@/, "")
  return `https://t.me/${u}?startgroup=testai&admin=change_info+delete_messages+restrict_members+invite_users+pin_messages+manage_topics`
}
