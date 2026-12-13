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
  /** Bot API 7.8+: Telegram hikoyasiga ulashish */
  shareToStory?: (mediaUrl: string, params?: { text?: string; widget_link?: { url: string; name?: string } }) => void
  /** Bot API 8.0+: faylni yuklab olish */
  downloadFile?: (params: { url: string; file_name: string }, cb?: (ok: boolean) => void) => void
  isVersionAtLeast?: (v: string) => boolean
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

/** Telegram ichida ochilganmi: Telegram manzilga tgWebAppData qo'shadi (skript hali yuklanmagan bo'lsa ham) */
function insideTelegram(): boolean {
  return /tgWebAppData=/.test(window.location.hash) || /tgWebAppData=/.test(window.location.search)
}

// Telegram ichida sekin internetda skriptni uzoqroq kutamiz, brauzerda (demo) — tez o'tamiz
function loadTelegramScript(timeoutMs = insideTelegram() ? 15000 : 1500): Promise<void> {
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

/** start_param: test_<id> — test, book_<id> — kitob, practice_<id> — kutubxona mashqi, billing — obuna, schedule_<markaz> — dars jadvali. Ochiladigan sahifa manzilini qaytaradi. */
export function parseStartParam(p?: string | null): string | null {
  if (!p) return null
  if (p === "billing") return "/teacher/billing"
  if (p === "welcome") return "/welcome"
  if (p === "admin") return "/admin/payments"
  if (p === "achievements") return "/student/achievements"
  if (p === "invite") return "/invite"
  if (p === "regions") return "/regions"
  if (p === "courses") return "/courses"
  // Reklama havolalari: open — fan tanlash, open_matematika — shu fan darrov ochiladi
  if (p === "open") return "/open"
  const op = /^open_([a-z]{3,20})$/i.exec(p)
  if (op) return `/open/${op[1].toLowerCase()}`
  const bk = /^book_([a-z0-9_]{2,24})$/i.exec(p)
  if (bk) return `/book/${bk[1]}`
  const crs = /^course_([a-z0-9]{2,24})$/i.exec(p)
  if (crs) return `/course/${crs[1]}`
  const pay = /^pay_([a-z0-9]{2,24})(?:_([a-z0-9_-]{1,40}))?$/i.exec(p)
  if (pay) return `/course/${pay[1]}/pay${pay[2] ? `?student=${pay[2]}` : ""}`
  const ch = /^ch_([a-z0-9]{4,16})$/i.exec(p)
  if (ch) return `/challenge/${ch[1].toLowerCase()}`
  const ref = /^ref_([a-z0-9]{3,12})$/i.exec(p)
  if (ref) return `/join/${ref[1].toLowerCase()}`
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

/** Matn + havolani Telegram'dagi istalgan chatga yuborish oynasi */
export function shareToChat(url: string, text: string) {
  openTgLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`)
}

/** Hikoyaga ulashish mumkinmi (Telegram 7.8+, mobil) */
export function canShareStory() {
  const wa = window.Telegram?.WebApp
  return !!(wa?.initData && wa.shareToStory && (wa.isVersionAtLeast?.("7.8") ?? false))
}

export function shareStory(mediaUrl: string, text: string, link?: { url: string; name: string }) {
  window.Telegram?.WebApp?.shareToStory?.(mediaUrl, { text, widget_link: link })
}

/** Rasmni saqlash: Telegram 8.0+ — downloadFile, aks holda brauzerda yuklab olish */
export function saveImage(url: string, fileName: string, blob?: Blob) {
  const wa = window.Telegram?.WebApp
  if (wa?.initData && wa.downloadFile && (wa.isVersionAtLeast?.("8.0") ?? false)) {
    wa.downloadFile({ url, file_name: fileName })
    return
  }
  const a = document.createElement("a")
  a.href = blob ? URL.createObjectURL(blob) : url
  a.download = fileName
  a.click()
}
