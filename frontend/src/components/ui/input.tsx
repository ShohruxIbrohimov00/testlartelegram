import * as React from "react"
import { cn } from "@/lib/utils"

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "h-12 w-full rounded-xl border border-border bg-bg px-4 text-base outline-none placeholder:text-hint focus:border-primary",
        className,
      )}
      {...props}
    />
  ),
)
Input.displayName = "Input"