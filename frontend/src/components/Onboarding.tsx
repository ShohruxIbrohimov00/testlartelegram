import { Bot, Copy } from "lucide-react"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { useTests } from "@/store/tests"

const steps = (bot: string) => [
  {
    t: "Telegram guruhingizni oching",
    d: "O'quvchilaringiz a'zo bo'lgan guruh. Har bir dars guruhi alohida Telegram guruh bo'ladi.",
  },
  {
    t: "Botni guruhga qo'shing",
    d: `Guruh nomi → "A'zo qo'shish" → ${bot} ni qidirib qo'shing.`,
  },
  {
    t: "Botni admin qiling",
    d: "Guruh nomi → Administratorlar → botni tanlang. Xabar yuborish va a'zolarni ko'rish huquqi yoqilgan bo'lsin.",
  },
  {
    t: "Guruh shu yerda paydo bo'ladi",
    d: "Siz ham shu guruhda admin bo'lishingiz kerak. Bir necha soniyada guruh ro'yxatga tushadi.",
  },
]

export function Onboarding({ title = "Botni guruhingizga ulang", bare }: { title?: string; bare?: boolean }) {
  const bot = useTests((st) => st.botUsername)
  const STEPS = steps(bot)
  return (
    <div className={bare ? "space-y-5" : "space-y-5 rounded-card bg-card p-5 shadow-card"}>
      {!bare && (
        <div className="flex items-start gap-3.5">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-pen text-primary-fg">
            <Bot size={24} />
          </div>
          <div>
            <h2 className="text-[19px] font-bold leading-snug tracking-[-0.015em]">{title}</h2>
            <p className="mt-1 text-sm leading-snug text-hint">
              Test o'tkazish uchun kamida bitta Telegram guruh ulangan bo'lishi kerak.
            </p>
          </div>
        </div>
      )}

      {/* Qadamlar — haqiqiy ketma-ketlik, shuning uchun raqamlangan */}
      <ol className="relative space-y-5 pl-11">
        <span aria-hidden className="absolute bottom-3 left-[15px] top-3 w-0.5 rounded-full bg-line" />
        {STEPS.map((s, i) => (
          <li key={s.t} className="relative">
            <span className="tabular absolute -left-11 top-0 grid h-8 w-8 place-items-center rounded-full border-2 border-pen bg-card text-sm font-bold text-pen">
              {i + 1}
            </span>
            <p className="pt-1 font-semibold leading-snug">{s.t}</p>
            <p className="mt-0.5 text-sm leading-snug text-hint">{s.d}</p>
          </li>
        ))}
      </ol>

      <div className="flex items-center gap-2 rounded-2xl bg-raised py-2 pl-4 pr-2">
        <span className="min-w-0 flex-1 truncate font-semibold">{bot}</span>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            navigator.clipboard?.writeText(bot)
            toast.success("Bot nomi nusxalandi")
          }}
        >
          <Copy size={15} /> Nusxalash
        </Button>
      </div>
    </div>
  )
}
