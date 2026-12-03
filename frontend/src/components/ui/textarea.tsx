import * as React from "react"
import { cn } from "@/lib/utils"

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        "min-h-24 w-full resize-y rounded-xl border border-border bg-bg px-4 py-3 text-base outline-none placeholder:text-hint focus:border-primary",
        className,
      )}
      {...props}
    />
  ),
)
Textarea.displayName = "Textarea"