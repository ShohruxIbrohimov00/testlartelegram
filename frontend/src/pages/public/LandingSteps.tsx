import type { ReactNode } from "react"
import { BookOpen, Check, FileText, Headphones, Images, CircleAlert, Lock, Play, Timer } from "lucide-react"
import { cn } from "@/lib/utils"

/** Kurs ochishdan natijagacha: har qadamda o'qituvchi nima qiladi va o'quvchi nimani ko'radi */
const STEPS: { title: string; you: string; student: string; tip?: string; mock: ReactNode }[] = [
  {
    title: "Botni guruhingizga qo'shasiz",
    you: "Guruhga admin qilib qo'shasiz, shu bilan kurs ochish mumkin. Yopiq kanalingiz bo'lsa, uni ham ulaysiz: guruh va kanal bitta kurs bo'ladi.",
    student: "Hech narsa o'rnatmaydi, parol o'ylamaydi. Guruhdagi tugmani bosadi va kurs Telegram ichida ochiladi.",
    mock: <ChatMock />,
  },
  {
    title: "Darslarni kanalga tashlaysiz",
    you: "Odatdagidek: video, PDF, audio yoki 10 tagacha rasm. Post izohi dars nomi bo'lib tushadi, siz uni ro'yxatdan tanlaysiz. Eski darslarni botga forward qilsangiz, ular ham qo'shiladi.",
    student: "Darsni bosadi, video yoki fayl Telegram'ning o'zida ochiladi.",
    tip: "Videolar bizga ko'chirilmaydi, kanalingizda qoladi.",
    mock: <MaterialsMock />,
  },
  {
    title: "Har darsga test qo'yasiz",
    you: "Kitob sahifasini rasmga oling yoki PDF, Word tashlang: AI savol va variantlarni ajratadi, siz tekshirib tasdiqlaysiz. Qo'lda yozish, tayyor testdan olish yoki yodlash uchun flashcard tuzish ham mumkin.",
    student: "Testni telefonida ishlaydi, natijasini darrov ko'radi. Siz qo'lda hech narsa tekshirmaysiz.",
    mock: <ScanMock />,
  },
  {
    title: "Keyingi dars testdan o'tganda ochiladi",
    you: "O'tish foizini va urinishlar sonini o'zingiz belgilaysiz, masalan 70% va 3 ta urinish. Urinishi tugagan o'quvchiga bitta tugma bilan yana imkon berasiz.",
    student: "O'tsa, keyingi dars ochiladi va ball yig'adi. O'tmasa, darsga qaytib, qayta ishlaydi.",
    mock: <PathMock />,
  },
  {
    title: "Uyga vazifani kitobdan berasiz",
    you: "Darslik PDF'ini bir marta yuklaysiz. Keyin faqat betlarini aytasiz: 24–26-betlar, juma kunigacha.",
    student: "Kitobni ilova ichida o'qiydi va bajarganini belgilaydi. Yechim shundan keyin yoki muddat o'tgach ochiladi.",
    mock: <HomeworkMock />,
  },
  {
    title: "Imtihon olasiz",
    you: "Vaqti cheklangan sinov, hamma birga ishlaydigan jonli musobaqa yoki DTM, Milliy sertifikat, IELTS, CEFR va SAT formatidagi mock.",
    student: "Haqiqiy imtihondagidek: vaqt ketadi, bo'limlar almashadi, oxirida ball chiqadi.",
    mock: <ExamMock />,
  },
  {
    title: "Kim qayerda qolganini ko'rasiz",
    you: "Kim boshlamagan, kimning urinishi tugagan, qaysi savolda ko'pchilik adashgan: hammasi kurs bo'yicha tayyor turadi.",
    student: "O'z natijasi, xatolari va reytingini ko'radi. Ota-onasi ulansa, test natijasi unga ham boradi.",
    mock: <ResultsMock />,
  },
]

export function LandingSteps({ wrap }: { wrap: string }) {
  return (
    <section id="qadamlar" className="scroll-mt-4 bg-card">
      <div className={cn(wrap, "squared-margin py-14 lg:py-24")}>
        <h2 className="max-w-[18ch] text-[32px] font-bold leading-[1.08] tracking-[-0.035em] text-balance lg:text-[52px]">Guruhdan tayyor kursgacha yetti qadam</h2>
        <p className="mt-4 max-w-[56ch] text-[16px] leading-relaxed text-hint lg:text-[19px]">
          Har qadamda siz nima qilasiz va o'quvchi nimani ko'radi.
        </p>
        <ol className="mt-12 space-y-16 lg:mt-20 lg:space-y-28">
          {STEPS.map((s, i) => (
            <li key={s.title} className="relative grid grid-cols-1 gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center lg:gap-16 2xl:gap-28">
              {/* Kompyuterda raqam daftar hoshiyasida turadi */}
              <span className="tabular grid h-10 w-10 place-items-center rounded-full bg-pen text-[17px] font-bold text-primary-fg lg:absolute lg:-left-[68px] lg:top-0 lg:ring-8 lg:ring-card">{i + 1}</span>
              <div className="-mt-3 min-w-0 lg:mt-0">
                <h3 className="text-[24px] font-bold leading-[1.15] tracking-[-0.028em] text-balance lg:text-[34px]">{s.title}</h3>
                <dl className="mt-4 space-y-4 text-[16px] leading-relaxed lg:mt-6 lg:text-[18px]">
                  <div>
                    <dt className="font-semibold text-pen">Siz</dt>
                    <dd className="max-w-[54ch]">{s.you}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-success">O'quvchi</dt>
                    <dd className="max-w-[54ch]">{s.student}</dd>
                  </div>
                </dl>
                {s.tip && <p className="mt-4 max-w-[54ch] text-[14.5px] text-hint lg:text-[16px]">{s.tip}</p>}
              </div>
              <div aria-hidden className="min-w-0 rounded-[24px] bg-paper p-4 sm:p-6 lg:p-8">
                <div className="mx-auto max-w-[440px]">{s.mock}</div>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

/* ---------------- Namuna ekranlar (haqiqiy ilova ko'rinishiga mos) ---------------- */

function ChatMock() {
  return (
    <div className="space-y-2.5 text-[15px]">
      <p className="text-center text-[13px] text-hint">Algebra, 9-sinf guruhi</p>
      <div className="w-[88%] rounded-2xl rounded-bl-md bg-card p-3.5 shadow-card">
        <div className="font-semibold text-pen">TestAI</div>
        <p className="mt-1 leading-snug">«Algebra» kursi ochildi. 12 ta dars, har birining testi bor.</p>
        <p className="mt-1.5 leading-snug text-hint">Birinchi dars hozir ochiq.</p>
      </div>
      <div className="w-[88%] rounded-xl bg-pen-soft py-2.5 text-center font-semibold text-pen">Kursni ochish</div>
      <div className="ml-auto w-fit rounded-2xl rounded-br-md bg-pen px-3.5 py-2 text-primary-fg">Ustoz, 1-darsni o'tdim</div>
    </div>
  )
}

function Line({ icon, title, sub, right, tone = "pen" }: { icon: ReactNode; title: string; sub?: string; right?: ReactNode; tone?: "pen" | "success" | "muted" | "warning" }) {
  const c = { pen: "bg-pen-soft text-pen", success: "bg-success/12 text-success", muted: "bg-raised text-hint", warning: "bg-warning/14 text-warning" }[tone]
  return (
    <div className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-0">
      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", c)}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-[15.5px] font-semibold", tone === "muted" && "text-hint")}>{title}</span>
        {sub && <span className="block truncate text-[13.5px] text-hint">{sub}</span>}
      </span>
      {right}
    </div>
  )
}

const Sheet = ({ children }: { children: ReactNode }) => <div className="overflow-hidden rounded-[18px] bg-card shadow-card">{children}</div>

function MaterialsMock() {
  const on = <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-pen text-primary-fg"><Check size={15} strokeWidth={3} /></span>
  return (
    <Sheet>
      <Line icon={<Play size={18} />} title="1-dars. Kvadrat tenglama" sub="Video, 14:05" right={on} />
      <Line icon={<Images size={18} />} title="Formulalar, doska rasmlari" sub="3 ta rasm" />
      <Line icon={<FileText size={18} />} title="Masalalar to'plami" sub="PDF, 2,4 MB" />
      <Line icon={<Headphones size={18} />} title="Listening, Unit 1" sub="Audio, 3:00" />
    </Sheet>
  )
}

function ScanMock() {
  return (
    <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] items-center gap-3">
      <div className="-rotate-3 rounded-lg bg-white p-3 text-[10px] leading-[1.7] text-zinc-700 shadow-float">
        <b>§7. Mashqlar</b>
        <br />1. 2x + 6 = 14, x = ?
        <br />A) 2&nbsp; B) 4&nbsp; C) 6
        <br />2. x² = 49 ildizlari?
        <br />A) 7&nbsp; B) ±7&nbsp; C) 49
        <br />3. 15% of 200?
        <br />A) 15&nbsp; B) 20&nbsp; C) 30
      </div>
      <Sheet>
        <div className="p-3.5">
          <p className="text-[13px] text-hint">2-savol</p>
          <p className="mt-0.5 text-[15px] font-semibold">x² = 49 ildizlari?</p>
          <div className="mt-2.5 space-y-1.5 text-[14px]">
            {["7", "±7", "49"].map((t) => (
              <div key={t} className={cn("flex items-center justify-between rounded-xl border px-3 py-1.5", t === "±7" ? "border-success bg-success/10 font-semibold" : "border-line")}>
                {t} {t === "±7" && <Check size={15} className="text-success" />}
              </div>
            ))}
          </div>
        </div>
      </Sheet>
    </div>
  )
}

function PathMock() {
  return (
    <Sheet>
      <Line icon={<Check size={18} strokeWidth={2.6} />} tone="success" title="1-dars. Kvadrat tenglama" sub="Ko'rilgan" />
      <Line icon={<Check size={18} strokeWidth={2.6} />} tone="success" title="1-dars testi" sub="85%, o'tish uchun 70% kerak edi" />
      <Line icon={<Play size={18} />} title="2-dars. Diskriminant" sub="Hozir ochildi" />
      <Line icon={<Lock size={17} />} tone="muted" title="2-dars testi" sub="Avval oldingi topshiriqni bajaring" />
      <Line icon={<Lock size={17} />} tone="muted" title="Oraliq nazorat" />
    </Sheet>
  )
}

function HomeworkMock() {
  return (
    <Sheet>
      <div className="p-4">
        <div className="flex gap-3.5">
          <span className="grid h-[76px] w-14 shrink-0 place-items-center rounded-md bg-hero text-white"><BookOpen size={22} /></span>
          <div className="min-w-0">
            <p className="text-[16px] font-semibold leading-snug">Algebra 9, 24–26-betlar</p>
            <p className="mt-0.5 text-[14px] text-hint">112–118-misollar</p>
            <p className="mt-1.5 text-[14px] font-semibold text-warning">Muddat: juma, 18:00</p>
          </div>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-raised"><div className="h-full w-[71%] rounded-full bg-success" /></div>
        <p className="mt-2 text-[14px] text-hint">24 o'quvchidan 17 tasi bajardi</p>
      </div>
    </Sheet>
  )
}

function ExamMock() {
  return (
    <Sheet>
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <span className="text-[15px] font-semibold">Yakuniy imtihon</span>
        <span className="tabular flex items-center gap-1.5 rounded-full bg-danger/10 px-2.5 py-1 text-[14px] font-semibold text-danger"><Timer size={15} /> 42:17</span>
      </div>
      <div className="p-4">
        <p className="text-[16px] font-semibold leading-snug">18. Tenglamaning haqiqiy ildizlari nechta?</p>
        <p className="mt-1 text-[16px]">x² + 4x + 7 = 0</p>
        <div className="mt-3.5 grid grid-cols-9 gap-1.5">
          {Array.from({ length: 27 }, (_, i) => (
            <span key={i} className={cn("tabular grid aspect-square place-items-center rounded-md text-[11px] font-semibold", i < 17 ? "bg-pen text-primary-fg" : i === 17 ? "border-2 border-pen text-pen" : "bg-raised text-hint")}>{i + 1}</span>
          ))}
        </div>
      </div>
    </Sheet>
  )
}

function ResultsMock() {
  const rows = [
    { n: "Madina R.", d: 12, t: "Tugatdi", c: "text-success" },
    { n: "Jasur T.", d: 8, t: "9-darsda", c: "text-hint" },
    { n: "Sardor K.", d: 4, t: "Urinishi tugagan", c: "text-danger" },
    { n: "Laylo A.", d: 0, t: "Boshlamagan", c: "text-warning" },
  ]
  return (
    <Sheet>
      {rows.map((r) => (
        <div key={r.n} className="border-b border-line px-4 py-3 last:border-0">
          <div className="flex items-baseline justify-between gap-3 text-[15px]">
            <span className="font-semibold">{r.n}</span>
            <span className={cn("text-[14px] font-medium", r.c)}>{r.t}</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-pen" style={{ width: `${(r.d / 12) * 100}%` }} /></div>
        </div>
      ))}
      <div className="flex items-center gap-2 bg-pen-soft px-4 py-3 text-[14px] font-semibold text-pen"><CircleAlert size={16} /> Eng ko'p xato 7-savolda: 61%</div>
    </Sheet>
  )
}
