package main

import (
	"math"
	"sort"
	"strings"
	"time"
)

// Reyting faqat YAKUNLANGAN testlarning haqiqiy natijalaridan hisoblanadi.
//   ball   = har bir testdagi foizlar yig'indisi (ko'p qatnashgan va yaxshi ishlagan yuqorida)
//   avg    = o'rtacha foiz
//   o'rin  = ball, keyin o'rtacha bo'yicha; teng natijalar bir xil o'rinni oladi (1, 1, 3)
// Har bir Telegram guruhi alohida kurs: reyting guruh(lar) a'zolari ichida tuziladi.

// testDate test qachon o'tganini qaytaradi (ms), noma'lum bo'lsa 0
func testDate(t Test) int64 {
	if t.FinishedAt != nil {
		return *t.FinishedAt
	}
	if t.StartedAt != nil {
		return *t.StartedAt
	}
	return 0
}

func inPeriod(t Test, period Period, now time.Time) bool {
	if period != PeriodMonth {
		return true
	}
	d := testDate(t)
	if d == 0 {
		return false
	}
	td := time.UnixMilli(d)
	return td.Year() == now.Year() && td.Month() == now.Month()
}

// ComputeRating berilgan guruhlar a'zolari reytingi. store.mu ushlab turilganda chaqiriladi.
func (s *Store) ComputeRating(groupIDs map[string]bool, period Period, now time.Time) []RatingRow {
	isMember := func(studentID string) bool {
		for gid, st := range s.Data.Memberships[studentID] {
			if st == MemberMember && groupIDs[gid] {
				return true
			}
		}
		return false
	}
	names := map[string]Student{}
	for _, st := range s.Data.Students {
		names[st.ID] = st
	}

	type agg struct {
		student Student
		tests   int
		sumPct  int
	}
	by := map[string]*agg{}
	for _, t := range s.Data.Tests {
		if t.Status != StatusFinished || !anyIn(t.GroupIDs, groupIDs) || !inPeriod(t, period, now) {
			continue
		}
		counted := map[string]bool{}
		for _, row := range s.Data.Results[t.ID] {
			id := row.Student.ID
			if counted[id] || !isMember(id) { // bir testdan bir marta
				continue
			}
			counted[id] = true
			a := by[id]
			if a == nil {
				st := row.Student
				if cur, ok := names[id]; ok { // eng so'nggi ism
					st = cur
				}
				a = &agg{student: st}
				by[id] = a
			}
			a.tests++
			a.sumPct += row.Pct
		}
	}

	rows := make([]RatingRow, 0, len(by))
	for _, a := range by {
		rows = append(rows, RatingRow{
			Student: a.student,
			Tests:   a.tests,
			Points:  a.sumPct,
			Avg:     int(math.Round(float64(a.sumPct) / float64(a.tests))),
		})
	}
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].Points != rows[j].Points {
			return rows[i].Points > rows[j].Points
		}
		if rows[i].Avg != rows[j].Avg {
			return rows[i].Avg > rows[j].Avg
		}
		return strings.ToLower(rows[i].Student.Name) < strings.ToLower(rows[j].Student.Name)
	})
	for i := range rows {
		if i > 0 && rows[i].Points == rows[i-1].Points && rows[i].Avg == rows[i-1].Avg {
			rows[i].Rank = rows[i-1].Rank
		} else {
			rows[i].Rank = i + 1
		}
	}
	return rows
}

// ComputeGroupStats guruhlar jangi: har bir guruh qatnashchilarining o'rtacha foizi.
// store.mu ushlab turilganda chaqiriladi.
func (s *Store) ComputeGroupStats(groups []Group, period Period, now time.Time) []GroupStat {
	stats := make([]GroupStat, 0, len(groups))
	for _, g := range groups {
		rows := s.ComputeRating(map[string]bool{g.ID: true}, period, now)
		sum := 0
		for _, r := range rows {
			sum += r.Avg
		}
		avg := 0
		if len(rows) > 0 {
			avg = int(math.Round(float64(sum) / float64(len(rows))))
		}
		stats = append(stats, GroupStat{Group: g, Avg: avg, Students: len(rows)})
	}
	sort.SliceStable(stats, func(i, j int) bool {
		// Qatnashchisi yo'q guruhlar oxirida
		if (stats[i].Students == 0) != (stats[j].Students == 0) {
			return stats[j].Students == 0
		}
		return stats[i].Avg > stats[j].Avg
	})
	return stats
}
