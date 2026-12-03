import { useState } from "react"
import { Bot, Check, Copy } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardText, CardTitle } from "@/components/ui/card"
import { useTests } from "@/store/tests"
const steps = (BOT_USERNAME: string) => [
  {
    t: "Telegram guruhingizni oching",
    d: "O'quvchilaringiz a'zo bo'lgan guruh. Har bir dars guruhi alohida Telegram guruh bo'ladi.",
  },
  {
    t: "Botni guruhga qo'shing",
    d: `Guruh nomi, keyin "A'zo qo'shish", keyin ${BOT_USERNAME} ni qidirib qo'shing.`,
  },
  {
    t: "Botni admin qiling",
    d: "Guruh nomi, keyin Administratorlar, keyin botni tanlang. Xabar yuborish va a'zolarni ko'rish huquqi yoqilgan bo'lsin.",
  },
  {
    t: "Guruh shu yerda paydo bo'ladi",
    d: "Siz ham shu guruhda admin bo'lishingiz kerak. Bir necha soniyada guruh ro'yxatga tushadi.",
  },
]

export function Onboarding({ title = "Botni guruhingizga ulang" }: { title?: string }) {
  const [copied, setCopied] = useState(false)
  const BOT_USERNAME = useTests((st) => st.botUsername)
  const STEPS = steps(BOT_USERNAME)
  return (
    <Card className="space-y-5 p-6">
      <div className="flex items-start gap-3">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
          <Bot size={26} />
        </div>
        <div>
          <CardTitle className="text-xl">{title}</CardTitle>
          <CardText className="mt-1">Test o'tkazish uchun avval kamida bitta Telegram guruh ulangan bo'lishi kerak.</CardText>
        </div>
      </div>

      <ol className="space-y-4">
        {STEPS.map((s, i) => (
          <li key={s.t} className="flex gap-3">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary text-sm font-bold text-primary-fg">
              {i + 1}
            </span>
            <div>
              <p className="font-semibold">{s.t}</p>
              <p className="text-sm text-hint">{s.d}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface p-3">
        <span className="font-mono font-semibold">{BOT_USERNAME}</span>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            navigator.clipboard?.writeText(BOT_USERNAME)
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          }}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Nusxalandi" : "Nusxalash"}
        </Button>
      </div>
    </Card>
  )
}