package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"
)

// AI skaner: rasm / PDF / DOCX dan savollarni AI yordamida o'qiydi.
// GROQ_API_KEY (+ GROQ_SCAN_MODEL) yoki ANTHROPIC_API_KEY (+ AI_SCAN_MODEL) muhit o'zgaruvchilari.

const (
	aiScanMaxFiles = 5
	aiScanMaxBytes = 18 << 20 // jami
	aiScanMaxQ     = 100
)

type scanFile struct {
	name string
	mime string
	data []byte
}

var (
	reDocxPara = regexp.MustCompile(`</w:p>`)
	reXMLTag   = regexp.MustCompile(`<[^>]+>`)
)

// docxText: .docx ichidan oddiy matn
func docxText(data []byte) (string, error) {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return "", err
	}
	for _, f := range zr.File {
		if f.Name != "word/document.xml" {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			return "", err
		}
		defer rc.Close()
		b, err := io.ReadAll(io.LimitReader(rc, 20<<20))
		if err != nil {
			return "", err
		}
		x := reDocxPara.ReplaceAllString(string(b), "\n")
		x = reXMLTag.ReplaceAllString(x, "")
		return html.UnescapeString(x), nil
	}
	return "", fmt.Errorf("document.xml topilmadi")
}

const scanPrompt = `Sen o'qituvchi uchun test savollarini hujjatdan ajratib oluvchi yordamchisan.
Berilgan rasm/PDF/matndagi HAMMA test savollarini tartib bilan chiqar (ko'pi bilan 100 ta).
Qoidalar:
- Faqat tanlovli savollar (variantli). Variantlar harfi/raqamini (A), B) 1. ...) olib tashla, faqat matnini qoldir.
- To'g'ri javobni "correct" ga variantning 0 dan boshlanadigan indeksi sifatida yoz. Agar hujjatda javoblar kaliti yoki belgi bo'lsa — shuni ishlat. Kalit yo'q bo'lsa, o'zing savolni yechib eng to'g'ri variantni tanla va "keyUnknown": true qil. Kalit bor bo'lsa "keyUnknown": false.
- Bir nechta to'g'ri javob bo'lsa "corrects" ga hammasini yoz (aks holda bo'sh massiv).
- Matematik/kimyoviy formulalarni $...$ ichida LaTeX bilan yoz.
- Hujjat tilini o'zgartirma. Hech narsa to'qima: o'qib bo'lmaydigan savolni tashlab ket.
- Har savolda kamida 2 ta variant bo'lsin.
Natijani faqat save_questions vositasi bilan qaytar.`

var scanTool = map[string]any{
	"name":        "save_questions",
	"description": "Hujjatdan topilgan test savollari",
	"input_schema": map[string]any{
		"type": "object",
		"properties": map[string]any{
			"questions": map[string]any{
				"type": "array",
				"items": map[string]any{
					"type": "object",
					"properties": map[string]any{
						"text":       map[string]any{"type": "string"},
						"options":    map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
						"correct":    map[string]any{"type": "integer"},
						"corrects":   map[string]any{"type": "array", "items": map[string]any{"type": "integer"}},
						"keyUnknown": map[string]any{"type": "boolean"},
						"explain":    map[string]any{"type": "string"},
					},
					"required": []string{"text", "options", "correct", "keyUnknown"},
				},
			},
		},
		"required": []string{"questions"},
	},
}

// scanQuestions: GROQ_API_KEY bo'lsa Groq (bepul limit katta), aks holda Claude.
func scanQuestions(ctx context.Context, files []scanFile) ([]Question, int, error) {
	var (
		raw []aiScanQ
		err error
	)
	switch {
	case os.Getenv("GROQ_API_KEY") != "":
		raw, err = scanGroq(ctx, files)
	case os.Getenv("ANTHROPIC_API_KEY") != "":
		raw, err = scanAnthropic(ctx, files)
	default:
		return nil, 0, fmt.Errorf("AI skaner sozlanmagan (GROQ_API_KEY yoki ANTHROPIC_API_KEY yo'q)")
	}
	if err != nil {
		return nil, 0, err
	}
	return buildScanned(raw)
}

type aiScanQ struct {
	Text       string   `json:"text"`
	Options    []string `json:"options"`
	Correct    int      `json:"correct"`
	Corrects   []int    `json:"corrects"`
	KeyUnknown bool     `json:"keyUnknown"`
	Explain    string   `json:"explain"`
}

func scanAnthropic(ctx context.Context, files []scanFile) ([]aiScanQ, error) {
	key := os.Getenv("ANTHROPIC_API_KEY")
	model := os.Getenv("AI_SCAN_MODEL")
	if model == "" {
		model = "claude-sonnet-5-5"
	}
	content := []map[string]any{}
	for _, f := range files {
		switch {
		case strings.HasPrefix(f.mime, "image/"):
			content = append(content, map[string]any{"type": "image", "source": map[string]any{
				"type": "base64", "media_type": f.mime, "data": base64.StdEncoding.EncodeToString(f.data)}})
		case f.mime == "application/pdf":
			content = append(content, map[string]any{"type": "document", "source": map[string]any{
				"type": "base64", "media_type": "application/pdf", "data": base64.StdEncoding.EncodeToString(f.data)}})
		default: // docx
			txt, err := docxText(f.data)
			if err != nil || strings.TrimSpace(txt) == "" {
				return nil, fmt.Errorf("%s faylini o'qib bo'lmadi (faqat .docx, PDF yoki rasm)", f.name)
			}
			content = append(content, map[string]any{"type": "text", "text": "Fayl: " + f.name + "\n\n" + txt})
		}
	}
	content = append(content, map[string]any{"type": "text", "text": scanPrompt})
	body, _ := json.Marshal(map[string]any{
		"model":       model,
		"max_tokens":  16000,
		"tools":       []any{scanTool},
		"tool_choice": map[string]any{"type": "tool", "name": "save_questions"},
		"messages":    []any{map[string]any{"role": "user", "content": content}},
	})
	raw, err := aiPost(ctx, "https://api.anthropic.com/v1/messages", body, map[string]string{
		"x-api-key": key, "anthropic-version": "2023-06-01"})
	if err != nil {
		return nil, err
	}
	var out struct {
		Content []struct {
			Type  string `json:"type"`
			Input struct {
				Questions []aiScanQ `json:"questions"`
			} `json:"input"`
		} `json:"content"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("AI javobini o'qib bo'lmadi")
	}
	var qs []aiScanQ
	for _, c := range out.Content {
		if c.Type == "tool_use" {
			qs = append(qs, c.Input.Questions...)
		}
	}
	return qs, nil
}

// scanGroq: OpenAI-mos API. Rasmlar image_url (data URL) bilan, PDF va DOCX matnga aylantiriladi.
// GROQ_API_KEY (majburiy), GROQ_SCAN_MODEL (ixtiyoriy, rasm o'qiy oladigan model bo'lishi kerak).
func scanGroq(ctx context.Context, files []scanFile) ([]aiScanQ, error) {
	key := os.Getenv("GROQ_API_KEY")
	model := os.Getenv("GROQ_SCAN_MODEL")
	if model == "" {
		model = "qwen/qwen3.8-27b"
	}
	content := []map[string]any{}
	for _, f := range files {
		switch {
		case strings.HasPrefix(f.mime, "image/"):
			data, mime := shrinkImage(f.data, f.mime)
			content = append(content, map[string]any{"type": "image_url", "image_url": map[string]any{
				"url": "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)}})
		case f.mime == "application/pdf":
			txt, err := pdfText(f.data)
			if err != nil || len(strings.TrimSpace(txt)) < 20 {
				return nil, fmt.Errorf("%s ichidan matn o'qib bo'lmadi (skaner qilingan PDF bo'lsa, sahifalarni rasm qilib yuboring)", f.name)
			}
			content = append(content, map[string]any{"type": "text", "text": "Fayl: " + f.name + "\n\n" + txt})
		default: // docx
			txt, err := docxText(f.data)
			if err != nil || strings.TrimSpace(txt) == "" {
				return nil, fmt.Errorf("%s faylini o'qib bo'lmadi (faqat .docx, PDF yoki rasm)", f.name)
			}
			content = append(content, map[string]any{"type": "text", "text": "Fayl: " + f.name + "\n\n" + txt})
		}
	}
	content = append(content, map[string]any{"type": "text", "text": scanPrompt})
	body, _ := json.Marshal(map[string]any{
		"model":       model,
		"max_tokens":  16000,
		"temperature": 0.2,
		"tools": []any{map[string]any{"type": "function", "function": map[string]any{
			"name": scanTool["name"], "description": scanTool["description"], "parameters": scanTool["input_schema"]}}},
		"tool_choice": map[string]any{"type": "function", "function": map[string]any{"name": "save_questions"}},
		"messages":    []any{map[string]any{"role": "user", "content": content}},
	})
	raw, err := aiPost(ctx, "https://api.groq.com/openai/v1/chat/completions", body, map[string]string{
		"Authorization": "Bearer " + key})
	if err != nil {
		return nil, err
	}
	var out struct {
		Choices []struct {
			Message struct {
				ToolCalls []struct {
					Function struct {
						Arguments string `json:"arguments"`
					} `json:"function"`
				} `json:"tool_calls"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("AI javobini o'qib bo'lmadi")
	}
	var qs []aiScanQ
	for _, c := range out.Choices {
		for _, tc := range c.Message.ToolCalls {
			var args struct {
				Questions []aiScanQ `json:"questions"`
			}
			if json.Unmarshal([]byte(tc.Function.Arguments), &args) == nil {
				qs = append(qs, args.Questions...)
			}
		}
	}
	return qs, nil
}

func aiPost(ctx context.Context, url string, body []byte, headers map[string]string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, 150*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	req.Header.Set("content-type", "application/json")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("AI xizmatiga ulanib bo'lmadi: %v", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if resp.StatusCode == 429 {
		return nil, fmt.Errorf("AI xizmati limiti vaqtincha tugadi, birozdan keyin qayta urinib ko'ring")
	}
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("AI xizmati xatosi (%d): %s", resp.StatusCode, truncate(string(raw), 200))
	}
	return raw, nil
}

func buildScanned(in []aiScanQ) ([]Question, int, error) {
	qs := []Question{}
	unknown := 0
	stamp := time.Now().UnixMilli()
	for _, q := range in {
		opts := []string{}
		for _, o := range q.Options {
			if o = strings.TrimSpace(o); o != "" {
				opts = append(opts, o)
			}
		}
		text := strings.TrimSpace(q.Text)
		if text == "" || len(opts) < 2 || len(qs) >= aiScanMaxQ {
			continue
		}
		nq := Question{ID: fmt.Sprintf("ai%d_%d", stamp, len(qs)+1), Text: text, Options: opts, Explain: strings.TrimSpace(q.Explain)}
		valid := func(i int) bool { return i >= 0 && i < len(opts) }
		var cs []int
		for _, i := range q.Corrects {
			if valid(i) {
				cs = append(cs, i)
			}
		}
		if len(cs) > 1 {
			nq.Type, nq.Corrects, nq.Correct = QMulti, cs, cs[0]
		} else if valid(q.Correct) {
			nq.Correct = q.Correct
		} else if len(cs) == 1 {
			nq.Correct = cs[0]
		} else {
			q.KeyUnknown = true
		}
		if q.KeyUnknown {
			unknown++
		}
		qs = append(qs, nq)
	}
	if len(qs) == 0 {
		return nil, 0, fmt.Errorf("Faylda test savollari topilmadi. Aniqroq rasm yoki boshqa fayl bilan urinib ko'ring")
	}
	return qs, unknown, nil
}

func truncate(s string, n int) string {
	if len(s) > n {
		return s[:n]
	}
	return s
}
