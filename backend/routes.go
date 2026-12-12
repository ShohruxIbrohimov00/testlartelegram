package main

import "net/http"

// routes: barcha API yo'llari (main va yuklama testi bir xil yo'llardan foydalanadi)
func (s *Server) routes() http.Handler {
	mux := http.NewServeMux()
	authed := s.requireAuth    // istalgan tizimga kirgan foydalanuvchi
	admin := s.requireAnyAdmin // kamida bitta guruhda admin

	// Health (ochiq) & Bootstrap
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("GET /api/me", authed(s.handleMe))
	// Brauzerdan bot orqali kirish (ochiq: tasdiqni bot so'raydi)
	mux.HandleFunc("POST /api/weblogin/start", s.handleWebLoginStart)
	mux.HandleFunc("POST /api/weblogin/poll", s.handleWebLoginPoll)
	mux.HandleFunc("POST /api/weblogin/logout", s.handleWebLogout)
	mux.HandleFunc("GET /api/bootstrap", authed(s.handleBootstrap))

	// Guruhlar va O'quvchilar
	// Guruh/test bo'yicha ruxsat (admin yoki a'zo) handler ichida tekshiriladi — access.go
	mux.HandleFunc("GET /api/groups", authed(s.handleGroups))
	mux.HandleFunc("GET /api/groups/{id}", authed(s.handleGroupDetail))
	mux.HandleFunc("POST /api/groups/{id}/subject", authed(s.handleSetGroupSubject))
	mux.HandleFunc("POST /api/groups/{id}/settings", authed(s.handleGroupSettings))
	mux.HandleFunc("GET /api/groups/{id}/league", authed(s.handleGroupLeague))
	mux.HandleFunc("GET /api/me/game", authed(s.handleMyGame))
	mux.HandleFunc("GET /api/students/{id}/game", authed(s.handleStudentGame))
	mux.HandleFunc("POST /api/students/{id}/parent-invite", authed(s.handleParentInvite))
	mux.HandleFunc("GET /api/students/{id}/parents", authed(s.handleParents))
	mux.HandleFunc("DELETE /api/students/{id}/parents/{tg}", authed(s.handleParentRemove))
	mux.HandleFunc("GET /api/students/{id}", authed(s.handleStudentDetail)) // o'quvchi faqat o'zini ko'radi

	// Testlar (O'qituvchi)
	mux.HandleFunc("GET /api/tests", authed(s.handleListTests))
	mux.HandleFunc("POST /api/tests", authed(s.handleCreateTest))
	mux.HandleFunc("DELETE /api/tests/{id}", authed(s.handleDeleteTest))
	mux.HandleFunc("POST /api/tests/{id}/start", authed(s.handleStartTestNow))
	mux.HandleFunc("POST /api/tests/{id}/extend", authed(s.handleExtendTest))
	mux.HandleFunc("POST /api/tests/{id}/finish", authed(s.handleFinishTest))
	mux.HandleFunc("POST /api/tests/{id}/library", authed(s.handleSetLibrary))

	// Jonli musobaqa (SSE)
	mux.HandleFunc("GET /api/tests/{id}/live/stream", authed(s.handleLiveStream))
	mux.HandleFunc("POST /api/tests/{id}/live/answer", authed(s.handleLiveAnswer))
	mux.HandleFunc("POST /api/tests/{id}/live/next", authed(s.handleLiveNext))

	// Guruh kutubxonasi: mashq (reytingga ta'sir qilmaydi)
	// Kurslar (course.go)
	mux.HandleFunc("GET /api/courses", authed(s.handleMyCourses))
	mux.HandleFunc("GET /api/groups/{id}/courses", authed(s.handleGroupCourses))
	mux.HandleFunc("POST /api/groups/{id}/courses", authed(s.handleCreateCourse))
	mux.HandleFunc("GET /api/courses/{id}", authed(s.handleGetCourse))
	mux.HandleFunc("PUT /api/courses/{id}", authed(s.handleSaveCourse))
	mux.HandleFunc("DELETE /api/courses/{id}", authed(s.handleDeleteCourse))
	mux.HandleFunc("POST /api/courses/{id}/publish", authed(s.handlePublishCourse))
	mux.HandleFunc("POST /api/courses/{id}/grant", authed(s.handleCourseGrant))
	mux.HandleFunc("POST /api/courses/{id}/steps/add", authed(s.handleCourseAddSteps))
	mux.HandleFunc("GET /api/courses/{id}/sources", authed(s.handleCourseSources))
	mux.HandleFunc("POST /api/groups/{id}/courses/sample", authed(s.handleSampleCourse))
	mux.HandleFunc("GET /api/groups/{id}/materials", authed(s.handleMaterials))
	mux.HandleFunc("GET /api/teacher/courses", authed(s.handleTeacherCourses))
	mux.HandleFunc("POST /api/courses/{id}/steps/{sid}/read", authed(s.handleCourseRead))

	mux.HandleFunc("GET /api/tests/{id}/practice", authed(s.handleGetPractice))
	mux.HandleFunc("POST /api/tests/{id}/practice", authed(s.handlePracticeSubmit))

	// Jonli Radar va Rentgen Tahlili
	mux.HandleFunc("GET /api/tests/{id}/radar", authed(s.handleRadar))
	mux.HandleFunc("GET /api/tests/{id}/results", authed(s.handleTestResults))
	mux.HandleFunc("GET /api/tests/{id}/results.csv", authed(s.handleTestResultsCSV))
	mux.HandleFunc("POST /api/tests/{id}/results/send", authed(s.handleSendResultsCSV))

	// Flesh-kartalar: o'rganish tahlili
	mux.HandleFunc("POST /api/tests/{id}/cards/progress", authed(s.handleCardsProgress))
	mux.HandleFunc("GET /api/tests/{id}/cards/stats", authed(s.handleCardsStats))

	// Imtihon ishlash (O'quvchi)
	mux.HandleFunc("GET /api/tests/{id}/exam", authed(s.handleGetExam))
	mux.HandleFunc("GET /api/tests/{id}/exam-report", authed(s.handleExamReport))
	mux.HandleFunc("POST /api/tests/{id}/rasch", authed(s.handleRecalibrate))
	mux.HandleFunc("POST /api/tests/{id}/sat-route", authed(s.handleSATRoute))
	mux.HandleFunc("POST /api/tests/{id}/speaking/{sid}/send", authed(s.handleSpeakingSend))
	mux.HandleFunc("GET /api/tests/{id}/essays/{sid}", authed(s.handleExamEssays))
	mux.HandleFunc("POST /api/tests/{id}/exam-grade", authed(s.handleExamGrade))
	mux.HandleFunc("GET /api/exam/templates", authed(s.handleExamTemplates))
	mux.HandleFunc("GET /api/catalog", authed(s.handleCatalog))
	mux.HandleFunc("GET /api/rating/regions", authed(s.handleRegions))
	mux.HandleFunc("POST /api/groups/{id}/region", authed(s.handleGroupRegion))
	mux.HandleFunc("GET /api/admin/rating-channel", s.platformAdmin(s.handleRatingChannel))
	mux.HandleFunc("POST /api/admin/rating-channel", s.platformAdmin(s.handleSetRatingChannel))
	mux.HandleFunc("POST /api/admin/rating-channel/post", s.platformAdmin(s.handlePostRatingChannel))
	mux.HandleFunc("GET /api/profile", authed(s.handleGetProfile))
	mux.HandleFunc("POST /api/profile", authed(s.handleSaveProfile))
	// Ochiq profil sahifasi (HTML, tizimga kirishsiz)
	mux.HandleFunc("GET /api/p/{slug}", s.handlePublicProfile)
	mux.HandleFunc("GET /api/catalog/{id}", authed(s.handleCatalogItem))
	mux.HandleFunc("POST /api/media", authed(s.handleUploadMedia))
	mux.HandleFunc("GET /api/media/{name}", s.handleGetMedia)
	// O'sish (growth.go): taklif, do'stni guruhga chaqirish, natijani ulashish
	mux.HandleFunc("GET /api/referral", authed(s.handleReferral))
	mux.HandleFunc("POST /api/referral/claim", authed(s.handleReferralClaim))
	mux.HandleFunc("POST /api/referral/redeem", authed(s.handleReferralRedeem))
	mux.HandleFunc("POST /api/groups/{id}/friend-link", authed(s.handleFriendLink))
	mux.HandleFunc("POST /api/share/image", authed(s.handleShareImage))
	mux.HandleFunc("POST /api/tests/{id}/shareable", authed(s.handleSetShareable))
	mux.HandleFunc("POST /api/tests/{id}/challenge", authed(s.handleCreateChallenge))
	mux.HandleFunc("GET /api/challenges/{code}", authed(s.handleGetChallenge))
	mux.HandleFunc("POST /api/challenges/{code}", authed(s.handleSubmitChallenge))
	mux.HandleFunc("POST /api/tests/{id}/progress", authed(s.handleExamProgress))
	mux.HandleFunc("POST /api/tests/{id}/submit", authed(s.handleExamSubmit))

	// Reyting va AI Skaner
	mux.HandleFunc("GET /api/rating", authed(s.handleRating))
	mux.HandleFunc("POST /api/ai/scan", admin(s.handleAiScan))

	// Obuna (o'qituvchi) — billing.go
	mux.HandleFunc("GET /api/billing", admin(s.handleGetBilling))
	mux.HandleFunc("POST /api/billing/trial", admin(s.handleStartTrial))
	mux.HandleFunc("POST /api/billing/order", admin(s.handleCreateOrder))
	// Kartaga qo'lda to'lov: chek yuklash, platforma admini tasdiqlaydi (cardpay.go)
	mux.HandleFunc("POST /api/billing/orders/{id}/receipt", authed(s.handleOrderReceipt))
	mux.HandleFunc("GET /api/billing/orders/{id}/receipt", authed(s.handleReceiptImage))
	mux.HandleFunc("GET /api/admin/payments", s.platformAdmin(s.handleAdminPayments))
	mux.HandleFunc("POST /api/admin/payments/{id}/approve", s.platformAdmin(s.handleAdminDecide(true)))
	mux.HandleFunc("POST /api/admin/payments/{id}/reject", s.platformAdmin(s.handleAdminDecide(false)))
	mux.HandleFunc("POST /api/billing/orders/{id}/demo-pay", s.devOnly(admin(s.handleDemoPay)))

	// To'lov tizimlari serverdan-serverga (auth'siz; imzo/kalit handler ichida tekshiriladi)
	mux.HandleFunc("POST /api/pay/payme", s.handlePayme)
	mux.HandleFunc("POST /api/pay/click/prepare", s.handleClick(false))
	mux.HandleFunc("POST /api/pay/click/complete", s.handleClick(true))

	// O'quv markaz (5-etap) — center.go; rol (ega/admin/o'qituvchi) handler ichida
	mux.HandleFunc("GET /api/centers", authed(s.handleListCenters))
	mux.HandleFunc("POST /api/centers", authed(s.handleCreateCenter))
	mux.HandleFunc("GET /api/centers/{id}", authed(s.handleGetCenter))
	mux.HandleFunc("POST /api/centers/{id}/groups", authed(s.handleLinkCenterGroup))
	mux.HandleFunc("DELETE /api/centers/{id}/groups/{gid}", authed(s.handleUnlinkCenterGroup))
	mux.HandleFunc("GET /api/centers/{id}/overview", authed(s.handleCenterOverview))
	mux.HandleFunc("GET /api/centers/{id}/crm", authed(s.handleGetCRM))
	mux.HandleFunc("POST /api/centers/{id}/crm/settings", authed(s.handleCRMSettings))
	mux.HandleFunc("POST /api/centers/{id}/crm/fees", authed(s.handleCRMFee))
	mux.HandleFunc("GET /api/centers/{id}/crm/students/{sid}", authed(s.handleCRMStudentLedger))
	mux.HandleFunc("POST /api/centers/{id}/crm/students/{sid}", authed(s.handleCRMStudent))
	mux.HandleFunc("POST /api/centers/{id}/crm/payments", authed(s.handleCRMPayment))
	mux.HandleFunc("POST /api/centers/{id}/crm/payments/{pid}/cancel", authed(s.handleCRMCancelPayment))
	mux.HandleFunc("POST /api/centers/{id}/crm/charges", authed(s.handleCRMCharge))
	mux.HandleFunc("POST /api/centers/{id}/crm/remind", authed(s.handleCRMRemind))
	mux.HandleFunc("GET /api/centers/{id}/attendance", authed(s.handleAttendanceDay))
	mux.HandleFunc("GET /api/centers/{id}/attendance/{lid}/{date}", authed(s.handleGetAttSheet))
	mux.HandleFunc("POST /api/centers/{id}/attendance/{lid}/{date}", authed(s.handleSaveAttSheet))
	mux.HandleFunc("GET /api/me/checkin", authed(s.handleMyCheckins))
	mux.HandleFunc("POST /api/checkin", authed(s.handleCheckin))
	mux.HandleFunc("POST /api/centers/{id}/groups/{gid}/teacher", authed(s.handleSetGroupTeacher))
	mux.HandleFunc("POST /api/centers/{id}/announce", authed(s.handleCenterAnnounce))
	mux.HandleFunc("POST /api/centers/{id}/subjects", authed(s.handleSetTeacherSubject))
	mux.HandleFunc("GET /api/centers/{id}/students/{sid}", authed(s.handleCenterStudent))
	mux.HandleFunc("POST /api/centers/{id}/invite", authed(s.handleCenterInvite))
	mux.HandleFunc("POST /api/centers/{id}/students/{sid}/remove", authed(s.handleCenterRemove))
	mux.HandleFunc("GET /api/centers/{id}/schedule", authed(s.handleGetSchedule))
	mux.HandleFunc("POST /api/centers/{id}/lessons", authed(s.handleSaveLesson))
	mux.HandleFunc("PUT /api/centers/{id}/lessons/{lid}", authed(s.handleSaveLesson))
	mux.HandleFunc("DELETE /api/centers/{id}/lessons/{lid}", authed(s.handleDeleteLesson))
	mux.HandleFunc("POST /api/centers/{id}/lessons/{lid}/cancel", authed(s.handleCancelLesson))
	mux.HandleFunc("POST /api/centers/{id}/remind", authed(s.handleSetRemind))
	mux.HandleFunc("POST /api/centers/{id}/league", authed(s.handleCenterLeague))
	mux.HandleFunc("GET /api/centers/{id}/billing", authed(s.handleCenterBilling))
	mux.HandleFunc("POST /api/centers/{id}/billing/order", authed(s.handleCenterOrder))

	// Demo & Telegram Webhook
	mux.HandleFunc("GET /api/demo/telegram-logs", s.devOnly(admin(s.handleDemoLogs))) // barcha guruh va shaxsiy xabarlar — faqat lokal
	mux.HandleFunc("POST /api/demo/ask", s.devOnly(authed(s.handleDemoAsk)))
	mux.HandleFunc("POST /api/demo/reset", s.devOnly(admin(s.handleDemoReset)))
	mux.HandleFunc("POST /api/telegram/webhook", s.webhookAuth(s.handleTelegramWebhook))
	return corsMiddleware(mux)
}
