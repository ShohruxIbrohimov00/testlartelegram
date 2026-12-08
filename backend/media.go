package main

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// Media: imtihon audio (listening) va kitobcha sahifalari (rasmlar). Fayllar DB yonidagi media/ papkada.
// Nom tasodifiy (128 bit) — GET autentifikatsiyasiz (audio/img teglari sarlavha yubora olmaydi).

const mediaMaxBytes = 40 << 20

var mediaTypes = map[string]string{
	"audio/mpeg": ".mp3", "audio/mp3": ".mp3", "audio/mp4": ".m4a", "audio/x-m4a": ".m4a", "audio/aac": ".aac",
	"audio/ogg": ".ogg", "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/webm": ".webm",
	"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp",
}

var mediaName = regexp.MustCompile(`^(sh)?[a-f0-9]{32}\.(mp3|m4a|aac|ogg|wav|webm|png|jpg|webp)$`)

func mediaDir() string { return filepath.Join(filepath.Dir(dbPathOrDefault()), "media") }

// POST /api/media (multipart "file") — faqat guruh admini (o'qituvchi)
func (s *Server) handleUploadMedia(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	if admin, _ := s.myGroups(me); len(admin) == 0 {
		writeErr(w, http.StatusForbidden, "Fayl yuklash faqat o'qituvchilarga")
		return
	}
	name, msg := saveUpload(w, r, mediaMaxBytes, mediaTypes, "")
	if msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"url": "/api/media/" + name})
}

// GET /api/media/{name}
func (s *Server) handleGetMedia(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	if !mediaName.MatchString(name) {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	http.ServeFile(w, r, filepath.Join(mediaDir(), name))
}

// saveUpload: multipart "file"ni media/ papkaga tasodifiy nom bilan saqlaydi. Xato bo'lsa — foydalanuvchiga matn.
func saveUpload(w http.ResponseWriter, r *http.Request, maxBytes int64, types map[string]string, prefix string) (string, string) {
	tooBig := fmt.Sprintf("Fayl %d MB dan oshmasin", maxBytes>>20)
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes+(1<<20))
	f, hdr, err := r.FormFile("file")
	if err != nil {
		return "", tooBig
	}
	defer f.Close()
	head := make([]byte, 512)
	n, _ := io.ReadFull(f, head)
	ct := http.DetectContentType(head[:n])
	if strings.HasPrefix(ct, "application/octet-stream") || strings.HasPrefix(ct, "text/") {
		ct = hdr.Header.Get("Content-Type")
	}
	ct = strings.TrimSpace(strings.Split(ct, ";")[0])
	ext, ok := types[ct]
	if !ok && strings.HasPrefix(ct, "video/mp4") && types["audio/mp4"] != "" { // m4a ba'zan video/mp4 deb aniqlanadi
		ext, ok = ".m4a", true
	}
	if !ok {
		if types["audio/mpeg"] != "" {
			return "", "Faqat audio (mp3, m4a, ogg, wav) yoki rasm (png, jpg, webp)"
		}
		return "", "Faqat rasm (png, jpg)"
	}
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	name := prefix + hex.EncodeToString(b) + ext
	if err := os.MkdirAll(mediaDir(), 0o755); err != nil {
		return "", "Saqlab bo'lmadi"
	}
	out, err := os.Create(filepath.Join(mediaDir(), name))
	if err != nil {
		return "", "Saqlab bo'lmadi"
	}
	defer out.Close()
	if _, err := out.Write(head[:n]); err == nil {
		_, err = io.Copy(out, f)
	}
	if err != nil {
		_ = os.Remove(out.Name())
		return "", tooBig
	}
	return name, ""
}
