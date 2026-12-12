package main

import (
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const dayMs = int64(86400000)

func growthStore(t *testing.T) *Store {
	st := mustStore(t, true)
	st.Data.Refs = map[string]*RefAccount{}
	st.Data.Groups = append(st.Data.Groups,
		Group{ID: "gA", Name: "A guruhi"}, Group{ID: "gB", Name: "B guruhi"})
	return st
}

func TestRefStartCode(t *testing.T) {
	cases := map[string]string{
		"/start ref_abc234":         "abc234",
		"/start@TestAI_bot ref_x2y": "x2y",
		"/start p_123":              "",
		"/start":                    "",
		"salom ref_abc":             "",
	}
	for in, want := range cases {
		if got := refStartCode(in); got != want {
			t.Errorf("%q: %q, kutilgan %q", in, got, want)
		}
	}
	if got := botBase("https://t.me/TestAI_exambot/app", ""); got != "https://t.me/TestAI_exambot" {
		t.Fatal(got)
	}
}

func TestTeacherReferralRewards(t *testing.T) {
	st := growthStore(t)
	now := time.Now().UnixMilli()
	st.mu.Lock()
	defer st.mu.Unlock()
	// A — faol obunali o'qituvchi (gA admini), B — yangi o'qituvchi (gB admini)
	st.Data.Memberships["tA"] = map[string]MemberStatus{"gA": MemberAdmin}
	st.Data.Memberships["tB"] = map[string]MemberStatus{"gB": MemberAdmin}
	st.Data.Subscriptions["tA"] = &Subscription{OwnerID: "tA", Plan: PlanTeacher, Until: now + 10*dayMs, GroupIDs: []string{"gA"}}
	code := st.refLocked("tA").Code
	if len(code) != 6 {
		t.Fatalf("kod: %q", code)
	}
	if _, msg := st.claimRefLocked("tA", code, "app", now); msg == "" {
		t.Fatal("o'zini o'zi taklif qila olmasligi kerak")
	}
	if owner, msg := st.claimRefLocked("tB", strings.ToUpper(code), "app", now); owner == nil || msg != "" {
		t.Fatalf("claim: %v %q", owner, msg)
	}
	if _, msg := st.claimRefLocked("tB", code, "app", now); msg == "" {
		t.Fatal("ikkinchi marta claim bo'lmasligi kerak")
	}
	if _, msg := st.claimRefLocked("tA", st.refLocked("tB").Code, "app", now); msg == "" {
		t.Fatal("bir-birini taklif qilish mumkin emas")
	}

	// Bepul hafta taklif bilan ham 7 kun
	sub := st.startTrialLocked(Identity{StudentID: "tB"}, "gB", now)
	if got := (sub.Until - now) / dayMs; got != trialDays {
		t.Fatalf("sinov %d kun", got)
	}

	// Faollashuv: B guruhidagi testni 5 o'quvchi topshirdi — A ga kun berilmaydi
	test := &Test{ID: "x1", GroupIDs: []string{"gB"}, Status: StatusActive}
	untilA := st.Data.Subscriptions["tA"].Until
	for n := 1; n <= 6; n++ {
		st.onSubmitGrowthLocked(test, "sX", n, now)
	}
	st.onSubmitGrowthLocked(test, "sX", refActivateMin, now)
	if got := (st.Data.Subscriptions["tA"].Until - untilA) / dayMs; got != refActivateDays {
		t.Fatalf("faollashuv: +%d kun, kutilgan %d", got, refActivateDays)
	}

	// Birinchi to'lov — A ga +7 kun; ikkinchisi — yo'q
	st.activateOrderLocked(&Order{ID: "o1", OwnerID: "tB", Plan: PlanCourse, GroupIDs: []string{"gB"}, Amount: 100000}, now)
	st.activateOrderLocked(&Order{ID: "o2", OwnerID: "tB", Plan: PlanCourse, GroupIDs: []string{"gB"}, Amount: 100000}, now)
	if got := (st.Data.Subscriptions["tA"].Until - untilA) / dayMs; got != refActivateDays+refPaidDays {
		t.Fatalf("to'lovdan keyin +%d kun", got)
	}
	if len(st.growthOut) < 2 {
		t.Fatalf("xabarlar: %d", len(st.growthOut))
	}
}

func TestReferralBankAndCap(t *testing.T) {
	st := growthStore(t)
	now := time.Now().UnixMilli()
	st.mu.Lock()
	defer st.mu.Unlock()
	st.Data.Memberships["tA"] = map[string]MemberStatus{"gA": MemberAdmin}
	// Obuna yo'q — bankka
	if got := st.grantDaysLocked("tA", 30, "x", "paid", now); got != 30 || st.Data.Refs["tA"].Bank != 30 {
		t.Fatalf("bank: %d %d", got, st.Data.Refs["tA"].Bank)
	}
	// Yillik chegara
	st.grantDaysLocked("tA", 300, "x", "paid", now)
	if got := st.grantDaysLocked("tA", 100, "x", "paid", now); got != refYearCapDays-330 {
		t.Fatalf("chegara: %d", got)
	}
	// Sinovda bank ishlatiladi
	sub := st.startTrialLocked(Identity{StudentID: "tA"}, "gA", now)
	if got := (sub.Until - now) / dayMs; got != trialDays+int64(refYearCapDays) {
		t.Fatalf("sinov+bank: %d", got)
	}
	if st.Data.Refs["tA"].Bank != 0 {
		t.Fatal("bank bo'shashi kerak")
	}
}

func TestStudentReferrerGetsXP(t *testing.T) {
	st := growthStore(t)
	now := time.Now().UnixMilli()
	st.mu.Lock()
	defer st.mu.Unlock()
	st.Data.Memberships["tB"] = map[string]MemberStatus{"gB": MemberAdmin}
	stu := "sOnly"
	st.Data.Memberships[stu] = map[string]MemberStatus{"gA": MemberMember}
	if _, msg := st.claimRefLocked("tB", st.refLocked(stu).Code, "bot", now); msg != "" {
		t.Fatal(msg)
	}
	before := st.gamerLocked(stu).XP
	st.onSubmitGrowthLocked(&Test{ID: "x", GroupIDs: []string{"gB"}, Status: StatusActive}, "z", refActivateMin, now)
	g := st.gamerLocked(stu)
	if g.XP <= before+refStudentXP/2-1 {
		t.Fatalf("XP: %d -> %d", before, g.XP)
	}
	if _, ok := g.Badges["ref_teacher_1"]; !ok {
		t.Fatal("Targ'ibotchi nishoni berilmadi")
	}
}

func TestFriendInviteReward(t *testing.T) {
	srv, _ := newTestServer(t)
	st := srv.store
	inviter := firstMemberOnlyOf(srv, "g1")
	srv.onFriendJoin(0, TgUser{ID: 0}, inviter) // noto'g'ri — e'tiborsiz
	st.mu.Lock()
	j := st.refLocked("newbie")
	j.JoinedBy, j.JoinedGroup = inviter, "g1"
	xpI, xpJ := st.gamerLocked(inviter).XP, st.gamerLocked("newbie").XP
	other := &Test{ID: "o", GroupIDs: []string{"g2"}, Status: StatusActive}
	st.onSubmitGrowthLocked(other, "newbie", 1, time.Now().UnixMilli())
	if st.Data.Refs[inviter] != nil && st.Data.Refs[inviter].Friends != 0 {
		t.Fatal("boshqa guruh testi hisoblanmasligi kerak")
	}
	test := &Test{ID: "f", GroupIDs: []string{"g1"}, Status: StatusActive}
	st.onSubmitGrowthLocked(test, "newbie", 1, time.Now().UnixMilli())
	st.onSubmitGrowthLocked(test, "newbie", 2, time.Now().UnixMilli())
	if got := st.Data.Refs[inviter].Friends; got != 1 {
		t.Fatalf("do'stlar: %d", got)
	}
	if st.gamerLocked(inviter).XP < xpI+friendInviterXP || st.gamerLocked("newbie").XP != xpJ+friendJoinerXP {
		t.Fatal("XP berilmadi")
	}
	if _, ok := st.gamerLocked(inviter).Badges["friends_1"]; !ok {
		t.Fatal("Do'stona nishoni berilmadi")
	}
	st.mu.Unlock()
}

func TestReferralAPI(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.routes()
	sid := firstMemberOnlyOf(srv, "g1")
	code, v := do(t, h, student(sid), "GET", "/api/referral", nil)
	if code != 200 || v["code"] == "" {
		t.Fatalf("referral: %d %v", code, v)
	}
	groups, _ := v["groups"].([]any)
	if len(groups) != 1 {
		t.Fatalf("guruhlar: %v", v["groups"])
	}
	// Yopiq kurs guruhiga o'quvchi odam qo'sha olmaydi
	if code, _ := do(t, h, student(sid), "POST", "/api/groups/g1/friend-link", nil); code != 409 {
		t.Fatalf("kurs guruhiga havola berildi: %d", code)
	}
	srv.store.mu.Lock()
	clear(srv.store.Data.Courses)
	clear(srv.store.Data.Spaces)
	srv.store.mu.Unlock()
	code, l := do(t, h, student(sid), "POST", "/api/groups/g1/friend-link", nil)
	if code != 200 || !strings.HasPrefix(l["url"].(string), "https://t.me/+") {
		t.Fatalf("friend-link: %d %v", code, l)
	}
	_, l2 := do(t, h, student(sid), "POST", "/api/groups/g1/friend-link", nil)
	if l2["url"] != l["url"] {
		t.Fatal("havola keshlanishi kerak")
	}
	if code, _ := do(t, h, student(sid), "POST", "/api/groups/g3/friend-link", nil); code != 403 {
		t.Fatalf("a'zo bo'lmagan guruh: %d", code)
	}
	// Boshqa o'quvchi kod bilan claim — yangi o'qituvchi sifatida
	other := firstMemberOnlyOf(srv, "g2")
	code, c := do(t, h, student(other), "POST", "/api/referral/claim", map[string]string{"code": v["code"].(string)})
	if code != 200 || c["claimed"] != true || c["trialDays"].(float64) != trialDays {
		t.Fatalf("claim: %d %v", code, c)
	}
	if code, _ := do(t, h, student(other), "POST", "/api/referral/claim", map[string]string{"code": "zzzzzz"}); code != 404 {
		t.Fatalf("noto'g'ri kod: %d", code)
	}
	// Bank bo'sh — redeem rad etiladi
	if code, _ := do(t, h, teacher, "POST", "/api/referral/redeem", map[string]any{"groupIds": []string{"g1"}}); code != 400 {
		t.Fatalf("redeem: %d", code)
	}
}

func TestRefPersists(t *testing.T) {
	path := filepath.Join(t.TempDir(), "r.db")
	st, err := NewStore(path, false, "")
	if err != nil {
		t.Fatal(err)
	}
	st.mu.Lock()
	r := st.refLocked("u1")
	r.Bank = 12
	st.touch("ref", "u1")
	code := r.Code
	st.mu.Unlock()
	st.Close()
	st2, err := NewStore(path, false, "")
	if err != nil {
		t.Fatal(err)
	}
	defer st2.Close()
	if got := st2.Data.Refs["u1"]; got == nil || got.Code != code || got.Bank != 12 {
		t.Fatalf("qayta yuklash: %+v", got)
	}
}
