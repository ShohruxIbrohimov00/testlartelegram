import { Component, type ReactNode } from "react"
import { RotateCcw, TriangleAlert } from "lucide-react"

/**
 * Sahifada kutilmagan xato bo'lsa qora/bo'sh ekran o'rniga tushunarli oyna: qayta urinish yoki bosh sahifa.
 * resetKey o'zgarganda (boshqa sahifaga o'tilganda) xato holati tozalanadi.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error("Sahifa xatosi:", error)
  }

  componentDidUpdate(prev: { resetKey?: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null })
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="mx-auto flex min-h-[70dvh] max-w-[420px] flex-col items-center justify-center gap-3 px-6 text-center">
        <span className="grid h-14 w-14 place-items-center rounded-full bg-warning/15 text-warning">
          <TriangleAlert size={26} />
        </span>
        <h2 className="text-[20px] font-bold">Sahifa ochilmadi</h2>
        <p className="text-[14px] leading-snug text-hint">Kutilmagan xato yuz berdi. Qayta urinib ko'ring — ma'lumotlaringiz saqlangan.</p>
        <div className="mt-2 flex w-full gap-2">
          <button
            type="button"
            onClick={() => this.setState({ error: null })}
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-pen font-semibold text-white"
          >
            <RotateCcw size={17} /> Qayta urinish
          </button>
          <button type="button" onClick={() => window.location.assign("/")} className="h-12 flex-1 rounded-2xl bg-raised font-semibold">
            Bosh sahifa
          </button>
        </div>
        <p className="mt-2 break-all text-[11px] text-hint/70">{this.state.error.message}</p>
      </div>
    )
  }
}
