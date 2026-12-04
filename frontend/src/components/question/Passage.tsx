import { useEffect, useRef, useState } from "react"
import { BookOpenText, CheckCircle2, Expand, XCircle } from "lucide-react"
import { Rich } from "@/components/Rich"
import { Sheet } from "@/components/ui/modal"
import { ChoiceList } from "./ChoiceList"
import { cn } from "@/lib/utils"

/** Matnni o'qish oynasi: telefonda balandligi cheklangan, to'liq ochiladi; kompyuterda yonida qotib turadi */
/** collapsed — faqat sarlavha va "Matnni ochish" tugmasi (natija tahlilida) */
export function PassageText({ text, wide, flat, collapsed }: { text: string; wide?: boolean; flat?: boolean; collapsed?: boolean }) {
  const [full, setFull] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState(false)
  const [atEnd, setAtEnd] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const check = () => {
      setOverflow(el.scrollHeight > el.clientHeight + 4)
      setAtEnd(el.scrollTop + el.clientHeight >= el.scrollHeight - 4)
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    el.addEventListener("scroll", check, { passive: true })
    return () => {
      ro.disconnect()
      el.removeEventListener("scroll", check)
    }
  }, [text])

  const words = text.trim().split(/\s+/).length
  const minutes = Math.max(1, Math.round(words / 160))

  return (
    <section className={cn("overflow-hidden rounded-card", flat ? "bg-raised" : "bg-card shadow-card", wide && "lg:sticky lg:top-[76px]")}>
      <header className={cn("flex items-center gap-2 px-4 py-2.5", !collapsed && "border-b border-line")}>
        <BookOpenText size={17} className="text-pen" />
        <span className="flex-1 text-[13px] font-semibold text-hint">
          Matn · {words} so'z · ~{minutes} daqiqa
        </span>
        {(overflow || collapsed) && (
          <button
            type="button"
            onClick={() => setFull(true)}
            className="flex items-center gap-1 rounded-full px-2 py-1 text-[13px] font-semibold text-pen hover:bg-pen-soft"
          >
            <Expand size={14} /> {collapsed ? "Matnni ochish" : "To'liq"}
          </button>
        )}
      </header>
      <div className={cn("relative", collapsed && "hidden")}>
        <div
          ref={ref}
          className={cn(
            "overflow-y-auto overscroll-contain px-5 py-4 font-[450] [&_p+p]:mt-3",
            "max-h-[42dvh] text-[16.5px] leading-[1.7]",
            wide && "lg:max-h-[calc(100dvh-170px)]",
          )}
        >
          <Rich>{text}</Rich>
        </div>
        {overflow && !atEnd && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-card to-transparent" />
        )}
      </div>

      <Sheet open={full} onClose={() => setFull(false)} wide title="Matn">
        <div className="pb-6 text-[17px] leading-[1.75] [&_p+p]:mt-4">
          <Rich>{text}</Rich>
        </div>
      </Sheet>
    </section>
  )
}

/** Matnga oid savollar ro'yxati */
export function PassageItems({
  items,
  values,
  onChange,
  review,
}: {
  items: { text: string; options: string[] }[]
  values: number[]
  onChange?: (next: number[]) => void
  review?: { corrects: number[]; parts: boolean[] }
}) {
  const set = (i: number, v: number) => {
    const next = Array.from({ length: items.length }, (_, k) => values[k] ?? -1)
    next[i] = next[i] === v ? -1 : v
    onChange?.(next)
  }
  return (
    <ol className="space-y-3">
      {items.map((it, i) => {
        const v = values[i] ?? -1
        return (
          <li key={i} className={cn("space-y-3 rounded-card p-4", review ? "bg-raised" : "bg-card shadow-card")}>
            <div className="flex items-start gap-2.5">
              <span
                className={cn(
                  "tabular grid h-7 min-w-7 shrink-0 place-items-center rounded-full text-[13px] font-bold",
                  review
                    ? review.parts[i]
                      ? "bg-success text-white"
                      : "bg-danger text-white"
                    : v >= 0
                      ? "bg-pen text-primary-fg"
                      : "bg-raised text-hint",
                )}
              >
                {review ? review.parts[i] ? <CheckCircle2 size={15} /> : <XCircle size={15} /> : i + 1}
              </span>
              <Rich className="min-w-0 flex-1 pt-0.5 text-[16px] font-semibold leading-snug">{it.text}</Rich>
            </div>
            <ChoiceList
              size="sm"
              label={`${i + 1}-savol`}
              options={it.options}
              selected={v >= 0 ? [v] : []}
              onToggle={(o) => set(i, o)}
              review={review ? [review.corrects[i]] : undefined}
            />
          </li>
        )
      })}
    </ol>
  )
}
