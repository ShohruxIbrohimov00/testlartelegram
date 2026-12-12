import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"
import { Spinner } from "./spinner"

const buttonVariants = cva(
  "relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap font-semibold transition-[transform,background-color,color,opacity] duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45",
  {
    variants: {
      variant: {
        primary: "bg-pen text-primary-fg hover:brightness-110",
        secondary: "bg-pen-soft text-pen hover:bg-pen/15",
        outline: "border border-line bg-card text-ink hover:bg-raised",
        quiet: "bg-raised text-ink hover:bg-line",
        ghost: "text-pen hover:bg-pen-soft",
        danger: "bg-danger text-white hover:brightness-110",
        "danger-soft": "bg-danger/10 text-danger hover:bg-danger/15",
      },
      size: {
        sm: "h-9 rounded-xl px-3 text-sm",
        md: "h-11 rounded-2xl px-4 text-[15px]",
        lg: "btn-lg h-[52px] w-full rounded-2xl px-5 text-base",
        icon: "h-10 w-10 rounded-full",
        "icon-sm": "h-8 w-8 rounded-full",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  loading?: boolean
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, onClick, loading, disabled, children, type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(buttonVariants({ variant, size }), className)}
      onClick={(e) => {
        haptic.tap()
        onClick?.(e)
      }}
      {...props}
    >
      {loading ? (
        <>
          <span className="invisible inline-flex items-center gap-2">{children}</span>
          <span className="absolute inset-0 grid place-items-center">
            <Spinner size={18} />
          </span>
        </>
      ) : (
        children
      )}
    </button>
  ),
)
Button.displayName = "Button"
