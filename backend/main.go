package main

import (
	"log"
	"net/http"
	"os"
)

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Telegram-Init-Data, X-Role, X-Student-Id")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	auth := LoadAuthConfig()
	// Demo ma'lumotlar faqat lokal rejimda; productionda baza bo'sh boshlanadi
	dbPath := os.Getenv("DB_PATH")
	if dbPath == "" {
		dbPath = "data/testmarkaz.db"
	}
	store, err := NewStore(dbPath, auth.DevAuth, "data/db.json")
	if err != nil {
		log.Fatalf("Baza: %v", err)
	}
	defer store.Close()

	var tg *TgClient
	var members Membership = DevMembership{store: store}
	if auth.BotToken != "" {
		tg = NewTgClient(auth.BotToken)
		if me, err := tg.GetMe(); err == nil {
			auth.BotUsername = "@" + me.Username
		} else {
			log.Printf("⚠️  getMe: %v", err)
		}
	}
	if auth.BotUsername == "" {
		auth.BotUsername = "@TestMarkazBot" // demo
	}
	if !auth.DevAuth {
		members = NewTgMembership(tg, store)
	}
	bot := NewBotNotifier(store, tg, auth.MiniAppLink)
	StartScheduler(store, bot)

	srv := &Server{
		live:    NewLiveHub(store, bot),
		asks:    NewAskBook(),
		store:   store,
		bot:     bot,
		auth:    auth,
		members: members,
		tg:      tg,
	}

	mux := http.NewServeMux()
	authed := srv.requireAuth    // istalgan tizimga kirgan foydalanuvchi
	admin := srv.requireAnyAdmin // kamida bitta guruhda admin

	// Health (ochiq) & Bootstrap
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("GET /api/me", authed(srv.handleMe))
	mux.HandleFunc("GET /api/bootstrap", authed(srv.handleBootstrap))

	// Guruhlar va O'quvchilar
	// Guruh/test bo'yicha ruxsat (admin yoki a'zo) handler ichida tekshiriladi — access.go
	mux.HandleFunc("GET /api/groups", authed(srv.handleGroups))
	mux.HandleFunc("GET /api/groups/{id}", authed(srv.handleGroupDetail))
	mux.HandleFunc("POST /api/groups/{id}/subject", authed(srv.handleSetGroupSubject))
	mux.HandleFunc("GET /api/students/{id}", authed(srv.handleStudentDetail)) // o'quvchi faqat o'zini ko'radi

	// Testlar (O'qituvchi)
	mux.HandleFunc("GET /api/tests", authed(srv.handleListTests))
	mux.HandleFunc("POST /api/tests", authed(srv.handleCreateTest))
	mux.HandleFunc("DELETE /api/tests/{id}", authed(srv.handleDeleteTest))
	mux.HandleFunc("POST /api/tests/{id}/start", authed(srv.handleStartTestNow))
	mux.HandleFunc("POST /api/tests/{id}/extend", authed(srv.handleExtendTest))
	mux.HandleFunc("POST /api/tests/{id}/finish", authed(srv.handleFinishTest))
	mux.HandleFunc("POST /api/tests/{id}/library", authed(srv.handleSetLibrary))

	// Jonli musobaqa (SSE)
	mux.HandleFunc("GET /api/tests/{id}/live/stream", authed(srv.handleLiveStream))
	mux.HandleFunc("POST /api/tests/{id}/live/answer", authed(srv.handleLiveAnswer))
	mux.HandleFunc("POST /api/tests/{id}/live/next", authed(srv.handleLiveNext))

	// Guruh kutubxonasi: mashq (reytingga ta'sir qilmaydi)
	mux.HandleFunc("GET /api/tests/{id}/practice", authed(srv.handleGetPractice))
	mux.HandleFunc("POST /api/tests/{id}/practice", authed(srv.handlePracticeSubmit))

	// Jonli Radar va Rentgen Tahlili
	mux.HandleFunc("GET /api/tests/{id}/radar", authed(srv.handleRadar))
	mux.HandleFunc("GET /api/tests/{id}/results", authed(srv.handleTestResults))
	mux.HandleFunc("GET /api/tests/{id}/results.csv", authed(srv.handleTestResultsCSV))

	// Imtihon ishlash (O'quvchi)
	mux.HandleFunc("GET /api/tests/{id}/exam", authed(srv.handleGetExam))
	mux.HandleFunc("POST /api/tests/{id}/progress", authed(srv.handleExamProgress))
	mux.HandleFunc("POST /api/tests/{id}/submit", authed(srv.handleExamSubmit))

	// Reyting, AI Skaner va Billing
	mux.HandleFunc("GET /api/rating", authed(srv.handleRating))
	mux.HandleFunc("POST /api/ai/scan", admin(srv.handleAiScan))
	mux.HandleFunc("GET /api/billing", admin(srv.handleGetBilling))
	// To'lov tizimi ulanmaguncha tarifni almashtirish faqat demo rejimda
	mux.HandleFunc("POST /api/billing/plan", srv.devOnly(admin(srv.handleSetPlan)))
	mux.HandleFunc("POST /api/billing/reset", srv.devOnly(admin(srv.handleResetBilling)))

	// Demo & Telegram Webhook
	mux.HandleFunc("GET /api/demo/telegram-logs", admin(srv.handleDemoLogs))
	mux.HandleFunc("POST /api/demo/ask", srv.devOnly(authed(srv.handleDemoAsk)))
	mux.HandleFunc("POST /api/demo/reset", srv.devOnly(admin(srv.handleDemoReset)))
	mux.HandleFunc("POST /api/telegram/webhook", srv.webhookAuth(srv.handleTelegramWebhook))

	log.Printf("🚀 Go Backend Server http://localhost:%s da ishga tushdi (BOT_TOKEN=%v, DEV_AUTH=%v)", port, auth.BotToken != "", auth.DevAuth)
	if err := http.ListenAndServe(":"+port, corsMiddleware(mux)); err != nil {
		log.Fatal(err)
	}
}
