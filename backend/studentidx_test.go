package main

import (
	"path/filepath"
	"testing"
)

func TestStudentIndex(t *testing.T) {
	s, err := NewStore(filepath.Join(t.TempDir(), "i.db"), true, "")
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	a := s.EnsureStudentByTg(555, "Ali")
	if b := s.EnsureStudentByTg(555, "Boshqa"); b.ID != a.ID || b.Name != "Ali" {
		t.Fatalf("bir Telegram ID ikki marta yozildi: %+v %+v", a, b)
	}
	s.mu.RLock()
	if st, ok := s.studentByID(a.ID); !ok || st.TgID != 555 {
		t.Fatal("ID bo'yicha topilmadi")
	}
	if s.studentPos("yo'q", 0) != -1 || s.studentPos("", 999) != -1 {
		t.Fatal("yo'q o'quvchi topildi")
	}
	s.mu.RUnlock()

	// Demo qayta tiklansa (ro'yxat almashadi) — indeks eskirgan ma'lumot bermasin
	s.mu.Lock()
	s.seedInitialData()
	s.ensureMaps()
	_, found := s.studentByID(a.ID)
	s.mu.Unlock()
	if found {
		t.Fatal("almashtirilgan ro'yxatdan eski o'quvchi topildi")
	}
	if c := s.EnsureStudentByTg(555, "Ali"); c.TgID != 555 {
		t.Fatal("qayta yaratilmadi")
	}
}
