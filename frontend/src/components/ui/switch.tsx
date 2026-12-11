import { m as motion } from "motion/react"
import { Check } from "lucide-react"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"

export function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  label?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        haptic.select()
        onChange(!checked)
      }}
      className={cn(
        "relative flex h-[30px] w-[50px] shrink-0 items-center rounded-full p-[3px] transition-colors duration-200",
        checked ? "justify-end bg-pen" : "justify-start bg-hint/30",
        disabled && "cursor-not-allowed opacity-45",
      )}
    >
      <motion.span
        layout
        transition={{ type: "spring", stiffness: 700, damping: 38 }}
        className="h-6 w-6 rounded-full bg-white shadow-[0_2px_4px_rgba(0,0,0,0.2)]"
      />
    </button>
  )
}

export function Checkbox({ checked, className }: { checked: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid h-6 w-6 shrink-0 place-items-center rounded-lg border-2 transition-colors",
        checked ? "border-pen bg-pen text-primary-fg" : "border-hint/40 bg-card",
        className,
      )}
    >
      {checked && <Check size={15} strokeWidth={3} />}
    </span>
  )
}
