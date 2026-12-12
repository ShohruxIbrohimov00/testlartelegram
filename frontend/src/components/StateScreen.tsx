import type { ReactNode } from "react"
import { m as motion } from "motion/react"

/** To'liq ekranli holat: test topilmadi, yopilgan va h.k. */
export function StateScreen({
  icon,
  title,
  text,
  action,
  tone = "pen",
}: {
  icon: ReactNode
  title: string
  text: string
  action?: ReactNode
  tone?: "pen" | "red" | "green" | "amber"
}) {
  const t = {
    pen: "bg-pen-soft text-pen",
    red: "bg-danger/10 text-danger",
    green: "bg-success/12 text-success",
    amber: "bg-warning/12 text-warning",
  }[tone]
  return (
    <div className="flex min-h-dvh flex-col bg-paper md:justify-center">
      <motion.div
        className="mx-auto flex w-full max-w-[400px] flex-1 flex-col items-center justify-center px-6 text-center md:max-w-[480px] md:flex-none"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className={`mb-5 grid h-20 w-20 place-items-center rounded-full ${t}`}>{icon}</div>
        <h1 className="text-[22px] font-bold leading-tight tracking-[-0.02em]">{title}</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-hint">{text}</p>
      </motion.div>
      {action && (
        <div className="safe-bottom mx-auto flex w-full max-w-[400px] flex-col gap-2 px-6 pt-4 md:pt-7">{action}</div>
      )}
    </div>
  )
}
