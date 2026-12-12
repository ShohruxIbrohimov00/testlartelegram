import { useEffect, useRef, useState, type ReactNode } from "react"
import { ChevronLeft } from "lucide-react"
import { PublicFooter } from "./Landing"
import { usePublicInfo } from "./usePublicInfo"

const DATE = "12-dekabr 2026-yil"

/** /oferta va /maxfiylik — kirishsiz ochiladi. Rekvizitlar serverdan (.env LEGAL_*) */
export function LegalPage({ kind }: { kind: "offer" | "privacy" }) {
  const info = usePublicInfo()
  const l = info?.legal
  const bot = info?.bot ? `@${info.bot}` : "TestAI boti"
  const who = l?.name || "TestAI platformasi egasi"
  const contact = [l?.telegram, l?.phone].filter(Boolean).join(", ") || bot
  const main = useRef<HTMLElement>(null)
  const heads = () => [...(main.current?.querySelectorAll("h2") ?? [])]
  const [toc, setToc] = useState<string[]>([])
  useEffect(() => setToc(heads().map((h) => h.textContent ?? "")), [kind, info])
  return (
    <div className="min-h-dvh bg-paper">
      <div className="mx-auto max-w-[720px] px-5 pb-14 pt-6 md:px-10 lg:grid lg:max-w-[1760px] lg:grid-cols-[320px_minmax(0,820px)] lg:gap-20 lg:pl-[112px] lg:pt-14">
      <nav className="hidden self-start lg:sticky lg:top-14 lg:block" aria-label="Mundarija">
        <ul className="space-y-1 border-l border-line text-[15px]">
          {toc.map((t) => (
            <li key={t}>
              <button type="button" className="-ml-px border-l-2 border-transparent py-1.5 pl-4 text-left text-hint hover:border-pen hover:text-ink" onClick={() => heads().find((h) => h.textContent === t)?.scrollIntoView({ behavior: "smooth" })}>
                {t}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <main ref={main}>
        <a href="/" className="-ml-1.5 inline-flex items-center gap-0.5 text-[15px] font-medium text-pen">
          <ChevronLeft size={20} /> Bosh sahifa
        </a>
        <h1 className="mt-4 text-[32px] font-bold leading-tight tracking-[-0.03em]">{kind === "offer" ? "Ommaviy oferta" : "Maxfiylik siyosati"}</h1>
        <p className="mt-2 text-[14px] text-hint">Kuchga kirgan sana: {DATE}</p>
        <div className="mt-8 space-y-8">{kind === "offer" ? <Offer who={who} bot={bot} contact={contact} /> : <Privacy who={who} bot={bot} contact={contact} />}</div>

        {kind === "offer" && info && (
          <Part title="10. Ijrochi rekvizitlari" className="mt-8">
            {l?.name ? (
              <dl className="divide-y divide-line rounded-card bg-card px-4 shadow-card">
                {[
                  ["Nomi", l.name],
                  ["STIR", l.stir],
                  ["Telefon", l.phone],
                  ["Telegram", l.telegram],
                  ["Bot", bot],
                ]
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-4 py-3">
                      <dt className="text-hint">{k}</dt>
                      <dd className="text-right font-medium">{v}</dd>
                    </div>
                  ))}
              </dl>
            ) : (
              <p>Rekvizitlar shu yerda e'lon qilinadi. Savollar uchun: {contact}.</p>
            )}
          </Part>
        )}
      </main>
      </div>
      <PublicFooter />
    </div>
  )
}

function Part({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      <h2 className="scroll-mt-6 text-[19px] font-bold tracking-[-0.02em]">{title}</h2>
      <div className="mt-3 space-y-3 text-[16px] leading-relaxed">{children}</div>
    </section>
  )
}

type P = { who: string; bot: string; contact: string }

function Offer({ who, bot, contact }: P) {
  return (
    <>
      <Part title="1. Umumiy qoidalar">
        <p>Ushbu oferta {who} (Ijrochi) bilan TestAI platformasidan (sayt, Telegram'dagi Mini App va {bot}) foydalanuvchi shaxs o'rtasidagi shartnoma shartlarini belgilaydi.</p>
        <p>Platformaga kirish, undan foydalanish yoki to'lov qilish ushbu shartlarni qabul qilish hisoblanadi. Maxfiylik siyosati ofertaning ajralmas qismi.</p>
      </Part>
      <Part title="2. Xizmatlar">
        <p>Platforma o'qituvchi va o'quv markazlarga testlar, jonli musobaqalar, onlayn kurslar, natijalar tahlili, davomat va to'lovlar hisobini yuritish imkonini beradi. O'quvchilar testlarni bepul ishlaydi.</p>
        <p>Har bir tarifning guruhlar, testlar va AI limiti to'lovdan oldin ko'rsatiladi. Ijrochi xizmatlarni yangilashi mumkin.</p>
      </Part>
      <Part title="3. Hisob">
        <p>Hisob Telegram orqali ochiladi. Guruhdagi rol (o'qituvchi yoki o'quvchi) Telegram guruhidagi admin huquqiga qarab aniqlanadi. Foydalanuvchi o'z Telegram hisobining xavfsizligi uchun o'zi javob beradi.</p>
      </Part>
      <Part title="4. To'lov">
        <p>Obuna 30 kunga oldindan to'lanadi va o'zi avtomatik uzaytirilmaydi. Muddat tugagach, davom ettirish uchun qayta to'lanadi.</p>
        <p>Ikki marta yoki xato summada o'tgan to'lov murojaat asosida qaytariladi. Boshqa hollarda boshlangan obuna uchun to'lov qaytarilmaydi, qonunda nazarda tutilgan holatlar bundan mustasno.</p>
        <p>Narx o'zgarsa, yangi narx keyingi to'lovlarga qo'llanadi.</p>
        <p>O'quvchining o'qituvchi yoki o'quv markazga to'lovi ular o'rtasidagi munosabat: platforma bu pulni qabul qilmaydi, faqat markaz kiritgan hisobni yuritadi.</p>
      </Part>
      <Part title="5. Foydalanuvchi materiallari">
        <p>O'qituvchi yuklagan testlar, darslar va fayllar o'qituvchiga tegishli. U materiallarni joylash huquqiga ega ekani uchun javob beradi. Ijrochi ulardan faqat xizmat ko'rsatish uchun foydalanadi.</p>
      </Part>
      <Part title="6. Taqiqlar">
        <p>Platformaning ishlashiga xalaqit berish, boshqalarning ma'lumotiga ruxsatsiz kirish, noqonuniy yoki haqoratli material joylash, tayyor testlar bazasini nusxalab sotish taqiqlanadi. Qoida buzilsa, hisob cheklanishi mumkin.</p>
      </Part>
      <Part title="7. Natijalar haqida">
        <p>DTM, Milliy sertifikat, IELTS, CEFR va SAT formatidagi testlar mashq uchun. Platforma bu imtihonlarni o'tkazuvchi tashkilotlar bilan bog'liq emas. Ballar va prognoz taxminiy, rasmiy imtihonda shu ball olinishi kafolatlanmaydi. AI tahlilida xato bo'lishi mumkin.</p>
      </Part>
      <Part title="8. Javobgarlik va nizolar">
        <p>Ijrochi internet, Telegram yoki to'lov tizimlaridagi uzilishlar uchun javob bermaydi. Nizolar muzokara bilan, kelishilmasa O'zbekiston Respublikasi qonunchiligiga muvofiq hal qilinadi.</p>
      </Part>
      <Part title="9. O'zgartirish va aloqa">
        <p>Yangi tahrir shu sahifada e'lon qilingan kundan kuchga kiradi. Aloqa: {contact}.</p>
      </Part>
    </>
  )
}

function Privacy({ who, bot, contact }: P) {
  return (
    <>
      <Part title="1. Kim javobgar">
        <p>Ma'lumotlar operatori: {who}. Siyosat TestAI sayti, Mini App va {bot} uchun amal qiladi.</p>
      </Part>
      <Part title="2. Qanday ma'lumot yig'iladi">
        <ul className="list-disc space-y-2 pl-5">
          <li>Telegram ma'lumotlari: ID, ism va bot qo'shilgan guruhlardagi rolingiz.</li>
          <li>Test javoblari, natijalar, insholar, kursdagi yo'l, ball va nishonlar.</li>
          <li>Speaking topshirig'ida botga yuborgan ovozli xabarlaringiz havolasi.</li>
          <li>O'quv markaz kiritgan ma'lumot: telefon, ota-ona telefoni, davomat, to'lov va qarz, markazga murojaat qilganlarning ismi va telefoni.</li>
          <li>O'qituvchi obunasi uchun yuborilgan to'lov cheki rasmi.</li>
        </ul>
        <p>Pasport ma'lumoti va karta raqamingizni so'ramaymiz.</p>
      </Part>
      <Part title="3. Nima uchun ishlatiladi">
        <p>Testlarni baholash, natija va reytingni ko'rsatish, bot orqali eslatma yuborish va obunani yuritish uchun. Ma'lumotlarni sotmaymiz va reklama uchun bermaymiz.</p>
      </Part>
      <Part title="4. Kim ko'radi">
        <ul className="list-disc space-y-2 pl-5">
          <li>O'qituvchingiz va o'quv markaz rahbarlari: natija, davomat va to'lovlaringiz.</li>
          <li>Guruhdoshlar: ismingiz, reytingdagi o'rningiz va ballingiz.</li>
          <li>Siz yoki o'qituvchingiz havola bergan ota-ona: natija, davomat va to'lov xabarlari.</li>
        </ul>
      </Part>
      <Part title="5. Sun'iy intellekt">
        <p>O'qituvchi test skanerlasa yoki inshoni AI bilan tekshirsa, fayl yoki insho matni tashqi AI xizmatiga yuboriladi. Platforma bu so'rovga ismingiz, telefoningiz va Telegram ma'lumotlaringizni qo'shmaydi. Fayl yoki insho ichiga shaxsiy ma'lumot yozmang.</p>
      </Part>
      <Part title="6. Saqlash va xavfsizlik">
        <p>Aloqa HTTPS orqali shifrlanadi. Brauzerdagi kirish sessiyasi 60 kun amal qiladi va bazada faqat xesh ko'rinishida turadi. Baza muntazam zaxiralanadi. Reklama va kuzatuv cookie'lari yo'q; brauzer xotirasida faqat kirish va sozlamalar saqlanadi.</p>
      </Part>
      <Part title="7. Huquqlaringiz">
        <p>Ma'lumotlaringizni ko'rish, tuzatish yoki o'chirishni so'rash uchun yozing: {contact}. Voyaga yetmagan o'quvchi nomidan ota-onasi murojaat qilishi mumkin. Botdan ota-ona xabarlarini /stop buyrug'i bilan o'chirish mumkin.</p>
      </Part>
    </>
  )
}
