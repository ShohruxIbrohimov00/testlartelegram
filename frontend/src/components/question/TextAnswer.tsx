import { CheckCircle2, Info, XCircle } from "lucide-react"
import { cn } from "@/lib/utils"

/** Javob formati izohi — yozma javobli savollarda majburiy */
export function FormatHint({ hint, className }: { hint?: string; className?: string }) {
  if (!hint) return null
  return (
    <div className={cn("flex items-start gap-2.5 rounded-2xl bg-pen-soft px-3.5 py-2.5 text-pen", className)}>
      <Info size={17} className="mt-px shrink-0" />
      <p className="text-[14px] font-medium leading-snug">
        <span className="opacity-75">Javob formati: </span>
        {hint}
      </p>
    </div>
  )
}

export function TextAnswer({
  value,
  onChange,
  hint,
  review,
}: {
  value: string
  onChange?: (v: string) => void
  hint?: string
  /** tahlil: qabul qilinadigan javoblar va to'g'rimi */
  review?: { accept: string[]; ok: boolean }
}) {
  if (review)
    return (
      <div className="space-y-2">
        <div
          className={cn(
            "flex items-center gap-3 rounded-2xl px-4 py-3",
            review.ok ? "bg-success/10 text-success" : "bg-danger/8 text-danger",
          )}
        >
          {review.ok ? <CheckCircle2 size={20} /> : <XCircle size={20} />}
          <div className="min-w-0">
            <p className="text-xs font-medium opacity-80">Sizning javobingiz</p>
            <p className={cn("break-words text-[17px] font-semibold", !value && "italic opacity-70")}>{value || "javob yozilmagan"}</p>
          </div>
        </div>
        {!review.ok && (
          <p className="px-1 text-[15px]">
            <span className="text-hint">To'g'ri javob: </span>
            <span className="font-semibold text-success">{review.accept.join(" yoki ")}</span>
          </p>
        )}
      </div>
    )

  return (
    <div className="space-y-3">
      <FormatHint hint={hint} />
      <label className="block">
        <span className="sr-only">Javobingiz</span>
        <input
          value={value}
          onChange={(e) => onChange?.(e.target.value)}
          placeholder="Javobni shu yerga yozing"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          maxLength={300}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          className={cn(
            "h-14 w-full rounded-[22px] border-2 bg-card px-5 text-[18px] font-semibold text-ink shadow-card outline-none transition-[border-color,box-shadow] placeholder:font-normal placeholder:text-hint/70",
            value ? "border-pen" : "border-transparent",
            "focus:border-pen focus:shadow-[0_0_0_4px_var(--c-pen-soft)]",
          )}
        />
      </label>
    </div>
  )
}
