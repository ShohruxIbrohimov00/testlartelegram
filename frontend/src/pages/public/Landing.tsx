import { LogoMark } from "@/components/Logo"
import { LangButton } from "@/components/LangSwitch"
import { useState, type ReactNode } from "react"
import { Check, ChevronDown, Lock, Play, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { PublicInfo } from "@/lib/api"
import { LandingSteps } from "./LandingSteps"
import { usePublicInfo } from "./usePublicInfo"

const price = (n: number) => `${n.toLocaleString("ru-RU")} so'm`

/** Keng ekranda ham chetlarini bo'sh qoldirmaydigan umumiy kenglik */
const WRAP = "mx-auto w-full max-w-[2400px] px-5 md:px-10 lg:pl-[112px] lg:pr-14 2xl:pr-20"

type Action = { label: string; icon?: ReactNode; onClick: () => void }

/**
 * Tanishtiruv sahifasi: saytda kirilmagan odamga, Mini App'da guruhi yo'q yangi foydalanuvchiga (/welcome).
 * start — asosiy harakat (saytda kirish, ilovada botni guruhga qo'shish), other — sarlavhadagi ikkinchisi.
 */
export function Landing({ start, other, keepTheme }: { start: Action; other: Action; keepTheme?: boolean }) {
  const info = usePublicInfo(keepTheme)
  const days = info?.trialDays ?? 7
  const cta = (
    <Button size="lg" className="md:w-auto md:px-8" onClick={start.onClick}>
      {start.icon} {start.label}
    </Button>
  )
  return (
    <div className="min-h-dvh overflow-x-clip bg-paper">
      <div className="squared squared-margin flex flex-col border-b border-line lg:min-h-dvh">
        <header className={cn(WRAP, "flex items-center justify-between gap-4 py-5 lg:py-7")}>
          <span className="flex items-center gap-2.5 text-[22px] font-black tracking-[-0.03em] lg:text-[26px]">
            <LogoMark className="h-9 w-9 shrink-0 lg:h-10 lg:w-10" />
            <span>{"Te"}{"st"}<span className="text-pen">AI</span></span>{/* nom bo'lingan: «Test» so'zi rus tilida «Тест» ga aylanib qolmasin */}
          </span>
          <nav className="flex items-center gap-1 text-[16px] font-medium">
            {[
              ["#qadamlar", "Qanday ishlaydi"],
              ["#narxlar", "Narxlar"],
              ["#savollar", "Savollar"],
            ].map(([href, t]) => (
              <a key={href} href={href} className="hidden rounded-full px-4 py-2 hover:bg-raised md:block">
                {t}
              </a>
            ))}
            <LangButton className="px-3" />
            <Button variant="secondary" className="lg:px-6" onClick={other.onClick}>
              {other.label}
            </Button>
          </nav>
        </header>

        <section className={cn(WRAP, "grid flex-1 grid-cols-1 content-center gap-10 pb-14 pt-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-center lg:gap-16 lg:pb-24 2xl:gap-28")}>
          <div>
            <h1 className="text-[clamp(38px,5.6vw,136px)] font-black leading-[0.98] tracking-[-0.045em] text-balance">Telegram kanalingizdan haqiqiy kurs</h1>
            <p className="mt-6 max-w-[48ch] text-[17px] leading-relaxed text-hint lg:text-[20px] 2xl:mt-8 2xl:text-[22px]">
              Darsni kanalga tashlaysiz, testini qo'yasiz. O'quvchi testdan o'tmaguncha keyingi dars ochilmaydi. Kim qayerda qolganini siz ko'rib turasiz.
            </p>
            <div className="mt-8 flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-6">
              {cta}
              <p className="text-[14px] text-hint lg:max-w-[28ch] lg:text-[15px]">
                {days} kun bepul, karta so'ralmaydi. O'quvchilar umuman to'lamaydi.
              </p>
            </div>
          </div>
          <CourseDemo />
        </section>
      </div>

      <LandingSteps wrap={WRAP} />

      <section className="border-t border-line">
        <div className={cn(WRAP, "grid grid-cols-1 gap-8 py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] lg:items-center lg:gap-16 lg:py-24")}>
          <div>
            <h2 className="text-[30px] font-bold leading-[1.1] tracking-[-0.035em] text-balance lg:text-[44px]">Telefonda ham, kompyuterda ham</h2>
            <p className="mt-4 max-w-[44ch] text-[16px] leading-relaxed text-hint lg:text-[19px]">
              Kursni Telegram ichida yuritasiz. Uzun test yoki jadval tuzayotganda shu saytga Telegram orqali kirasiz, hammasi o'sha holatda turadi.
            </p>
          </div>
          <figure className="min-w-0">
            <img
              src="/img/kurs.webp"
              width={1440}
              height={900}
              loading="lazy"
              alt="O'qituvchining kompyuterdagi kurs sahifasi: darslar, testlar va o'quvchilar"
              className="w-full rounded-2xl border border-line shadow-float lg:rounded-3xl"
            />
            <figcaption className="mt-3 text-[14px] text-hint">Kurs sahifasi. Ismlar va raqamlar namuna uchun.</figcaption>
          </figure>
        </div>
      </section>

      {info && <Pricing info={info} cta={cta} />}
      <Faq days={days} />
      <PublicFooter />
    </div>
  )
}

function Pricing({ info, cta }: { info: PublicInfo; cta: ReactNode }) {
  return (
    <section id="narxlar" className="scroll-mt-4 border-t border-line bg-card">
      <div className={cn(WRAP, "py-14 lg:py-24")}>
        <h2 className="text-[32px] font-bold leading-[1.08] tracking-[-0.035em] lg:text-[52px]">Birinchi hafta bepul</h2>
        <p className="mt-4 max-w-[60ch] text-[16px] leading-relaxed text-hint lg:text-[19px]">
          {info.trialDays} kun davomida bitta kurs, {info.trial.tests} ta test va {info.trial.scans} ta AI skaner. Muddat ro'yxatdan o'tganda emas, birinchi dars, test yoki skanerdan boshlanadi. Yoqsa, tarif tanlaysiz. Pul o'zi yechilmaydi.
        </p>
        <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2 lg:max-w-[1100px] lg:gap-6">
          {info.plans.map((p) => (
            <div key={p.id} className="rounded-[24px] border-2 border-line bg-paper p-6 lg:p-9">
              <h3 className="text-[19px] font-semibold">{p.name}</h3>
              <p className="mt-2">
                <span className="tabular text-[34px] font-black tracking-[-0.035em] lg:text-[46px]">{price(p.price)}</span>
                <span className="whitespace-nowrap text-[16px] text-hint"> / oy</span>
              </p>
              <ul className="mt-6 space-y-3">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2.5 text-[16px] leading-snug lg:text-[17px]">
                    <Check size={19} className="mt-0.5 shrink-0 text-success" /> {f}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-8">{cta}</div>
        {info.centerPlans.length > 0 && (
          <details className="group mt-10 max-w-[1100px] border-t border-line pt-5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[17px] font-semibold [&::-webkit-details-marker]:hidden">
              O'quv markazingiz bormi? Markaz tariflari
              <ChevronDown size={20} className="shrink-0 text-hint transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-5 grid gap-6 md:grid-cols-3">
              {info.centerPlans.map((p) => (
                <div key={p.id}>
                  <div className="font-semibold">{p.name}</div>
                  <div className="tabular text-[20px] font-bold tracking-[-0.02em]">{price(p.price)} / oy</div>
                  <ul className="mt-2 space-y-1 text-[15px] text-hint">
                    {p.features.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </section>
  )
}

const FAQ = (days: number): [string, string][] => [
  ["O'quvchilarim pul to'laydimi?", "Yo'q. Platforma uchun faqat o'qituvchi to'laydi. O'quvchilar soni ham cheklanmagan: 20 ta bo'ladimi, 500 ta bo'ladimi, narx o'zgarmaydi."],
  [`${days} kun tugagach kursim o'chib ketadimi?`, "Yo'q. Darslar, testlar va natijalar joyida qoladi, o'quvchilar ochilgan darslarni ko'raveradi. Faqat yangi dars va test qo'shish uchun tarif kerak bo'ladi."],
  ["Nima bitta test hisoblanadi?", "Kursga yoki guruhga chiqarilgan har bir test, flashcard to'plami yoki imtihon. Qoralamalar, darslar va uyga vazifalar limitni yemaydi. Bitta testni nechta o'quvchi va necha marta ishlashi ham ahamiyatsiz."],
  ["AI skaner nimani o'qiydi?", "Rasm, PDF va Word faylidagi savollarni variantlari bilan. Bir martada bir nechta sahifa yuborsangiz ham bitta skaner ketadi. IELTS va CEFR inshosini AI bilan tahlil qilish ham bitta skaner hisoblanadi."],
  ["Kanalim yopiq, videolarim tarqalib ketmaydimi?", "Videolar kanalingizdan chiqmaydi, biz ularni ko'chirib olmaymiz. Darsni faqat kanal a'zosi ocha oladi. Telegram sozlamasida saqlash va forward qilishni taqiqlasangiz, kursda ham shunday ishlaydi."],
  ["Ikkinchi kurs ochsam nima bo'ladi?", "«Ikki kurs» tarifiga o'tasiz. To'langan kunlaringiz kuymaydi: narxga qarab yangi tarif kunlariga qayta hisoblanadi."],
]

function Faq({ days }: { days: number }) {
  return (
    <section id="savollar" className="scroll-mt-4 border-t border-line">
      <div className={cn(WRAP, "grid grid-cols-1 gap-6 py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] lg:gap-16 lg:py-24")}>
        <h2 className="text-[30px] font-bold leading-[1.1] tracking-[-0.035em] lg:text-[44px]">Ko'p so'raladi</h2>
        <div>
          {FAQ(days).map(([q, a]) => (
            <details key={q} className="group border-b border-line">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-[17px] font-semibold leading-snug lg:py-5 lg:text-[20px] [&::-webkit-details-marker]:hidden">
                {q}
                <ChevronDown size={20} className="shrink-0 text-hint transition-transform group-open:rotate-180" />
              </summary>
              <p className="max-w-[64ch] pb-5 text-[16px] leading-relaxed text-hint lg:text-[17.5px]">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}

const DEMO = [
  { t: "x = 1 va x = 6" },
  { t: "x = 2 va x = 3", ok: true },
  { t: "x = −2 va x = −3" },
]

/** Kursning o'zi, kichik holda: testga to'g'ri javob bersa, keyingi dars ochiladi */
function CourseDemo() {
  const [mine, setMine] = useState<number | null>(null)
  const passed = mine !== null && !!DEMO[mine].ok
  return (
    <div className="rounded-[26px] border border-line bg-card p-5 shadow-float lg:p-8">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-success/12 text-success">
          <Check size={19} strokeWidth={2.6} />
        </span>
        <span className="text-[16px] font-semibold lg:text-[18px]">1-dars. Viyet teoremasi</span>
      </div>
      <div className={cn("ml-5 border-l-2 py-5 pl-7 transition-colors duration-500", passed ? "border-success" : "border-line")}>
        <p className="text-[14px] font-semibold text-hint">1-dars testi</p>
        <p className="mt-1 text-[20px] font-bold leading-snug tracking-[-0.02em] lg:text-[25px]">x² − 5x + 6 = 0 tenglamaning ildizlari?</p>
        <div className="mt-4 space-y-2">
          {DEMO.map((r, i) => (
            <button
              key={r.t}
              type="button"
              disabled={mine !== null}
              onClick={() => setMine(i)}
              className={cn(
                "block w-full rounded-2xl border-2 px-4 py-3 text-left text-[16px] font-medium transition-colors lg:text-[18px]",
                mine === i ? (r.ok ? "border-success bg-success/10" : "border-danger bg-danger/8") : "border-line",
                mine === null && "hover:border-pen",
              )}
            >
              {r.t}
            </button>
          ))}
        </div>
        <div className="mt-3 flex min-h-[44px] items-center justify-between gap-3 text-[15px] leading-snug" aria-live="polite">
          {mine === null ? (
            <span className="text-hint">O'quvchi bo'lib ko'ring: javobni tanlang.</span>
          ) : passed ? (
            <span className="font-semibold text-success">To'g'ri, testdan o'tdingiz.</span>
          ) : (
            <>
              <span className="font-medium text-danger">Keyingi dars hali yopiq. Yig'indi 5, ko'paytma 6 bo'lsin.</span>
              <Button size="sm" variant="quiet" className="shrink-0" onClick={() => setMine(null)}>
                <RotateCcw size={15} /> Qayta
              </Button>
            </>
          )}
        </div>
      </div>
      <div className={cn("flex items-center gap-3 transition-opacity duration-500", !passed && "opacity-55")}>
        <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full transition-colors duration-500", passed ? "bg-pen text-primary-fg" : "bg-raised text-hint")}>
          {passed ? <Play size={17} fill="currentColor" /> : <Lock size={17} />}
        </span>
        <span className="min-w-0 flex-1 text-[16px] font-semibold lg:text-[18px]">2-dars. Diskriminant</span>
        <span className={cn("text-[14px] font-semibold", passed ? "text-pen" : "text-hint")}>{passed ? "Ochildi" : "Yopiq"}</span>
      </div>
    </div>
  )
}

export function PublicFooter() {
  const info = usePublicInfo(true)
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
