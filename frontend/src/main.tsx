import { lazy, Suspense, useEffect, useState } from "react"
import ReactDOM from "react-dom/client"
import { BrowserRouter } from "react-router-dom"
import { LazyMotion } from "motion/react"
import { Send } from "lucide-react"
import App, { preloadPage } from "./App"
import { initApp, NeedLoginError } from "@/lib/init"
import { Toaster } from "@/components/ui/toast"
import { celebrate, useCelebrate } from "@/components/game/celebrateStore"

// Faqat ishlab chiqishda: tabrik oynasini qo'lda sinash
if (import.meta.env.DEV) (window as any).__celebrate = celebrate
import { Spinner } from "@/components/ui/spinner"
import "./index.css"

const loadMotion = () => import("@/lib/motionFeatures").then((r) => r.default)

// Tabrik oynasi (medal, animatsiya) faqat birinchi tabrikda yuklanadi
const Celebration = lazy(() => import("@/components/game/Celebrate").then((m) => ({ default: m.Celebration })))
function CelebrationGate() {
  const has = useCelebrate((s) => s.queue.length > 0)
  // Bir marta yuklangach — doim joyida (yopilish animatsiyasi uchun)
  const [used, setUsed] = useState(false)
  if (has && !used) setUsed(true)
  if (!has && !used) return null
  return <Suspense fallback={null}><Celebration /></Suspense>
}

// Brauzerdan kirish oynasi (faqat Telegram'siz, kirilmaganda)
const WebLogin = lazy(() => import("@/pages/WebLogin").then((m) => ({ default: m.WebLogin })))

// Kirishsiz ochiladigan sahifalar: tanishtiruv, oferta, maxfiylik
const Landing = lazy(() => import("@/pages/public/Landing").then((m) => ({ default: m.Landing })))
const LegalPage = lazy(() => import("@/pages/public/Legal").then((m) => ({ default: m.LegalPage })))
const path = window.location.pathname.replace(/\/+$/, "") || "/"
const PUBLIC_PAGE = path === "/oferta" ? "offer" : path === "/maxfiylik" ? "privacy" : path === "/haqida" ? "about" : null

// Ochiladigan sahifa kodi server javobini kutmasdan, parallel yuklana boshlaydi
if (!PUBLIC_PAGE) preloadPage()

function Root() {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [needLogin, setNeedLogin] = useState(false)
  const [login, setLogin] = useState(path !== "/")

  useEffect(() => {
    if (PUBLIC_PAGE) return
    initApp()
      .then(() => setReady(true))
      .catch((e) => (e instanceof NeedLoginError ? setNeedLogin(true) : setError(e?.message || "Ilovani yuklab bo'lmadi")))
  }, [])

  const goLogin = () => (PUBLIC_PAGE ? window.location.assign("/kirish") : setLogin(true))

  if (PUBLIC_PAGE || (needLogin && !login)) {
    return (
      <Suspense fallback={<div className="grid min-h-dvh place-items-center bg-paper text-pen"><Spinner size={28} /></div>}>
        {PUBLIC_PAGE === "offer" || PUBLIC_PAGE === "privacy" ? (
          <LegalPage kind={PUBLIC_PAGE} />
        ) : (
          <Landing
            start={{ label: "Telegram orqali boshlash", icon: <Send size={18} />, onClick: goLogin }}
            other={{ label: "Kirish", onClick: goLogin }}
          />
        )}
      </Suspense>
    )
  }

  if (needLogin) {
    return (
      <Suspense fallback={<div className="grid min-h-dvh place-items-center bg-paper text-pen"><Spinner size={28} /></div>}>
        <WebLogin />
      </Suspense>
    )
  }

  if (error) {
    return (
      <div className="grid min-h-dvh place-items-center bg-paper p-8">
        <div className="max-w-sm text-center">
          <h1 className="text-[22px] font-bold tracking-[-0.02em]">Ilovani yuklab bo'lmadi</h1>
          <p className="mt-2 text-hint">{error}</p>
          <p className="mt-1 text-sm text-hint">Internetni yoki server ishlayotganini tekshiring.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 h-12 w-full rounded-2xl bg-pen font-semibold text-primary-fg"
          >
            Qayta urinish
          </button>
        </div>
      </div>
    )
  }

  if (!ready) {
    return (
      <div className="grid min-h-dvh place-items-center bg-paper text-pen">
        <Spinner size={28} />
      </div>
    )
  }

  return (
    <LazyMotion features={loadMotion}>
    <BrowserRouter>
      <App />
      <Toaster />
      <CelebrationGate />
    </BrowserRouter>
    </LazyMotion>
  )
}

ReactDOM.createRoot(document.getElementById("root")!).render(<Root />)