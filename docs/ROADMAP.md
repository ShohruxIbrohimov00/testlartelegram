# TestMarkaz — mahsulot rejasi

Telegram guruhlarida ishlaydigan test platformasi. Asosiy yo'nalish — **testlar**: turli savol turlari, jonli musobaqa, guruh kutubxonasi.

## 0. Audit: hozirgi holat va muammolar

| # | Muammo | Ta'siri | Qaysi etapda |
|---|---|---|---|
| 1 | Barcha ma'lumot bitta global `sync.RWMutex` ostida, har saqlashda butun holat JSON'ga o'giriladi (`persist.snapshot`), hatto har bir javob (`/progress`) uchun | 10 000 kishi bir vaqtda ishlasa server bo'g'iladi | 3-etap |
| 2 | Savol turi faqat bitta: bitta to'g'ri javobli (2–6 variant) | Testlar zerikarli, o'qituvchi talablariga javob bermaydi | **1-etap (hozir)** |
| 3 | Billing global — hamma o'qituvchi bitta tarifda; tariflar talabga mos emas; sinov muddati yo'q | Pul olishning iloji yo'q | 4-etap |
| 4 | Jonli musobaqa rejimi yo'q (savol-savol, hamma birga, kim nimani tanlagani) | Asosiy "wow" funksiya yo'q | 2-etap |
| 5 | Guruhda `/test_ishlaylik` orqali o'quvchilar test so'rashi va ovoz berish yo'q | Guruh o'zi faol bo'lmaydi | 2-etap |
| 6 | Guruh kutubxonasi yo'q: test faqat bir marta "boshlanadi" | O'quvchi istalgan vaqtda mashq qila olmaydi | 2-etap |
| 7 | Guruhga fan bog'lanmagan (`Group.Subject` bor, lekin tanlash/majburiylik yo'q) | Ovoz berish, statistika fan bo'yicha ishlamaydi | 2-etap |
| 8 | Test ID `max+1` — parallel yaratishda to'qnashuv xavfi (hozir lock bilan himoyalangan, lekin shardingga to'sqinlik) | Kengayishda muammo | 3-etap |
| 9 | Radar 2.5 s'da so'rov yuboradi (polling) | 10 000 kishida keraksiz yuk | 3-etap (SSE/WebSocket) |
| 10 | AI skaner — faqat demo | Va'da qilingan funksiya ishlamaydi | 4-etap |
| 11 | Webhook faqat `message`, `my_chat_member` oladi — `chat_member` (kim kirdi/chiqdi) yo'q | O'quvchilar soni noaniq | 2-etap |

## 1-etap — savol turlari (hozir)

| Tur | Kalit | Qoidalar | Ball |
|---|---|---|---|
| Bitta to'g'ri javob | `single` | 2–8 variant | 1 |
| Bir nechta to'g'ri javob | `multi` | 3–8 variant, kamida 1 ta to'g'ri | 1 (faqat to'liq to'g'ri bo'lsa) |
| Yozma javob | `text` | Javob formati izohi **majburiy**; bir nechta qabul qilinadigan javob; son bo'lsa `0,5` = `0.5` | 1 |
| Bo'sh joyni to'ldirish | `cloze` | Matnda `....` (4+ nuqta) yoki `___` — bo'sh joy. Ikki xil: variantdan tanlash yoki yozish | har bo'sh joy = 1 |
| Matn va savollar | `passage` | Uzun matn + 1–15 ta bitta javobli savol. Telefonda matn yig'iladigan panelda, kompyuterda yonma-yon | har savol = 1 |
| Moslashtirish | `match` | 2–10 juft; o'quvchi chap va o'ng elementni ip bilan ulaydi. O'ng tomon tartibi serverda aralashtiriladi | har juft = 1 |
| Flesh-kartalar | `cards` rejimi | Old/orqa tomon, aylanish animatsiyasi. Hammasi brauzerda: serverga faqat bitta yuklash so'rovi | baholanmaydi |

## 2-etap — guruh ichidagi hayot

### Guruhni ulash
- Botni guruhga qo'shish → bot admin bo'lishi so'raladi → guruh egasi/adminiga Mini App'da "Guruh fanini tanlang" chiqadi.
- Rollar Telegram'dan: `creator`/`administrator` → o'qituvchi, `member`/`restricted` → o'quvchi, botlar hisobga olinmaydi.
- Bot ichida "Mening guruhlarim": admin bo'lgan guruhlar — o'qituvchi sifatida, qolganlari — o'quvchi sifatida.
- Har bir guruh **bitta fanga** bog'lanadi.

### Testlar turi
- **Oddiy test**: vaqtsiz yoki muddatli (masalan, juma 20:00 gacha).
- **Jonli musobaqa**: savollar hamma uchun bir vaqtda, har savolga taymer. Javob berilgach — Telegram quiz kabi taqsimot: A — 12 kishi (ismlar), B — 3 kishi... Tezlik + to'g'rilik bo'yicha ball, har savoldan keyin top-5.
- **Guruh kutubxonasi**: o'qituvchi testni yaratayotganda yoki keyin "Guruh testlari"ga qo'shadi. O'quvchi istalgan vaqtda mashq qiladi (reytingga ta'sir qilmaydi yoki alohida "mashq reytingi").

### `/test_ishlaylik` — o'quvchilar tashabbusi
Guruhdagi oddiy a'zolar (admin va botlarsiz) soni `N`. Kerakli so'rovlar soni:

| N | Kerak |
|---|---|
| < 10 | 50% (yuqoriga yaxlitlanadi) |
| 10–20 | 40% |
| 21–30 | 30% |
| 31–40 | 25% |
| > 40 | 11 kishi (10 dan ko'p) |

Bir kishi bir marta hisoblanadi, so'rov 30 daqiqa amal qiladi. Chegaraga yetganda bot **ovoz berish** e'lon qiladi: guruh kutubxonasidagi testlar (nomi, fani, mavzusi) Telegram poll ko'rinishida, taymer 2 daqiqa. Eng ko'p ovoz olgan test jonli rejimda boshlanadi; teng bo'lsa — yangiroq test.

## 3-etap — 10 000+ bir vaqtdagi foydalanuvchi

- Global lock o'rniga: testlar, sessiyalar, natijalar alohida `sync.Map`/shard'larda, har biri o'z lock'i bilan.
- Saqlash: butun holat emas, faqat o'zgargan yozuv (`UPSERT docs WHERE kind, id`). `/progress` — xotirada, diskka 5 s'da bir partiya bilan (write-behind).
- SQLite WAL rejimi, bitta yozuvchi goroutine, o'qish parallel.
- Jonli rejim va radar uchun **SSE** (server-sent events): bir test uchun bitta hub, har savol natijasi bir marta hisoblanib hammaga yuboriladi.
- Yuklama testi: k6 bilan 10 000 virtual o'quvchi, 1 savol/10 s. Maqsad: p95 < 150 ms, 4 vCPU.

## 4-etap — obuna va to'lov

- Obuna **guruhga** bog'lanadi, to'lovchi — Telegram ID.
- Yangi Telegram ID: **1 oy bepul, 1 guruh uchun** (bir marta).

| Tarif | Guruhlar | Test/oy | Narx |
|---|---|---|---|
| Boshlang'ich | 1 | 10 | 20 000 so'm |
| O'qituvchi | 3 gacha | 40 | 50 000 so'm |
| Pro | 10 gacha | 150 | 100 000 so'm |

- To'lov: Click / Payme (yoki Telegram Stars). Muddat tugashidan 3 kun oldin eslatma.

## 5-etap — o'quv markaz (g'oya, hozir qilinmaydi)

- Markaz egasi xodimlar uchun **superguruh** ochadi: ega, adminlar, o'qituvchilar; har bir o'qituvchiga fan belgilanadi.
- O'qituvchi o'z sinf guruhlarida admin. Ega barcha guruhlar bo'yicha o'quvchi tahlilini ko'radi (bitta o'quvchi — barcha fanlardagi natijasi).
- Bitta tugma bilan o'quvchini markazning barcha guruh va kanallaridan **qo'shish/chiqarish** (bot admin bo'lishi shart; qo'shish — taklif havolasi orqali, chunki bot foydalanuvchini o'zi qo'sha olmaydi).
- Dars jadvali: o'qituvchi va o'quvchilarga darsdan oldin eslatma, dars bekor qilinsa — xabar.
- Telegram imkoniyatlari: superguruh **mavzulari (topics)** — har fan uchun alohida mavzu; `createChatInviteLink` (`creates_join_request`) — tasdiqlab qabul qilish; `approveChatJoinRequest`/`banChatMember`+`unbanChatMember` — chiqarish; `chat_member` yangilanishlari — kim kirdi/chiqdi.

| Tarif | Filiallar | Guruhlar | Test/oy | Narx/oy |
|---|---|---|---|---|
| Markaz | 1 | 20 | 300 | 500 000 so'm |
| Markaz+ | 3 | 80 | 1 000 | 1 000 000 so'm |
| Tarmoq | 5 | 200 | 2 000 | 1 700 000 so'm |

---

## Hozirgi holat va keyingi qadam (yangi sessiya shu yerdan boshlaydi)

**Bajarilgan (2026-12-04):** 1-etap — savol turlari. Commit `8313d10`, GitHub `main`ga push qilingan. Serverga (Contabo) hali `deploy.ps1` bilan yuklanmagan.

**Keyingi ish: 2-etap**, shu tartibda:
1. Guruhni fanga bog'lash (`Group.Subject` majburiy, Mini App'da tanlash).
2. Guruh kutubxonasi: testni guruhga biriktirish, o'quvchi istalgan vaqtda mashq qiladi.
3. Jonli musobaqa: savol-savol, har savolga taymer, javobdan keyin A/B/C... bo'yicha kim nimani tanlagani, top-5. SSE orqali.
4. `/test_ishlaylik` + ovoz berish (chegaralar yuqoridagi jadvalda), `chat_member` yangilanishlarini webhookka qo'shish.

**Kod xaritasi:**
- `backend/questions.go` — savol turlari: `Question`, `NormalizeQuestion` (tekshirish), `Safe()` (javobsiz ko'rinish), `Answer`, `SanitizeAnswer`, `Grade`. Testlari: `questions_test.go`.
- `backend/handlers.go` — test yaratish (`validateNewTest`), imtihon (`handleGetExam`, `/progress`, `/submit`), natijalar. `ModeCards` — flesh-kartalar.
- `backend/store.go`, `persist.go` — xotiradagi holat + SQLite (har saqlashda to'liq snapshot — 3-etapda qayta yoziladi).
- `frontend/src/lib/questions.ts` — turlar meta, muharrir tekshiruvi, baholash (backend bilan bir xil).
- `frontend/src/components/question/` — `QuestionView` (o'quvchi va tahlil), `QuestionEditor` (o'qituvchi), `Match`, `Cloze`, `Passage`, `ChoiceList`, `TextAnswer`, `Flashcards`.
- `frontend/src/components/ui/` — barcha UI komponentlari (Button, Sheet, Select, Tabs, Badge, Bubble...). Ranglar: `index.css` tokenlari (`--c-pen`, `--c-green`, `--thread-*`).
- Sahifalar: `pages/teacher/*` (NewTest → EditTest → Launch → Radar/Results), `pages/student/TestPage.tsx`.

**Lokal ishga tushirish:** `.claude/launch.json` → `backend` (DEV_AUTH=1, :8080) va `frontend` (:5173). Demo ma'lumotni yangilash: `POST /api/demo/reset` (`X-Role: teacher`). Demo: 14-test — barcha savol turlari, 15 — flesh-kartalar, o'quvchi `s1` (g1 guruhi).

**Qoidalar:** foydalanuvchi bilan o'zbekcha, etapma-etap; hamma narsa komponent; mobile-first Telegram Mini App; repo public — sirlar commit qilinmaydi.
