package main

import (
	"strings"
	"testing"
	"time"
)

func TestRegionalReport(t *testing.T) {
	srv, h := newTestServer(t)
	st := srv.store
	now := time.Now()
	wk := weekKey(now)

	st.mu.Lock()
	for i := range st.Data.Groups {
		st.Data.Groups[i].Region, st.Data.Groups[i].RegionRating = "", false
	}
	for _, gm := range st.Data.Gamers {
		gm.WeekXP = nil
	}
	st.Data.Groups[0].Region, st.Data.Groups[0].RegionRating = "samarqand", true
	g0 := st.Data.Groups[0].ID
	// Shu guruhning 4 ta a'zosiga XP
	n := 0
	for sid, m := range st.Data.Memberships {
		if m[g0] != MemberMember || n == 4 {
			continue
		}
		gm := st.Data.Gamers[sid]
		if gm == nil {
			gm = &Gamer{StudentID: sid}
			st.Data.Gamers[sid] = gm
		}
		gm.WeekXP = map[string]int{wk + "|" + g0: 100 * (n + 1)}
		n++
	}
	// Rozilik berilmagan guruh hisoblanmaydi
	st.Data.Groups[1].Region = "buxoro"
	rep := st.regionalLocked(now, "")
	st.mu.Unlock()

	if n < regionMinActive {
		t.Skip("demo guruhda a'zo kam")
	}
	if len(rep.Regions) != 1 || rep.Regions[0].Code != "samarqand" || rep.Regions[0].Active != n {
		t.Fatalf("viloyatlar: %+v", rep.Regions)
	}
	if len(rep.Stars) != n || rep.Stars[0].XP != 100*n || rep.Stars[0].Rank != 1 {
		t.Fatalf("yulduzlar: %+v", rep.Stars)
	}
	txt := rep.channelText()
	if !strings.Contains(txt, "Samarqand") || !strings.Contains(txt, "🥇") {
		t.Fatalf("matn: %s", txt)
	}
	// Guruh viloyatini faqat admin o'zgartiradi
	if c, _ := do(t, h, teacher, "POST", "/api/groups/"+g0+"/region", map[string]any{"region": "xorazm", "on": true}); c != 200 {
		t.Fatalf("admin: %d", c)
	}
	sid := firstMemberOnlyOf(srv, g0)
	if c, _ := do(t, h, student(sid), "POST", "/api/groups/"+g0+"/region", map[string]any{"region": "xorazm", "on": true}); c != 403 {
		t.Fatalf("o'quvchi: %d", c)
	}
	if c, _ := do(t, h, teacher, "POST", "/api/groups/"+g0+"/region", map[string]any{"region": "yoq", "on": true}); c != 400 {
		t.Fatalf("noto'g'ri viloyat: %d", c)
	}
}

func TestMaskName(t *testing.T) {
	for in, want := range map[string]string{"Aziz Rahimov": "Aziz R.", "Laylo": "Laylo", "": "O'quvchi", "Ali Ostonov Qo'shimcha": "Ali O."} {
		if got := maskName(in); got != want {
			t.Fatalf("%q -> %q", in, got)
		}
	}
}
