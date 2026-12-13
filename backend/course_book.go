package main

import "time"

// Kitobdan vazifa kurs dasturida: vazifa berilganda dasturga o'zi qo'shiladi, kitobda o'zgarsa yoki
// o'chirilsa dastur ham yangilanadi. Bajarilgani kitobdagi "Bajardim" belgisidan olinadi (XP alohida
// berilmaydi: o'zi belgilanadigan ish).

const CourseBook = "book"

func (st *Store) bookTaskLocked(bookID, taskID string) (*Book, *BookTask) {
	b := st.Data.Books[bookID]
	if b == nil {
		return nil, nil
	}
	for i := range b.Tasks {
		if b.Tasks[i].ID == taskID {
			return b, &b.Tasks[i]
		}
	}
	return b, nil
}

func (st *Store) bookStepDoneLocked(s CourseStep, sid string) int64 {
	if p := st.bookProgLocked(s.BookID, sid, false); p != nil {
		return p.Done[s.TaskID]
	}
	return 0
}

// syncBookStepsLocked: dasturdagi kitob vazifalarini kitoblar bilan tenglashtiradi. true — o'zgardi.
func (st *Store) syncBookStepsLocked(c *Course) bool {
	changed := false
	have := map[string]bool{}
	steps := make([]CourseStep, 0, len(c.Steps))
	books := st.courseBooksLocked(c)
	mine := map[string]bool{}
	for _, b := range books {
		mine[b.ID] = true
	}
	for _, s := range c.Steps {
		if s.Kind == CourseBook {
			_, t := st.bookTaskLocked(s.BookID, s.TaskID)
			key := s.BookID + ":" + s.TaskID
			if t == nil || !mine[s.BookID] || have[key] {
				changed = true
				continue
			}
			have[key] = true
			if s.Title != t.Title {
				s.Title, changed = t.Title, true
			}
		}
		steps = append(steps, s)
	}
	// Yangi vazifa hozirgi mavzuga: oxirgi ochilgan bosqich bo'limiga
	now, section := time.Now().UnixMilli(), ""
	if n := len(c.Sections); n > 0 {
		section = c.Sections[0].ID
	}
	for _, s := range steps {
		if s.SectionID != "" && (s.OpensAt == nil || *s.OpensAt <= now) {
			section = s.SectionID
		}
	}
	for _, b := range books {
		for _, t := range b.Tasks {
			if have[b.ID+":"+t.ID] || t.At < c.CreatedAt { // kurs ochilishidan oldingi vazifalar kirmaydi
				continue
			}
			steps = append(steps, CourseStep{ID: newCourseID("s"), Kind: CourseBook, Title: t.Title, BookID: b.ID, TaskID: t.ID,
				SectionID: section, AddedAt: t.At})
			changed = true
		}
	}
	if changed {
		c.Steps = steps
		c.sortSections()
	}
	return changed
}

// syncAllBookStepsLocked: kitob yoki uning vazifalari o'zgarganda hamma kurs dasturi yangilanadi
func (st *Store) syncAllBookStepsLocked() {
	for _, c := range st.Data.Courses {
		if st.syncBookStepsLocked(c) {
			st.touch("course", c.ID)
		}
	}
}

// bookTaskToggledLocked: o'quvchi vazifani belgiladi (yoki belgini oldi) — kursdagi siljish yangilanadi
func (st *Store) bookTaskToggledLocked(bookID, taskID, sid string, done bool, bot *BotNotifier, now time.Time) {
	groups := st.memberGroupsLocked(sid)
	for _, c := range st.Data.Courses {
		if !c.Published || !courseInChats(c, groups) {
			continue
		}
		for _, s := range c.Steps {
			if s.Kind != CourseBook || s.BookID != bookID || s.TaskID != taskID {
				continue
			}
			if !done {
				if p := st.courseProgLocked(c.ID, sid, false); p != nil && p.Done[s.ID] > 0 {
					delete(p.Done, s.ID)
					delete(p.Score, s.ID)
					st.touch("courseprog", courseProgKey(c.ID, sid))
				}
			}
			st.syncCourseLocked(c, sid, bot, now)
			break
		}
	}
}
