package main

import (
	"encoding/json"
	"net/http"
	"sort"
	"time"
)

// Flesh-kartalar tahlili: o'quvchi qurilmasidagi o'rganish holati serverga yuboriladi,
// o'qituvchi kim qancha o'rgangani va qaysi kartalar qiyinligini ko'radi.

// POST /api/tests/{id}/cards/progress {known:[id], hard:{id:n}, open:bool}
func (s *Server) handleCardsProgress(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	t, ok := s.snapshotTest(r.PathValue("id"))
	if !ok || t.Mode != ModeCards {
		writeErr(w, http.StatusNotFound, "Flesh-kartalar topilmadi")
		return
	}
	if s.roleIn(me, t.GroupIDs) != MemberMember {
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true}) // admin yoki begona: hisobga olinmaydi
		return
	}
	var req struct {
		Known []string       `json:"known"`
		Hard  map[string]int `json:"hard"`
		Open  bool           `json:"open"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 256<<10)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "Noto'g'ri format")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	valid := map[string]bool{}
	for _, q := range s.store.GetBank(t.ID, t.Questions) {
		valid[q.ID] = true
	}
	key := t.ID + ":" + me.StudentID
	cs := s.store.Data.Cards[key]
	if cs == nil {
		cs = &CardStat{TestID: t.ID, StudentID: me.StudentID, Hard: map[string]int{}}
		s.store.Data.Cards[key] = cs
	}
	known := []string{}
	seen := map[string]bool{}
	for _, id := range req.Known {
		if valid[id] && !seen[id] {
			seen[id] = true
			known = append(known, id)
		}
	}
	cs.Known = known
	if cs.Hard == nil {
		cs.Hard = map[string]int{}
	}
	for id, n := range req.Hard {
		if valid[id] && n > cs.Hard[id] && n < 10000 {
			cs.Hard[id] = n
		}
	}
	now := time.Now()
	var game *Gains
	// Kartalar XP'si: bir to'plam uchun kuniga bir marta (ochilganda)
	if req.Open && (cs.LastAt == 0 || dayKey(time.UnixMilli(cs.LastAt)) != dayKey(now) || cs.Opens == 0) {
		game = s.store.awardLocked(me.StudentID, GameEvent{Kind: "cards", Subject: t.Subject,
			Groups: s.store.studentGroupsForLocked(me.StudentID, t.GroupIDs), At: now})
	}
	if req.Open {
		cs.Opens++
	}
	cs.LastAt = now.UnixMilli()
	s.store.touch("cardstat", key)
	resp := map[string]any{"ok": true, "game": game}
	if why, _ := s.store.courseGateLocked(t.ID, me.StudentID, now.UnixMilli()); why == "" {
		if cg := s.store.courseAttemptLocked(t, me.StudentID, s.bot, now, false); cg != nil {
			resp["course"] = cg
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

type CardRow struct {
	ID        string `json:"id"`
	Front     string `json:"front"`
	Known     int    `json:"known"`
	HardCount int    `json:"hard"`
}

type CardStudent struct {
	Student Student `json:"student"`
	Known   int     `json:"known"`
	Hard    int     `json:"hard"`
	Opens   int     `json:"opens"`
	LastAt  int64   `json:"lastAt"`
}

// GET /api/tests/{id}/cards/stats — o'qituvchiga
func (s *Server) handleCardsStats(w http.ResponseWriter, r *http.Request) {
	t, ok := s.manageTest(w, r)
	if !ok {
		return
	}
	// A'zolar ro'yxati (GroupMemberIDs o'zi lock oladi)
	memberSet := map[string]bool{}
	for _, gid := range t.GroupIDs {
		for _, id := range s.store.GroupMemberIDs(gid) {
			memberSet[id] = true
		}
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	bank := s.store.GetBank(t.ID, t.Questions)
	cards := make([]CardRow, len(bank))
	idx := map[string]int{}
	for i, q := range bank {
		cards[i] = CardRow{ID: q.ID, Front: q.Text}
		idx[q.ID] = i
	}
	names := map[string]Student{}
	for _, st := range s.store.Data.Students {
		names[st.ID] = st
	}
	students := []CardStudent{}
	notStarted := []Student{}
	sumKnown, done := 0, 0
	for sid := range memberSet {
		cs := s.store.Data.Cards[t.ID+":"+sid]
		st := names[sid]
		if cs == nil {
			notStarted = append(notStarted, st)
			continue
		}
		hard := 0
		for id, n := range cs.Hard {
			if i, ok := idx[id]; ok {
				cards[i].HardCount += n
				hard += n
			}
		}
		for _, id := range cs.Known {
			if i, ok := idx[id]; ok {
				cards[i].Known++
			}
		}
		students = append(students, CardStudent{Student: st, Known: len(cs.Known), Hard: hard, Opens: cs.Opens, LastAt: cs.LastAt})
		sumKnown += len(cs.Known)
		if len(bank) > 0 && len(cs.Known) >= len(bank) {
			done++
		}
	}
	sort.Slice(students, func(i, j int) bool {
		if students[i].Known != students[j].Known {
			return students[i].Known > students[j].Known
		}
		return students[i].Student.Name < students[j].Student.Name
	})
	sort.Slice(notStarted, func(i, j int) bool { return notStarted[i].Name < notStarted[j].Name })
	sort.SliceStable(cards, func(i, j int) bool { return cards[i].HardCount > cards[j].HardCount })
	avg := 0
	if len(students) > 0 && len(bank) > 0 {
		avg = sumKnown * 100 / (len(students) * len(bank))
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"test": t, "total": len(bank), "members": len(memberSet),
		"students": students, "notStarted": notStarted, "cards": cards,
		"done": done, "avgPct": avg,
	})
}
