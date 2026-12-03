import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-[3px] text-xs font-semibold leading-none [&_svg]:shrink-0",
  {
    variants: {
      tone: {
        neutral: "bg-raised text-hint",
        primary: "bg-pen-soft text-pen",
        success: "bg-success/12 text-success",
        danger: "bg-danger/12 text-danger",
        warning: "bg-warning/14 text-warning",
        solid: "bg-pen text-primary-fg",
      },
      dot: { true: "pl-2", false: "" },
    },
    defaultVariants: { tone: "neutral", dot: false },
  },
)

export function Badge({
  className,
  tone,
  dot,
  children,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return (
    <span className={cn(badgeVariants({ tone, dot }), className)} {...props}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  )
}
