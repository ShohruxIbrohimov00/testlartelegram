import { m as motion } from "motion/react"
import { cn } from "@/lib/utils"

export type BubbleState = "idle" | "filled" | "correct" | "wrong"

/**
 * Javoblar varag'idagi doiracha — ilovaning asosiy belgisi.
 * filled: o'quvchi ruchkada bo'yagan, correct: yashil, wrong: ustozning qizil chizig'i.
 */
export function Bubble({
  letter,
  state = "idle",
  size = 40,
  square,
  className,
}: {
  letter: string
  state?: BubbleState
  size?: number
  /** Kvadrat — bir nechta javob tanlanadigan savollar uchun */
  square?: boolean
  className?: string
}) {
  const shape = square ? "rounded-[30%]" : "rounded-full"
  const fill = state === "filled" ? "bg-pen text-primary-fg" : state === "correct" ? "bg-success text-white" : ""
  return (
    <span
      aria-hidden
      className={cn(
        "relative grid shrink-0 place-items-center border-2 font-bold transition-colors duration-150",
        state === "idle" && "border-hint/35 text-hint",
        (state === "filled" || state === "correct") && "border-transparent",
        state === "wrong" && "border-danger text-danger",
        shape,
        fill,
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
    >
      {(state === "filled" || state === "correct") && (
        <motion.span
          className={cn("absolute inset-0", shape, state === "filled" ? "bg-pen" : "bg-success")}
          initial={{ scale: 0.4, opacity: 0.4 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 600, damping: 26 }}
        />
      )}
      <span className="relative">{letter}</span>
      {state === "wrong" && (
        <svg className="absolute -inset-1 text-danger" viewBox="0 0 48 48" fill="none">
          <path d="M9 39 L39 9" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
        </svg>
      )}
    </span>
  )
}
