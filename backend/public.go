package main

import (
	"net/http"
	"os"
	"strings"
)

// Ochiq ma'lumot (tizimga kirishsiz): tanishtiruv, oferta va maxfiylik sahifalari uchun.
// Rekvizitlar .env dan: LEGAL_NAME ("YaTT Falonchi Falon"), LEGAL_STIR, LEGAL_PHONE, LEGAL_TELEGRAM (@...).
// Bo'sh bo'lsa sahifada o'sha qator ko'rinmaydi — o'ylab topilgan rekvizit chiqmaydi.

type LegalInfo struct {
	Name     string `json:"name"`
	STIR     string `json:"stir"`
	Phone    string `json:"phone"`
	Telegram string `json:"telegram"`
}

// GET /api/public
func (s *Server) handlePublicInfo(w http.ResponseWriter, r *http.Request) {
	env := func(k string) string { return strings.TrimSpace(os.Getenv(k)) }
	w.Header().Set("Cache-Control", "public, max-age=300")
	writeJSON(w, http.StatusOK, map[string]any{
		"bot":         strings.TrimPrefix(s.auth.BotUsername, "@"),
		"plans":       Plans,
		"trial":       TrialPlan,
		"trialDays":   trialDays,
		"centerPlans": CenterPlans,
		"legal":       LegalInfo{Name: env("LEGAL_NAME"), STIR: env("LEGAL_STIR"), Phone: env("LEGAL_PHONE"), Telegram: env("LEGAL_TELEGRAM")},
	})
}
