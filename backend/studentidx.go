package main

import "sync"

// O'quvchilar indeksi: har so'rovda (autentifikatsiya, topshirish) 10 000 o'quvchini
// ro'yxat bo'ylab qidirmaslik uchun. Ro'yxat faqat oxiriga qo'shiladi; butunlay
// almashtirilganda (demo reset, bazadan yuklash) invalidateStudents() chaqiriladi.

type studentIndex struct {
	mu   sync.Mutex
	n    int // indeks qurilgandagi ro'yxat uzunligi
	byID map[string]int
	byTg map[int64]int
}

func (s *Store) invalidateStudents() {
	s.sidx.mu.Lock()
	s.sidx.byID = nil
	s.sidx.mu.Unlock()
}

func (s *Store) rebuildStudentsLocked() {
	ix := &s.sidx
	ix.byID = make(map[string]int, len(s.Data.Students))
	ix.byTg = make(map[int64]int, len(s.Data.Students))
	for i, st := range s.Data.Students {
		ix.byID[st.ID] = i
		if st.TgID != 0 {
			ix.byTg[st.TgID] = i
		}
	}
	ix.n = len(s.Data.Students)
}

// studentPos: o'quvchining ro'yxatdagi o'rni (ID yoki Telegram ID bo'yicha), yo'q bo'lsa -1.
// store.mu (o'qish yoki yozish) ushlab turilganda chaqiriladi.
func (s *Store) studentPos(id string, tgID int64) int {
	ix := &s.sidx
	ix.mu.Lock()
	defer ix.mu.Unlock()
	list := s.Data.Students
	look := func() (int, bool) {
		if id != "" {
			i, ok := ix.byID[id]
			return i, ok && i < len(list) && list[i].ID == id
		}
		i, ok := ix.byTg[tgID]
		return i, ok && i < len(list) && list[i].TgID == tgID
	}
	if ix.byID != nil && ix.n == len(list) {
		if i, ok := look(); ok {
			return i
		}
		return -1
	}
	s.rebuildStudentsLocked()
	if i, ok := look(); ok {
		return i
	}
	return -1
}

// studentByID: store.mu ushlab turilganda
func (s *Store) studentByID(id string) (Student, bool) {
	if i := s.studentPos(id, 0); i >= 0 {
		return s.Data.Students[i], true
	}
	return Student{}, false
}
