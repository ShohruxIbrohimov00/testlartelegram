import type { ReactNode } from "react"
import { ArrowRight, Building2, Check, GraduationCap, Send, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { PublicPlan } from "@/lib/api"
import { usePublicInfo } from "./usePublicInfo"

const AUDIENCE: { icon: ReactNode; who: string; title: string; points: string[] }[] = [
  {
    icon: <GraduationCap size={20} />,
    who: "O'qituvchi",
    title: "Testni guruhga bir daqiqada yuboring",
    points: ["Matn, rasm yoki PDF'dan savollar o'zi ajraladi", "Kim qaysi savolda xato qilgani ko'rinadi", "Kanalingizdagi videodarslardan bosqichli kurs"],
  },
  {
    icon: <Users size={20} />,
    who: "O'quvchi",
    title: "Imtihonga asliga o'xshash formatda tayyorlaning",
    points: ["DTM, Milliy sertifikat, IELTS, CEFR, SAT", "Xatolar ustida ishlash va ball prognozi", "Guruhda jonli musobaqa, nishonlar va reyting"],
  },
  {
    icon: <Building2 size={20} />,
    who: "O'quv markaz",
    title: "Davomat, to'lov va qarzlar bitta joyda",
    points: ["Qarzdorga va ota-onaga bot eslatadi", "Yangi mijozlar, xarajat va o'qituvchi oyligi", "Barcha guruhlar natijasi bitta ekranda"],
  },
]

const STEPS = ["Botni Telegram guruhingizga admin qilib qo'shing.", "Guruh fanini tanlang va birinchi testni tuzing yoki tayyorini oling.", "Guruhga tugma boradi, o'quvchilar shu yerda ishlaydi."]

const price = (n: number) => `${n.toLocaleString("ru-RU")} so'm`

/** Tanishtiruv sahifasi: brauzerda, kirilmagan foydalanuvchiga */
export function Landing({ onLogin }: { onLogin: () => void }) {
  const info = usePublicInfo()
  return (
    <div className="min-h-dvh bg-paper">
      <header className="mx-auto flex max-w-[1080px] items-center justify-between px-5 py-5">
        <span className="text-[20px] font-black tracking-[-0.03em]">
          Test<span className="text-pen">AI</span>
        </span>
        <Button variant="quiet" onClick={onLogin}>
          Kirish
        </Button>
      </header>

      <section className="mx-auto grid max-w-[1080px] gap-10 px-5 pb-14 pt-6 md:grid-cols-[1.1fr_1fr] md:items-center md:pb-20 md:pt-12">
        <div>
          <h1 className="text-[38px] font-black leading-[1.05] tracking-[-0.04em] text-balance md:text-[56px]">Telegram guruhingiz endi sinfxona</h1>
          <p className="mt-5 max-w-[46ch] text-[17px] leading-relaxed text-hint">Testlar, jonli musobaqalar va onlayn kurslar o'quvchilaringiz har kuni o'tiradigan joyda. Alohida ilova o'rnatish shart emas.</p>
          <Button size="lg" className="mt-7 md:w-auto md:px-8" onClick={onLogin}>
            <Send size={18} /> Telegram orqali boshlash
          </Button>
          <p className="mt-3 text-[14px] text-hint">Birinchi guruh uchun 30 kun bepul. Karta so'ralmaydi.</p>
        </div>
        <LiveQuestion />
      </section>

      <section className="border-y border-line bg-card">
        <div className="mx-auto grid max-w-[1080px] divide-y divide-line px-5 md:grid-cols-3 md:divide-x md:divide-y-0">
          {AUDIENCE.map((a) => (
            <article key={a.who} className="py-8 md:px-7 md:first:pl-0 md:last:pr-0">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-pen">
                {a.icon} {a.who}
              </div>
              <h2 className="mt-3 text-[21px] font-bold leading-snug tracking-[-0.02em] text-balance">{a.title}</h2>
              <ul className="mt-4 space-y-2.5">
                {a.points.map((p) => (
                  <li key={p} className="flex gap-2.5 text-[15px] leading-snug">
                    <Check size={18} className="mt-0.5 shrink-0 text-success" /> {p}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-[1080px] px-5 py-14">
        <h2 className="text-[28px] font-bold tracking-[-0.03em]">Qanday boshlanadi</h2>
        <ol className="mt-6 grid gap-5 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s} className="flex gap-4 md:flex-col md:gap-3">
              <span className="tabular grid h-9 w-9 shrink-0 place-items-center rounded-full bg-pen font-bold text-primary-fg">{i + 1}</span>
              <p className="text-[16px] leading-snug">{s}</p>
            </li>
          ))}
        </ol>
      </section>

      {info && (
        <section className="mx-auto max-w-[1080px] px-5 pb-14">
          <h2 className="text-[28px] font-bold tracking-[-0.03em]">Narxlar</h2>
          <p className="mt-1 text-[15px] text-hint">O'quvchilar uchun bepul. Oyiga, so'mda.</p>
          <h3 className="mt-7 text-[14px] font-semibold text-hint">O'qituvchi uchun</h3>
          <Plans plans={info.plans} />
          <h3 className="mt-8 text-[14px] font-semibold text-hint">O'quv markaz uchun</h3>
          <Plans plans={info.centerPlans} />
          <Button size="lg" className="mt-8 md:w-auto md:px-8" onClick={onLogin}>
            Bepul boshlash <ArrowRight size={18} />
          </Button>
        </section>
      )}

      <PublicFooter />
    </div>
  )
}

function Plans({ plans }: { plans: PublicPlan[] }) {
  return (
    <div className="mt-3 overflow-hidden rounded-card bg-card shadow-card md:grid md:grid-cols-3">
      {plans.map((p) => (
        <div key={p.id} className="border-b border-line p-5 last:border-0 md:border-b-0 md:border-r">
          <div className="flex items-baseline justify-between gap-3 md:block">
            <div className="font-semibold">{p.name}</div>
            <div className="tabular text-[20px] font-bold md:mt-1 md:text-[24px]">{price(p.price)}</div>
          </div>
          <ul className="mt-3 space-y-1 text-[14px] text-hint">
            {p.features.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

/** Jonli musobaqadagi savol ko'rinishi (namuna) */
function LiveQuestion() {
  const rows = [
    { t: "x = 1, x = 6", pct: 18 },
    { t: "x = 2, x = 3", pct: 64, ok: true },
    { t: "x = −2, x = −3", pct: 11 },
    { t: "x = 5, x = 1", pct: 7 },
  ]
  return (
    <figure className="rounded-[26px] bg-card p-5 shadow-float" aria-label="Jonli musobaqa savoli namunasi">
      <div className="flex items-center justify-between text-[13px] font-semibold text-hint">
        <span>Jonli musobaqa · 4-savol</span>
        <span className="tabular rounded-full bg-marker px-2.5 py-1 text-[#12141c]">0:07</span>
      </div>
      <p className="mt-4 text-[20px] font-bold leading-snug">x² − 5x + 6 = 0 tenglamaning ildizlari?</p>
      <div className="mt-4 space-y-2">
        {rows.map((r) => (
          <div key={r.t} className={cn("relative overflow-hidden rounded-2xl border px-4 py-3", r.ok ? "border-success" : "border-line")}>
            <div className={cn("absolute inset-y-0 left-0", r.ok ? "bg-success/15" : "bg-raised")} style={{ width: `${r.pct}%` }} />
            <div className="relative flex justify-between text-[15px] font-medium">
              <span>{r.t}</span>
              <span className="tabular font-semibold">{r.pct}%</span>
            </div>
          </div>
        ))}
      </div>
      <figcaption className="mt-3 text-[13px] text-hint">Namuna: hamma bir vaqtda javob beradi, natija darhol ko'rinadi.</figcaption>
    </figure>
  )
}

export function PublicFooter() {
  const info = usePublicInfo()
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-[1080px] flex-wrap gap-x-6 gap-y-2 px-5 py-7 text-[14px] text-hint">
        <a href="/oferta">Ommaviy oferta</a>
        <a href="/maxfiylik">Maxfiylik siyosati</a>
        {info?.bot && <a href={`https://t.me/${info.bot}`}>@{info.bot}</a>}
        {info?.legal.name && <span>{info.legal.name}</span>}
      </div>
    </footer>
  )
}
