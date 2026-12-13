package main

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

func at(day string, hour int) time.Time {
	t, _ := time.ParseInLocation("2006-01-02", day, uzTime)
	return t.Add(time.Duration(hour) * time.Hour)
}

func TestLevels(t *testing.T) {
	for xp, want := range map[int]int{0: 1, 99: 1, 100: 2, 299: 2, 300: 3, 1000: 5, 4500: 10} {
		if got := levelOf(xp); got != want {
			t.Errorf("xp=%d: %d, kutilgan %d", xp, got, want)
		}
	}
	if levelTitle(1) != "Yangi boshlovchi" || levelTitle(31) != "Afsona" {
		t.Fatal("daraja nomi")
	}
}

func TestStreakFreezeAndBadges(t *testing.T) {
	st := mustStore(t, false)
	st.mu.Lock()
	defer st.mu.Unlock()
	st.Data.Gamers = map[string]*Gamer{}
	ev := func(day string, pct int) *Gains {
		return st.awardLocked("s1", GameEvent{Kind: "test", Subject: "Matematika", Pct: pct, PrevPct: -1, At: at(day, 15)})
	}
	g1 := ev("2026-12-01", 100)
	if g1.Streak != 1 || !hasBadge(g1, "tests_1") || !hasBadge(g1, "perfect_1") {
		t.Fatalf("birinchi kun: %+v", g1)
	}
	// Bir kunda ikkinchi faoliyat — seriya o'zgarmaydi, kunlik bonus yo'q
	if g := ev("2026-12-01", 50); g.Streak != 1 || g.StreakUp {
		t.Fatalf("shu kun: %+v", g)
	}
	for _, d := range []string{"02", "03", "04", "05", "06", "07"} {
		ev("2026-12-"+d, 70)
	}
	gm := st.Data.Gamers["s1"]
	if gm.Streak != 7 || gm.Freezes != 1 || gm.Badges["streak_7"] == 0 || gm.Badges["streak_3"] == 0 {
		t.Fatalf("7 kun: streak=%d freezes=%d badges=%v", gm.Streak, gm.Freezes, gm.Badges)
	}
	// 1 kun o'tkazib yuborildi — muzlatish saqlaydi
	g := ev("2026-12-09", 80)
	if g.Streak != 8 || !g.FreezeUsed || gm.Freezes != 0 || !hasBadge(g, "freeze_1") {
		t.Fatalf("muzlatish: %+v freezes=%d", g, gm.Freezes)
	}
	// 3 kun o'tkazildi, muzlatish yo'q — seriya uziladi
	if g := ev("2026-12-13", 80); g.Streak != 1 {
		t.Fatalf("uzilish: %+v", g)
	}
	if gm.BestStreak != 8 {
		t.Fatalf("eng uzun: %d", gm.BestStreak)
	}
	// 8+ kunlik tanaffus — qaytish nishoni
	if g := ev("2026-12-25", 80); !hasBadge(g, "comeback") {
		t.Fatalf("qaytish: %+v", g)
	}
	// Profil: 28 kunlik kalendar, nishon jarayoni
	p := st.gameProfileLocked("s1", at("2026-12-25", 18))
	if len(p.Days) != 28 || p.Days[27] != "on" || !p.Today || p.Earned == 0 {
		t.Fatalf("profil: %+v", p)
	}
	found := false
	for _, b := range p.Badges {
		if b.ID == "tests_25" {
			found = b.Progress == 11 && b.At == 0
		}
	}
	if !found {
		t.Fatal("tests_25 jarayoni noto'g'ri")
	}
}

func hasBadge(g *Gains, id string) bool {
	for _, b := range g.Badges {
		if b.ID == id {
			return true
		}
	}
	return false
}

func TestSubmitGivesGameAndLeague(t *testing.T) {
	srv, h := newTestServer(t)
	_ = h
	h2 := srv.routes()
	sid := firstMemberOnlyOf(srv, "g1")
	// Demo backfill: o'quvchilar natijalaridan XP to'plangan
	srv.store.mu.RLock()
	n := len(srv.store.Data.Gamers)
	srv.store.mu.RUnlock()
	if n == 0 {
		t.Fatal("backfill ishlamadi")
	}
	c, b := do(t, h2, student(sid), "GET", "/api/me/game", nil)
	if c != http.StatusOK || b["profile"] == nil {
		t.Fatalf("me/game: %d %v", c, b)
	}
	c, b = do(t, h2, student(sid), "GET", "/api/groups/g1/league", nil)
	if c != http.StatusOK || b["week"] == nil || b["goal"].(float64) <= 0 {
		t.Fatalf("liga: %d %v", c, b)
	}
	if c, _ := do(t, h2, student("begona"), "GET", "/api/groups/g1/league", nil); c != http.StatusForbidden {
		t.Fatalf("begona liga: %d", c)
	}
	// Mashq XP beradi
	srv.store.mu.Lock()
	before := srv.store.gamerLocked(sid).XP
	g := srv.store.awardLocked(sid, GameEvent{Kind: "practice", Pct: 90, Groups: []string{"g1"}})
	wk := weekKey(time.Now())
	week := srv.store.Data.Gamers[sid].WeekXP[wk+"|g1"]
	srv.store.mu.Unlock()
	if g.XP <= 0 || g.Total != before+g.XP || week <= 0 {
		t.Fatalf("mashq: %+v before=%d week=%d", g, before, week)
	}
	// Maqsad va haftalik yakun
	srv.store.mu.Lock()
	for i := range srv.store.Data.Groups {
		if srv.store.Data.Groups[i].ID == "g1" {
			srv.store.Data.Groups[i].WeekGoal = 1
		}
	}
	srv.store.mu.Unlock()
	logs := len(srv.store.Data.TgLogs)
	// Shu haftaning jumasi: yakshanba 20:00 dan keyin liga va viloyat xabarlari ham qo'shilib, tartib o'zgaradi
	srv.gameTick(weekEnd(time.Now()).Add(-60 * time.Hour))
	if len(srv.store.Data.TgLogs) <= logs || !strings.Contains(srv.store.Data.TgLogs[0].Text, "maqsadiga yetdi") {
		t.Fatalf("maqsad xabari yo'q: %v", srv.store.Data.TgLogs[0].Text)
	}
	// Yakshanba 20:30 — liga yakuni bir marta
	sun := weekEnd(time.Now()).Add(30 * time.Minute)
	srv.store.mu.Lock()
	srv.store.Data.Gamers[sid].WeekXP[weekKey(sun)+"|g1"] += 50
	srv.store.mu.Unlock()
	logs = len(srv.store.Data.TgLogs)
	srv.gameTick(sun)
	if len(srv.store.Data.TgLogs) <= logs {
		t.Fatal("liga yakuni e'lon qilinmadi")
	}
	logs = len(srv.store.Data.TgLogs)
	srv.gameTick(sun.Add(time.Minute))
	if len(srv.store.Data.TgLogs) != logs {
		t.Fatal("liga yakuni ikki marta")
	}
}

func TestWeekKeyAndEnd(t *testing.T) {
	mon := at("2026-12-07", 10) // dushanba
	end := weekEnd(mon)
	if end.In(uzTime).Weekday() != time.Sunday || end.In(uzTime).Hour() != 20 || weekKey(mon) != weekKey(end) {
		t.Fatalf("hafta oxiri: %v %s %s", end, weekKey(mon), weekKey(end))
	}
}

func TestLeagueHidesForeignGroups(t *testing.T) {
	srv, _ := newTestServer(t)
	srv.store.mu.Lock()
	defer srv.store.mu.Unlock()
	// g3 (markazda emas) va g1 bir fanda bo'lsa — g1 ligasida g3 nomi yashirin
	g1, _ := srv.store.groupLocked("g1")
	for i := range srv.store.Data.Groups {
		if srv.store.Data.Groups[i].ID == "g3" {
			srv.store.Data.Groups[i].Subject = g1.Subject
		}
	}
	gm := srv.store.gamerLocked("zz")
	gm.WeekXP[weekKey(time.Now())+"|g3"] = 500
	lg, _ := srv.store.groupLeagueLocked("g1", time.Now())
	for _, r := range lg.Subject {
		if r.Group.ID == "g3" || strings.Contains(r.Group.Name, "g3") {
			t.Fatalf("begona guruh oshkor: %+v", r.Group)
		}
	}
	found := false
	for _, r := range lg.Subject {
		found = found || (r.XP == 500 && strings.Contains(r.Group.Name, "#"))
	}
	if !found {
		t.Fatalf("yashirin guruh ro'yxatda yo'q: %+v", lg.Subject)
	}
}

func TestLeagueShowsPublicCenterName(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	srv.store.mu.Lock()
	g1, _ := srv.store.groupLocked("g1")
	for i := range srv.store.Data.Groups {
		if id := srv.store.Data.Groups[i].ID; id == "g3" || id == "g6" {
			srv.store.Data.Groups[i].Subject = g1.Subject
		}
	}
	srv.store.Data.Centers["c9"] = &Center{ID: "c9", Name: "Kelajak akademiyasi", OwnerID: "boshqa",
		Groups: []CenterGroup{{GroupID: "g3"}, {GroupID: "g6"}}}
	gm := srv.store.gamerLocked("zz")
	gm.WeekXP[weekKey(time.Now())+"|g3"] = 500
	gm.WeekXP[weekKey(time.Now())+"|g6"] = 300
	lg, _ := srv.store.groupLeagueLocked("g1", time.Now())
	for _, r := range lg.Subject {
		if strings.Contains(r.Group.Name, "Kelajak") {
			t.Fatalf("ruxsatsiz markaz nomi ko'rindi: %+v", r)
		}
	}
	srv.store.Data.Centers["c9"].LeaguePublic = true
	lg, _ = srv.store.groupLeagueLocked("g1", time.Now())
	names := []string{}
	for _, r := range lg.Subject {
		if r.Center == "Kelajak akademiyasi" {
			names = append(names, r.Group.Name)
			if r.Group.ID == "g3" || r.Group.ID == "g6" {
				t.Fatalf("guruh ID oshkor: %+v", r.Group)
			}
		}
	}
	srv.store.mu.Unlock()
	want := "Kelajak akademiyasi · " + g1.Subject
	if len(names) != 2 || names[0] != want || names[1] != want+" #2" {
		t.Fatalf("nomlar: %v", names)
	}
	// Sozlama: markaz egasi yoqadi/o'chiradi
	if c, b := do(t, h, teacher, "POST", "/api/centers/c1/league", map[string]bool{"public": true}); c != 200 || b["public"] != true {
		t.Fatalf("league setting: %d %v", c, b)
	}
	if !srv.store.Data.Centers["c1"].LeaguePublic {
		t.Fatal("saqlanmadi")
	}
	if c, _ := do(t, h, student("s5"), "POST", "/api/centers/c1/league", map[string]bool{"public": false}); c == 200 {
		t.Fatal("o'quvchi o'zgartira olmasligi kerak")
	}
}
