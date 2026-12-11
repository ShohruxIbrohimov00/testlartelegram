import { create } from "zustand"
import { AnimatePresence, m as motion } from "motion/react"
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"

type Tone = "success" | "error" | "info" | "warning"

interface ToastItem {
  id: number
  tone: Tone
  title: string
  text?: string
}

interface ToastState {
  items: ToastItem[]
  push: (t: Omit<ToastItem, "id">) => void
  dismiss: (id: number) => void
}

let seq = 0

const useToasts = create<ToastState>((set, get) => ({
  items: [],
  push: (t) => {
    const id = ++seq
    set({ items: [...get().items.slice(-2), { ...t, id }] })
    setTimeout(() => get().dismiss(id), t.tone === "error" ? 5000 : 3200)
  },
  dismiss: (id) => set({ items: get().items.filter((i) => i.id !== id) }),
}))

/** Istalgan joydan chaqiriladi: toast.success("Saqlandi") */
export const toast = {
  success: (title: string, text?: string) => {
    haptic.success()
    useToasts.getState().push({ tone: "success", title, text })
  },
  error: (title: string, text?: string) => {
    haptic.error()
    useToasts.getState().push({ tone: "error", title, text })
  },
  warning: (title: string, text?: string) => {
    haptic.warning()
    useToasts.getState().push({ tone: "warning", title, text })
  },
  info: (title: string, text?: string) => useToasts.getState().push({ tone: "info", title, text }),
}

const ICON = { success: CheckCircle2, error: XCircle, warning: AlertTriangle, info: Info }
const COLOR = { success: "text-success", error: "text-danger", warning: "text-warning", info: "text-pen" }

export function Toaster() {
  const items = useToasts((s) => s.items)
  const dismiss = useToasts((s) => s.dismiss)
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex flex-col items-center gap-2 px-3 pt-[max(12px,env(safe-area-inset-top))]"
    >
      <AnimatePresence initial={false}>
        {items.map((t) => {
          const Icon = ICON[t.tone]
          return (
            <motion.button
              key={t.id}
              type="button"
              layout
              onClick={() => dismiss(t.id)}
              initial={{ opacity: 0, y: -24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -16, scale: 0.96 }}
              transition={{ type: "spring", stiffness: 500, damping: 34 }}
              className="pointer-events-auto flex w-full max-w-[420px] items-start gap-3 rounded-2xl bg-ink px-4 py-3 text-left text-paper shadow-float"
            >
              <Icon size={20} className={cn("mt-0.5 shrink-0", COLOR[t.tone], "brightness-125")} />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold leading-snug">{t.title}</span>
                {t.text && <span className="mt-0.5 block text-[13px] leading-snug opacity-70">{t.text}</span>}
              </span>
            </motion.button>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
