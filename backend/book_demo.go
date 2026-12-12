package main

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	"os"
	"path/filepath"
	"strings"
	"time"

	"golang.org/x/image/font"
	"golang.org/x/image/font/gofont/gobold"
	"golang.org/x/image/font/gofont/goregular"
	"golang.org/x/image/font/opentype"
	"golang.org/x/image/math/fixed"
)

// Demo rejim: sahifalari server tomonidan chizilgan namunaviy kitob (lokal sinov va taqdimot uchun)

type demoChapter struct {
	title string
	paras []string
	box   string
	tasks []string
}

var demoBookChapters = []demoChapter{
	{"§1. Sonli to'plamlar", []string{
		"Natural sonlar to'plami N, butun sonlar to'plami Z, ratsional sonlar to'plami Q va haqiqiy sonlar to'plami R bilan belgilanadi. Har bir to'plam keyingisining qismi bo'ladi.",
		"Ratsional son — ikki butun sonning nisbati ko'rinishida yoziladigan son. Masalan, 0,75 = 3/4 va −2 = −2/1. Cheksiz davriy bo'lmagan o'nli kasrlar irratsional sonlardir: √2, π.",
	}, "N ⊂ Z ⊂ Q ⊂ R", []string{"1. 0,(3) sonini oddiy kasr ko'rinishida yozing.", "2. √5 ratsional emasligini isbotlang."}},
	{"§2. Ko'phadlar", []string{
		"Ko'phad — birhadlar yig'indisi. Eng katta darajali hadning darajasi ko'phadning darajasi deyiladi.",
		"Qisqa ko'paytirish formulalari hisob-kitobni tezlashtiradi va ifodalarni soddalashtirishda keng qo'llaniladi.",
	}, "(a + b)² = a² + 2ab + b²", []string{"3. (2x − 3)² ni ko'phad shaklida yozing.", "4. x² − 49 ni ko'paytuvchilarga ajrating.", "5. 101² ni og'zaki hisoblang."}},
	{"§3. Kvadrat tenglamalar", []string{
		"ax² + bx + c = 0 (a ≠ 0) ko'rinishidagi tenglama kvadrat tenglama deyiladi. Uning ildizlari diskriminant orqali topiladi.",
		"Agar D > 0 bo'lsa, tenglama ikkita turli ildizga ega; D = 0 bo'lsa — bitta ildiz; D < 0 bo'lsa — haqiqiy ildizlari yo'q.",
		"Viyet teoremasi: x₁ + x₂ = −b/a va x₁ · x₂ = c/a. Bu tengliklar ildizlarni og'zaki topishda juda qulay.",
	}, "D = b² − 4ac,   x = (−b ± √D) / 2a", []string{"6. x² − 5x + 6 = 0 tenglamani yeching.", "7. 2x² + 3x − 2 = 0 tenglamaning ildizlarini toping.", "8. Viyet teoremasidan foydalanib x² + 7x + 12 = 0 ni yeching."}},
	{"§4. Tengsizliklar", []string{
		"Chiziqli tengsizlikni yechishda ikkala tomonni manfiy songa ko'paytirsak, tengsizlik belgisi teskarisiga o'zgaradi.",
		"Kvadrat tengsizliklar oraliqlar usuli bilan yechiladi: avval mos tenglamaning ildizlari topiladi, so'ng son o'qida ishoralar aniqlanadi.",
	}, "x² − 4 < 0  ⇔  −2 < x < 2", []string{"9. 3 − 2x > 7 tengsizlikni yeching.", "10. x² − x − 6 ≥ 0 tengsizlikni yeching."}},
	{"§5. Funksiyalar", []string{
		"Har bir x qiymatiga yagona y qiymat mos qo'yilsa, y funksiya deyiladi. Funksiyaning aniqlanish sohasi va qiymatlar to'plami muhim xossalardir.",
		"y = kx + b chiziqli funksiyaning grafigi to'g'ri chiziq, y = ax² + bx + c kvadrat funksiyaning grafigi esa parabola.",
	}, "x₀ = −b / 2a — parabola uchi", []string{"11. y = x² − 4x + 3 parabolaning uchini toping.", "12. y = 2x − 1 grafigini chizing."}},
	{"§6. Progressiyalar", []string{
		"Arifmetik progressiyada har bir had oldingisidan bir xil d songa farq qiladi. Geometrik progressiyada esa bir xil q songa ko'paytiriladi.",
		"Progressiyalar foiz hisoblari, bank omonatlari va ko'plab amaliy masalalarda uchraydi.",
	}, "aₙ = a₁ + (n − 1)d,   Sₙ = (a₁ + aₙ)n / 2", []string{"13. 3, 7, 11, ... progressiyaning 20-hadini toping.", "14. 2, 6, 18, ... progressiyaning dastlabki 6 hadi yig'indisini toping."}},
}

func demoFace(ttf []byte, size float64) font.Face {
	f, err := opentype.Parse(ttf)
	if err != nil {
		return nil
	}
	face, _ := opentype.NewFace(f, &opentype.FaceOptions{Size: size, DPI: 72, Hinting: font.HintingFull})
	return face
}

func wrapText(face font.Face, text string, width int) []string {
	words := strings.Fields(text)
	lines := []string{}
	cur := ""
	for _, w := range words {
		try := strings.TrimSpace(cur + " " + w)
		if font.MeasureString(face, try).Ceil() > width && cur != "" {
			lines = append(lines, cur)
			cur = w
		} else {
			cur = try
		}
	}
	if cur != "" {
		lines = append(lines, cur)
	}
	return lines
}

const demoBookID = "bk_demo"

// demoPageBytes: demo kitob sahifasi diskda bo'lmasa — chizib saqlaydi
func demoPageBytes(n int) ([]byte, error) {
	raw := renderDemoPage(n)
	path := bookPagePath(demoBookID, n)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err == nil {
		_ = os.WriteFile(path, raw, 0o644)
	}
	return raw, nil
}

// renderDemoPage: 1240×1754 (A4, 150 dpi) sahifa
func renderDemoPage(n int) []byte {
	const W, H, M = 1240, 1754, 120
	img := image.NewRGBA(image.Rect(0, 0, W, H))
	draw.Draw(img, img.Rect, image.NewUniform(color.RGBA{253, 252, 248, 255}), image.Point{}, draw.Src)
	ink := image.NewUniform(color.RGBA{34, 34, 48, 255})
	soft := image.NewUniform(color.RGBA{110, 110, 130, 255})
	accent := image.NewUniform(color.RGBA{79, 70, 229, 255})
	say := func(face font.Face, src image.Image, x, y int, s string) {
		d := font.Drawer{Dst: img, Src: src, Face: face, Dot: fixed.P(x, y)}
		d.DrawString(s)
	}
	body, bold, small := demoFace(goregular.TTF, 30), demoFace(gobold.TTF, 46), demoFace(goregular.TTF, 24)
	if n == 1 {
		draw.Draw(img, image.Rect(0, 0, W, 760), image.NewUniform(color.RGBA{67, 56, 202, 255}), image.Point{}, draw.Src)
		big := demoFace(gobold.TTF, 92)
		say(small, image.White, M, 200, "UMUMIY O'RTA TA'LIM MAKTABLARINING 9-SINFI UCHUN")
		say(big, image.White, M, 380, "ALGEBRA")
		say(demoFace(goregular.TTF, 40), image.White, M, 460, "Nazariya, misollar va mashqlar")
		say(body, soft, M, 900, "Namunaviy kitob — TestAI kitob moduli uchun")
		say(body, ink, M, 960, "Mundarija")
		y := 1030
		for i, c := range demoBookChapters {
			say(body, ink, M, y, c.title)
			say(body, soft, W-M-60, y, fmt.Sprint(2+i*2))
			y += 56
		}
		return encodeDemo(img)
	}
	c := demoBookChapters[((n-2)/2)%len(demoBookChapters)]
	y := M + 40
	if (n-2)%2 == 0 {
		say(bold, accent, M, y, c.title)
		y += 90
		for _, p := range c.paras {
			for _, l := range wrapText(body, p, W-2*M) {
				say(body, ink, M, y, l)
				y += 48
			}
			y += 26
		}
		// formula qutisi
		draw.Draw(img, image.Rect(M, y, W-M, y+130), image.NewUniform(color.RGBA{238, 236, 255, 255}), image.Point{}, draw.Src)
		say(demoFace(gobold.TTF, 40), accent, M+40, y+82, c.box)
		y += 200
		say(demoFace(gobold.TTF, 34), ink, M, y, "Namuna")
		y += 60
		for _, l := range wrapText(body, "Masalaning shartini diqqat bilan o'qing, ma'lum va noma'lum kattaliklarni ajrating, so'ng mos formulani tanlang. Javobni tekshirishni unutmang.", W-2*M) {
			say(body, ink, M, y, l)
			y += 48
		}
	} else {
		say(demoFace(gobold.TTF, 38), ink, M, y, "Mashqlar")
		y += 80
		for _, t := range c.tasks {
			for _, l := range wrapText(body, t, W-2*M) {
				say(body, ink, M, y, l)
				y += 48
			}
			y += 30
		}
		y += 30
		for i := 0; i < 14 && y < H-220; i++ { // yozish uchun chiziqlar
			draw.Draw(img, image.Rect(M, y, W-M, y+2), image.NewUniform(color.RGBA{225, 225, 235, 255}), image.Point{}, draw.Src)
			y += 70
		}
	}
	say(small, soft, W/2-20, H-70, fmt.Sprint(n))
	return encodeDemo(img)
}

func encodeDemo(img image.Image) []byte {
	var buf bytes.Buffer
	_ = jpeg.Encode(&buf, img, &jpeg.Options{Quality: 82})
	return buf.Bytes()
}

// demoBooksLocked: g1 va g2 guruhlari uchun namunaviy kitob, izohlar, vazifalar va o'qish holati
func (s *Store) demoBooksLocked() {
	const id, total = demoBookID, 13
	b := &Book{
		ID: id, Title: "Algebra — 9-sinf (namuna)", Author: "TestAI namunaviy nashri", OwnerID: "dev-teacher",
		OwnerName: "Dev O'qituvchi", Groups: []string{"g1", "g2"}, Total: total, Pages: make([]BookPage, total),
		Ready: true, Rights: true,
	}
	for n := 1; n <= total; n++ { // fayllar birinchi so'ralganda chiziladi (demoPageBytes)
		b.Pages[n-1] = BookPage{W: 1240, H: 1754}
	}
	now := time.Now().UnixMilli()
	day := int64(24 * 3600 * 1000)
	b.CreatedAt, b.UpdatedAt = now-9*day, now-3600_000
	b.Marks = []BookMark{
		{ID: "mk1", Page: 6, Kind: "hl", Color: "yellow", X: 0.085, Y: 0.115, W: 0.72, H: 0.042, By: "Dev O'qituvchi", At: now},
		{ID: "mk2", Page: 6, Kind: "note", Color: "pink", X: 0.86, Y: 0.29, Text: "Diskriminant formulasini yod oling — DTM'da har yili kamida 2 ta savol shundan.", By: "Dev O'qituvchi", At: now},
		{ID: "mk3", Page: 6, Kind: "pen", Color: "red", Pts: []float64{0.08, 0.52, 0.2, 0.505, 0.4, 0.5, 0.6, 0.505, 0.8, 0.51, 0.9, 0.52}, By: "Dev O'qituvchi", At: now},
		{ID: "mk4", Page: 7, Kind: "note", Color: "blue", X: 0.88, Y: 0.14, Text: "6 va 8-misollar — uyga vazifa. 7-misolni darsda birga yechamiz.", By: "Dev O'qituvchi", At: now},
	}
	b.Tasks = []BookTask{
		{ID: "bt1", Title: "Kvadrat tenglamalar nazariyasi", Text: "6–7-betlarni o'qing, diskriminant formulasini daftarga yozing.", From: 6, To: 7, Due: now + 2*day, By: "Dev O'qituvchi", At: now - 2*day},
		{ID: "bt2", Title: "Ko'phadlar: 3–5-mashqlar", From: 4, To: 5, Due: now - day, By: "Dev O'qituvchi", At: now - 5*day},
	}
	s.Data.Books[id] = b
	r := Mulberry32(HashStr("books"))
	for _, st := range s.GetGroupMembers("g1") {
		if r() < 0.25 {
			continue
		}
		p := &BookProgress{BookID: id, StudentID: st.ID, Seen: map[int]int64{}, Done: map[string]int64{}}
		pages := 1 + int(r()*float64(total))
		for n := 1; n <= pages; n++ {
			p.Seen[n] = now - int64(r()*7*float64(day))
		}
		p.Last, p.LastAt = pages, now-int64(r()*3*float64(day))
		if pages >= 5 && r() < 0.8 {
			p.Done["bt2"] = now - 2*day
		}
		if pages >= 7 && r() < 0.6 {
			p.Done["bt1"] = now - day/2
		}
		if r() < 0.06 {
			p.Blocked = 3
		}
		s.Data.BookProg[bookProgKey(id, st.ID)] = p
	}
}
