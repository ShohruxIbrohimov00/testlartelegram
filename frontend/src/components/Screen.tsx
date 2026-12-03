import type { ReactNode } from "react"
import { motion } from "motion/react"

export function Screen({
  title,
  subtitle,
  actions,
  children,
}: {
  title?: string
  subtitle?: string
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <motion.div
      className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 md:p-6 lg:p-8"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
    >
      {(title || actions) && (
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            {title && <h1 className="text-2xl font-bold md:text-3xl">{title}</h1>}
            {subtitle && <p className="mt-1 text-sm text-hint">{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </motion.div>
  )
}