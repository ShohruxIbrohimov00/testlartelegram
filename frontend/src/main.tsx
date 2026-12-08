import { useEffect, useState } from "react"
import ReactDOM from "react-dom/client"
import { BrowserRouter } from "react-router-dom"
import App from "./App"
import { initApp } from "@/lib/init"
import { Toaster } from "@/components/ui/toast"
import { Celebration, celebrate } from "@/components/game/Celebrate"

// Faqat ishlab chiqishda: tabrik oynasini qo'lda sinash
if (import.meta.env.DEV) (window as any).__celebrate = celebrate
import { Spinner } from "@/components/ui/spinner"
import "./index.css"

function Root() {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    initApp()
      .then(() => setReady(true))
      .catch((e) => setError(e?.message || "Ilovani yuklab bo'lmadi"))
  }, [])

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
    <BrowserRouter>
      <App />
      <Toaster />
      <Celebration />
    </BrowserRouter>
  )
}

ReactDOM.createRoot(document.getElementById("root")!).render(<Root />)