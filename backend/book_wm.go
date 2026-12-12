package main

import (
	"bytes"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	"math"
	"runtime"
	"strings"
	"sync"

	"golang.org/x/image/font"
	"golang.org/x/image/font/gofont/gomedium"
	"golang.org/x/image/font/opentype"
	"golang.org/x/image/math/fixed"
)

// Suv belgisi: sahifa ustiga o'quvchining ismi, ID'si va sanasi qiya qatorlarda "kuydiriladi",
// pastida esa aniq "Shaxsiy nusxa" yozuvi. Rasm serverda yasaladi — brauzerda olib tashlab bo'lmaydi.

var wmFont = sync.OnceValue(func() *opentype.Font {
	f, err := opentype.Parse(gomedium.TTF) // lotin va kirill harflari bor
	if err != nil {
		panic(err)
	}
	return f
})

var wmFaces = struct {
	sync.Mutex
	m map[int]font.Face
}{m: map[int]font.Face{}}

func wmFace(size int) font.Face {
	wmFaces.Lock()
	defer wmFaces.Unlock()
	if f, ok := wmFaces.m[size]; ok {
		return f
	}
	f, err := opentype.NewFace(wmFont(), &opentype.FaceOptions{Size: float64(size), DPI: 72, Hinting: font.HintingNone})
	if err != nil {
		return nil
	}
	if len(wmFaces.m) > 64 {
		wmFaces.m = map[int]font.Face{}
	}
	wmFaces.m[size] = f
	return f
}

// Bir vaqtda nechta sahifa chiziladi (CPU band bo'lib qolmasin)
var wmSem = make(chan struct{}, max(1, runtime.NumCPU()))

func textMask(face font.Face, text string) *image.Alpha {
	m := face.Metrics()
	w := font.MeasureString(face, text).Ceil() + 8
	h := (m.Ascent + m.Descent).Ceil() + 8
	img := image.NewAlpha(image.Rect(0, 0, w, h))
	d := font.Drawer{Dst: img, Src: image.Opaque, Face: face, Dot: fixed.P(4, m.Ascent.Ceil()+4)}
	d.DrawString(text)
	return img
}

// rotateMask: matn chapdan o'ngga ko'tarilib boradi (deg gradus)
func rotateMask(src *image.Alpha, deg float64) *image.Alpha {
	th := deg * math.Pi / 180
	c, s := math.Cos(th), math.Sin(th)
	sw, sh := float64(src.Rect.Dx()), float64(src.Rect.Dy())
	nw := int(math.Abs(sw*c)+math.Abs(sh*s)) + 2
	nh := int(math.Abs(sw*s)+math.Abs(sh*c)) + 2
	dst := image.NewAlpha(image.Rect(0, 0, nw, nh))
	cx, cy := sw/2, sh/2
	ncx, ncy := float64(nw)/2, float64(nh)/2
	at := func(x, y int) float64 {
		if x < 0 || y < 0 || x >= src.Rect.Dx() || y >= src.Rect.Dy() {
			return 0
		}
		return float64(src.Pix[y*src.Stride+x])
	}
	for y := 0; y < nh; y++ {
		for x := 0; x < nw; x++ {
			dx, dy := float64(x)-ncx, float64(y)-ncy
			// teskari burish: manba nuqtasi
			sx := dx*c - dy*s + cx
			sy := dx*s + dy*c + cy
			x0, y0 := math.Floor(sx), math.Floor(sy)
			fx, fy := sx-x0, sy-y0
			ix, iy := int(x0), int(y0)
			v := at(ix, iy)*(1-fx)*(1-fy) + at(ix+1, iy)*fx*(1-fy) + at(ix, iy+1)*(1-fx)*fy + at(ix+1, iy+1)*fx*fy
			dst.Pix[y*dst.Stride+x] = uint8(v + 0.5)
		}
	}
	return dst
}

type wmMask struct {
	img *image.Alpha // burilgan matn
	tw  int          // matnning burilmagan uzunligi
}

const wmAngle = 28

var wmMasks = struct {
	sync.Mutex
	m map[string]wmMask
}{m: map[string]wmMask{}}

func rotatedTextMask(text string, size int) (wmMask, bool) {
	key := text + "\x00" + string(rune(size))
	wmMasks.Lock()
	if m, ok := wmMasks.m[key]; ok {
		wmMasks.Unlock()
		return m, true
	}
	wmMasks.Unlock()
	face := wmFace(size)
	if face == nil {
		return wmMask{}, false
	}
	flat := textMask(face, text)
	m := wmMask{img: rotateMask(flat, wmAngle), tw: flat.Rect.Dx()}
	wmMasks.Lock()
	if len(wmMasks.m) > 512 {
		wmMasks.m = map[string]wmMask{}
	}
	wmMasks.m[key] = m
	wmMasks.Unlock()
	return m, true
}

// watermarkPage: jpeg sahifa ustiga qiya takrorlanuvchi matn va pastki "shaxsiy nusxa" yozuvi
func watermarkPage(raw []byte, tile, footer string) ([]byte, error) {
	wmSem <- struct{}{}
	defer func() { <-wmSem }()
	src, err := jpeg.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	b := src.Bounds()
	W, H := b.Dx(), b.Dy()
	dst := image.NewRGBA(image.Rect(0, 0, W, H))
	draw.Draw(dst, dst.Rect, src, b.Min, draw.Src)

	// Qiya qatorlar: matn o'qi (u) bo'ylab ketma-ket, qatorlar (v) bo'ylab teng oraliqda, har ikkinchisi surilgan
	size := max(14, W/42)
	if m, ok := rotatedTextMask(tile, size); ok {
		ink := image.NewUniform(color.NRGBA{R: 70, G: 70, B: 110, A: 38})
		th := float64(wmAngle) * math.Pi / 180
		ux, uy := math.Cos(th), -math.Sin(th) // matn yo'nalishi
		vx, vy := math.Sin(th), math.Cos(th)  // qatorlar orasidagi yo'nalish
		stepU := float64(m.tw + 3*size)
		stepV := float64(size) * 5
		mw, mh := m.img.Rect.Dx(), m.img.Rect.Dy()
		cx, cy := float64(W)/2, float64(H)/2
		diag := math.Hypot(float64(W), float64(H))
		nu, nv := int(diag/stepU)+2, int(diag/stepV)+2
		for j := -nv; j <= nv; j++ {
			shift := 0.0
			if j%2 != 0 {
				shift = stepU / 2
			}
			for i := -nu; i <= nu; i++ {
				a := float64(i)*stepU + shift
				b := float64(j) * stepV
				px := cx + a*ux + b*vx
				py := cy + a*uy + b*vy
				x0, y0 := int(px)-mw/2, int(py)-mh/2
				if x0 > W || y0 > H || x0+mw < 0 || y0+mh < 0 {
					continue
				}
				draw.DrawMask(dst, image.Rect(x0, y0, x0+mw, y0+mh), ink, image.Point{}, m.img, image.Point{}, draw.Over)
			}
		}
	}

	// Pastki yozuv: oq yo'lak ustida aniq matn
	fs := max(11, W/75)
	if face := wmFace(fs); face != nil {
		m := face.Metrics()
		bandH := (m.Ascent + m.Descent).Ceil() + fs
		band := image.Rect(0, H-bandH, W, H)
		draw.Draw(dst, band, image.NewUniform(color.NRGBA{R: 255, G: 255, B: 255, A: 215}), image.Point{}, draw.Over)
		text := footer
		for font.MeasureString(face, text).Ceil() > W-2*fs && len([]rune(text)) > 10 {
			rs := []rune(text)
			text = string(rs[:len(rs)-2]) + "…"
			text = strings.Replace(text, "……", "…", 1)
		}
		tw := font.MeasureString(face, text).Ceil()
		d := font.Drawer{
			Dst: dst, Src: image.NewUniform(color.NRGBA{R: 60, G: 60, B: 80, A: 235}), Face: face,
			Dot: fixed.P((W-tw)/2, H-bandH+fs/2+m.Ascent.Ceil()),
		}
		d.DrawString(text)
	}

	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, dst, &jpeg.Options{Quality: 80}); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// wmCache: tayyor sahifalar (o'quvchi orqaga varaqlaganda qayta chizilmasin)
var wmCache = &pageCache{max: 160, items: map[string]*pageItem{}}

type pageItem struct {
	book string
	data []byte
	tick uint64
}

type pageCache struct {
	sync.Mutex
	max   int
	tick  uint64
	items map[string]*pageItem
}

func (c *pageCache) get(key string) ([]byte, bool) {
	c.Lock()
	defer c.Unlock()
	it, ok := c.items[key]
	if !ok {
		return nil, false
	}
	c.tick++
	it.tick = c.tick
	return it.data, true
}

func (c *pageCache) put(key, book string, data []byte) {
	c.Lock()
	defer c.Unlock()
	c.tick++
	c.items[key] = &pageItem{book: book, data: data, tick: c.tick}
	for len(c.items) > c.max { // eng eski ishlatilganini chiqaramiz
		var oldK string
		var old uint64 = math.MaxUint64
		for k, v := range c.items {
			if v.tick < old {
				old, oldK = v.tick, k
			}
		}
		delete(c.items, oldK)
	}
}

func (c *pageCache) dropBook(book string) {
	c.Lock()
	defer c.Unlock()
	for k, v := range c.items {
		if v.book == book {
			delete(c.items, k)
		}
	}
}
