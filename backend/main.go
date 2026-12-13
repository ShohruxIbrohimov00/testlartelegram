package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Telegram-Init-Data, X-Role, X-Student-Id, X-Session, X-Lang")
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
	// Namunaviy kurs (server to'xtagan holda): testmarkaz sample-course [guruhID]
	if len(os.Args) > 1 && os.Args[1] == "sample-course" {
		if err := runSampleCourse(dbPath, os.Args[2:]); err != nil {
			log.Fatalf("Namunaviy kurs: %v", err)
		}
		return
	}
	// Namunaviy testlarni kutubxonaga qo'shish (server to'xtagan holda): testmarkaz seed-samples [guruhID]
	if len(os.Args) > 1 && os.Args[1] == "seed-samples" {
		if err := runSeedSamples(dbPath, os.Args[2:]); err != nil {
			log.Fatalf("Namunalar: %v", err)
		}
		return
	}

	devAdminAll = auth.DevAuth // demo: profil statistikasi uchun
	store, err := NewStore(dbPath, auth.DevAuth, "data/db.json")
	if err != nil {
		log.Fatalf("Baza: %v", err)
	}
	defer store.Close()

	var tg *TgClient
	var members Membership = DevMembership{store: store}
	if auth.BotToken != "" {
		tg = NewTgClient(auth.BotToken)
		tg.langOf = store.langs.Get
		if me, err := tg.GetMe(); err == nil {
			auth.BotUsername = "@" + me.Username
		} else {
			log.Printf("⚠️  getMe: %v", err)
		}
		// Guruhda "/" bosilganda /test_ishlaylik chiqsin; webhook kanal postlarini ham olsin
		go func() {
			if err := tg.SetGroupCommands(); err != nil {
				log.Printf("⚠️  setMyCommands: %v", err)
			}
			tg.ensureChannelUpdates(auth.WebhookSecret)
		}()
	}
	if auth.BotUsername == "" {
		auth.BotUsername = "@TestAI_exambot" // demo
	}
	if !auth.DevAuth {
		members = NewTgMembership(tg, store)
	}
	bot := NewBotNotifier(store, tg, auth.MiniAppLink)
	bot.botURL = botBase(auth.MiniAppLink, auth.BotUsername)
	StartScheduler(store, bot)

	StartBackups(store, dbPathOrDefault())

	srv := &Server{
		live:    NewLiveHub(store, bot),
		asks:    NewAskBook(),
		store:   store,
		bot:     bot,
		auth:    auth,
		members: members,
		tg:      tg,
		pay:     LoadPayConfig(auth.MiniAppLink),
	}

	srv.StartGameScheduler()
	log.Printf("💳 To'lov: Payme=%v, Click=%v", srv.pay.Payme(), srv.pay.Click())
	log.Printf("🚀 Go Backend Server http://localhost:%s da ishga tushdi (BOT_TOKEN=%v, DEV_AUTH=%v)", port, auth.BotToken != "", auth.DevAuth)
	go srv.announcePendingCourses()
	httpSrv := &http.Server{Addr: ":" + port, Handler: srv.routes(), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		if err := httpSrv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatal(err)
		}
	}()

	// To'xtatish signali (systemd stop, Ctrl+C): so'rovlar tugaydi, xotiradagi o'zgarishlar diskka yoziladi
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop
	log.Printf("⏹  To'xtatilmoqda...")
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = httpSrv.Shutdown(ctx)
	// Navbatdagi xabarlar (e'lonlar, hisobotlar) yo'qolmasin — yuborib ulgurishga harakat
	tg.Close(5 * time.Second)
}
