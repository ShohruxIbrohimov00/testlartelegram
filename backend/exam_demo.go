package main

import (
	"fmt"
	"strings"
	"time"
)

// demoExamsLocked: faqat demo — DTM (faol), Milliy sertifikat (yakunlangan, Rasch), IELTS (faol, baholash bilan)
func (st *Store) demoExamsLocked() {
	r := Mulberry32(21)
	now := time.Now()
	ms := now.UnixMilli()
	letters := []string{"A", "B", "C", "D"}
	stubs := func(from, n int) []Question {
		out := make([]Question, n)
		for i := range out {
			out[i] = Question{ID: fmt.Sprintf("q%d", from+i+1), Type: QSingle, Text: fmt.Sprintf("%d-savol", from+i+1), Options: letters, Correct: int(r() * 4)}
		}
		return out
	}
	// Har savol qiyinligi va har o'quvchi qobiliyati — natijalar tabiiy bo'lsin
	simulate := func(t *Test, members []string, take int, ability func(i int) float64) {
		base := ms
		if t.StartedAt != nil {
			base = *t.StartedAt + int64(t.DurationMin)*60000
			if base > ms {
				base = ms
			}
		}
		bank := st.Data.Banks[t.ID]
		diff := make([]float64, len(bank))
		for i := range diff {
			diff[i] = r()*3 - 1.5
		}
		for k, sid := range members {
			if k >= take {
				break
			}
			a := ability(k)
			ans := map[string]Answer{}
			for i, q := range bank {
				if r() > 0.95 {
					continue // javobsiz
				}
				ok := r() < logistic(a-diff[i])
				switch q.Kind() {
				case QSingle:
					c := q.Correct
					if !ok {
						c = (c + 1 + int(r()*float64(len(q.Options)-1))) % len(q.Options)
					}
					ans[q.ID] = Answer{C: intp(c)}
				case QText:
					if ok {
						ans[q.ID] = Answer{T: q.Accept[0]}
					} else {
						ans[q.ID] = Answer{T: "?"}
					}
				case QEssay:
					ans[q.ID] = Answer{T: demoEssay}
				}
			}
			start := *t.StartedAt + int64(r()*5)*60000
			sess := &ExamSession{TestID: t.ID, StudentID: sid, StartedAt: start, Answers: ans}
			st.Data.Sessions[t.ID+":"+sid] = sess
			end := start + int64(20+r()*float64(t.DurationMin-25))*60000
			if end > base {
				end = base
			}
			st.submitLocked(t, sess, Identity{StudentID: sid}, ans, 0, end)
		}
	}
	add := func(t Test, bank []Question) *Test {
		t.ID = st.nextTestIDLocked()
		t.Mode, t.Mine, t.Questions = ModeQuestions, true, len(bank)
		st.Data.Banks[t.ID] = bank
		st.Data.Tests = append([]Test{t}, st.Data.Tests...)
		return &st.Data.Tests[0]
	}

	// 1) DTM — faol, g1
	{
		var bank []Question
		secs := examTemplates()[0].Sections
		for _, s := range secs {
			bank = append(bank, stubs(len(bank), s.Count)...)
		}
		started := ms - 50*60000
		t := add(Test{Title: "DTM sinov imtihoni — 1-variant", Subject: "Matematika", GroupIDs: []string{"g1"}, DurationMin: 180,
			Status: StatusActive, StartedAt: &started, Format: FmtDTM, Sections: secs, Total: 38}, bank)
		simulate(t, st.groupMembersLocked("g1")[1:], 18, func(i int) float64 { return r()*3 - 1 })
	}
	// 2) Milliy sertifikat — yakunlangan, g2, Rasch
	{
		secs := examTemplates()[1].Sections
		bank := stubs(0, secs[0].Count)
		for i := 0; i < secs[1].Count; i++ {
			n := secs[0].Count + i + 1
			bank = append(bank, Question{ID: fmt.Sprintf("q%d", n), Type: QText, Text: fmt.Sprintf("%d-savol", n), Accept: []string{fmt.Sprint(n * 3)}, Hint: "Javobni yozing"})
		}
		started, fin := ms-3*86400000, ms-3*86400000+150*60000
		t := add(Test{Title: "Milliy sertifikat: Matematika (sinov)", Subject: "Matematika", GroupIDs: []string{"g2"}, DurationMin: 150,
			Status: StatusActive, StartedAt: &started, Format: FmtCert, Sections: secs, Total: 41}, bank)
		simulate(t, st.groupMembersLocked("g2"), 36, func(i int) float64 { return r()*4 - 1.5 })
		t.Status, t.FinishedAt = StatusFinished, &fin
		st.recalibrateLocked(t)
		rows := st.Data.Results[t.ID]
		sum := 0
		for _, rw := range rows {
			sum += rw.Pct
		}
		if len(rows) > 0 {
			avg := sum / len(rows)
			t.Avg = &avg
		}
	}
	// 3) IELTS — faol, g4 (demo o'quvchi s5 ham qo'shiladi)
	{
		if st.Data.Memberships["s5"] == nil {
			st.Data.Memberships["s5"] = map[string]MemberStatus{}
		}
		st.Data.Memberships["s5"]["g4"] = MemberMember
		bank := []Question{}
		lis := []string{"Hilton", "14", "Tuesday", "parking", "£45", "brochure"}
		for i, a := range lis {
			bank = append(bank, Question{ID: fmt.Sprintf("l%d", i+1), Type: QText, Text: fmt.Sprintf("%d-savol", i+1), Accept: []string{a}, Hint: "Javobni yozing"})
		}
		tf := []string{"TRUE", "FALSE", "NOT GIVEN"}
		for i, c := range []int{0, 1, 2, 0, 1, 0, 2} {
			bank = append(bank, Question{ID: fmt.Sprintf("r%d", i+1), Type: QSingle, Text: fmt.Sprintf("%d-savol", 7+i), Options: tf, Correct: c})
		}
		bank = append(bank,
			Question{ID: "w1", Type: QEssay, Words: 150, Text: "The chart below shows the number of visitors to three museums in London between 2015 and 2020.\nSummarise the information by selecting and reporting the main features, and make comparisons where relevant."},
			Question{ID: "w2", Type: QEssay, Words: 250, Text: "Some people believe that university education should be free for everyone. Others think students should pay for their studies.\nDiscuss both views and give your own opinion."},
		)
		secs := []ExamSection{
			{ID: "l1", Title: "Part 1", Skill: SkListening, Count: 6, Minutes: 10, Intro: "**Questions 1–6.** Complete the booking form below. Write **ONE WORD AND/OR A NUMBER** for each answer.\n\nHotel name: **(1)** ...\nNumber of nights: **(2)** ...\nArrival day: **(3)** ...\nExtra service requested: **(4)** ...\nPrice per night: **(5)** ...\nSend by email: **(6)** ..."},
			{ID: "r1", Title: "Passage 1", Skill: SkReading, Count: 7, Minutes: 20, Passage: demoPassage,
				Intro: "**Questions 7–13.** Do the following statements agree with the information given in the passage?\n\n**TRUE** if the statement agrees with the information · **FALSE** if the statement contradicts the information · **NOT GIVEN** if there is no information on this\n\n7. Bees communicate the location of food by dancing.\n8. The waggle dance was first described in the 19th century.\n9. All bee species use the same dance.\n10. The angle of the dance shows the direction of the food.\n11. Longer dances mean the food is closer.\n12. Scientists have used robots to study the dance.\n13. Bees can learn the dance from other colonies."},
			{ID: "w1", Title: "Task 1", Skill: SkWriting, Count: 1, Minutes: 20},
			{ID: "w2", Title: "Task 2", Skill: SkWriting, Count: 1, Minutes: 40},
			{ID: "sp", Title: "Speaking", Skill: SkSpeaking},
		}
		started := ms - 20*60000
		t := add(Test{Title: "IELTS Mock Test — Academic", Subject: "Ingliz tili", GroupIDs: []string{"g4"}, DurationMin: 90,
			Status: StatusActive, StartedAt: &started, Format: FmtIELTS, Sections: secs, Total: 40}, bank)
		members := []string{}
		for _, sid := range st.groupMembersLocked("g4") {
			if sid != "s5" {
				members = append(members, sid)
			}
		}
		simulate(t, members, 12, func(i int) float64 { return r()*3 - 0.5 })
		rows := st.Data.Results[t.ID]
		for i := range rows {
			if i%2 == 0 && rows[i].Exam != nil {
				w := float64(int(r()*6)+10) / 2 // 5.0–7.5
				s := float64(int(r()*6)+11) / 2
				rows[i].Exam = rescoreManual(t, rows[i].Exam, map[string]float64{"writing": w, "speaking": s})
				rows[i].Pct = rows[i].Exam.pct()
			}
		}
		sortResults(rows)
	}
}

var demoEssay = strings.TrimSpace(`
The chart illustrates how many people visited three museums in London over a six-year period. Overall, the
British Museum remained the most popular, while visits to the Science Museum grew steadily.
In 2015, around six million people went to the British Museum, compared with three million for the Science Museum.
By 2020, the number of visitors to the Science Museum had risen to almost five million.`)

const demoPassage = `### The language of bees

Honeybees have one of the most remarkable communication systems in the animal world. When a forager bee finds a rich source of nectar, it returns to the hive and performs a **waggle dance** on the vertical surface of the honeycomb.

The dance was decoded by the Austrian scientist Karl von Frisch in the 1940s, work for which he later shared the Nobel Prize. He showed that the **angle** of the waggle run relative to vertical corresponds to the direction of the food relative to the sun.

The **duration** of the waggle run tells other bees how far away the food is: the longer the run, the greater the distance. Different subspecies of honeybee, however, appear to use slightly different "dialects", so that the same dance can indicate different distances.

More recently, researchers in Germany built a small robotic bee that could perform the dance. Bees that followed the robot flew in the direction it indicated, confirming von Frisch's theory.`
