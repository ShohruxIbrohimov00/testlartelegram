# TestAI — mahsulot rejasi

Telegram guruhlarida ishlaydigan test platformasi. Asosiy yo'nalish — **testlar**: turli savol turlari, jonli musobaqa, guruh kutubxonasi.

## 0. Audit: hozirgi holat va muammolar

| # | Muammo | Ta'siri | Qaysi etapda |
|---|---|---|---|
| 1 | ~~Har saqlashda butun holat JSON'ga o'giriladi, hatto har bir javob uchun~~ | ✅ 3-etapda qilindi (write-behind, o'lchangan) | 3-etap |
| 2 | Savol turi faqat bitta: bitta to'g'ri javobli (2–6 variant) | Testlar zerikarli, o'qituvchi talablariga javob bermaydi | **1-etap (hozir)** |
| 3 | ~~Billing global, sinov yo'q, to'lov yo'q~~ | ✅ 4-etapda qilindi (obuna guruhga, Payme/Click) | 4-etap |
| 4 | ~~Jonli musobaqa rejimi yo'q~~ | ✅ 2-etapda qilindi | 2-etap |
| 5 | ~~Guruhda `/test_ishlaylik` va ovoz berish yo'q~~ | ✅ 2-etapda qilindi | 2-etap |
| 6 | ~~Guruh kutubxonasi yo'q~~ | ✅ 2-etapda qilindi | 2-etap |
| 7 | ~~Guruhga fan bog'lanmagan~~ | ✅ 2-etapda qilindi | 2-etap |
| 8 | Test ID `max+1` — parallel yaratishda to'qnashuv xavfi (hozir lock bilan himoyalangan, lekin shardingga to'sqinlik) | Kengayishda muammo | 3-etap |
| 9 | Radar 2.5 s'da so'rov yuboradi (polling) | Faqat o'qituvchilar ko'radi — yuk sezilarsiz; JSON endi lock'dan tashqarida | kerak bo'lsa keyin |
| 10 | AI skaner — faqat demo | Va'da qilingan funksiya ishlamaydi | 4-etap |
| 11 | ~~Webhook `chat_member` (kim kirdi/chiqdi) olmaydi~~ | ✅ 2-etapda qilindi | 2-etap |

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

## 3-etap — 10 000+ bir vaqtdagi foydalanuvchi ✅

Tamoyil: **bitta Go binary + SQLite, tashqi servis yo'q** (Redis, Postgres, navbat kerak emas). Hamma narsa xotirada, disk orqada yangilanadi. Avval o'lchab, keyin faqat haqiqiy tor joy tuzatildi.

- **Write-behind** (`writebehind.go`): so'rov diskni kutmaydi. Issiq yo'llar (`/exam` sessiya, `/progress`, `/submit`, mashq, a'zolik, yangi o'quvchi) `touch(kind, id)` bilan faqat o'z yozuvini belgilaydi; kamdan-kam amallar `save()` — butun holat solishtiriladi. Yozuvchi goroutine 300 ms ichida yig'ib, bitta tranzaksiyada yozadi; JSON'ga o'girish lock'dan tashqarida. To'satdan o'chishda ≤ ~0.3 s yo'qolishi mumkin; SIGTERM'da (`main.go` graceful shutdown) hammasi yoziladi.
- **O'quvchilar indeksi** (`studentidx.go`): har so'rovdagi autentifikatsiya (`EnsureStudentByTg`) endi o'qish lock'i va map bilan; avval yozish lock'i + 10 000 qatorni aylanib chiqardi.
- **Natijalar**: har topshirishda 10 000 qatorni qayta saralash o'rniga ikkilik qidiruv bilan joyiga qo'shish.
- Radar va natijalar JSON'i lock'dan tashqarida.
- Global lock qoldirildi: o'lchov ko'rsatdiki, xotiradagi amallar mikrosoniyalar — shard'lash murakkablik qo'shadi, foyda bermaydi.
- `routes.go` — barcha yo'llar bitta joyda (main va yuklama testi). systemd: `LimitNOFILE=65535`, `TimeoutStopSec=20`.

**Yuklama testi** (`load_test.go`, haqiqiy HTTP + SQLite; `LOAD=1 LOAD_N=10000 LOAD_INTERVAL=10s LOAD_Q=6 go test -run 'TestLoad$' -v`), noutbukda, klient va server bitta jarayonda:

| Holat | So'rov/s | `/progress` p95 | `/submit` p95 | Xato |
|---|---|---|---|---|
| Oldin, 2 000 o'quvchi, har 2 s | 142 | 13 600 ms | 21 400 ms | 0 |
| Keyin, 2 000 o'quvchi, har 2 s | 1 199 | 0.6 ms | 1.1 ms | 0 |
| **Keyin, 10 000 o'quvchi, har 10 s (maqsad)** | 1 142 | **0.7 ms** | **2.8 ms** | 0 |
| Keyin, 10 000 o'quvchi, har 1 s (10× zaxira) | 10 800 | 117 ms | 218 ms | 0 |

Hali o'lchanmagan: 10 000 kishilik **jonli musobaqa** (SSE, har 250 ms'da hammaga holat) — kerak bo'lsa alohida yuklama testi.

## 4-etap — obuna va to'lov ✅

- Obuna **o'qituvchiga** (to'lovchi — Telegram ID) tegishli va u tanlagan **guruhlarni** qamraydi; bitta o'qituvchi — bitta obuna. To'lov 30 kunga uzaytiradi (muddatdan oldin to'lansa — davomiga qo'shiladi).
- Yangi o'qituvchi: **1 oy bepul, 1 guruh uchun**, bir marta (guruh ham sinovni bir marta oladi). Obuna sahifasida yoki guruhga birinchi test chiqarganda o'zi boshlanadi. Sinov limitlari: oyiga 40 test, 20 AI skaner.

| Tarif | Guruhlar | Test/oy | AI skaner/oy | Narx (30 kun) |
|---|---|---|---|---|
| Boshlang'ich | 1 | 10 | 10 | 20 000 so'm |
| O'qituvchi | 3 gacha | 40 | 50 | 50 000 so'm |
| Pro | 10 gacha | 150 | 200 | 100 000 so'm |

- **Limit qachon yeyiladi:** test guruhga chiqarilganda (faol, rejalashtirilgan yoki kutubxonaga) — bir marta (`Test.Charged`). Qoralama bepul; keyin boshlansa yoki kutubxonaga qo'shilsa — o'shanda hisoblanadi. Bir nechta guruhli test har guruhni qamragan obunadan bittadan (bir obuna — bir marta). Guruhni boshqa admin obunasi qamragan bo'lsa ham test chiqariladi. Limit oyi — Uzbekiston vaqti bo'yicha.
- `/test_ishlaylik` (guruh tanlovi) limitni yemaydi, lekin guruh obunasi faol bo'lishi shart.
- Xato: obuna yo'q / limit tugagan — `402` va tushunarli matn; `Launch`da oldindan ogohlantirish, `Guruhlar`da obunaga kirmagan guruhlar.
- To'lov: **Payme** (Merchant API, JSON-RPC, Basic auth: Check/Create/Perform/Cancel/CheckTransaction, GetStatement; tranzaksiya 12 soatda eskiradi; bajarilgan to'lov bekor qilinmaydi) va **Click** (SHOP API prepare/complete, md5 imzo). Buyurtma (`Order`) — tarif, guruhlar, summa; to'langanda obuna yoqiladi va botdan shaxsiy xabar keladi.
- Tugashiga 3 kun qolganda bot o'qituvchiga eslatadi (scheduler, bir marta).

## 5-etap — o'quv markaz (boshlandi)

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

**Bajarilgan (2026-12-04):**
- 1-etap — savol turlari. Commit `8313d10`, GitHub `main`ga push qilingan.
- 2-etap, 1–2-qadam — guruh fani va guruh kutubxonasi (commit `95349f6`, push qilingan).
- 2-etap, 3-qadam — jonli musobaqa (commit `62e5112`).
- 2-etap, 4-qadam — `/test_ishlaylik`, ovoz berish, avto musobaqa, `chat_member` (commit `1272a4b`).
- 2-etap, 5-qadam — muddatli oddiy test (commit `347ba42`). **2-etap yopildi.**
- 3-etap — 10 000+ foydalanuvchi (commit `ad79e2a`).
- 4-etap — obuna va to'lov (Payme, Click, bepul sinov, limitlar).
- 5-etap, 1-qadam — o'quv markaz asosi (xodimlar guruhi, guruh ulash, fanlar, o'quvchi tahlili).
- 5-etap, 2-qadam — o'quvchini markaz guruhlariga taklif qilish va chiqarish.
- 5-etap, 3-qadam — dars jadvali (eslatma, bekor qilish, to'qnashuv tekshiruvi).
- 5-etap, 4-qadam — markaz tariflari (Markaz / Markaz+ / Tarmoq).

**2-etap, bajarilgan qismi:**
- *Guruh fani.* Bot yangi guruhga qo'shilsa `Group.Subject` bo'sh. Admin ilovani ochganda `SubjectGate` (AppShell) fanni so'raydi, "Keyinroq" mumkin. `POST /api/groups/{id}/subject` (faqat admin, faqat `subjects` ro'yxatidan). Test fani **server tomonidan guruhlardan olinadi**: fani yo'q guruh yoki turli fanli guruhlar bitta testda — 400. `NewTest`dagi fan tanlash olib tashlandi; `Launch`da birinchi tanlangan guruh fani boshqa fanli guruhlarni bloklaydi.
- *Guruh kutubxonasi.* `Test.Library`. Mashq ochiq: savolli test, kutubxonada va `finished` yoki `draft` ("Faqat mashq" — rasmiy o'tkazilmaydi). Faol/rejadagi test mashqqa ochilmaydi (javoblar tarqalmasin). Flesh-kartalar kutubxonada — har doim ochiq. Javoblar varag'i kutubxonaga qo'shilmaydi.
  - API: `POST /api/tests/{id}/library {on}`, `GET/POST /api/tests/{id}/practice`. Mashq natijasi `Practice["testID:studentID"]` (urinishlar, eng yaxshi, oxirgi) — reytingga ta'sir qilmaydi, to'g'ri javoblar darhol qaytadi. O'qituvchi mashq qilsa — yozilmaydi.
  - Bot: kutubxonaga qo'shilganda guruhga "📚 Mashq qilish" tugmasi, `startapp=practice_<id>`.
  - UI: `Launch` — "Guruh kutubxonasiga qo'shish" switch va "Faqat mashq" varianti; o'qituvchi `Home` menyusida qo'shish/olish; `GroupDetail` → "Kutubxona" tabi (`GroupLibrary`: kim mashq qilgan, urinishlar, o'rtacha eng yaxshi natija); o'quvchi `Home`da "Guruh kutubxonasi"; `/practice/:id` (`Practice.tsx`, `TestPage`dagi `Runner` `practice` rejimi bilan qayta ishlatiladi).
  - Demo: `g7` — fani tanlanmagan guruh; 16-test — g1 uchun "Faqat mashq"; 10-test — yakunlangan va kutubxonada.

- *Jonli musobaqa.* `Test.Live`, `Test.LiveSec` (5–120 s). Faqat `single`/`multi` savollar (A/B/C taqsimoti uchun), aralashtirilmaydi. Bosqichlar: `lobby` → `question` → `reveal` → … → `done`; o'qituvchi "Keyingi" bilan boshqaradi, taymer tugasa yoki hamma javob bersa natija o'zi ochiladi. Javob bir marta. Ball: to'g'ri — 500..1000 (tezlikka qarab).
  - `backend/live.go`: `LiveHub` (o'yinlar xotirada, har birining o'z lock'i; lock tartibi `game.mu -> store.mu`), o'zgarishlar 250 ms'da bir partiya bilan yuboriladi, bosqich almashsa — darhol. Taqsimotni o'quvchi faqat `reveal`da ko'radi, o'qituvchi — savol davomida ham.
  - API: `GET /api/tests/{id}/live/stream` (SSE; klient `fetch`+stream, chunki EventSource auth sarlavhasini yubormaydi), `POST .../live/answer {index, answer}`, `POST .../live/next {finish?}`.
  - `done`da natijalar oddiy `ResultRow` bo'lib yoziladi (ball bo'yicha tartibda) → reyting, test `finished`, bot top-3 yuboradi. Scheduler jonli testni vaqt bo'yicha yopmaydi.
  - **Cheklov:** server o'yin o'rtasida qayta ishga tushsa, o'yin kutish zalidan qayta boshlanadi (holat diskka yozilmaydi).
  - Frontend: `Launch` — "Oddiy test / Jonli musobaqa", soniya tanlash, mos kelmaydigan savol haqida ogohlantirish. `pages/teacher/LiveHost.tsx` (`/teacher/live/:id`), `pages/student/LiveRoom.tsx` (`/live/:id`), `components/live/LiveParts.tsx` (taymer, taqsimot, top-5, kutish zali), `lib/live.ts` (`useLive` — qayta ulanish bilan, `useCountdown`).
  - Demo: 17-test — g1 uchun jonli musobaqa (kutish zalida).

- *`/test_ishlaylik`.* `backend/vote.go`. Guruhda oddiy a'zo yozadi → so'rov sanaladi (bir kishi bir marta, 30 daqiqa amal qiladi); chegara `askThreshold(N)` (N — `StudentCount`, jadval yuqorida). Admin yozsa — ovoz berish darhol. Guruhda jonli musobaqa ketayotgan bo'lsa — unga havola; kutubxonada mos test bo'lmasa — shuni aytadi.
  - Nomzodlar: guruh kutubxonasidagi, mashqqa ochiq va kamida bitta `single`/`multi` savolli testlar, yangisidan boshlab, ko'pi bilan 10. Bitta bo'lsa — ovozsiz darhol boshlanadi.
  - Ovoz: anonim Telegram poll (`sendPoll`), taymersiz; 2 daqiqadan keyin `stopPoll` bilan yopib, ovozlar sanaladi. Teng bo'lsa — yangiroq test. Poll ochilmasa — eng yangi test.
  - G'olibdan **yangi** test yaratiladi: `Live`, `LiveAuto`, 20 s, faqat mos savollar, `active`. `LiveAuto` o'yini o'qituvchisiz: kutish zali 60 s (`autoLobby`), natija 6 s (`autoReveal`) ko'rsatilgach keyingi savol, oxirida natijalar reytingga. Hech kim kirmasa — yakunlanadi. Admin xohlasa `LiveHost`dan boshqara oladi. `liveAuto`ni API orqali o'rnatib bo'lmaydi.
  - So'rovlar va ovoz holati faqat xotirada (`AskBook`).
  - `chat_member`: kirgan/chiqqan/admin bo'lgan a'zo `Memberships`ga yoziladi, a'zolik keshi tozalanadi. `deploy/set-webhook.sh` — `allowed_updates`ga `chat_member` qo'shildi (bot guruhda admin bo'lishi shart). **Webhook'ni qayta o'rnatish kerak.**
  - Frontend: `LiveState.auto/startsAt/nextAt`; o'quvchi va o'qituvchi sahifasida "boshlanishiga N soniya", "keyingi savolgacha N soniya" (`AutoCountdown`); `Home`da "Guruh tanlovi" belgisi.
  - Demo: `POST /api/demo/ask {groupId, studentId}` (faqat DEV_AUTH) — guruhda `/test_ishlaylik` yozishni taqlid qiladi; `studentId` bo'sh — admin.

- *Muddatli test.* `Test.DeadlineAt` (ms). Test muddatgacha ochiq (`EndsAt()` = muddat, scheduler shu paytda yopadi); o'quvchi istalgan paytda boshlaydi, har kimga `DurationMin` daqiqa — `EndsAtFor(sess)` = min(boshlagan + davomiylik, muddat). Jonli musobaqa va kartalarga muddat qo'yilmaydi; muddat ≥ boshlanish + davomiylik, ≤ 60 kun.
  - Taymer o'quvchi ochganda emas, "Boshlash"ni bosganda boshlanadi: `GET /exam` → `state: "ready"`, `?start=1` bilan sessiya ochiladi (`ReadyScreen`).
  - Shaxsiy vaqti tugab, topshirmay qolganlar: saqlangan (`/progress`) javoblari bilan topshiriladi — scheduler har 5 s, o'quvchi qayta ochganda yoki kech `/submit`da (so'rovdagi emas, saqlangan javoblar), test yopilganda hammasi. Javobsiz sessiya topshirilmaydi (faqat qayta ochganda — 0%). Umumiy kod: `Store.submitLocked`, `Store.autoSubmitExpiredLocked`.
  - "Uzaytirish" muddatli testda muddatni suradi. Muddatga 1 soat qolganda bot eslatadi (test kamida 2 soat ochiq bo'lsa, hamma topshirmagan bo'lsa) — `Test.Reminded`.
  - Vaqtlar guruhga Uzbekiston vaqtida (UTC+5) yoziladi: `HHMM`, `DeadlineLabel` ("05.12 (shanba) 20:00") — server qaysi zonada bo'lmasin.
  - Frontend: `Launch` → "Qancha vaqt?" — "Hamma birga / Muddat bilan", sana-vaqt, "Har kimga N daq"; `closesText`, `fmtDeadline`, `fmtLeft` (`lib/exam.ts`); Radar uzoq muddatni "1 kun 8 soat" ko'rinishida sanaydi.

**4-etap — obuna va to'lov (yopildi).** Payme va Click kodi ulangan va testlangan; haqiqiy kassa kalitlari `.env`ga qo'shilgach ishlaydi (`deploy/README.md`). Kalitsiz — to'lov tugmalari ko'rinmaydi, demo rejimda "Demo to'lov".
- Backend: `billing.go` (tariflar, sinov, `chargeTestLocked`, API, eslatma), `payme.go`, `click.go`; `PersistedState.Subscriptions/Orders` (persist turlari `subscription`, `order`); `Group.TrialUsed`, `Test.Charged`; AI skaner limiti obunadan. Eski global `Billing`/`Plans` olib tashlandi (bazadagi eski `billing` qatori e'tiborsiz qoladi). Testlar: `billing_test.go`.
- API: `GET /api/billing`, `POST /api/billing/trial {groupId}`, `POST /api/billing/order {plan, groupIds, provider}` → `{order, payUrl}`, `POST /api/billing/orders/{id}/demo-pay` (DEV); ochiq: `POST /api/pay/payme`, `/api/pay/click/prepare`, `/api/pay/click/complete`. Bootstrap'da `sub` (qisqa holat).
- Frontend: `pages/teacher/Billing.tsx` (joriy obuna, bepul sinov, tarif + guruh tanlash, Payme/Click tugmalari `openLink`, to'lovlar tarixi), `store/billing.ts`, `startapp=billing`; `Launch` — `SubNotice`; `Guruhlar` — obunasiz guruhlar ogohlantirishi.
- Demo: `dev-teacher` — Pro, g1–g6, 18 kun qolgan; `g7` qamralmagan.
- Webhook'dagi Payme/Click so'rovlari loyiha ichida tekshirildi, haqiqiy kassa bilan hali sinalmagan.

**5-etap, 1-qadam — markaz asosi (bajarildi).**
- Markaz = xodimlar superguruhi (`Group.Staff`). Ochish: ilova → Profil → "O'quv markaz" → guruh (siz admin, testsiz, hech qaysi markazda emas) + nom. Ochgan kishi — **ega**; xodimlar guruhi adminlari — **admin**, oddiy a'zolar — **o'qituvchi**.
- Xodimlar guruhi sinf guruhi emas: "Guruhlarim"da ko'rinmaydi, unga test chiqarilmaydi, `/test_ishlaylik` ishlamaydi.
- **Sinf guruhini o'qituvchi ulaydi**: xodim o'zi admin bo'lgan guruhni "Guruhimni ulash" bilan qo'shadi va shu guruh o'qituvchisi bo'lib ko'rinadi. Guruh faqat bitta markazda. Ajratish — ega/admin yoki ulagan o'qituvchi. Ulanganda xodimlar guruhiga xabar boradi.
- Ega/admin har o'qituvchiga fan belgilaydi (`Center.Subjects`).
- Tahlil (faqat ega va admin): markaz bo'yicha o'rtacha, guruhlar o'rtachasi, har o'quvchi — barcha fanlar bo'yicha o'rtacha; o'quvchi sahifasi — fanlar bo'yicha ko'rsatkich va testlar tarixi (o'rni bilan). Faqat yakunlangan testlar.
- Cheklov: Telegram a'zolar ro'yxatini bermaydi — xodim ro'yxatda guruhga kirgach (`chat_member`) yoki ilovani ochgach ko'rinadi.
- Backend: `center.go` (model, rollar, API, tahlil), testlar `center_test.go`; persist turi `center`. API: `GET/POST /api/centers`, `GET /api/centers/{id}`, `POST /api/centers/{id}/groups`, `DELETE /api/centers/{id}/groups/{gid}`, `POST /api/centers/{id}/subjects`, `GET /api/centers/{id}/students/{sid}`.
- Frontend: `pages/teacher/Center.tsx` (`CenterHome` — yaratish, `CenterDetail` — Guruhlar / O'quvchilar / Xodimlar tablari), `pages/teacher/CenterStudent.tsx`; Profil varag'ida "O'quv markaz".
- Demo: `c1` "Bilim markazi", xodimlar guruhi `g8`, ega — dev-teacher, o'qituvchilar `t1`–`t3`; ulangan g1, g2, g4, g5; tahlil uchun yakunlangan testlar 18–20.

**5-etap, 2-qadam — o'quvchini guruhlarga qo'shish / chiqarish (bajarildi).** Faqat ega va admin.
- **Qo'shish**: bot foydalanuvchini o'zi qo'sha olmaydi — har tanlangan guruh uchun bir martalik taklif havolasi (`createChatInviteLink`, 1 kishi, 7 kun, havola nomi — o'quvchi ismi). Tanilgan o'quvchiga (botni ishga tushirgan bo'lsa) havolalar botdan shaxsan yuboriladi; yangi o'quvchi uchun — tayyor matn, "Telegram'da yuborish" va nusxalash. A'zo bo'lgan guruhga havola yaratilmaydi.
- **Chiqarish**: `banChatMember` + `unbanChatMember(only_if_banned)` — guruhdan chiqariladi, taklif bilan qaytishi mumkin. Guruh admini, o'zi va markaz egasi chiqarilmaydi. Natijalari saqlanadi.
- Natija har guruh bo'yicha (masalan, bot huquqi yetmasa — shu guruhda xato). Amal xodimlar guruhiga yoziladi.
- **Bot huquqlari**: sinf guruhlarida bot admin bo'lib, "foydalanuvchilarni taklif qilish" va "a'zolarni cheklash" huquqlari yoqilgan bo'lishi kerak.
- Kanallar hali qo'shilmagan.
- API: `POST /api/centers/{id}/invite {groupIds, studentId?, name?}` → `{links, text, sent}`, `POST /api/centers/{id}/students/{sid}/remove {groupIds}` (bo'sh — markazdagi barcha guruhlari) → `{results}`. Kod: `center_members.go`, testlar `center_members_test.go` (soxta Telegram server bilan). Frontend: `components/center/MemberActions.tsx` (`InviteSheet`, `RemoveSheet`); o'quvchi sahifasida "Qo'shish / Chiqarish", O'quvchilar tabida "Yangi o'quvchini taklif qilish".

**5-etap, 3-qadam — dars jadvali (bajarildi).**
- Dars (`Lesson`, `Center.Lessons`) — markazdagi sinf guruhining haftalik takrorlanadigan mashg'uloti: hafta kunlari (1 — Du … 7 — Ya), boshlanish `HH:MM` (Uzbekiston vaqti), 15 daq – 5 soat, xona va izoh (ixtiyoriy). O'qituvchisi — guruhni ulagan xodim (alohida saqlanmaydi).
- Jadvalni barcha xodimlar ko'radi; ega/admin — hamma darslarni, o'qituvchi — faqat o'zi ulagan guruhlarnikini o'zgartiradi.
- **To'qnashuv** (409): bir vaqtda bitta guruh, bitta o'qituvchi yoki bitta xonada (katta-kichik harf farqsiz) ikki dars bo'lmaydi; chegarada (15:30 tugaydi — 15:30 boshlanadi) mumkin.
- Jadval qo'shilsa/o'zgarsa/o'chirilsa — sinf guruhiga to'liq haftalik jadval yuboriladi. Guruh markazdan ajratilsa — darslari ham o'chadi.
- **Eslatma**: darsdan `RemindMin` daqiqa oldin (standart 60; 0/15/30/60/120, faqat ega/admin o'zgartiradi) — sinf guruhiga va o'qituvchiga shaxsan ("📅 Jadval" tugmasi, `startapp=schedule_<markaz>`). Scheduler (5 s) bugungi va ertangi darslarni tekshiradi; `Center.Reminded[darsID] = sana` diskka yoziladi — qayta ishga tushganda takrorlanmaydi. Bekor qilingan darsga eslatma bormaydi.
- **Bekor qilish** — bitta sana uchun, sabab bilan (`Center.Cancels`); sinf guruhiga, xodimlar guruhiga va (boshqa kishi bekor qilsa) o'qituvchiga xabar. Qaytarish ham mumkin — guruhga "✅ Dars bo'ladi". O'tgan darsni yoki 60 kundan uzoqni bekor qilib bo'lmaydi; eski yozuvlar tozalanadi. Dars vaqti o'zgartirilsa — uning bekor qilishlari o'chadi.
- API: `GET /api/centers/{id}/schedule` (darslar + 14 kunlik ko'rinish: hozir/o'tdi/bekor), `POST /api/centers/{id}/lessons`, `PUT/DELETE /api/centers/{id}/lessons/{lid}`, `POST /api/centers/{id}/lessons/{lid}/cancel {date, reason, undo}`, `POST /api/centers/{id}/remind {minutes}`. Kod: `schedule.go`, testlar `schedule_test.go`; `BotNotifier.SendPrivate` (telegram.go).
- Frontend: markaz sahifasida "Jadval" tabi (`?tab=schedule`) — `components/center/Schedule.tsx`: kunlar tasmasi, "Mening darslarim" filtri, kun darslari (bosilsa — bekor qilish/qaytarish/tahrirlash), haftalik jadval, `LessonEditor`, `CancelSheet` (tayyor sabablar), eslatma sozlamasi.
- Demo: `c1` — g1 (Du/Cho/Ju 14:00, 1-xona), g2 (16:00, 1-xona), g5 (18:00, Laboratoriya), g4 (Se/Pa/Sha 11:00, 2-xona).
- O'quvchi ilovada jadvalni hali ko'rmaydi — eslatma va jadval guruhga keladi.

**5-etap, 4-qadam — markaz tariflari (bajarildi).**
- **Filial** = markaz. Bitta egada bir nechta markaz (har biri o'z xodimlar guruhi bilan) bo'lishi mumkin; markaz tarifi ega tanlagan filiallarni qamraydi.
- Markaz obunasi egaga tegishli: `Subscriptions["c:"+egasi]`, `Subscription.Center`, `CenterIDs` (o'qituvchi obunasi bilan bir xaritada, kalit farqli; `Subscription.Key()`). Buyurtma — `Order.CenterIDs`; Payme/Click o'zgarishsiz ishlaydi (summa va buyurtma ID).
- **Qamrov**: tanlangan filiallarning sinf guruhlari — filial tartibida va ulanish tartibida birinchi `Plan.Groups` tasi (`centerCoveredLocked`). Ortiqchasi "tarifdan tashqari" — o'qituvchining shaxsiy obunasi bilan ishlaydi. Qamrov dinamik: guruh markazga ulansa/ajratilsa — darhol hisobga olinadi.
- **Limit**: markaz guruhiga test chiqarilganda birinchi markaz obunasi ishlatiladi (`coveringLocked` markaz obunalarini oldinga qo'yadi), o'qituvchining shaxsiy limiti yeyilmaydi. AI skaner: shaxsiy obuna, bo'lmasa xodim bo'lgan markazning tarifi (`scanSubLocked`; `BillingView.scanMax/scanCenter`).
- Faqat **ega** to'laydi; ega va adminlar holatni ko'radi. Markaz tarifi uchun bepul sinov yo'q (o'qituvchilarning shaxsiy sinovi bor). Tugashiga 3 kun qolganda egaga eslatma, to'langanda xabar.
- API: `GET /api/centers/{id}/billing`, `POST /api/centers/{id}/billing/order {plan, centerIds, provider}`; demo to'lov — umumiy `/api/billing/orders/{id}/demo-pay`. `GET /api/centers/{id}` → `plan` (qisqa holat), guruhlarda `covered`. O'qituvchi `/api/billing`da guruh `byCenter` — "«X» markaz tarifida". Markaz tarifi o'qituvchi buyurtmasida rad etiladi. Kod: `center_billing.go`, testlar `center_billing_test.go`.
- Frontend: `pages/teacher/CenterBilling.tsx` (`/teacher/center/:id/billing`: joriy tarif — guruhlar/testlar/AI hisoblagichlari, tarif va filial tanlash, Payme/Click/demo, tarix; adminga — faqat ko'rish); markaz sahifasida "Markaz tarifi" qatori (ega/admin), guruhlar ro'yxatida "tarifdan tashqari". `Billing.tsx` `Meter`, `PickRow` eksport qilindi.
- Demo: `c1`da markaz tarifi yo'q — sahifada demo to'lov bilan sinash mumkin.

**Tezkor tuzatishlar (2026-12-06).**
- Anti-cheat aralashtirish endi har o'quvchiga alohida (urug' — o'quvchi ID'si; oldin hamma uchun bir xil edi).
- `GET /api/demo/telegram-logs` — faqat `DEV_AUTH` (productionda barcha guruh va shaxsiy xabarlar ochiq edi).
- Test ID qayta ishlatilmaydi: `PersistedState.LastTestID` (persist turi `meta`). Test o'chirilganda kartalar statistikasi ham o'chadi.
- Telegram `getChatMember` xato bersa — oxirgi ma'lum rol (`Store.KnownStatus`), "guruhda emassiz" emas.
- Natijalar CSV'dagi "Guruh" — testning o'quvchi a'zo bo'lgan guruh(lar)i.
- Testlar: `quickfix_test.go`.

**Ota-onalarga hisobot (bajarildi).**
- O'quvchi ("Natijalarim") yoki guruh admini (o'quvchi sahifasi) havola oladi: `t.me/<bot>?start=p_<kod>`. Ota-ona bosib botni ochsa — ulanadi, `/stop` — uziladi. Ko'pi bilan 4 ota-ona; o'quvchi o'zini ulay olmaydi; "Yangi havola" eskisini bekor qiladi (ulanganlar qoladi).
- Test yakunlanganda: ball, guruhdagi o'rin, guruh o'rtachasi yoki "topshirmadi". Yakshanba 19:00 (Toshkent) — haftalik hisobot (o'tgan hafta bilan solishtirish), bir marta (`ParentLink.LastWeek`).
- Shaxsiy xabarlar `TgLogs`ga yozilmaydi.
- API: `POST /api/students/{id}/parent-invite {rotate}`, `GET /api/students/{id}/parents`, `DELETE /api/students/{id}/parents/{tg}`. Kod: `parent.go`, testlar `parent_test.go`. Frontend: `components/ParentsSection.tsx`.

**Katta yangilanish rejasi (2026-12-08, foydalanuvchi tasdiqlagan tartib):**
1. ✅ Markaz egasi imkoniyatlari + `/test_ishlaylik` chegarasini o'qituvchi tanlaydi.
2. ✅ Gamifikatsiya: ketma-ket kunlar, ko'p nishonlar, guruhlar o'rtasida musobaqa.
3. ✅ Markaz CRM: davomat, o'quvchidan oylik to'lov (qo'lda kiritiladi), qarzdorlik, o'quvchi va ota-onaga eslatma.
4. Imtihon formatlari (asliga o'xshash interfeys): DTM, Milliy sertifikat (Rasch), IELTS, CEFR Multilevel.
5. O'sish mexanizmlari: referal, ulashiladigan natijalar va h.k.

**1-qadam (bajarildi).**
- `Group.AskPct`: 0 — avtomatik jadval, 1..100 — foiz, -1 — faqat admin boshlaydi (`groupAskNeed`, `vote.go`). `POST /api/groups/{id}/settings {askPct}` (faqat admin). Frontend: `GroupDetail` → "/test_ishlaylik chegarasi" (`components/AskSettings.tsx`).
- Markaz ochish: ilovada "Botni guruhga qo'shish" (`addBotToGroupLink` — `startgroup` + admin huquqlari), "Yangilash", ilovaga qaytganda ro'yxat yangilanadi; xodimlar guruhi bo'la olmaydigan guruhlar sababi bilan (`GET /api/centers` → `ineligible`). Sabab: odatda yagona guruhda testlar bo'ladi — markaz uchun alohida testsiz guruh kerak.
- `center_admin.go`: `GET /api/centers/{id}/overview` (ega/admin) — haftalik dinamika, ochiq testlar, o'qituvchilar (guruh, o'quvchi, 30 kunlik test, o'rtacha, qatnashish %), "E'tibor talab qiladi" (oxirgi 3 testdan 2 tasini topshirmagan yoki o'rtacha < 50%); `POST /api/centers/{id}/groups/{gid}/teacher` — guruh o'qituvchisini almashtirish; `POST /api/centers/{id}/announce {text, groupIds, parents, staff}` — e'lon guruhlarga, ota-onalarga (PrioBulk), xodimlar guruhiga. Testlar: `center_admin_test.go`.
- Frontend: markazda "Umumiy" tab (ega/admin uchun birinchi) — `components/center/Overview.tsx` (`OverviewTab`, `AnnounceSheet`); guruh menyusida "O'qituvchini almashtirish". `Tabs` 5+ bo'lsa suriladi.

**2-qadam — gamifikatsiya (bajarildi).** Kod: `backend/gamify.go`, testlar `gamify_test.go`.
- `Gamer` (persist turi `gamer`, kalit — o'quvchi ID): XP, seriya (`Streak`, `BestStreak`, `LastDay`, `Days`), muzlatish (`Freezes`, har 7 kunda 1, ko'pi bilan 2; o'tkazib yuborilgan kunni yopadi — `Frozen`), nishonlar (`Badges`), hisoblagichlar (`C`), fanlar, `WeekXP["2026-W50|guruh"]` (joriy va o'tgan hafta), `LastPct`.
- XP: test 10 + foiz/5 (+10 — 100%, +5 — tez, +5 — birinchi topshirgan); jonli 8 + foiz/10 + o'rin (25/15/10); mashq 3 + foiz/20 (+10 — 60% dan 90%+ ga o'sish); kartalar 5 (to'plam uchun kuniga bir marta); kunning birinchi faoliyati +5; nishon — daraja bo'yicha 10/25/50/100/250. Daraja: `levelXP(L) = 50·(L−1)·L`, unvonlar `levelTitles`.
- Nishonlar katalogi `gameBadges` (63 ta, 9 kategoriya, 5 daraja: bronza/kumush/oltin/olmos/afsonaviy; 2 ta maxfiy). Yangi nishon — hisoblagich `Goal`ga yetganda.
- Ulangan joylar: `submitLocked` (avtomatik topshirish ham), mashq (`handlePracticeSubmit`), jonli o'yin yakuni (`writeResultsLocked`, o'rni bilan), kartalar (`open`). Javobda `game` (`Gains`) — frontend tabrik oynasini ko'rsatadi.
- Liga: guruh balli = haftalik XP / max(o'quvchilar, 5). Fan bo'yicha (butun platforma; boshqa tashkilot guruhlarining nomi va ID'si yashiriladi — `anonGroupName`) va markaz ichida. `gameTick` (har daqiqa): guruh maqsadi (`Group.WeekGoal`, 0 — o'quvchilar×40, kamida 150) yetilsa tabrik + `goal` hisoblagichi; yakshanba 20:00 — liga yakuni har guruhga (o'rni, top-3, g'oliblarga `leagueWin`, MVP'ga `mvp`), `LeagueDone`; 19:00–22:00 — seriyasi xavf ostidagi o'quvchiga shaxsiy eslatma (`Remind`).
- Backfill: birinchi ishga tushishda mavjud natijalar, mashq va kartalar vaqt tartibida qayta o'ynaladi (`GameBackfilled`). Demo — `demoGameLocked` (faqat yangi demo baza).
- API: `GET /api/me/game` (profil + guruhlar ligasi), `GET /api/groups/{id}/league`, `GET /api/students/{id}/game` (o'zi yoki guruh admini), `POST /api/groups/{id}/settings {weekGoal}`. Deep link: `startapp=achievements`, `league_<guruh>`.
- Frontend: `components/game/` (`Badge.tsx` — SVG medal, `Celebrate.tsx` — XP toast / katta tabrik + konfetti, `Parts.tsx`, `GameSummary.tsx`, `StudentGameStrip.tsx`), `store/game.ts`, `pages/student/Achievements.tsx` (`/student/achievements`, pastki menyuda "Yutuqlar"), `pages/League.tsx` (`/league/:id`); o'qituvchi `GroupDetail` — "Haftalik liga", "Haftalik guruh maqsadi" (`GoalSettingsSheet`); `StudentDetail` — faollik.

**3-qadam — markaz CRM (bajarildi).** Kod: `backend/crm.go`, testlar `crm_test.go`.
- `CenterCRM` (persist turi `crm`, kalit — markaz ID): `Fees[guruh]` (oylik narx), `Students[o'quvchi]` (`CrmStudent`: chegirma %, shaxsiy narx `Custom[guruh]`, `Paused[oy]`, telefon, ota-ona telefoni, izoh, `Since`), `Charges[oy]["o'quvchi|guruh"]` (yozilgan hisob — keyin narx o'zgarsa ham o'zgarmaydi), `Payments` (bekor qilinsa o'chmaydi — `Cancelled` + sabab), eslatma sozlamalari (`RemindDay`, `RemindEvery`, `PayInfo`, `NotifyAbsent`), `Reminded`/`RemindCount`.
- Hisob: oy boshida (`crmTick`, har daqiqa) va narx qo'yilganda joriy oy uchun guruh a'zolariga yoziladi. Oy ichida qo'shilgan a'zoga — to'liq oy (qo'lda `POST /crm/charges` bilan o'zgartiriladi, 0 — o'chirish). Balans = to'lovlar − hisoblar (minus — qarz).
- To'lov qabul qilinganda o'quvchiga va ota-onalarga bot chek yuboradi (qolgan qarz / oldindan). Qarz eslatmasi: `RemindDay`dan boshlab har `RemindEvery` kunda, 10:00–20:00, oyiga ko'pi bilan 3 marta; qo'lda — bir kunda bir marta.
- `AttSheet` (persist turi `att`, kalit `markaz|dars|sana`): dars (jadvaldagi `Lesson`) + sana, holatlar `present/late/absent/excused`. Faqat bugun va o'tgan 60 kun. Yopilganda belgilanmaganlar — `absent`, ularning ota-onasiga xabar (`NotifyAbsent`). "Kod bilan": 4 xonali kod 15 daqiqa; o'quvchi `POST /api/checkin`, darsdan 10 daqiqa keyin — `late`; noto'g'ri kod — 5 urinish (xotirada).
- Statistika: `attStatsLocked` — foiz va ketma-ket kelmaslik; 3+ — markaz panelidagi xavf ro'yxatiga, Moliya ro'yxatida "Kelmayapti" filtri. Panel (`overview`) — `att` (30 kun) va `money`.
- Ruxsat: moliya — ega/admin; davomat — ega/admin (hammasi) va guruh o'qituvchisi (o'zinikini).
- API: `GET /api/centers/{id}/crm`, `POST .../crm/settings|fees|payments|charges|remind`, `GET/POST .../crm/students/{sid}`, `POST .../crm/payments/{pid}/cancel`, `GET .../attendance?date=`, `GET/POST .../attendance/{lid}/{date}`, `GET /api/me/checkin`, `POST /api/checkin`.
- Frontend: markazda "Moliya" (`components/center/Finance.tsx` — oy xulosasi, to'lov oynasi `PaySheet`, narxlar, sozlamalar, filtrlar) va "Davomat" (`components/center/Attendance.tsx`) tablari; `pages/teacher/AttendanceSheet.tsx` (`/teacher/center/:id/attendance/:lid/:date`); o'quvchi sahifasida `StudentCrm` (balans, hisob kartasi, hisob varag'i, davomat tarixi, to'lovni bekor qilish); o'quvchi `Home`da `CheckinBanner`; `lib/crm.ts`. Demo — `demoCRMLocked`.

**4-qadam — imtihon formatlari (bajarildi).** Kod: `backend/exam.go`, `exam_templates.go`, `media.go`, `exam_demo.go`, testlar `exam_test.go`.
- `Test.Format` (`dtm|cert|ielts|cefr`), `Test.Sections` (`ExamSection`: ketma-ket savollar soni, ko'nikma, vazn, daqiqa, audio, matn, topshiriq), `Test.Booklet` (kitobcha rasmlari). Faqat "savollar" rejimi, jonli emas; anti-cheat o'chiq. Yangi savol turi `essay` (so'z chegarasi `words`, avtomatik baholanmaydi).
- Baholash `scoreExam` → `ResultRow.Exam` (`ExamScore`), reyting `Pct` — imtihon foizi bo'yicha.
  - DTM: blok vaznlari (1.1 / 3.1 / 2.1), maks. 189 ball.
  - Milliy sertifikat: Rasch (vaznli JML, savollar qiyinligi o'rtachasi 0). Ball = 75 × P(o'rtacha savolga to'g'ri | θ); 0 — hech narsa, 75 — hammasi. Daraja A+ 70, A 65, B+ 60, B 55, C+ 50, C 46. Kalibrlash (persist turi `calib`) — topshirishlar soni 5, 10, 20, 35, 50, 100… bo'lganda, test yopilganda va qo'lda; kamida 5 natija va 3 ta chekka bo'lmagan natija kerak.
  - IELTS: Listening/Reading — 40 savollik band jadvali (boshqa sonlar uchun masshtablanadi), Writing/Speaking — o'qituvchi (0–9, 0.5 qadam), overall — o'rtacha, 0.5 ga yaxlitlanadi.
  - CEFR Multilevel: har ko'nikma 0–75, B1 38+, B2 51+, C1 65+.
- Media: `POST /api/media` (faqat o'qituvchi, 40 MB, audio/rasm), `GET /api/media/{name}` (ochiq, kesh).
- API: `GET /api/exam/templates`, `GET /api/tests/{id}/exam-report`, `POST .../rasch`, `GET .../essays/{sid}`, `POST .../exam-grade`.
- Frontend: `NewTest`da 4 ta format plitkasi → `pages/teacher/ExamBuilder.tsx` (bo'limlar, javoblar kaliti — tez kiritish, audio/matn/kitobcha, writing topshiriqlari) → Launch. O'quvchi: `components/exam/OmrRunner.tsx` (DTM/sertifikat — bloklar, javoblar varaqasi, kitobcha), `CdRunner.tsx` (IELTS/CEFR — kompyuter imtihoni ko'rinishi: bosqichlar va taymerlar, audio bir marta, matn/savollar paneli, belgilash, so'z hisoblagich). Natija `ExamResult.tsx` (`ExamScoreCard`); o'qituvchi natijalarida `ExamTeacher.tsx` (hisobot, darajalar, eng qiyin savollar, Rasch qayta hisoblash, `GradeSheet` — insho o'qish va baholash). Demo — `demoExamsLocked`.

**5-qadam — o'sish mexanizmlari (bajarildi).** Kod: `backend/growth.go`, testlar `growth_test.go`.
- `RefAccount` (persist turi `ref`, kalit — foydalanuvchi ID): qisqa kod (6 belgi), `By` (kim taklif qilgan, bir marta), `Activated`/`Paid` (taklif qilganga mukofot berilgan vaqt), `Bank` (ishlatilmagan bonus kunlar), `Earned` (tarix), do'st havolalari `Links[guruh]`, `JoinedBy/JoinedGroup`, `Friends`.
- O'qituvchi taklifi: havolalar `startapp=ref_KOD` (Mini App → `/join/:code`), `start=ref_KOD` (bot), `startgroup=ref_KOD` (botni guruhga qo'shish — guruhdagi `/start@bot ref_KOD` qo'shgan odamni bog'laydi). Faqat obunasi/sinovi bo'lmagan yangi foydalanuvchi; o'zini va bir-birini emas.
  - Yangi o'qituvchi: sinov 30+15 kun. Taklif qilgan: yangi o'qituvchi admin bo'lgan guruhda test 5 topshirishga yetsa — +7 kun (taklif qilgan o'sha guruh admini bo'lsa hisoblanmaydi), birinchi pullik to'lov — +30 kun. Yiliga 365 kungacha. Obuna faol bo'lsa darhol uzaytiriladi, aks holda bankka; bank sinov/to'lovda qo'shiladi yoki `POST /api/referral/redeem` bilan "O'qituvchi" tarifi yoqiladi.
  - Taklif qilgan o'qituvchi bo'lmasa (o'quvchi) — XP (150/300) va "Targ'ibotchi" nishoni.
- Do'stni guruhga taklif: `POST /api/groups/{id}/friend-link` — bot nomli havola ("ref:sID", 30 kun) yaratadi; `chat_member.invite_link.name` bo'yicha kim kelgani yoziladi; do'st shu guruhda birinchi testini topshirsa — taklif qilganga +100 XP, do'stga +50 XP, "Do'stlar" nishonlari (1/5/15/50).
- Natijani ulashish: frontend `lib/shareCard.ts` canvas'da 1080×1920 karta chizadi → `POST /api/share/image` (kuniga 20 ta, 3 MB, `sh` prefiksli, 3 kundan keyin o'chiriladi) → Telegram hikoyasi (`shareToStory`, havola vidjeti — taklif havolasi), `t.me/share/url` orqali chatga yoki saqlash.
- Guruhdagi yakuniy natija xabari oxirida "O'z guruhingizda ham: t.me/bot?startgroup=ref_KOD" (guruh obunasi egasining kodi).
- Bot xabarlari (taklif qilinganlar, mukofotlar) store ichida `growthOut`ga yig'iladi, `growthTick` (har daqiqa) yuboradi.
- Frontend: `pages/Invite.tsx` (`/invite`, `startapp=invite`) — o'qituvchi: havola, statistika, qanday ishlaydi, taklif qilinganlar, bonusni ishlatish; o'quvchi: do'st havolalari va o'qituvchiga tavsiya. `pages/Join.tsx` (`/join/:code`). `components/growth/InviteBanner.tsx` (o'qituvchi/o'quvchi bosh sahifasi, obuna sahifasi), `ShareResult.tsx` (natija sahifasi). Demo — `demoGrowthLocked`.

**Ligada markaz nomi (bajarildi).** `Center.LeaguePublic` (standart — o'chiq; `POST /api/centers/{id}/league {public}`, ega/admin, "Umumiy" tabida). Yoqilsa, fan ligasida begona guruhlar shu markaz guruhini "Markaz · Fan" (bir nechta bo'lsa "#2") deb ko'radi, `LeagueRow.Center` to'ldiriladi; guruh nomi va ID baribir yashirin. Haftalik yakun xabarida ochiq markaz g'olib bo'lsa — "«Fan» ligasi g'olibi: Markaz". `GroupLeague.PrevOf` — o'tgan hafta faol guruhlar soni; 3+ bo'lib 1-o'rin olingan bo'lsa, liga sahifasida "G'alabani ulashish" kartasi.

**Chaqiruv testlari (bajarildi).** Kod: `backend/challenge.go`, testlar `challenge_test.go`.
- `Test.Shareable` — o'qituvchi kutubxonadagi savolli testni "do'stlarga chaqiruvga ochadi" (standart — yopiq; namunaviy testlar ochiq). `POST /api/tests/{id}/shareable {on}`.
- `Challenge` (persist turi `challenge`, kalit — 8 belgili kod): `TestID`, `By`, `ByPct` (egasining eng yaxshi natijasi), `Tries` (har o'quvchiga bitta yozuv: eng yaxshi foiz, vaqt, urinishlar; 300 tagacha). O'quvchi o'zi mashq qilgandan keyin `POST /api/tests/{id}/challenge` — bitta test uchun bitta kod.
- Do'st (guruhsiz ham) `GET/POST /api/challenges/{code}`: savollar javobsiz, topshirgach to'g'ri javoblar, jadval, XP (mashq kabi). Javobda test guruhlari yo'q. Egasiga birinchi urinishda bot xabari. Test yoki chaqiruv yopilsa — 409.
- Frontend: `pages/Challenge.tsx` (`/challenge/:code`, `startapp=ch_KOD`; kirish, Runner, natija va jadval, "boshqa do'stni chaqirish", o'qituvchiga tavsiya), mashq natijasida "Do'stni chaqirish", guruh kutubxonasi menyusida "Do'stlarga chaqiruvga ochish". Demo — `demo2026` kodi.

**Tayyor testlar katalogi (bajarildi).** Kod: `backend/catalog.go`, testlar `backend/catalog/*.json` (bitta fayl — bitta test, `go:embed`), `catalog_test.go` har testni test yaratish qoidalari bilan tekshiradi.
- Bo'limlar: DTM (4 ta to'liq variant: matematika+fizika, biologiya+kimyo, ingliz tili+ona tili, tarix+geografiya), Milliy sertifikat (matematika, ona tili, tarix, biologiya, kimyo, fizika — 35+10; ingliz tili — grammatika/o'qish mashqi, rasmiy til sertifikati CEFR bo'limida), IELTS Academic (2 ta mock: 3 Reading passage, Writing 1–2, Speaking), CEFR Multilevel (2 ta mock: Reading 5 qism, Writing, Speaking), maktab fanlari (8 ta, 15 tadan). Savollar TestAI tuzgan (asl imtihon materiallari ko'chirilmagan). Listening — audio yo'q, o'qituvchi o'zi qo'shadi.
- API: `GET /api/catalog` (savollarsiz), `GET /api/catalog/{id}` (to'liq) — faqat guruh adminlari. Frontend: `pages/teacher/Catalog.tsx` (`/teacher/catalog`), kirish — bosh sahifa va "Yangi test". Olingan test qoralamaga tushadi: imtihon — `/teacher/launch`, oddiy test — `/teacher/edit`. `DraftData.origin` — Launch'dagi "orqaga".
- Yangi test qo'shish: JSON fayl qo'shib qayta build qilish kifoya.

**O'qituvchining ochiq profili (bajarildi).** Kod: `backend/profile.go`, testlar `profile_test.go`.
- `TeacherProfile` (persist turi `profile`, kalit — o'quvchi ID): ism, fan, shahar, tajriba, o'zi haqida, Telegram username, havola nomi (slug, noyob), `Public`, `ShowStats`, `ShowCenter`. `GET/POST /api/profile` — faqat o'qituvchilar.
- Ochiq sahifa: `GET /api/p/{slug}` — server HTML (html/template, kirishsiz, og: teglari bilan). Statistika avtomatik: guruhlar, o'quvchilar, o'tkazilgan testlar, topshirilgan ishlar, o'rtacha foiz (3 tadan kam natija — ko'rsatilmaydi), markaz nomi (ixtiyoriy). Pastdagi "Guruhingizni bepul ulang" — o'qituvchining taklif kodi bilan (yangi o'qituvchi kelsa, bonus unga).
- `/api/` ostida, chunki tmserve faqat `/api`ni backendga uzatadi. Havola `PUBLIC_URL`ga bog'liq — doimiy domen kerak.
- Frontend: `pages/teacher/Profile.tsx` (`/teacher/profile`), kirish — profil menyusidagi "Mening sahifam". Demo — `demo-ustoz`.

**Viloyatlar bo'yicha haftalik reyting kanali (bajarildi).** Kod: `backend/region.go`, testlar `region_test.go`.
- Guruh admini guruh sahifasida viloyatni tanlaydi va qatnashishga rozilik beradi (`Group.Region`, `Group.RegionRating`; `POST /api/groups/{id}/region`). 14 hudud (Toshkent shahri/viloyati, 12 viloyat, Qoraqalpog'iston).
- Hisob: o'quvchilarning haftalik XP'si (`Gamer.WeekXP`, liga bilan bir xil manba) qatnashayotgan guruhlar viloyatiga yig'iladi. O'quvchi bir nechta viloyatda bo'lsa — eng ko'p XP olgan viloyatiga. Viloyatlar faol o'quvchi boshiga o'rtacha XP bo'yicha saralanadi (kamida 3 ta faol o'quvchi — `regionMinActive`).
- Maxfiylik: ismlar qisqartiriladi ("Aziz R."), guruh nomlari ko'rsatilmaydi.
- E'lon: yakshanba 20:00 dan keyin, liga yakuni bilan birga (`RegionDone` — hafta uchun bir marta): reyting kanaliga umumiy jadval (viloyatlar, top 10, har viloyat yetakchisi) va har qatnashgan guruhga uning viloyati o'rni + guruhdagi eng yaxshi o'quvchining viloyatdagi o'rni.
- Kanal: platforma admini `/admin/channel` sahifasida ulaydi (bot kanalda admin bo'lishi tekshiriladi), e'lon matnini oldindan ko'radi va qo'lda yuborishi mumkin. API: `GET/POST /api/admin/rating-channel`, `POST /api/admin/rating-channel/post`. Kanal guruhlar ro'yxatiga tushmaydi.
- Frontend: `/regions` (shu/o'tgan hafta, viloyatlar, hafta yulduzlari, "Viloyatim" yetakchilari, mening o'rnim), reyting sahifalarida yashil banner, `startapp=regions`.

**Production server (bajarildi).** TestAI NovaPOS bilan bitta VPS'da (Contabo, Ubuntu 24.04), manzil **https://w3school.uz** (2026-12-13 gacha testai.sh0hrux.uz) (DNS Eskiz'da, A yozuv; Let's Encrypt, certbot avtomatik yangilaydi).
- `/opt/testai` (foydalanuvchi `testai`): `testmarkaz` (linux/amd64, CGO'siz), `dist/`, `data/` (SQLite, 700), `.env` (600). systemd `testai` (127.0.0.1:8080 orqali nginx; ProtectSystem=strict, MemoryMax=2G). nginx sayti `testai` — NovaPOS saytidan alohida; `/api/` proksida buferlash o'chiq (SSE).
- Yangilash: `bash deploy-vps.sh` (yoki `front` — faqat frontend). Skript avval bazadan nusxa oladi. Backend o'zi ham har 6 soatda `data/backups` ga zaxira yozadi.
- Kundalik zaxira: `deploy/backup.sh` → serverda `/opt/testai/backup.sh`, systemd `testai-backup.timer` har kuni 03:30 (Toshkent). `sqlite3 .backup` + butunlik tekshiruvi + gzip → `data/daily` (30 kun), cheklar (`data/receipts`) tar bilan. Nusxa NovaPOS zaxira kanaliga (@Novapos_zaxirabot, `BACKUP_TG_TOKEN`/`BACKUP_TG_CHAT` serverdagi `.env` da) "📚 TestAI zaxira" izohi bilan yuboriladi. Tiklash buyrug'i skript boshida. Qo'lda: `systemctl start testai-backup`.
- Telefondagi nusxa to'xtatilgan; `run-local.sh` endi faqat `FORCE_LOCAL=1` bilan ishlaydi (aks holda webhook'ni serverdan tortib oladi). Tailscale (`/root/ts`) zaxira sifatida o'rnatilgan, o'chiq.

**Onlayn kurslar (bajarildi).** Kod: `backend/course.go`, testlar `course_test.go`.
- `Course` (persist turi `course`, kalit `k…`): guruh, nom, tavsif, `Sequential` (bosqichma-bosqich), `Published`, `Steps`, `Finishers` (tugatganlar tartibi). `CourseStep`: `kind` = `test` (guruhning savolli testi yoki flesh-kartalar) | `lesson` (matn + https havola, "O'qidim"), cheklovlar: `PassPct` (savolli — eng yaxshi mashq foizi, kartalar — o'rganilgan ulush), `MaxTries` (0 — cheksiz), `OpensAt`.
- `CourseProgress` (persist turi `courseprog`, kalit `kurs:o'quvchi`): `Done`, `Score`, `Tries`, `Extra` (o'qituvchi bergan urinish), `Read`, `Finished`. Faoliyat bo'lmaguncha yozuv yaratilmaydi.
- `syncCourseLocked` — shartlari bajarilgan ochiq bosqichlarni o'tilgan deb belgilaydi (kursdan oldingi mashq natijasi ham hisoblanadi). XP: bosqich 15 + yulduz×5 (1★ o'tdi, 2★ 90%+, 3★ 100%), kurs 100. `GameEvent{Kind:"course"}`, hisoblagichlar `courseSteps/courseStars3/courses`, "Kurslar" toifasida 9 ta nishon. Birinchi 10 tugatgan guruhga e'lon qilinadi.
- Qulf: `courseGateLocked` — qulflangan bosqich testini mashq (`GET/POST /practice` → `state:"locked"`/403) va kartalarni (`/exam` → `locked`) ochib bo'lmaydi. Kurs testlari `/test_ishlaylik` ovoziga chiqmaydi. Kursga qo'shilgan test kutubxonaga o'tadi (obuna limiti bilan).
- API: `GET /api/courses` (o'quvchi), `GET/POST /api/groups/{id}/courses`, `GET/PUT/DELETE /api/courses/{id}`, `POST .../publish {on, notify}`, `POST .../grant {studentId, stepId, tries}`, `POST .../steps/{sid}/read`. `POST /api/tests` + `courseId, passPct, maxTries` — kurs uchun yangi topshiriq (qoralama + kutubxona, guruhga xabarsiz, kurs oxiriga).
- Bot: guruhda `/test_ishlaylik` javobi kurs(lar), tugatganlar soni, top-3 va "📚 Kursni ochish" tugmasi bilan (kutubxonada musobaqa testi bo'lmasa — faqat kurs). Alohida `/kurs` buyrug'i YO'Q (foydalanuvchi qarshi) — faqat `/test_ishlaylik`; ishga tushganda `setMyCommands` (guruhlar va adminlar). `startapp=course_<id>`, `startapp=courses`.
- Frontend: o'qituvchi — guruh sahifasida "Kurslar" tabi (`components/GroupCourses.tsx`), `pages/teacher/CourseEditor.tsx` (`/teacher/course/:id`: e'lon, bosqichlar — tartib, cheklovlar, ochilish vaqti, dars matni; "Yangi topshiriq yaratish" → `draft.course` bilan NewTest → EditTest → Launch'dagi `CourseLaunch`; o'quvchilar jadvali va +1 urinish). O'quvchi — `pages/student/Course.tsx` (`/course/:id` zigzag yo'l, yulduzlar, peshqadamlar, dars varag'i; `/courses`; bosh sahifada "Kurslarim"), mashq/kartalar natijasida `CourseGainCard`, `?course=` — orqaga kursga.

**Kurslar — 2-qism (bajarildi).** Kod: `backend/course_extra.go`.
- Kanallar: bot kanalga admin bo'lsa kanal ham `Group` (`Kind:"channel"`). `Course.Linked` — kursga ulangan kanal/guruhlar (admin o'zi admin bo'lganlarni tanlaydi, `PUT /api/courses/{id} {linked}`): obunachilari kursni o'tadi (`courseRole`, mashq/kartalarda `testRole`), e'lon va tugatganlar xabari hamma chatga, peshqadamlar umumiy.
- Bir yo'la qo'shish: `POST /api/courses/{id}/steps/add {items:[{testId}|{catalogId}], passPct, maxTries}` — shu guruh testi o'zi, adminning boshqa guruhidagi test va tayyor testlar bazasi (imtihon formatisiz) — shu guruhga nusxa (obuna limiti bilan). `GET /api/courses/{id}/sources` — boshqa guruhlardagi testlar.
- Namunaviy kurs "Kasrlar va foizlar": `POST /api/groups/{id}/courses/sample` (ilovada "Namunaviy kurs bilan boshlash") yoki serverda `testmarkaz sample-course [guruhID]` (server to'xtatilgan holda; e'lon qilingan deb yoziladi, ishga tushganda `announcePendingCourses` guruhga e'lon qiladi). 3 dars, kartalar, 3 test: single/multi/text/match/cloze/passage, o'tish 70–90%, urinishlar 2–3. Limitni yemaydi.
- Frontend: bosqichlarni tutqichdan surib tartiblash (`motion` `Reorder`), "Testlarni tanlang" varag'i (3 manba, belgilash, o'tish foizi/urinish), sozlamalarda "Kanal va guruhlarga ulash", guruhlar ro'yxatida "Kanal".

**Kurslar — 3-qism va imtihonlar (bajarildi).**
- Dars materiallari (`material.go`): bot admin bo'lgan kanal/guruhdagi video, PDF/Word, audio, rasm postlari eslab qolinadi (fayl emas — faqat post raqami; webhook `channel_post`, ishga tushganda `allowed_updates` o'zi yangilanadi). Eski post — botga forward. Darsda «Kanaldan tanlash»; o'quvchi Telegram pleyerida ochadi (`t.me/c/...`), serverga yuk yo'q.
- SAT (`exam_sat.go`): RW va Math, 2 modul; 2-modul 1-modulda 60%+ bo'lsa qiyin (`POST /api/tests/{id}/sat-route`, faqat easy/hard qaytaradi, topshirishda server qayta hisoblaydi). Ball Rasch: berilgan savollar, qiyinlik 1-modul 0, oson −0.8, qiyin +0.8; 200–800 (oson yo'nalishda maks 650), jami 400–1600 — taxminiy. Katalogda `sat-mini-1` va to'liq `sat-full-1` (147 savol, o'quvchi 98 tasini ishlaydi, 134 daqiqa; `scripts/gen_sat_full.py` yaratadi — matematika generator, javoblar kod bilan). Kalibrlash: 10+ topshirishda `satCalibrate` (JML, faqat berilgan savollar, 1-modul o'rtachasi 0; kam javob olgan savol dastlabki qiymatda), tayyor testdan olinganlar guruhlararo birga.
- IELTS General Training: `Test.Track="general"`, Reading GT jadvali.
- Speaking (`speaking.go`): o'quvchi `t.me/<bot>?start=speak_<test>` — bot savollarni yuboradi, 3 soat ichidagi ovozli xabarlar yoziladi; o'qituvchi «Telegram'da tinglash» — bot `copyMessage` bilan o'qituvchiga yuboradi.
- Umumiy Rasch: katalogdan o'zgartirilmasdan olingan sertifikat testi (`Test.CatalogID`, savollar solishtiriladi) — barcha guruhlar natijalari birga kalibrlanadi.

**Tanishtiruv, xatolar, AI insho, CRM davomi (bajarildi, 12-dekabr 2026).**
- Ochiq sahifalar (`public.go`, `pages/public/`): `/haqida` (kirilmagan brauzerda `/` ham), `/oferta`, `/maxfiylik`. Rekvizitlar `.env`: `LEGAL_NAME`, `LEGAL_STIR`, `LEGAL_PHONE`, `LEGAL_TELEGRAM` — bo'sh bo'lsa ko'rinmaydi.
- Xatolar ustida ishlash va ball prognozi (`mistakes.go`, `/student/mistakes`): yopilgan test va mashqdagi xatolar, ketma-ket 2 marta to'g'ri — o'rganildi. Bo'lim matniga bog'liq va matnsiz ("N-savol") savollar olinmaydi.
- AI insho (`essay_ai.go`): IELTS/CEFR, o'qituvchiga taklif; Writing bahosi qo'yilgach o'quvchiga ko'rinadi. Skaner limitidan 1 ta. Groq bepul tarifi daqiqasiga ~1000 chiqish tokeni — taxminan 2 daqiqada bitta tahlil.
- CRM (`crm_ops.go`): lidlar ("Mijozlar" tabi), xarajat, foyda, o'qituvchi oyligi (foiz / dars / qat'iy).

**O'qituvchi paneli: hamma narsa kurs atrofida (2026-12-13):**
- Menyu: Kurs | O'quvchilar | Natijalar. Kutubxona (testlar, kitob va vazifa) kurs ichidagi bo'lim; Reyting menyusi va viloyatlar reytingi sahifasi olib tashlandi (backend `region.go` turibdi).
- Kursga bitta guruh va bitta kanal ulanadi (`checkLinked`). «Kursga qo'shish»: Dars, Test, Flashcard (dastur bosqichi) va Imtihon (vaqtli, jonli yoki DTM/SAT/IELTS; `draft.course.kind = "exam"` → Launch).
- `components/course/CourseScope.tsx` — kurs tanlagich va eski manzillar; `TestsPanel`, `LibraryTab`, `Students`. Qidiruv: `lib/search.ts`.
- Material: post matni (`Text`), rasmlar albomi bitta yozuv (`Album`, `Msgs`), tahrirlangan postlar (`edited_channel_post`). Kurs reytingi: `/api/rating?courseId=`.

**Keyingi ish:**
0. Katalog: maktab fanlari kengaytirildi (2026-12-13, pastda). Qolgani: DTM va Milliy sertifikatning 2-variantlari, IELTS/CEFR Listening audio bilan. Rejadagi o'sish g'oyalari bajarildi.
1. 5-etap asosiy rejasi bajarildi. Qolgan ixtiyoriy ishlar: kanallarni markazga ulash (qo'shish/chiqarish), o'quvchiga ilovada dars jadvali, superguruh mavzulari (topics) — har fan uchun.
2. Ixtiyoriy: 10 000 kishilik jonli musobaqa yuklama testi.

**Kod xaritasi:**
- `backend/questions.go` — savol turlari: `Question`, `NormalizeQuestion` (tekshirish), `Safe()` (javobsiz ko'rinish), `Answer`, `SanitizeAnswer`, `Grade`. Testlari: `questions_test.go`.
- `backend/handlers.go` — test yaratish (`validateNewTest`), imtihon (`handleGetExam`, `/progress`, `/submit`), natijalar. `ModeCards` — flesh-kartalar.
- `backend/live.go` — jonli musobaqa (o'yin holati, SSE hub, ball, avto rejim). Testlari: `live_test.go`.
- `backend/deadline_test.go` — muddatli test (`EndsAtFor`, avtomat topshirish).
- `backend/vote.go` — `/test_ishlaylik`, ovoz berish, avto musobaqa, `chat_member`. Testlari: `vote_test.go`. Telegram poll: `tgapi.go` (`SendPoll`, `StopPoll`).
- `backend/library.go` — guruh fani (`groupsSubject`, `handleSetGroupSubject`), kutubxona va mashq (`practiceOpen`, `handleGetPractice`, `handlePracticeSubmit`, `groupLibrary`), umumiy `gradeBank`. Testlari: `library_test.go`.
- `backend/store.go`, `persist.go`, `writebehind.go` — xotiradagi holat + SQLite: `touch(kind,id)` (bitta yozuv) yoki `save()` (to'liq solishtirish), orqada yoziladi. `studentidx.go` — o'quvchilar indeksi. `load_test.go` — yuklama testi.
- `frontend/src/lib/questions.ts` — turlar meta, muharrir tekshiruvi, baholash (backend bilan bir xil).
- `frontend/src/components/question/` — `QuestionView` (o'quvchi va tahlil), `QuestionEditor` (o'qituvchi), `Match`, `Cloze`, `Passage`, `ChoiceList`, `TextAnswer`, `Flashcards`.
- `frontend/src/components/ui/` — barcha UI komponentlari (Button, Sheet, Select, Tabs, Badge, Bubble...). Ranglar: `index.css` tokenlari (`--c-pen`, `--c-green`, `--thread-*`).
- Sahifalar: `pages/teacher/*` (NewTest → EditTest → Launch → Radar/Results), `pages/student/TestPage.tsx`, `pages/student/Practice.tsx`.
- `frontend/src/lib/library.ts` — kutubxona qoidalari (backend bilan bir xil). `components/SubjectPicker.tsx` (`SubjectSheet`, `SubjectGate`), `components/GroupLibrary.tsx`.

**Lokal ishga tushirish:** `.claude/launch.json` → `backend` (DEV_AUTH=1, :8080) va `frontend` (:5173). Demo ma'lumotni yangilash: `POST /api/demo/reset` (`X-Role: teacher`). Demo: 14-test — barcha savol turlari, 15 — flesh-kartalar, 16 — kutubxona mashqi, 17 — jonli musobaqa, o'quvchi `s1` (g1 guruhi), `g7` — fani tanlanmagan guruh.

**Qoidalar:** foydalanuvchi bilan o'zbekcha, etapma-etap; hamma narsa komponent; mobile-first Telegram Mini App; repo public — sirlar commit qilinmaydi.

## Ishga tushirish: tariflar, bepul hafta, landing (2026-12-13)

- Tariflar: «Bitta kurs» 100 000 so'm (1 kurs = guruh + kanal, 20 test, 20 AI skaner) va «Ikki kurs» 200 000 so'm (hammasi 2 barobar). Eski tariflar (starter/teacher/pro) sotilmaydi, to'langanlari muddatigacha ishlaydi (`LegacyPlans`).
- Tarif almashsa, qolgan kunlar narx nisbatida yangi tarif kunlariga o'tadi.
- Bepul hafta: 7 kun, 10 test, 5 AI skaner. Birinchi dars, test yoki AI skaner bilan o'zi boshlanadi.
- Taklif: hamkasb birinchi to'lovini qilsa, taklif qilganga +7 kun (oldin +30, +7 va taklif bilan kelganga +15 edi).
- Obunasiz: yangi kurs ochish va dars qo'shish yopiq, tahrirlash va o'quvchilar uchun kurs ochiq.
- Landing: saytda va Mini App'da bitta (`/welcome`, `startapp=welcome`); guruhi yo'q yangi foydalanuvchiga birinchi ochiladi.
- O'qituvchi menyusi: Kurs, Kutubxona, O'quvchilar, Natijalar.

## Katalog kengaytirildi (2026-12-13)

- 18 ta yangi mavzuli test (`catalog/school-*.json`, 15 tadan, jami 270 savol): Matematika 3, Geografiya 3, qolgan 6 fan 2 tadan. Jami katalogda 43 ta test.
- Ochiq mashqdagi savollar: Matematika 175, Ona tili 160, Tarix 160, Biologiya, Kimyo, Fizika 120 tadan, Ingliz tili 95, Geografiya 90.

## Keyingi darsga tayyorlik va kurs CRM (2026-12-13)

- Natijalar → "Keyingi dars": dars jadvali bo'yicha kim tayyor, kimga oz qoldi, kim boshlamagan (`backend/readiness.go`).
- O'quvchilar sahifasi CRM: bitta havola bilan kanal va guruhga qo'shish, birdan chiqarish, to'lov va cheklar (`backend/course_crm.go`).
- O'quvchining to'lov sahifasi: `/course/:id/pay`, bot havolasi `startapp=pay_<kurs>`.

## Ota-ona to'lovi va bot xabarlari (2026-12-13)

- To'lov xabari o'quvchiga, ota-onasiga yoki ikkalasiga; ota-ona farzandi uchun chek yuklaydi (`startapp=pay_<kurs>_<o'quvchi>`).
- Chek yoki qo'shilish so'rovi ilovada hal qilinsa, botdagi tugmali xabar ham yangilanadi (`backend/botask.go`).
- O'qituvchi o'quvchi sahifasida faqat o'z guruhlaridagi natijalarni ko'radi.

## Doimiy domen: w3school.uz (2026-12-13)

- https://w3school.uz asosiy manzil (Eskiz DNS, A yozuvlar `@` va `www`); `www` va http shu manzilga yo'naltiradi. nginx: `testai-w3school`, sertifikat avtomatik yangilanadi.
- Eski testai.sh0hrux.uz serverdan olib tashlandi (nginx va sertifikat). Bot webhook, menyu tugmasi va deploy w3school.uz da.
- `PUBLIC_URL=https://w3school.uz`.

## Ikki til: o'zbekcha va ruscha (2026-12-13)

- Kodda matn o'zbekcha yoziladi. Ilova: `frontend/i18n/ru.json` (yig'ishda `i18n/plugin.mjs` almashtiradi). Server va bot: `backend/i18n_ru.json` (`backend/i18n.go`).
- Yangi matn qo'shilsa: `cd frontend && node i18n/check.mjs` (tarjimasi yo'qlar ro'yxati), backend uchun `go test -run I18n .`.
- Til: ilovada profil oynasidan, kirish va tanishtiruv sahifalarida yuqoridagi tugmadan; tanlanmagan bo'lsa Telegram tilidan. Bot har kimga o'z tilida yozadi, guruh tili guruh sahifasida tanlanadi.
- Fan va mijoz manbasi bazada doim o'zbekcha saqlanadi, ruscha so'rovda o'giriladi. Odam yozgan matn (ism, kurs, savol) tarjima qilinmaydi.
