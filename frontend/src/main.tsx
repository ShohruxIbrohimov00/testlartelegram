import { useEffect, useState } from "react"
import ReactDOM from "react-dom/client"
import { BrowserRouter } from "react-router-dom"
import App from "./App"
import { initApp } from "@/lib/init"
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
      <div className="grid min-h-dvh place-items-center bg-bg p-8">
        <div className="max-w-md space-y-3 text-center">
          <h1 className="text-xl font-bold text-danger">Ilovani yuklab bo'lmadi</h1>
          <p className="text-hint">{error}</p>
          <p className="text-sm text-hint">
            Backend server ishga tushganini tekshiring (port 8080).
          </p>
        </div>
      </div>
    )
  }

  if (!ready) {
    return (
      <div className="grid min-h-dvh place-items-center bg-bg">
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-hint">Yuklanmoqda…</p>
        </div>
      </div>
    )
  }

  return (
    <BrowserRouter>
      <App />
    </BrowserRouter>
  )
}

ReactDOM.createRoot(document.getElementById("root")!).render(<Root />)