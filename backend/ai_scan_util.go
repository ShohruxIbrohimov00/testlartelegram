package main

import (
	"bytes"
	"fmt"
	"image"
	_ "image/gif"
	"image/jpeg"
	_ "image/png"
	"strings"

	"github.com/ledongthuc/pdf"
)

// pdfText: PDF sahifalaridagi matn (skaner qilingan PDF da bo'sh bo'ladi)
func pdfText(data []byte) (txt string, err error) {
	defer func() { // kutubxona buzuq PDF da panic qiladi
		if rec := recover(); rec != nil {
			txt, err = "", fmt.Errorf("PDF o'qilmadi: %v", rec)
		}
	}()
	r, err := pdf.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return "", err
	}
	var b strings.Builder
	for i := 1; i <= r.NumPage(); i++ {
		p := r.Page(i)
		if p.V.IsNull() {
			continue
		}
		rows, err := p.GetTextByRow()
		if err != nil {
			continue
		}
		for _, row := range rows {
			for j, w := range row.Content {
				if j > 0 {
					b.WriteByte(' ')
				}
				b.WriteString(w.S)
			}
			b.WriteByte('\n')
		}
		b.WriteByte('\n')
		if b.Len() > 400_000 {
			break
		}
	}
	return b.String(), nil
}

// shrinkImage: Groq bitta rasm uchun ~4 MB (base64) chegarasi bor — katta rasmlarni
// 2000 px gacha kichraytirib JPEG qiladi. Kichik rasmlar o'zgarmaydi.
func shrinkImage(data []byte, mime string) ([]byte, string) {
	const maxBytes, maxSide = 2_800_000, 2000
	if len(data) <= maxBytes {
		return data, mime
	}
	src, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return data, mime
	}
	sb := src.Bounds()
	w, h := sb.Dx(), sb.Dy()
	scale := 1.0
	if w > h && w > maxSide {
		scale = float64(maxSide) / float64(w)
	} else if h >= w && h > maxSide {
		scale = float64(maxSide) / float64(h)
	}
	nw, nh := max(1, int(float64(w)*scale)), max(1, int(float64(h)*scale))
	dst := image.NewRGBA(image.Rect(0, 0, nw, nh))
	for y := 0; y < nh; y++ {
		y0, y1 := sb.Min.Y+y*h/nh, sb.Min.Y+(y+1)*h/nh
		for x := 0; x < nw; x++ {
			x0, x1 := sb.Min.X+x*w/nw, sb.Min.X+(x+1)*w/nw
			var r, g, bl, n uint32
			for yy := y0; yy < max(y1, y0+1); yy++ {
				for xx := x0; xx < max(x1, x0+1); xx++ {
					cr, cg, cb, _ := src.At(xx, yy).RGBA()
					r, g, bl, n = r+cr, g+cg, bl+cb, n+1
				}
			}
			i := dst.PixOffset(x, y)
			dst.Pix[i], dst.Pix[i+1], dst.Pix[i+2], dst.Pix[i+3] = uint8(r/n>>8), uint8(g/n>>8), uint8(bl/n>>8), 255
		}
	}
	for _, q := range []int{85, 70, 55} {
		var buf bytes.Buffer
		if jpeg.Encode(&buf, dst, &jpeg.Options{Quality: q}) == nil && buf.Len() <= maxBytes {
			return buf.Bytes(), "image/jpeg"
		}
	}
	return data, mime
}
