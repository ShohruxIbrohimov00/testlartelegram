package main

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"log"
	"math/big"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// 5-qadam (katta yangilanish): o'sish mexanizmlari.
//
//   O'qituvchi taklifi (referal) — har foydalanuvchida qisqa kod. Havolalar: Mini App (startapp=ref_KOD),
//     bot (start=ref_KOD) va "guruhga qo'shish" (startgroup=ref_KOD). Taklif qilingan yangi o'qituvchi:
//     bepul sinov 30 o'rniga 45 kun. Taklif qilgan: yangi o'qituvchi guruhida test 5+ o'quvchi topshirsa — +7 kun,
//     birinchi to'lov qilsa — +30 kun (o'qituvchi bo'lmasa — XP). Yiliga ko'pi bilan 365 kun.
//     Obuna faol bo'lsa kunlar darhol qo'shiladi, bo'lmasa "bank"da turadi (sinov/to'lovda yoki qo'lda ishlatiladi).
//   Do'stni guruhga taklif — o'quvchi o'z guruhining shaxsiy havolasini oladi (bot nomli havola yaratadi, "ref:sID").
//     Do'st shu havola bilan kirib, guruhda birinchi testini topshirsa: taklif qilganga +100 XP, do'stga +50 XP,
//     "Do'stlar" nishonlari.
//   Natijani ulashish — o'quvchi natija kartasi rasmini (frontend chizadi) Telegram hikoyasiga yoki chatga yuboradi;
//     rasm vaqtincha /api/media'da (3 kun), havola — taklif havolasi.
//   Guruhdagi yakuniy natija xabarida — "o'z guruhingizga qo'shing" havolasi (guruh obunasi egasining kodi bilan).

const (
	refPrefix         = "ref_"
	refTrialBonusDays = 15
	refActivateDays   = 7
	refPaidDays       = 30
	refYearCapDays    = 365
	refActivateMin    = 5 // shuncha o'quvchi topshirgan test — o'qituvchi "faollashdi"
	refStudentXP      = 300
	friendInviterXP   = 100
	friendJoinerXP    = 50
	friendStartXP     = 20 // yangi odam havola bilan botni ochdi (ko'pi bilan friendStartMax kishi uchun)
	friendStartMax    = 50
	friendLinkTTL     = 30 * 24 * time.Hour
	shareMaxBytes     = 3 << 20
	shareTTL          = 3 * 24 * time.Hour
	sharePerDay       = 20
)

type RefAccount struct {
	OwnerID string `json:"ownerId"`
	Code    string `json:"code"`
	// Kim taklif qilgan (OwnerID) va qayerdan: app | bot | group
	By   string `json:"by,omitempty"`
	ByAt int64  `json:"byAt,omitempty"`
	Via  string `json:"via,omitempty"`
	// Taklif qilganga mukofot berilgan vaqt: faollashuv, birinchi to'lov
	Activated int64 `json:"activated,omitempty"`
	Paid      int64 `json:"paid,omitempty"`
	// Bank — hali ishlatilmagan bonus kunlar; Earned — mukofotlar tarixi
	Bank   int         `json:"bank,omitempty"`
	Earned []RefReward `json:"earned,omitempty"`
	// Do'stni guruhga taklif: guruh -> shaxsiy havola; meni kim, qaysi guruhga taklif qilgan
	Links        map[string]RefLink `json:"links,omitempty"`
	JoinedBy     string             `json:"joinedBy,omitempty"`
	JoinedGroup  string             `json:"joinedGroup,omitempty"`
	JoinedAt     int64              `json:"joinedAt,omitempty"`
	JoinRewarded bool               `json:"joinRewarded,omitempty"`
	Friends      int                `json:"friends,omitempty"` // guruhga olib kelgan (test topshirgan) do'stlar
}

type RefLink struct {
	URL string `json:"url"`
	Exp int64  `json:"exp"`
}

type RefReward struct {
	At     int64  `json:"at"`
	Days   int    `json:"days,omitempty"`
	XP     int    `json:"xp,omitempty"`
	From   string `json:"from,omitempty"` // kim sabab (o'quvchi ID)
	Reason string `json:"reason"`         // trial | activated | paid | friend | redeem
}

func (r *RefAccount) clone() *RefAccount {
	c := *r
	c.Earned = append([]RefReward(nil), r.Earned...)
	c.Links = map[string]RefLink{}
	for k, v := range r.Links {
		c.Links[k] = v
	}
	return &c
}

// growthNote: store ichida (bot yo'q joyda) yig'iladi, growthTick yuboradi
type growthNote struct {
	SID, Text, BtnText, Path string
}

const refAlphabet = "abcdefghjkmnpqrstuvwxyz23456789"

func newRefCode() string {
	b := make([]byte, 6)
	for i := range b {
		n, _ := rand.Int(rand.Reader, big.NewInt(int64(len(refAlphabet))))
		b[i] = refAlphabet[n.Int64()]
	}
	return string(b)
}

// refLocked: foydalanuvchining taklif hisobi (bo'lmasa — yaratiladi)
func (st *Store) refLocked(sid string) *RefAccount {
	if r := st.Data.Refs[sid]; r != nil {
		return r
	}
	code := newRefCode()
	for st.refByCodeLocked(code) != nil {
		code = newRefCode()
	}
	r := &RefAccount{OwnerID: sid, Code: code}
	st.Data.Refs[sid] = r
	st.touch("ref", sid)
	return r
}

func (st *Store) refByCodeLocked(code string) *RefAccount {
	code = strings.ToLower(strings.TrimSpace(code))
	if code == "" {
		return nil
	}
	for _, r := range st.Data.Refs {
		if r.Code == code {
			return r
		}
	}
	return nil
}

// isTeacherLocked: biror guruhda admin yoki obunasi bor
func (st *Store) isTeacherLocked(sid string) bool {
	if st.Data.Subscriptions[sid] != nil || st.Data.Subscriptions[subKey(sid, true)] != nil {
		return true
	}
	for _, m := range st.Data.Memberships[sid] {
		if m == MemberAdmin {
			return true
		}
	}
	return false
}

func (st *Store) noteLocked(sid, text, btn, path string) {
	if sid == "" {
		return
	}
	st.growthOut = append(st.growthOut, growthNote{SID: sid, Text: text, BtnText: btn, Path: path})
}

// claimRefLocked: sid'ni kod egasi taklif qilgan deb belgilaydi. Faqat yangi o'qituvchi uchun:
// hali obunasi/sinovi bo'lmagan, avval boshqa kod bilan kelmagan, o'zini o'zi emas.
func (st *Store) claimRefLocked(sid, code, via string, now int64) (*RefAccount, string) {
	owner := st.refByCodeLocked(code)
	switch {
	case sid == "" || owner == nil:
		return nil, "Taklif kodi topilmadi"
	case owner.OwnerID == sid:
		return nil, "Bu sizning o'zingizning havolangiz"
	}
	me := st.refLocked(sid)
	switch {
	case me.By != "":
		return nil, "Siz avval taklif orqali kelgansiz"
	case owner.By == sid:
		return nil, "Bir-biringizni taklif qila olmaysiz"
	case st.Data.Subscriptions[sid] != nil || st.Data.Subscriptions[subKey(sid, true)] != nil:
		return nil, "Taklif faqat yangi o'qituvchilarga amal qiladi"
	}
	me.By, me.ByAt, me.Via = owner.OwnerID, now, via
	st.touch("ref", sid)
	name := st.personNameLocked(sid)
	if !st.isTeacherLocked(owner.OwnerID) {
		// O'quvchining taklifi: guruhga emas, botning o'ziga. Faqat hali test ishlamagan odam hisoblanadi.
		if g := st.Data.Gamers[sid]; me.JoinedBy == "" && (g == nil || g.XP == 0) {
			me.JoinedBy, me.JoinedGroup, me.JoinedAt = owner.OwnerID, "", now
			n := 0
			for _, x := range st.Data.Refs {
				if x.JoinedBy == owner.OwnerID {
					n++
				}
			}
			text := fmt.Sprintf("👋 %s sizning havolangiz orqali TestAI'ga qo'shildi!\n\nBirinchi testini topshirsa — sizga +%d XP.", name, friendInviterXP)
			if n <= friendStartMax {
				st.bonusXPLocked(owner.OwnerID, friendStartXP, "", time.UnixMilli(now))
				text = fmt.Sprintf("👋 %s sizning havolangiz orqali TestAI'ga qo'shildi — sizga +%d XP!\n\nBirinchi testini topshirsa, yana +%d XP.", name, friendStartXP, friendInviterXP)
			}
			st.noteLocked(owner.OwnerID, text, "🎁 Takliflarim", "invite")
		}
		return owner, ""
	}
	st.noteLocked(owner.OwnerID, fmt.Sprintf("👋 %s sizning havolangiz orqali TestAI'ga qo'shildi!\n\nGuruhida 5+ o'quvchi test topshirsa — sizga +%d kun, birinchi to'lovidan keyin — yana +%d kun.", name, refActivateDays, refPaidDays), "🎁 Takliflarim", "invite")
	return owner, ""
}

func (st *Store) personNameLocked(sid string) string {
	if s, ok := st.studentByID(sid); ok && s.Name != "" {
		return s.Name
	}
	return "Hamkasbingiz"
}

// earnedDaysLocked: so'nggi 365 kunda olingan bonus kunlar
func (r *RefAccount) earnedDays(now int64) int {
	n := 0
	for _, e := range r.Earned {
		if e.Reason != "redeem" && e.Days > 0 && now-e.At < int64(365*24*time.Hour/time.Millisecond) {
			n += e.Days
		}
	}
	return n
}

// grantDaysLocked: bonus kunlar. Obuna faol bo'lsa — darhol uzaytiriladi, bo'lmasa bankka.
// Yillik chegaradan oshgani kesiladi. Qo'shilgan kunlar soni qaytadi.
func (st *Store) grantDaysLocked(sid string, days int, from, reason string, now int64) int {
	r := st.refLocked(sid)
	if left := refYearCapDays - r.earnedDays(now); days > left {
		days = left
	}
	if days <= 0 {
		return 0
	}
	r.Earned = append(r.Earned, RefReward{At: now, Days: days, From: from, Reason: reason})
	if sub := st.Data.Subscriptions[sid]; sub.Active(now) {
		sub.Until += int64(days) * 86400000
		sub.Reminded = false
		st.touch("subscription", sub.Key())
	} else {
		r.Bank += days
	}
	st.touch("ref", sid)
	return days
}

// bonusXPLocked: seriyaga ta'sir qilmaydigan XP mukofoti (hisoblagich va nishonlar bilan)
func (st *Store) bonusXPLocked(sid string, xp int, counter string, now time.Time) {
	g := st.gamerLocked(sid)
	g.XP += xp
	if counter != "" {
		g.C[counter]++
	}
	for _, def := range gameBadges {
		if _, ok := g.Badges[def.ID]; ok {
			continue
		}
		if g.counterValue(def.Counter) >= def.Goal {
			g.Badges[def.ID] = now.UnixMilli()
			g.XP += tierXP[def.Tier]
		}
	}
	st.touch("gamer", sid)
}

// rewardReferrerLocked: taklif qilganga mukofot — o'qituvchiga kunlar, aks holda XP
func (st *Store) rewardReferrerLocked(r *RefAccount, days int, reason string, now int64) {
	owner := r.By
	who := st.personNameLocked(r.OwnerID)
	if st.isTeacherLocked(owner) {
		if got := st.grantDaysLocked(owner, days, r.OwnerID, reason, now); got > 0 {
			what := "guruhida o'quvchilar test topshirdi"
			if reason == "paid" {
				what = "obuna uchun to'lov qildi"
			}
			st.noteLocked(owner, fmt.Sprintf("🎁 %s %s — sizga +%d kun bepul obuna!", who, what, got), "🎁 Takliflarim", "invite")
		}
		return
	}
	xp := refStudentXP
	if reason == "activated" {
		xp = refStudentXP / 2
	}
	o := st.refLocked(owner)
	o.Earned = append(o.Earned, RefReward{At: now, XP: xp, From: r.OwnerID, Reason: reason})
	st.touch("ref", owner)
	st.bonusXPLocked(owner, xp, "refTeachers", time.UnixMilli(now))
	st.noteLocked(owner, fmt.Sprintf("🎁 Siz taklif qilgan o'qituvchi %s TestAI'dan foydalanmoqda — +%d XP!", who, xp), "🏅 Yutuqlarim", "achievements")
}

// onSubmitGrowthLocked: submitLocked'dan keyin — faollashuv va do'st taklifi mukofotlari
func (st *Store) onSubmitGrowthLocked(t *Test, sid string, rows int, now int64) {
	if t.Library || t.Status == StatusDraft {
		return
	}
	// 1) Yangi o'qituvchi faollashdi: test 5 o'quvchiga yetdi
	if rows == refActivateMin {
		for _, gid := range t.GroupIDs {
			for aid, ms := range st.Data.Memberships {
				if ms[gid] != MemberAdmin {
					continue
				}
				r := st.Data.Refs[aid]
				if r == nil || r.By == "" || r.Activated != 0 || st.Data.Memberships[r.By][gid] == MemberAdmin {
					continue // taklif qilgan o'zi shu guruh admini — hisoblanmaydi
				}
				r.Activated = now
				st.touch("ref", aid)
				st.rewardReferrerLocked(r, refActivateDays, "activated", now)
			}
		}
	}
	// 2) Do'st taklifi: guruhga havola bilan kirgan o'quvchining shu guruhdagi birinchi testi
	r := st.Data.Refs[sid]
	if r == nil || r.JoinedBy == "" || r.JoinRewarded || (r.JoinedGroup != "" && !containsStr(t.GroupIDs, r.JoinedGroup)) {
		return
	}
	st.rewardFriendLocked(r, sid, now)
}

// rewardFriendLocked: do'st birinchi testini topshirdi — ikkalasiga XP (bir marta)
func (st *Store) rewardFriendLocked(r *RefAccount, sid string, now int64) {
	r.JoinRewarded = true
	st.touch("ref", sid)
	inv := st.refLocked(r.JoinedBy)
	inv.Friends++
	inv.Earned = append(inv.Earned, RefReward{At: now, XP: friendInviterXP, From: sid, Reason: "friend"})
	st.touch("ref", r.JoinedBy)
	at := time.UnixMilli(now)
	st.bonusXPLocked(r.JoinedBy, friendInviterXP, "friends", at)
	st.bonusXPLocked(sid, friendJoinerXP, "", at)
	st.noteLocked(r.JoinedBy, fmt.Sprintf("🤝 Do'stingiz %s birinchi testini topshirdi — sizga +%d XP!", st.personNameLocked(sid), friendInviterXP), "🏅 Yutuqlarim", "achievements")
}

// applyBankLocked: sinov yoki to'lovda bankdagi kunlar obunaga qo'shiladi
func (st *Store) applyBankLocked(sid string, sub *Subscription) {
	r := st.Data.Refs[sid]
	if r == nil || r.Bank <= 0 || sub == nil || sub.Center {
		return
	}
	sub.Until += int64(r.Bank) * 86400000
	r.Bank = 0
	st.touch("ref", sid)
}

// trialBonusLocked: taklif bilan kelgan o'qituvchining sinovi uzunroq
func (st *Store) trialBonusLocked(sid string, sub *Subscription) {
	if r := st.Data.Refs[sid]; r != nil && r.By != "" {
		sub.Until += refTrialBonusDays * 86400000
	}
	st.applyBankLocked(sid, sub)
}

// onPaidGrowthLocked: birinchi haqiqiy to'lov — taklif qilganga +30 kun
func (st *Store) onPaidGrowthLocked(o *Order, sub *Subscription, now int64) {
	if !sub.Center {
		st.applyBankLocked(o.OwnerID, sub)
	}
	r := st.Data.Refs[o.OwnerID]
	if r == nil || r.By == "" || r.Paid != 0 || o.Amount <= 0 {
		return
	}
	r.Paid = now
	st.touch("ref", o.OwnerID)
	st.rewardReferrerLocked(r, refPaidDays, "paid", now)
}

// groupRefCodeLocked: guruh xabarlari uchun "o'z guruhingizga qo'shing" — guruh obunasi egasining kodi
func (st *Store) groupRefCodeLocked(gid string, now int64) string {
	for _, sub := range st.coveringLocked(gid, now) {
		if !sub.Center {
			return st.refLocked(sub.OwnerID).Code
		}
	}
	return ""
}

// botBase: https://t.me/Bot/app -> https://t.me/Bot
func botBase(miniApp, username string) string {
	if u := strings.TrimPrefix(username, "@"); u != "" {
		return "https://t.me/" + u
	}
	if i := strings.Index(miniApp, "t.me/"); i >= 0 {
		rest := miniApp[i+5:]
		if j := strings.Index(rest, "/"); j > 0 {
			rest = rest[:j]
		}
		return "https://t.me/" + rest
	}
	return ""
}

// ===================== Bot =====================

// onRefStart: /start ref_KOD (shaxsiy chat yoki guruhga qo'shish havolasi)
func (s *Server) onRefStart(chatID int64, from *TgUser, code string, inGroup bool) {
	if from == nil || from.ID == 0 {
		return
	}
	stu := s.store.EnsureStudentByTg(from.ID, from.FullName())
	s.store.mu.Lock()
	via := "bot"
	if inGroup {
		via = "group"
	}
	owner, msg := s.store.claimRefLocked(stu.ID, code, via, time.Now().UnixMilli())
	ownerName := ""
	if owner != nil {
		ownerName = s.store.personNameLocked(owner.OwnerID)
	}
	s.store.mu.Unlock()
	if msg != "" {
		log.Printf("[ref] %d: %s", from.ID, msg)
	}
	if s.tg == nil || inGroup {
		return
	}
	s.store.mu.Lock()
	fromStudent := owner != nil && !s.store.isTeacherLocked(owner.OwnerID)
	s.store.mu.Unlock()
	if fromStudent {
		s.tg.Post(chatID, PrioHigh, fmt.Sprintf("Assalomu alaykum! 👋\n\n%s sizni TestAI'ga taklif qildi.\n\n• O'quvchi bo'lsangiz: fan tanlab, hoziroq 10 savollik mashq ishlang. Natija va to'g'ri javoblar darrov chiqadi.\n• O'qituvchi bo'lsangiz: botni guruhingizga admin qilib qo'shing — sizga %d kun bepul.", ownerName, 30+refTrialBonusDays), "📱 Ilovani ochish", s.openLink())
		return
	}
	text := "Salom! 👋\n\nMeni kursingiz Telegram guruhiga admin qilib qo'shing — testlar, reyting va natijalar shu yerda."
	if owner != nil {
		text = fmt.Sprintf("Salom! 👋\n\n%s sizni TestAI'ga taklif qildi 🎁\n\nBotni kursingiz guruhiga admin qilib qo'shing — bepul sinov 30 emas, %d kun bo'ladi.\n\n• Adminlar — test yaratadi (qo'lda, fayldan, rasmdan AI bilan)\n• O'quvchilar — guruhdagi tugma orqali ishlaydi\n• Natijalar, reyting va ota-onaga hisobot — avtomatik", ownerName, 30+refTrialBonusDays)
	}
	s.tg.Post(chatID, PrioHigh, text, "➕ Guruhga qo'shish", s.addToGroupLink(code))
}

func (s *Server) addToGroupLink(code string) string {
	base := botBase(s.auth.MiniAppLink, s.auth.BotUsername)
	if base == "" {
		return s.auth.MiniAppLink
	}
	p := "add"
	if code != "" {
		p = refPrefix + code
	}
	return base + "?startgroup=" + p + "&admin=post_messages+delete_messages+invite_users+pin_messages"
}

// onFriendJoin: o'quvchi guruhga do'stining shaxsiy havolasi bilan kirdi
func (s *Server) onFriendJoin(chatID int64, user TgUser, inviter string) {
	g, ok := s.groupByChat(chatID)
	if !ok || user.IsBot || user.ID == 0 {
		return
	}
	stu := s.store.EnsureStudentByTg(user.ID, user.FullName())
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	if m := s.store.Data.Memberships[inviter][g.ID]; stu.ID == inviter || (m != MemberMember && m != MemberAdmin) {
		return
	}
	r := s.store.refLocked(stu.ID)
	if r.JoinedBy != "" {
		return
	}
	r.JoinedBy, r.JoinedGroup, r.JoinedAt = inviter, g.ID, time.Now().UnixMilli()
	s.store.touch("ref", stu.ID)
	s.store.noteLocked(inviter, fmt.Sprintf("👋 %s sizning havolangiz bilan «%s» guruhiga qo'shildi! Birinchi testini topshirsa — sizga +%d XP.", stu.Name, g.Name, friendInviterXP), "", "")
}

// growthTick: yig'ilgan xabarlarni yuboradi va eski ulashish rasmlarini o'chiradi
func (s *Server) growthTick(now time.Time) {
	s.store.mu.Lock()
	notes := s.store.growthOut
	s.store.growthOut = nil
	for _, n := range notes {
		tg := int64(0)
		if stu, ok := s.store.studentByID(n.SID); ok {
			tg = stu.TgID
		}
		link := s.auth.MiniAppLink
		if n.Path != "" && link != "" {
			link += "?startapp=" + n.Path
		}
		if n.BtnText == "" {
			n.BtnText = "📱 Ilovani ochish"
		}
		if s.bot != nil {
			s.bot.SendPrivate(tg, "growth", n.Text, n.BtnText, link)
		}
	}
	s.store.mu.Unlock()
	if now.Minute() == 7 { // soatiga bir marta
		cleanShares(now)
	}
}

func cleanShares(now time.Time) {
	ents, err := os.ReadDir(mediaDir())
	if err != nil {
		return
	}
	for _, e := range ents {
		if !strings.HasPrefix(e.Name(), "sh") { // ulashish rasmlari "sh" bilan boshlanadi
			continue
		}
		if info, err := e.Info(); err == nil && now.Sub(info.ModTime()) > shareTTL {
			_ = os.Remove(filepath.Join(mediaDir(), e.Name()))
		}
	}
}

// ===================== API =====================

type RefInvitee struct {
	Name      string `json:"name"`
	At        int64  `json:"at"`
	Activated bool   `json:"activated"`
	Paid      bool   `json:"paid"`
}

type ReferralView struct {
	Code      string         `json:"code"`
	AppLink   string         `json:"appLink"`
	BotLink   string         `json:"botLink"`
	GroupLink string         `json:"groupLink"`
	Teacher   bool           `json:"teacher"`
	Bank      int            `json:"bank"`
	Days      int            `json:"days"` // jami olingan bonus kunlar (yillik)
	CapLeft   int            `json:"capLeft"`
	XP        int            `json:"xp"`
	Invited   []RefInvitee   `json:"invited"`
	ByName    string         `json:"byName,omitempty"`
	Rewards   []RefReward    `json:"rewards"`
	Friends   int            `json:"friends"`
	Groups    []FriendGroup  `json:"groups"`
	SubActive bool           `json:"subActive"`
	Rules     map[string]int `json:"rules"`
}

type FriendGroup struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Link string `json:"link,omitempty"`
}

// GET /api/referral
func (s *Server) handleReferral(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	now := time.Now().UnixMilli()
	st := s.store
	st.mu.Lock()
	defer st.mu.Unlock()
	ref := st.refLocked(me.StudentID)
	v := ReferralView{
		Code: ref.Code, Teacher: st.isTeacherLocked(me.StudentID), Bank: ref.Bank, Friends: ref.Friends,
		Days: ref.earnedDays(now), Invited: []RefInvitee{}, Rewards: []RefReward{}, Groups: []FriendGroup{},
		SubActive: st.Data.Subscriptions[me.StudentID].Active(now),
		Rules: map[string]int{"trialBonus": refTrialBonusDays, "activated": refActivateDays, "paid": refPaidDays,
			"activateMin": refActivateMin, "cap": refYearCapDays, "studentXP": refStudentXP,
			"friendXP": friendInviterXP, "joinXP": friendJoinerXP, "startXP": friendStartXP},
	}
	v.CapLeft = refYearCapDays - v.Days
	if s.auth.MiniAppLink != "" {
		v.AppLink = s.auth.MiniAppLink + "?startapp=" + refPrefix + ref.Code
	}
	if base := botBase(s.auth.MiniAppLink, s.auth.BotUsername); base != "" {
		v.BotLink = base + "?start=" + refPrefix + ref.Code
	}
	v.GroupLink = s.addToGroupLink(ref.Code)
	for _, e := range ref.Earned {
		v.XP += e.XP
	}
	for i := len(ref.Earned) - 1; i >= 0 && len(v.Rewards) < 30; i-- {
		v.Rewards = append(v.Rewards, ref.Earned[i])
	}
	for _, x := range st.Data.Refs {
		if x.By == me.StudentID {
			v.Invited = append(v.Invited, RefInvitee{Name: st.personNameLocked(x.OwnerID), At: x.ByAt, Activated: x.Activated != 0, Paid: x.Paid != 0})
		}
	}
	sort.Slice(v.Invited, func(i, j int) bool { return v.Invited[i].At > v.Invited[j].At })
	if ref.By != "" {
		v.ByName = st.personNameLocked(ref.By)
	}
	for gid, m := range st.Data.Memberships[me.StudentID] {
		if m != MemberMember {
			continue
		}
		for _, g := range st.Data.Groups {
			if g.ID == gid && !g.Inactive && !g.Staff {
				fg := FriendGroup{ID: g.ID, Name: g.Name}
				if l, ok := ref.Links[g.ID]; ok && l.Exp > now {
					fg.Link = l.URL
				}
				v.Groups = append(v.Groups, fg)
			}
		}
	}
	sort.Slice(v.Groups, func(i, j int) bool { return v.Groups[i].Name < v.Groups[j].Name })
	writeJSON(w, http.StatusOK, v)
}

// POST /api/referral/claim {code} — Mini App startapp=ref_KOD bilan ochilganda
func (s *Server) handleReferralClaim(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	var body struct {
		Code string `json:"code"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	owner := s.store.refByCodeLocked(body.Code)
	if owner == nil {
		writeErr(w, http.StatusNotFound, "Taklif kodi topilmadi")
		return
	}
	resp := map[string]any{"by": s.store.personNameLocked(owner.OwnerID), "trialDays": 30, "groupLink": s.addToGroupLink(owner.Code)}
	if _, msg := s.store.claimRefLocked(me.StudentID, body.Code, "app", time.Now().UnixMilli()); msg == "" {
		resp["claimed"] = true
		resp["trialDays"] = 30 + refTrialBonusDays
	} else {
		resp["reason"] = msg
		if me.StudentID != owner.OwnerID && s.store.Data.Refs[me.StudentID] != nil && s.store.Data.Refs[me.StudentID].By == owner.OwnerID {
			resp["claimed"] = true // avval shu kod bilan kelgan
			resp["trialDays"] = 30 + refTrialBonusDays
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

// POST /api/referral/redeem {groupIds} — bankdagi kunlar bilan "O'qituvchi" tarifi (obuna faol bo'lmasa)
func (s *Server) handleReferralRedeem(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	var body struct {
		GroupIDs []string `json:"groupIds"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	admin, _ := s.myGroups(me)
	ok := map[string]bool{}
	for _, g := range admin {
		ok[g.ID] = true
	}
	plan, _ := GetPlan(PlanTeacher)
	groups := []string{}
	for _, gid := range body.GroupIDs {
		if ok[gid] && !containsStr(groups, gid) {
			groups = append(groups, gid)
		}
	}
	if len(groups) == 0 || len(groups) > plan.Groups {
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("1–%d ta o'z guruhingizni tanlang", plan.Groups))
		return
	}
	now := time.Now().UnixMilli()
	st := s.store
	st.mu.Lock()
	defer st.mu.Unlock()
	ref := st.refLocked(me.StudentID)
	if ref.Bank <= 0 {
		writeErr(w, http.StatusBadRequest, "Bonus kunlar yo'q")
		return
	}
	sub := st.Data.Subscriptions[me.StudentID]
	if sub.Active(now) {
		writeErr(w, http.StatusConflict, "Obunangiz faol — bonus kunlar unga avtomatik qo'shiladi")
		return
	}
	if sub == nil {
		sub = &Subscription{OwnerID: me.StudentID, Usage: map[string]int{}, AiUsage: map[string]int{}}
		st.Data.Subscriptions[me.StudentID] = sub
	}
	sub.OwnerTg = me.TgID
	sub.Plan = PlanTeacher
	sub.Until = now + int64(ref.Bank)*86400000
	sub.GroupIDs = groups
	sub.Reminded = false
	ref.Earned = append(ref.Earned, RefReward{At: now, Days: ref.Bank, Reason: "redeem"})
	ref.Bank = 0
	st.touch("subscription", sub.Key())
	st.touch("ref", me.StudentID)
	writeJSON(w, http.StatusOK, map[string]any{"until": sub.Until, "plan": sub.Plan})
}

// POST /api/groups/{id}/friend-link — o'quvchining shu guruhga shaxsiy taklif havolasi
func (s *Server) handleFriendLink(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	gid := r.PathValue("id")
	now := time.Now()
	st := s.store
	st.mu.Lock()
	if m := st.Data.Memberships[me.StudentID][gid]; m != MemberMember && m != MemberAdmin {
		st.mu.Unlock()
		writeErr(w, http.StatusForbidden, "Siz bu guruh a'zosi emassiz")
		return
	}
	var g Group
	for _, x := range st.Data.Groups {
		if x.ID == gid {
			g = x
		}
	}
	// Kurs guruhi yopiq: unga odamni faqat o'qituvchi qo'shadi. O'quvchi botning o'ziga taklif qiladi.
	if st.courseOfChatLocked(gid, "") != nil || st.spaceOfChatLocked(gid) != nil {
		st.mu.Unlock()
		writeErr(w, http.StatusConflict, "Bu yopiq kurs guruhi — unga faqat o'qituvchi qo'shadi")
		return
	}
	ref := st.refLocked(me.StudentID)
	if l, ok := ref.Links[gid]; ok && l.Exp > now.Add(24*time.Hour).UnixMilli() {
		st.mu.Unlock()
		writeJSON(w, http.StatusOK, map[string]any{"url": l.URL, "group": g.Name})
		return
	}
	st.mu.Unlock()

	exp := now.Add(friendLinkTTL)
	url := ""
	if s.tg != nil && g.TgChatID != 0 {
		var err error
		url, err = s.tg.CreateNamedInviteLink(g.TgChatID, "ref:"+me.StudentID, exp.Unix())
		if err != nil {
			log.Printf("[friend] %s: %v", gid, err)
			writeErr(w, http.StatusBadGateway, "Havola yaratilmadi — botga guruhda «taklif qilish» huquqini bering (o'qituvchingizga ayting)")
			return
		}
	} else {
		url = "https://t.me/+demo" + strings.ToUpper(newRefCode()) // demo
	}
	st.mu.Lock()
	if ref.Links == nil {
		ref.Links = map[string]RefLink{}
	}
	ref.Links[gid] = RefLink{URL: url, Exp: exp.UnixMilli()}
	st.touch("ref", me.StudentID)
	st.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"url": url, "group": g.Name})
}

// Ulashish rasmlari: foydalanuvchiga kuniga sharePerDay ta
var shareLimiter = struct {
	sync.Mutex
	day string
	n   map[string]int
}{n: map[string]int{}}

// POST /api/share/image (multipart "file", png/jpeg) — natija kartasi; 3 kundan keyin o'chiriladi
func (s *Server) handleShareImage(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	day := time.Now().Format("2006-01-02")
	shareLimiter.Lock()
	if shareLimiter.day != day {
		shareLimiter.day, shareLimiter.n = day, map[string]int{}
	}
	if shareLimiter.n[me.StudentID] >= sharePerDay {
		shareLimiter.Unlock()
		writeErr(w, http.StatusTooManyRequests, "Bugun yetarlicha ulashdingiz — ertaga yana")
		return
	}
	shareLimiter.n[me.StudentID]++
	shareLimiter.Unlock()
	name, msg := saveUpload(w, r, shareMaxBytes, map[string]string{"image/png": ".png", "image/jpeg": ".jpg"}, "sh")
	if msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	url := "/api/media/" + name
	if pub := strings.TrimRight(os.Getenv("PUBLIC_URL"), "/"); pub != "" {
		url = pub + url
	}
	writeJSON(w, http.StatusOK, map[string]string{"url": url})
}

// demoGrowthLocked: faqat demo — o'qituvchi takliflari va o'quvchi do'stlari ekranlarda ko'rinsin
func (st *Store) demoGrowthLocked() {
	now := time.Now().UnixMilli()
	t := st.refLocked("dev-teacher")
	for i, p := range []struct {
		name         string
		ago          int64
		active, paid bool
	}{{"Dilnoza Karimova", 21, true, true}, {"Jasur Toshmatov", 9, true, false}, {"Malika Rahimova", 2, false, false}} {
		id := fmt.Sprintf("demo-ref-%d", i+1)
		st.Data.Students = append(st.Data.Students, Student{ID: id, Name: p.name})
		r := st.refLocked(id)
		r.By, r.ByAt, r.Via = "dev-teacher", now-p.ago*day, "app"
		if p.active {
			r.Activated = r.ByAt + 2*day
			t.Earned = append(t.Earned, RefReward{At: r.Activated, Days: refActivateDays, From: id, Reason: "activated"})
		}
		if p.paid {
			r.Paid = r.ByAt + 12*day
			t.Earned = append(t.Earned, RefReward{At: r.Paid, Days: refPaidDays, From: id, Reason: "paid"})
		}
		st.touch("ref", id)
	}
	sort.Slice(t.Earned, func(i, j int) bool { return t.Earned[i].At < t.Earned[j].At })
	st.touch("ref", "dev-teacher")
	s := st.refLocked("s5")
	s.Friends = 2
	for i, from := range []string{"s12", "s17"} {
		s.Earned = append(s.Earned, RefReward{At: now - int64(5-i*3)*day, XP: friendInviterXP, From: from, Reason: "friend"})
	}
	st.touch("ref", "s5")
	// Chaqiruv: s5 "Arifmetika" mashqini do'stlariga yuborgan
	if st.Data.Practice["16:s5"] == nil {
		st.Data.Practice["16:s5"] = &PracticeStat{TestID: "16", StudentID: "s5", Attempts: 2, Best: 80, Last: 80, LastAt: now - day}
		st.touch("practice", "16:s5")
	}
	ch := &Challenge{Code: "demo2026", TestID: "16", By: "s5", ByPct: 80, CreatedAt: now - 3*day}
	for i, p := range []struct {
		name     string
		pct, sec int
	}{{"Aziz (do'stim)", 90, 410}, {"Sevara", 70, 520}, {"Bekzod", 60, 300}, {"Nodira", 50, 610}} {
		id := fmt.Sprintf("demo-ch-%d", i+1)
		st.Data.Students = append(st.Data.Students, Student{ID: id, Name: p.name})
		ch.Tries = append(ch.Tries, ChallengeTry{StudentID: id, Name: p.name, Pct: p.pct, Seconds: p.sec, Attempts: 1, At: now - int64(i+1)*3600000})
	}
	sortTries(ch.Tries)
	st.Data.Challenges[ch.Code] = ch
	st.touch("challenge", ch.Code)
	g := st.gamerLocked("s5")
	g.C["friends"] = 2
	g.Badges["friends_1"] = now - 5*day
	st.touch("gamer", "s5")
	// Demo: o'qituvchining ochiq profili
	p := st.profileLocked("dev-teacher")
	p.Slug, p.Public = "demo-ustoz", true
	if p.Name == "" {
		p.Name = "Aziza Karimova"
	}
	p.Subject, p.City, p.Years, p.Contact = "Matematika", "Toshkent", 8, "testai_demo"
	p.Bio = "DTM va Milliy sertifikatga tayyorlayman. Har hafta sinov testlari, har bir o'quvchiga shaxsiy tahlil.\nO'quvchilarim natijalari Telegram guruhida reyting bilan e'lon qilinadi, ota-onalar haftalik hisobot oladi."
	p.UpdatedAt = now
	st.Data.Profiles["dev-teacher"] = &p
	st.touch("profile", "dev-teacher")
}
