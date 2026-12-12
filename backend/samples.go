package main

// Namunaviy testlar va flesh-kartalar: loyiha qaysi savol turlarini qo'llashini ko'rsatish va
// o'qituvchi qo'lda test yaratmasdan sinab ko'rishi uchun.
//
//   ./testmarkaz seed-samples [guruhID]   — guruh kutubxonasiga qo'shadi (server to'xtagan holda)
//
// Testlar "faqat kutubxona uchun" (qoralama + Library) qo'shiladi: o'quvchi istalgan vaqtda mashq
// qiladi, reytingga ta'sir qilmaydi. Bir xil nomli test guruhda bo'lsa — qayta qo'shilmaydi.

import (
	"errors"
	"fmt"
	"log"
	"strings"
	"time"
)

type sampleSet struct {
	Title    string
	Subject  string
	Mode     TestMode
	Duration int
	Bank     []Question
}

func single(text string, correct int, explain string, opts ...string) Question {
	return Question{Type: QSingle, Text: text, Options: opts, Correct: correct, Explain: explain}
}

func multi(text string, corrects []int, explain string, opts ...string) Question {
	return Question{Type: QMulti, Text: text, Options: opts, Corrects: corrects, Explain: explain}
}

func typed(text, hint, explain string, accept ...string) Question {
	return Question{Type: QText, Text: text, Hint: hint, Accept: accept, Explain: explain}
}

func pairs(text, explain string, lr ...string) Question {
	q := Question{Type: QMatch, Text: text, Explain: explain}
	for i := 0; i+1 < len(lr); i += 2 {
		q.Pairs = append(q.Pairs, Pair{Left: lr[i], Right: lr[i+1]})
	}
	return q
}

func choose(correct int, opts ...string) Gap { return Gap{Options: opts, Correct: correct} }
func write(accept ...string) Gap             { return Gap{Accept: accept} }

func card(front, back string) Question { return Question{Type: QCard, Text: front, Back: back} }

func sampleSets() []sampleSet {
	return []sampleSet{
		probabilitySet(), presentSimpleSet(), mechanicsSet(), biologySet(), chemistrySet(),
		irregularVerbsCards(), mechanicsCards(), probabilityCards(),
	}
}

// ===================== Matematika: ehtimollar nazariyasi =====================

func probabilitySet() sampleSet {
	return sampleSet{Title: "🎲 Ehtimollar nazariyasi: tasodif ichidagi qonuniyat", Subject: "Matematika", Mode: ModeQuestions, Duration: 25, Bank: []Question{
		single("Ikkita o'yin zari tashlandi. Tushgan sonlar yig'indisi **7** bo'lish ehtimoli qancha?", 0,
			"Jami $6 \\cdot 6 = 36$ ta teng imkoniyatli natija. Yig'indi 7: (1;6), (2;5), (3;4), (4;3), (5;2), (6;1) — 6 ta. $P = \\frac{6}{36} = \\frac{1}{6}$. Qiziq fakt: 7 — ikki zarda eng ko'p chiqadigan yig'indi.",
			"$\\frac{1}{6}$", "$\\frac{7}{36}$", "$\\frac{1}{12}$", "$\\frac{5}{36}$"),
		single("Tanga 3 marta tashlanadi. **Kamida bitta** «gerb» tushish ehtimoli qancha?", 2,
			"Qarama-qarshi hodisa — bironta ham gerb tushmasligi: $\\left(\\frac{1}{2}\\right)^3 = \\frac{1}{8}$. Demak $P = 1 - \\frac{1}{8} = \\frac{7}{8}$. «Kamida bitta» so'zini ko'rsangiz — qarama-qarshi hodisadan boshlang.",
			"$\\frac{1}{2}$", "$\\frac{3}{8}$", "$\\frac{7}{8}$", "$\\frac{3}{4}$"),
		typed("Qutida 5 ta qizil va 3 ta ko'k shar bor. Tavakkaliga ketma-ket 2 ta shar olinadi (qaytarilmaydi). **Ikkalasi ham qizil** bo'lish ehtimolini toping.",
			"Qisqarmas oddiy kasr ko'rinishida yozing (masalan: 3/7)",
			"Birinchisi qizil: $\\frac{5}{8}$. Qolgan 7 ta shardan yana qizil: $\\frac{4}{7}$. $P = \\frac{5}{8} \\cdot \\frac{4}{7} = \\frac{20}{56} = \\frac{5}{14}$.",
			"5/14"),
		multi("Quyidagi tasdiqlardan qaysilari **to'g'ri**? (bir nechtasini belgilang)", []int{0, 1, 3},
			"Har qanday ehtimol 0 va 1 orasida. Birgalikda bo'lmagan hodisalar uchun ehtimollar qo'shiladi. Qarama-qarshi hodisa: $P(\\bar A) = 1 - P(A)$. Mustaqil hodisalar (ehtimoli noldan katta bo'lsa) birgalikda ro'y berishi mumkin — demak ular birgalikda bo'lmagan hodisalar emas. $P(A \\cap B) = P(A) + P(B)$ esa umuman noto'g'ri formula.",
			"Har qanday A hodisa uchun $0 \\le P(A) \\le 1$",
			"A va B birgalikda bo'lmasa, $P(A \\cup B) = P(A) + P(B)$",
			"Mustaqil hodisalar hech qachon birgalikda ro'y bermaydi",
			"$P(\\bar A) = 1 - P(A)$",
			"Har doim $P(A \\cap B) = P(A) + P(B)$"),
		pairs("Hodisani uning ehtimoli bilan moslang.",
			"Zarda 3 ta juft son bor: 3/6 = 1/2. Zarda 7 yo'q — mumkin bo'lmagan hodisa: 0. Dastada 4 ta tuz: 4/52 = 1/13. Ikki tangada ikkala gerb: 1/2 · 1/2 = 1/4. Zarda chiqadigan har qanday son 6 dan katta emas — muqarrar hodisa: 1.",
			"Zarda juft son tushishi", "1/2",
			"Zarda 7 tushishi", "0",
			"52 talik dastadan tuz chiqishi", "1/13",
			"Ikki tangada ikkalasi ham gerb", "1/4",
			"Zarda 6 dan katta bo'lmagan son tushishi", "1"),
		{Type: QCloze,
			Text: "Agar A va B **mustaqil** hodisalar bo'lsa, ularning birgalikda ro'y berish ehtimoli .... ga teng. Shartli ehtimol esa P(A|B) = .... formula bilan hisoblanadi.",
			Gaps: []Gap{
				choose(0, "P(A) · P(B)", "P(A) + P(B)", "P(A) − P(B)"),
				choose(0, "P(A∩B) / P(B)", "P(A∩B) / P(A)", "P(A) / P(B)"),
			},
			Explain: "Mustaqillik ta'rifi: $P(A \\cap B) = P(A) \\cdot P(B)$. Shartli ehtimol: B ro'y bergani ma'lum bo'lsa, $P(A|B) = \\frac{P(A \\cap B)}{P(B)}$."},
		{Type: QPassage,
			Text: "Matnni o'qing va savollarga javob bering: avtobus kechikadimi?",
			Passage: "Dilnoza har kuni maktabga avtobusda boradi. Shahrimizda kunning yomg'irli bo'lish ehtimoli **0,3**.\n\n" +
				"Kuzatishlarga ko'ra, yomg'irli kunda avtobus **0,6** ehtimol bilan kechikadi, quruq kunda esa — atigi **0,2** ehtimol bilan.\n\n" +
				"Bugun Dilnoza bekatda turib, «Avtobus kechikadimi?» deb o'ylayapti. Kechqurun esa u: «Avtobus kechikdi — demak, ertalab yomg'ir yoqqan bo'lsa kerak» deb xulosa qilmoqchi.",
			Items: []SubQuestion{
				{Text: "Ixtiyoriy kunda avtobusning kechikish ehtimoli qancha? (to'liq ehtimol formulasi)", Options: []string{"0,32", "0,18", "0,40", "0,26"}, Correct: 0},
				{Text: "Avtobus kechikkani ma'lum. O'sha kuni yomg'ir yoqqan bo'lish ehtimoli qancha? (Bayes formulasi)", Options: []string{"0,3", "0,6", "≈ 0,56", "≈ 0,44"}, Correct: 2},
				{Text: "Ketma-ket ikki kun yomg'irli bo'lish ehtimoli qancha? (kunlar mustaqil deb hisoblang)", Options: []string{"0,6", "0,09", "0,3", "0,49"}, Correct: 1},
			},
			Explain: "To'liq ehtimol: $0{,}3 \\cdot 0{,}6 + 0{,}7 \\cdot 0{,}2 = 0{,}18 + 0{,}14 = 0{,}32$. Bayes: $\\frac{0{,}18}{0{,}32} = 0{,}5625 \\approx 0{,}56$ — kechikish yomg'ir ehtimolini 0,3 dan 0,56 gacha oshirdi! Ikki kun: $0{,}3 \\cdot 0{,}3 = 0{,}09$."},
		single("Testda 4 ta savol bor, har birida 4 ta variant. O'quvchi hech narsa o'qimay, hammasini **tavakkaliga** belgiladi. Hammasini to'g'ri topish ehtimoli qancha?", 3,
			"Har bir savolda to'g'ri topish ehtimoli $\\frac{1}{4}$, savollar mustaqil: $\\left(\\frac{1}{4}\\right)^4 = \\frac{1}{256}$. Xulosa: tayyorlanish tavakkaldan 256 baravar ishonchliroq 😉",
			"$\\frac{1}{4}$", "$\\frac{1}{16}$", "$\\frac{1}{64}$", "$\\frac{1}{256}$"),
		typed("Sinfdagi 10 o'quvchidan olimpiadaga 3 kishilik jamoa tuzish kerak. Buni necha xil usulda qilish mumkin?",
			"Butun son bilan yozing",
			"Tartib muhim emas — kombinatsiya: $C_{10}^{3} = \\frac{10 \\cdot 9 \\cdot 8}{3 \\cdot 2 \\cdot 1} = 120$.",
			"120"),
		single("**Tug'ilgan kunlar paradoksi.** Xonada 23 kishi bor. Ulardan kamida ikkitasining tug'ilgan kuni bir xil bo'lish ehtimoli taxminan qancha?", 2,
			"Ajablanarli, lekin ≈ 50,7%! Hammasi har xil kunda tug'ilish ehtimoli: $\\frac{365}{365} \\cdot \\frac{364}{365} \\cdots \\frac{343}{365} \\approx 0{,}493$. Sababi — 23 kishidan 253 ta juftlik tuziladi, har bir juftlik «moslik» imkoniyati.",
			"≈ 6%", "≈ 25%", "≈ 50%", "≈ 90%"),
		single("**Monti Xoll muammosi.** 3 ta eshikdan birining ortida avtomobil, qolganlarida echki. Siz 1-eshikni tanladingiz. Boshlovchi (u qayerda nima borligini biladi) 3-eshikni ochdi — u yerda echki. Endi 2-eshikka almashtirsangiz, yutish ehtimoli qancha?", 1,
			"Birinchi tanlovda yutish ehtimoli $\\frac{1}{3}$ va u o'zgarmaydi. Qolgan $\\frac{2}{3}$ ehtimol boshlovchi ochmagan yagona eshikka «o'tadi». Shuning uchun almashtirish foydali: $\\frac{2}{3}$.",
			"$\\frac{1}{2}$", "$\\frac{2}{3}$", "$\\frac{1}{3}$", "$1$"),
	}}
}

// ===================== Ingliz tili: Present Simple =====================

func presentSimpleSet() sampleSet {
	return sampleSet{Title: "🤖 Present Simple: Robo-Chef's Day", Subject: "Ingliz tili", Mode: ModeQuestions, Duration: 20, Bank: []Question{
		{Type: QPassage,
			Text: "Read the story about Robo-Chef and answer the questions.",
			Passage: "**Meet Robo-Chef!**\n\n" +
				"Robo-Chef lives in a small café in Samarkand. Every morning it *wakes up* at 5 a.m. — well, it doesn't really sleep, it just charges its battery.\n\n" +
				"It makes 200 samsas a day and never burns them. On Fridays, Robo-Chef cooks plov for the whole street. It doesn't like rainy days because water makes its wheels squeak.\n\n" +
				"Its best friend, a grey cat called Mosh, visits the kitchen every evening. Mosh always gets a small piece of meat, and Robo-Chef always says: \"Bon appétit, my friend!\"",
			Items: []SubQuestion{
				{Text: "How often does Robo-Chef cook plov?", Options: []string{"Every day", "On Fridays", "Twice a week", "Never"}, Correct: 1},
				{Text: "Why doesn't Robo-Chef like rainy days?", Options: []string{"It can't go outside", "Customers don't come", "Water makes its wheels squeak", "It gets cold"}, Correct: 2},
				{Text: "What does Mosh always get?", Options: []string{"A samsa", "Some plov", "A piece of meat", "Milk"}, Correct: 2},
				{Text: "«It never burns them». What does *them* mean?", Options: []string{"the samsas", "the wheels", "the customers", "the cats"}, Correct: 0},
			},
			Explain: "Hikoyadagi barcha fe'llar Present Simple'da: odatlar (every morning, on Fridays, every evening) va doimiy holatlar (lives, doesn't like). 3-shaxs birlikda fe'lga **-s/-es** qo'shiladi: lives, makes, cooks, visits."},
		{Type: QCloze,
			Text:    "Robo-Chef .... (not / drink) tea, but it .... (love) the smell of it. Mosh .... (come) to the kitchen every evening, and they .... (watch) the sunset together.",
			Gaps:    []Gap{write("doesn't drink", "does not drink"), write("loves"), write("comes"), write("watch")},
			Hint:    "Fe'lni Present Simple shaklida yozing (inkorda: doesn't + fe'l)",
			Explain: "It **doesn't drink** — inkorda yordamchi fe'l does oladi, asosiy fe'l -s'siz qoladi. It **loves**, Mosh **comes** — 3-shaxs birlik. They **watch** — ko'plikda -s qo'shilmaydi."},
		single("My sister ____ to school by bus every day.", 1,
			"Subject «my sister» = she → 3-shaxs birlik → **goes** (go + es).",
			"go", "goes", "is going", "going"),
		multi("Which sentences are **grammatically correct**? (choose all)", []int{0, 2, 4},
			"«Does she **like** pizza?» — does'dan keyin fe'l -s'siz. «My brother **goes** to the gym» — 3-shaxs birlik.",
			"He doesn't play chess.",
			"Does she likes pizza?",
			"They watch cartoons on Sundays.",
			"My brother go to the gym.",
			"The sun rises in the east."),
		pairs("Match the adverb of frequency with how often it happens.",
			"Always — har doim, usually — odatda, often — tez-tez, sometimes — ba'zan, never — hech qachon. Ular odatda asosiy fe'ldan oldin turadi: *She **often** reads.*",
			"always", "100%",
			"usually", "≈ 80%",
			"often", "≈ 60%",
			"sometimes", "≈ 40%",
			"never", "0%"),
		pairs("Match the verb with its **he / she / it** form.",
			"Undosh + y → **-ies** (try → tries), lekin unli + y → **-s** (play → plays). -o, -ch, -sh, -x bilan tugasa → **-es** (go → goes, fix → fixes). have → **has** — istisno.",
			"go", "goes",
			"try", "tries",
			"play", "plays",
			"have", "has",
			"fix", "fixes"),
		{Type: QCloze,
			Text: "Water .... at 100 °C. The train to Tashkent .... at 7:30 tomorrow morning — don't be late!",
			Gaps: []Gap{
				choose(1, "is boiling", "boils", "boil"),
				choose(0, "leaves", "leave", "is leave"),
			},
			Explain: "Present Simple faqat odatlar uchun emas: **umumiy haqiqatlar** (Water boils at 100 °C) va **jadval bo'yicha kelajak** (The train leaves at 7:30) uchun ham ishlatiladi."},
		typed("Make a question: *Robo-Chef cooks plov on Fridays.* → When ____ Robo-Chef cook plov?",
			"Bitta so'z yozing",
			"So'roq gapda 3-shaxs birlik uchun **does** ishlatiladi, asosiy fe'l esa -s'siz: *When **does** Robo-Chef **cook** plov?*",
			"does"),
		single("Which sentence describes a **habit**?", 3,
			"Odat — muntazam takrorlanadigan ish, Present Simple + every day. Qolganlari hozir bo'layotgan (Continuous), o'tgan va kelajak zamonlar.",
			"I am reading a book now.",
			"I read a book yesterday.",
			"I will read a book tomorrow.",
			"I read a book every evening."),
		typed("Translate into English (Present Simple): *U (qiz) qahva ichmaydi.*",
			"To'liq gap yozing, oxirida nuqta shart emas",
			"Inkor: subject + **doesn't** + fe'l (s'siz): *She doesn't drink coffee.*",
			"She doesn't drink coffee", "She does not drink coffee"),
	}}
}

// ===================== Fizika: mexanika =====================

func mechanicsSet() sampleSet {
	return sampleSet{Title: "🚀 Mexanika: harakat, kuch, energiya", Subject: "Fizika", Mode: ModeQuestions, Duration: 30, Bank: []Question{
		single("Avtomobil tinch holatdan $2\\ \\text{m/s}^2$ tezlanish bilan harakatlana boshladi. **5 s** dan keyin uning tezligi qancha bo'ladi?", 2,
			"$v = v_0 + at = 0 + 2 \\cdot 5 = 10\\ \\text{m/s}$.",
			"2,5 m/s", "7 m/s", "10 m/s", "25 m/s"),
		typed("O'sha avtomobil shu 5 s ichida qancha yo'l bosib o'tadi?",
			"Metrda, faqat son yozing",
			"$s = v_0 t + \\frac{at^2}{2} = \\frac{2 \\cdot 25}{2} = 25\\ \\text{m}$.",
			"25"),
		single("Ot aravani tortib ketmoqda. Nyutonning 3-qonuniga ko'ra qaysi tasdiq to'g'ri?", 1,
			"Ta'sir va aks ta'sir kuchlari har doim teng va qarama-qarshi yo'nalgan. Arava harakatlanadi, chunki unga **boshqa** jismlar ta'siri (otning tortishi) ishqalanishdan katta — kuchlar turli jismlarga qo'yilgan.",
			"Ot aravani kattaroq kuch bilan tortadi, shuning uchun ular harakatlanadi",
			"Arava otni xuddi shunday kattalikdagi kuch bilan teskari tomonga tortadi",
			"Arava otni umuman tortmaydi",
			"Harakat paytida kuchlar teng emas, tinch turganda teng"),
		pairs("Fizik kattalikni uning SI birligi bilan moslang.",
			"Kuch — nyuton (N), ish va energiya — joul (J), quvvat — vatt (W), impuls — kg·m/s, tezlanish — m/s².",
			"Kuch", "N",
			"Ish", "J",
			"Quvvat", "W",
			"Impuls", "kg·m/s",
			"Tezlanish", "m/s²"),
		multi("Quyidagilardan qaysilari **vektor** kattalik? (barchasini belgilang)", []int{0, 2, 4},
			"Vektor kattalikning yo'nalishi bor: tezlik, kuch, impuls. Massa va energiya — skalyar (faqat son qiymati).",
			"Tezlik", "Massa", "Kuch", "Energiya", "Impuls"),
		single("Tosh **20 m** balandlikdan boshlang'ich tezliksiz tushib ketdi. U necha sekundda yerga tushadi? ($g = 10\\ \\text{m/s}^2$, havo qarshiligi hisobga olinmaydi)", 1,
			"$h = \\frac{gt^2}{2} \\Rightarrow t = \\sqrt{\\frac{2h}{g}} = \\sqrt{\\frac{40}{10}} = 2\\ \\text{s}$.",
			"1 s", "2 s", "4 s", "√2 s"),
		typed("Massasi **2 kg** bo'lgan to'p **10 m/s** tezlik bilan uchmoqda. Uning kinetik energiyasi necha joul?",
			"Joulda, faqat son yozing",
			"$E_k = \\frac{mv^2}{2} = \\frac{2 \\cdot 100}{2} = 100\\ \\text{J}$.",
			"100"),
		{Type: QCloze,
			Text: "Jismga ta'sir etuvchi kuchlarning teng ta'sir etuvchisi nolga teng bo'lsa, jism tinch turadi yoki .... harakatlanadi. Bu — Nyutonning .... qonuni.",
			Gaps: []Gap{
				choose(0, "to'g'ri chiziqli tekis", "tekis tezlanuvchan", "aylana bo'ylab"),
				choose(0, "birinchi", "ikkinchi", "uchinchi"),
			},
			Explain: "Inersiya qonuni (Nyutonning 1-qonuni): kuchlar muvozanatlashsa, tezlik o'zgarmaydi — jism tinch turadi yoki to'g'ri chiziqli tekis harakat qiladi. Aylana bo'ylab harakatda tezlik yo'nalishi o'zgaradi, demak kuch bor."},
		{Type: QPassage,
			Text: "Liftdagi tarozi: matnni o'qing va savollarga javob bering ($g = 10\\ \\text{m/s}^2$).",
			Passage: "Massasi **60 kg** bo'lgan Sardor liftda turibdi. U oyog'i ostiga oddiy hammom tarozisini qo'ydi — tarozi Sardorning **og'irligini** (polga bosish kuchini) ko'rsatadi.\n\n" +
				"Lift avval yuqoriga $2\\ \\text{m/s}^2$ tezlanish bilan jo'nadi, keyin tekis harakatlandi, so'ng to'xtash oldidan sekinlashdi.\n\n" +
				"Sardor o'ylab qoldi: «Agar lift troslari uzilib, lift erkin tusha boshlasa, tarozi nimani ko'rsatadi?»",
			Items: []SubQuestion{
				{Text: "Lift yuqoriga 2 m/s² tezlanish bilan jo'naganda tarozi necha nyuton ko'rsatadi?", Options: []string{"600 N", "720 N", "480 N", "120 N"}, Correct: 1},
				{Text: "Lift tekis harakatlanganda-chi?", Options: []string{"600 N", "720 N", "0 N", "660 N"}, Correct: 0},
				{Text: "Lift erkin tushganda tarozi nima ko'rsatadi?", Options: []string{"600 N", "1200 N", "0 N — vaznsizlik", "60 N"}, Correct: 2},
			},
			Explain: "Yuqoriga tezlanishda: $P = m(g + a) = 60 \\cdot 12 = 720\\ \\text{N}$. Tekis harakatda $a = 0$: $P = mg = 600\\ \\text{N}$. Erkin tushishda $a = g$: $P = m(g - g) = 0$ — vaznsizlik (kosmonavtlar ham aynan shu holatda)."},
		single("Massasi 3 kg bo'lgan aravacha 4 m/s tezlik bilan kelib, tinch turgan 1 kg li aravachaga urildi va ular **birga** harakatlana boshladi. Ularning umumiy tezligi qancha?", 0,
			"Impuls saqlanish qonuni: $m_1 v_1 = (m_1 + m_2) v \\Rightarrow v = \\frac{3 \\cdot 4}{3 + 1} = 3\\ \\text{m/s}$.",
			"3 m/s", "4 m/s", "12 m/s", "1 m/s"),
		single("Bir xil balandlikdan bir vaqtda: A sharcha shunchaki **qo'yib yuborildi**, B sharcha esa **gorizontal otildi**. Qaysi biri yerga oldin tushadi? (havo qarshiligisiz)", 2,
			"Vertikal harakat gorizontal harakatga bog'liq emas: ikkalasida ham boshlang'ich vertikal tezlik nol, tezlanish $g$. Shuning uchun ular **bir vaqtda** tushadi — B shunchaki uzoqroqqa tushadi.",
			"A — u to'g'ri tushadi", "B — u tezroq harakatlanadi", "Ikkalasi bir vaqtda", "Massasiga bog'liq"),
	}}
}

// ===================== Biologiya: hujayra =====================

func biologySet() sampleSet {
	return sampleSet{Title: "🧬 Hujayra: hayotning eng kichik zavodi", Subject: "Biologiya", Mode: ModeQuestions, Duration: 15, Bank: []Question{
		pairs("Hujayra organoidini uning vazifasi bilan moslang.",
			"Hujayrani zavodga o'xshatsak: mitoxondriya — elektr stansiyasi, ribosoma — yig'uv sexi, yadro — boshqaruv markazi, xloroplast — quyosh panellari, hujayra membranasi — nazorat-o'tkazish punkti.",
			"Mitoxondriya", "Energiya (ATF) ishlab chiqaradi",
			"Ribosoma", "Oqsil sintez qiladi",
			"Yadro", "Irsiy axborotni (DNK) saqlaydi",
			"Xloroplast", "Fotosintezni amalga oshiradi",
			"Hujayra membranasi", "Moddalar kirib-chiqishini boshqaradi"),
		multi("Qaysi tuzilmalar **o'simlik** hujayrasida bor, lekin **hayvon** hujayrasida yo'q?", []int{0, 2, 3},
			"O'simlik hujayrasiga xos: sellyulozali hujayra devori, xloroplastlar va katta markaziy vakuola. Mitoxondriya va ribosoma esa ikkalasida ham bor.",
			"Sellyulozali hujayra devori", "Mitoxondriya", "Xloroplast", "Katta markaziy vakuola", "Ribosoma"),
		single("Bakteriya hujayrasida qaysi tuzilma **yo'q**?", 1,
			"Bakteriyalar — prokariotlar: ularda shakllangan yadro yo'q, DNK sitoplazmada (nukleoid) joylashgan. Ribosoma, membrana va sitoplazma esa bor.",
			"Ribosoma", "Shakllangan yadro", "Hujayra membranasi", "Sitoplazma"),
		{Type: QCloze,
			Text: "Fotosintez jarayonida o'simlik karbonat angidrid va suvdan yorug'lik energiyasi yordamida glyukoza hosil qiladi va atmosferaga .... ajratadi. Bu jarayon hujayraning .... organoidida boradi.",
			Gaps: []Gap{
				choose(0, "kislorod", "azot", "karbonat angidrid"),
				choose(1, "mitoxondriya", "xloroplast", "ribosoma"),
			},
			Explain: "$6CO_2 + 6H_2O \\xrightarrow{\\text{yorug'lik}} C_6H_{12}O_6 + 6O_2$. Jarayon xlorofill pigmentli xloroplastlarda boradi."},
		typed("Odam tana (somatik) hujayrasida nechta xromosoma bor?",
			"Butun son bilan yozing",
			"Odamda 46 ta (23 juft) xromosoma. Jinsiy hujayralarda esa yarmi — 23 ta.",
			"46"),
		single("Mitoz bo'linish natijasida bitta hujayradan nechta hujayra hosil bo'ladi?", 0,
			"Mitozda ona hujayradan xromosomalar soni bir xil bo'lgan **2 ta** qiz hujayra hosil bo'ladi. Meyozda esa 4 ta (xromosomalar soni ikki baravar kam).",
			"2 ta, xromosomalar soni ona hujayradagidek", "4 ta, xromosomalar soni ikki baravar kam",
			"2 ta, xromosomalar soni ikki baravar kam", "1 ta"),
	}}
}

// ===================== Kimyo =====================

func chemistrySet() sampleSet {
	return sampleSet{Title: "⚗️ Kimyo: modda, element va mol", Subject: "Kimyo", Mode: ModeQuestions, Duration: 15, Bank: []Question{
		pairs("Kimyoviy belgini element nomi bilan moslang.",
			"Ba'zi belgilar lotincha nomdan olingan: Na — natrium (Natrium), Fe — ferrum, Au — aurum (oltin), Ag — argentum (kumush), K — kaliy (Kalium).",
			"Na", "Natriy",
			"Fe", "Temir",
			"Au", "Oltin",
			"Ag", "Kumush",
			"K", "Kaliy"),
		typed("Suvning ($H_2O$) molyar massasi necha g/mol? ($A_r(H) = 1$, $A_r(O) = 16$)",
			"Faqat son yozing",
			"$M(H_2O) = 2 \\cdot 1 + 16 = 18\\ \\text{g/mol}$.",
			"18"),
		single("36 g suvda necha mol suv bor?", 1,
			"$n = \\frac{m}{M} = \\frac{36}{18} = 2\\ \\text{mol}$.",
			"1 mol", "2 mol", "18 mol", "0,5 mol"),
		multi("Quyidagilardan qaysilari **kimyoviy** hodisa? (barchasini belgilang)", []int{1, 2, 4},
			"Kimyoviy hodisada yangi modda hosil bo'ladi: yonish, temirning zanglashi, sutning achishi. Muzning erishi va shakarning suvda erishi — fizik hodisa (modda o'zgarmaydi).",
			"Muzning erishi", "Qog'ozning yonishi", "Temirning zanglashi", "Shakarning suvda erishi", "Sutning achishi"),
		{Type: QCloze,
			Text: "Kislotalar lakmusni .... rangga, ishqorlar esa .... rangga bo'yaydi.",
			Gaps: []Gap{
				choose(0, "qizil", "ko'k", "yashil"),
				choose(1, "qizil", "ko'k", "sariq"),
			},
			Explain: "Lakmus — indikator: kislotali muhitda qizil, ishqoriy muhitda ko'k, neytral muhitda binafsha."},
		single("$2H_2 + O_2 \\rightarrow 2H_2O$ reaksiyasida 4 mol vodorod to'liq yonishi uchun necha mol kislorod kerak?", 0,
			"Koeffitsiyentlar nisbati $H_2 : O_2 = 2 : 1$. Demak 4 mol $H_2$ uchun 2 mol $O_2$ kerak.",
			"2 mol", "4 mol", "1 mol", "8 mol"),
	}}
}

// ===================== Flesh-kartalar =====================

func irregularVerbsCards() sampleSet {
	v := [][3]string{
		{"go", "went — gone", "bormoq"}, {"see", "saw — seen", "ko'rmoq"}, {"eat", "ate — eaten", "yemoq"},
		{"write", "wrote — written", "yozmoq"}, {"take", "took — taken", "olmoq"}, {"give", "gave — given", "bermoq"},
		{"know", "knew — known", "bilmoq"}, {"buy", "bought — bought", "sotib olmoq"}, {"think", "thought — thought", "o'ylamoq"},
		{"teach", "taught — taught", "o'rgatmoq"}, {"begin", "began — begun", "boshlamoq"}, {"drink", "drank — drunk", "ichmoq"},
		{"speak", "spoke — spoken", "gapirmoq"}, {"break", "broke — broken", "sindirmoq"}, {"fly", "flew — flown", "uchmoq"},
		{"choose", "chose — chosen", "tanlamoq"}, {"forget", "forgot — forgotten", "unutmoq"}, {"swim", "swam — swum", "suzmoq"},
		{"put", "put — put", "qo'ymoq"}, {"read", "read — read", "o'qimoq (talaffuzi o'zgaradi: /red/)"},
	}
	bank := make([]Question, len(v))
	for i, x := range v {
		bank[i] = card("**"+x[0]+"**", x[1]+"\n\n*"+x[2]+"*")
	}
	return sampleSet{Title: "🃏 Irregular verbs: eng kerakli 20 ta", Subject: "Ingliz tili", Mode: ModeCards, Bank: bank}
}

func mechanicsCards() sampleSet {
	return sampleSet{Title: "🃏 Mexanika formulalari", Subject: "Fizika", Mode: ModeCards, Bank: []Question{
		card("Tekis tezlanuvchan harakatda tezlik", "$v = v_0 + at$"),
		card("Tekis tezlanuvchan harakatda yo'l", "$s = v_0 t + \\dfrac{at^2}{2}$"),
		card("Vaqtsiz yo'l formulasi", "$s = \\dfrac{v^2 - v_0^2}{2a}$"),
		card("Nyutonning 2-qonuni", "$F = ma$"),
		card("Butun olam tortishish qonuni", "$F = G\\dfrac{m_1 m_2}{r^2}$"),
		card("Ishqalanish kuchi", "$F_{ishq} = \\mu N$"),
		card("Elastiklik kuchi (Guk qonuni)", "$F = kx$"),
		card("Impuls", "$p = mv$"),
		card("Kinetik energiya", "$E_k = \\dfrac{mv^2}{2}$"),
		card("Potensial energiya (Yer sirtiga yaqin)", "$E_p = mgh$"),
		card("Mexanik ish", "$A = Fs\\cos\\alpha$"),
		card("Quvvat", "$N = \\dfrac{A}{t}$"),
		card("Markazga intilma tezlanish", "$a = \\dfrac{v^2}{R}$"),
		card("Erkin tushish vaqti (h balandlikdan)", "$t = \\sqrt{\\dfrac{2h}{g}}$"),
	}}
}

func probabilityCards() sampleSet {
	return sampleSet{Title: "🃏 Ehtimollar: asosiy formulalar", Subject: "Matematika", Mode: ModeCards, Bank: []Question{
		card("Klassik ehtimol ta'rifi", "$P(A) = \\dfrac{m}{n}$\n\nm — qulay natijalar, n — barcha teng imkoniyatli natijalar"),
		card("Qarama-qarshi hodisa ehtimoli", "$P(\\bar A) = 1 - P(A)$"),
		card("Birgalikda bo'lmagan hodisalar yig'indisi", "$P(A \\cup B) = P(A) + P(B)$"),
		card("Ixtiyoriy hodisalar yig'indisi", "$P(A \\cup B) = P(A) + P(B) - P(A \\cap B)$"),
		card("Mustaqil hodisalar ko'paytmasi", "$P(A \\cap B) = P(A) \\cdot P(B)$"),
		card("Shartli ehtimol", "$P(A|B) = \\dfrac{P(A \\cap B)}{P(B)}$"),
		card("O'rin almashtirishlar soni", "$P_n = n!$"),
		card("O'rinlashtirishlar (tartib muhim)", "$A_n^k = \\dfrac{n!}{(n-k)!}$"),
		card("Kombinatsiyalar (tartib muhim emas)", "$C_n^k = \\dfrac{n!}{k!\\,(n-k)!}$"),
		card("Bernulli formulasi", "$P_n(k) = C_n^k\\, p^k\\, q^{n-k}$\n\n$q = 1 - p$"),
		card("To'liq ehtimol formulasi", "$P(A) = \\sum_i P(H_i)\\, P(A|H_i)$"),
		card("Bayes formulasi", "$P(H_i|A) = \\dfrac{P(H_i)\\, P(A|H_i)}{P(A)}$"),
	}}
}

// ===================== Bazaga qo'shish =====================

// seedSamplesLocked: namunalarni guruh kutubxonasiga qo'shadi; qo'shilgan testlar nomlarini qaytaradi.
// store.mu ushlab turilganda chaqiriladi.
func (s *Store) seedSamplesLocked(groupID string, now int64) ([]string, error) {
	found := false
	for _, g := range s.Data.Groups {
		if g.ID == groupID {
			found = true
		}
	}
	if !found {
		return nil, fmt.Errorf("guruh topilmadi: %s", groupID)
	}
	have := map[string]bool{}
	for _, t := range s.Data.Tests {
		for _, gid := range t.GroupIDs {
			if gid == groupID {
				have[t.Title] = true
			}
		}
	}
	added := []string{}
	for _, set := range sampleSets() {
		if have[set.Title] {
			continue
		}
		t := Test{Title: set.Title, GroupIDs: []string{groupID}, Mode: set.Mode, DurationMin: set.Duration, Status: StatusDraft, Library: true, Shareable: true}
		bank := append([]Question(nil), set.Bank...)
		if msg := validateNewTest(&t, bank, nil, now); msg != "" {
			return added, fmt.Errorf("%s: %s", set.Title, msg)
		}
		// Namunalar turli fanlardan: fan guruhdan emas, namunaning o'zidan olinadi
		t.Subject = set.Subject
		t.ID = s.nextTestIDLocked()
		s.Data.Tests = append([]Test{t}, s.Data.Tests...)
		s.Data.Banks[t.ID] = bank
		added = append(added, t.Title)
	}
	return added, nil
}

// runSeedSamples: `testmarkaz seed-samples [guruhID]` buyrug'i
func runSeedSamples(dbPath string, args []string) error {
	store, err := NewStore(dbPath, false, "")
	if err != nil {
		return err
	}
	defer store.Close()
	store.mu.Lock()
	defer store.mu.Unlock()
	groupID := ""
	if len(args) > 0 {
		groupID = strings.TrimSpace(args[0])
	} else {
		active := []string{}
		for _, g := range store.Data.Groups {
			if !g.Inactive && !g.Staff {
				active = append(active, g.ID)
			}
		}
		if len(active) != 1 {
			return errors.New("guruh ID'sini ko'rsating: testmarkaz seed-samples <guruhID> (guruhlar: " + strings.Join(active, ", ") + ")")
		}
		groupID = active[0]
	}
	added, err := store.seedSamplesLocked(groupID, time.Now().UnixMilli())
	if len(added) > 0 {
		if e := store.save(); e != nil {
			return e
		}
	}
	for _, t := range added {
		log.Printf("➕ %s", t)
	}
	log.Printf("Namunalar: %d ta qo'shildi (%s guruhi)", len(added), groupID)
	return err
}
