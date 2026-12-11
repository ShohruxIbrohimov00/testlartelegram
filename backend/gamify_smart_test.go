package main

import (
	"testing"
	"time"
)

func TestSmartBadges(t *testing.T) {
	st := mustStore(t, false)
	at := time.Date(2026, 3, 21, 10, 0, 0, 0, uzTime) // Navro'z, shanba
	sid := "s1"
	has := func(id string) bool { _, ok := st.Data.Gamers[sid].Badges[id]; return ok }
	prev := -1
	for i, p := range []int{50, 60, 70, 85, 90, 95} {
		st.awardLocked(sid, GameEvent{Kind: "test", Subject: "Fizika", Pct: p, PrevPct: prev, At: at.Add(time.Duration(i) * time.Minute)})
		prev = p
	}
	if !has("rise_5") || !has("navruz") {
		t.Fatalf("rise/navruz: %v", st.Data.Gamers[sid].Badges)
	}
	if st.Data.Gamers[sid].C["run80Best"] != 3 {
		t.Fatalf("run80: %v", st.Data.Gamers[sid].C)
	}
	sat := 1420.0
	st.awardLocked(sid, GameEvent{Kind: "test", Pct: 89, PrevPct: prev, At: at, Exam: &ExamScore{Format: FmtSAT, Score: &sat, Parts: []ExamPart{{Route: "hard"}}}})
	band := 7.0
	st.awardLocked(sid, GameEvent{Kind: "test", Pct: 78, PrevPct: 89, At: at, Exam: &ExamScore{Format: FmtIELTS, Score: &band}})
	if !has("sat_1400") || !has("sat_hard") || has("sat_1500") || !has("ielts_7") || has("ielts_8") {
		t.Fatalf("imtihon: %v", st.Data.Gamers[sid].Badges)
	}
	// To'liq hafta: dushanba–yakshanba (2026-03-23 .. 03-29)
	mon := time.Date(2026, 3, 23, 12, 0, 0, 0, uzTime)
	for d := 0; d < 7; d++ {
		st.awardLocked(sid, GameEvent{Kind: "practice", Pct: 70, At: mon.AddDate(0, 0, d)})
	}
	if !has("fullweek_1") {
		t.Fatalf("to'liq hafta: %v", st.Data.Gamers[sid].C)
	}
}
