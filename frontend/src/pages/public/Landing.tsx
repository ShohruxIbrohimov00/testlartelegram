import { useState, type ReactNode } from "react"
import { Building2, Check, GraduationCap, Send, Users } from "lucide-react"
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

/** Keng ekranda ham chetlarini bo'sh qoldirmaydigan umumiy kenglik */
const WRAP = "mx-auto w-full max-w-[2400px] px-5 md:px-10 lg:pl-[112px] lg:pr-14 2xl:pr-20"

/** Tanishtiruv sahifasi: brauzerda, kirilmagan foydalanuvchiga */
export function Landing({ onLogin }: { onLogin: () => void }) {
  const info = usePublicInfo()
  return (
    <div className="min-h-dvh bg-paper">
      <div className="squared squared-margin flex flex-col border-b border-line lg:min-h-dvh">
        <header className={cn(WRAP, "flex items-center justify-between gap-6 py-5 lg:py-7")}>
          <span className="text-[22px] font-black tracking-[-0.03em] lg:text-[26px]">
            Test<span className="text-pen">AI</span>
          </span>
          <nav className="flex items-center gap-1 text-[16px] font-medium">
            <a href="#imkoniyatlar" className="hidden rounded-full px-4 py-2 hover:bg-raised md:block">
              Imkoniyatlar
            </a>
            <a href="#boshlash" className="hidden rounded-full px-4 py-2 hover:bg-raised md:block">
              Qanday boshlanadi
            </a>
            <a href="#narxlar" className="hidden rounded-full px-4 py-2 hover:bg-raised md:block">
              Narxlar
            </a>
            <Button variant="secondary" className="ml-2 lg:px-6" onClick={onLogin}>
              Kirish
            </Button>
          </nav>
        </header>

        <section className={cn(WRAP, "grid flex-1 grid-cols-1 content-center gap-10 pb-14 pt-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-center lg:gap-16 lg:pb-24 2xl:gap-28")}>
          <div>
            <h1 className="text-[clamp(38px,6vw,148px)] font-black leading-[0.98] tracking-[-0.045em] text-balance">Telegram guruhingiz endi sinfxona</h1>
            <p className="mt-6 max-w-[46ch] text-[17px] leading-relaxed text-hint lg:text-[20px] 2xl:mt-8 2xl:text-[22px]">
              Testlar, jonli musobaqalar va onlayn kurslar o'quvchilaringiz har kuni o'tiradigan joyda. Alohida ilova o'rnatish shart emas.
            </p>
            <div className="mt-8 flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-6">
              <Button size="lg" className="md:w-auto md:px-8" onClick={onLogin}>
                <Send size={18} /> Telegram orqali boshlash
              </Button>
              <p className="text-[14px] text-hint lg:max-w-[26ch] lg:text-[15px]">Birinchi guruh uchun 30 kun bepul. Karta so'ralmaydi.</p>
            </div>
          </div>
          <LiveQuestion />
        </section>
      </div>

      <section id="imkoniyatlar" className="bg-card">
        <div className={cn(WRAP, "grid divide-y divide-line py-4 lg:grid-cols-3 lg:divide-x lg:divide-y-0 lg:py-20")}>
          {AUDIENCE.map((a) => (
            <article key={a.who} className="py-8 lg:px-10 lg:py-2 lg:first:pl-0 lg:last:pr-0 2xl:px-14">
              <div className="flex items-center gap-2 text-[15px] font-semibold text-pen">
                {a.icon} {a.who}
              </div>
              <h2 className="mt-3 text-[22px] font-bold leading-[1.2] tracking-[-0.025em] text-balance lg:text-[28px] 2xl:text-[34px]">{a.title}</h2>
              <ul className="mt-5 space-y-3 lg:mt-7">
                {a.points.map((p) => (
                  <li key={p} className="flex gap-2.5 text-[15px] leading-snug lg:text-[17px]">
                    <Check size={19} className="mt-0.5 shrink-0 text-success" /> {p}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <section id="boshlash" className={cn(WRAP, "grid grid-cols-1 gap-10 py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.9fr)] lg:items-center lg:gap-16 lg:py-24")}>
        <div>
          <h2 className="text-[30px] font-bold leading-tight tracking-[-0.035em] lg:text-[44px]">Qanday boshlanadi</h2>
          <ol className="mt-7 space-y-6 lg:mt-10 lg:space-y-8">
            {STEPS.map((s, i) => (
              <li key={s} className="flex gap-4">
                <span className="tabular grid h-9 w-9 shrink-0 place-items-center rounded-full bg-pen font-bold text-primary-fg">{i + 1}</span>
                <p className="max-w-[36ch] pt-1 text-[16px] leading-snug lg:text-[18px]">{s}</p>
              </li>
            ))}
          </ol>
        </div>
        <figure className="min-w-0">
          <img
            src="/img/oqituvchi.webp"
            width={1440}
            height={900}
            loading="lazy"
            alt="O'qituvchining kompyuterdagi bosh sahifasi: testlar, guruhlar va natijalar"
            className="w-full rounded-2xl border border-line shadow-float lg:rounded-3xl"
          />
          <figcaption className="mt-3 text-[14px] text-hint">O'qituvchi kompyuterda ham ishlaydi. Ismlar va raqamlar namuna uchun.</figcaption>
        </figure>
      </section>

      {info && (
        <section id="narxlar" className="border-t border-line bg-card">
          <div className={cn(WRAP, "py-14 lg:py-24")}>
            <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="text-[30px] font-bold leading-tight tracking-[-0.035em] lg:text-[44px]">Narxlar</h2>
                <p className="mt-2 text-[16px] text-hint lg:text-[18px]">O'quvchilar uchun bepul. Narx 30 kun uchun.</p>
              </div>
              <Button size="lg" className="md:w-auto md:px-8" onClick={onLogin}>
                Bepul boshlash
              </Button>
            </div>
            <div className="mt-8 grid grid-cols-1 gap-10 2xl:grid-cols-2 2xl:gap-8">
              <Plans title="O'qituvchi uchun" plans={info.plans} />
              <Plans title="O'quv markaz uchun" plans={info.centerPlans} />
            </div>
          </div>
        </section>
      )}

      <PublicFooter />
    </div>
  )
}

function Plans({ title, plans }: { title: string; plans: PublicPlan[] }) {
  return (
    <div>
      <h3 className="text-[17px] font-semibold">{title}</h3>
      <div className="mt-3 overflow-hidden rounded-card bg-paper md:grid md:grid-cols-3">
        {plans.map((p) => (
          <div key={p.id} className="border-b border-line p-5 last:border-0 md:border-b-0 md:border-r lg:p-6">
            <div className="flex items-baseline justify-between gap-3 md:block">
              <div className="font-semibold">{p.name}</div>
              <div className="tabular whitespace-nowrap text-[20px] font-bold tracking-[-0.02em] md:mt-1 md:text-[24px]">{price(p.price)}</div>
            </div>
            <ul className="mt-3 space-y-1.5 text-[14px] text-hint lg:mt-5 lg:text-[15px]">
              {p.features.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  )
}

const DEMO = [
  { t: "x = 1, x = 6", pct: 18 },
  { t: "x = 2, x = 3", pct: 64, ok: true },
  { t: "x = −2, x = −3", pct: 11 },
  { t: "x = 5, x = 1", pct: 7 },
]

/** Sinab ko'rish mumkin bo'lgan jonli musobaqa savoli: javobdan keyin guruh natijasi ochiladi */
function LiveQuestion() {
  const [mine, setMine] = useState<number | null>(null)
  const done = mine !== null
  return (
    <div className="rounded-[26px] border border-line bg-card p-5 shadow-float lg:p-8">
      <div className="text-[14px] font-semibold text-hint">Jonli musobaqa, namuna savol</div>
      <p className="mt-3 text-[21px] font-bold leading-snug tracking-[-0.02em] lg:text-[28px]">x² − 5x + 6 = 0 tenglamaning ildizlari?</p>
      <div className="mt-5 space-y-2.5">
        {DEMO.map((r, i) => (
          <button
            key={r.t}
            type="button"
            disabled={done}
            onClick={() => setMine(i)}
            className={cn(
              "relative block w-full overflow-hidden rounded-2xl border-2 px-4 py-3.5 text-left transition-colors lg:py-4",
              done && r.ok ? "border-success" : mine === i ? "border-danger" : "border-line",
              !done && "hover:border-pen",
            )}
          >
            <span
              className={cn("absolute inset-y-0 left-0 transition-[width] duration-700 ease-out motion-reduce:transition-none", r.ok ? "bg-success/15" : "bg-raised")}
              style={{ width: done ? `${r.pct}%` : 0 }}
            />
            <span className="relative flex justify-between text-[16px] font-medium lg:text-[18px]">
              <span>{r.t}</span>
              {done && <span className="tabular font-semibold">{r.pct}%</span>}
            </span>
          </button>
        ))}
      </div>
      <p className="mt-4 min-h-[44px] text-[15px] leading-snug" aria-live="polite">
        {!done ? (
          <span className="text-hint">Javobni tanlab ko'ring.</span>
        ) : DEMO[mine].ok ? (
          <>
            <b className="text-success">To'g'ri.</b> Guruhda hamma bir vaqtda javob beradi va natija shunday ochiladi.
          </>
        ) : (
          <>
            <b className="text-danger">Noto'g'ri:</b> 2 va 3 ning yig'indisi 5, ko'paytmasi 6. O'qituvchi ham qaysi xato ko'p ekanini ko'radi.
          </>
        )}
      </p>
    </div>
  )
}

export function PublicFooter() {
  const info = usePublicInfo()
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-[2400px] flex-wrap gap-x-8 gap-y-2 px-5 py-7 text-[14px] text-hint md:px-10 lg:pl-[112px] lg:pr-14">
        <a href="/oferta">Ommaviy oferta</a>
        <a href="/maxfiylik">Maxfiylik siyosati</a>
        {info?.bot && <a href={`https://t.me/${info.bot}`}>@{info.bot}</a>}
        {info?.legal.name && <span>{info.legal.name}</span>}
      </div>
    </footer>
  )
}
