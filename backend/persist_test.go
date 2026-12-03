package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestSQLiteRoundTripAndIncremental(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "x.db")

	s, err := NewStore(path, true, "")
	if err != nil {
		t.Fatal(err)
	}
	want := len(s.Data.Tests)
	firstID := s.Data.Tests[0].ID

	// O'zgarish: test qo'shish, sessiya o'chirish
	s.mu.Lock()
	s.Data.Tests = append([]Test{{ID: "99", Title: "Yangi", Mode: ModeQuestions, Status: StatusDraft}}, s.Data.Tests...)
	s.Data.Sessions["x:y"] = &ExamSession{TestID: "x"}
	_ = s.save()
	delete(s.Data.Sessions, "x:y")

	// Faqat o'zgargan qatorlar yoziladi: hech narsa o'zgarmasa — 0 yozuv
	var changes int
	_ = s.persist.db.QueryRow(`SELECT total_changes()`).Scan(&changes)
	_ = s.save()
	var after int
	_ = s.persist.db.QueryRow(`SELECT total_changes()`).Scan(&after)
	if after-changes != 1 { // faqat sessiya o'chirilishi
		t.Errorf("kutilgan 1 ta o'zgarish, bo'ldi %d", after-changes)
	}
	_ = s.save()
	_ = s.persist.db.QueryRow(`SELECT total_changes()`).Scan(&changes)
	if changes != after {
		t.Errorf("o'zgarishsiz save bazaga yozdi: %d", changes-after)
	}
	s.mu.Unlock()
	s.Close()

	// Qayta ochish: hammasi joyida, tartib saqlangan (yangi test birinchi)
	s2, err := NewStore(path, true, "")
	if err != nil {
		t.Fatal(err)
	}
	defer s2.Close()
	if len(s2.Data.Tests) != want+1 || s2.Data.Tests[0].ID != "99" || s2.Data.Tests[1].ID != firstID {
		t.Fatalf("testlar tartibi/soni buzildi: %d, %s, %s", len(s2.Data.Tests), s2.Data.Tests[0].ID, s2.Data.Tests[1].ID)
	}
	if _, ok := s2.Data.Sessions["x:y"]; ok {
		t.Error("o'chirilgan sessiya qaytib keldi")
	}
	if len(s2.Data.Memberships) == 0 || len(s2.Data.Results) == 0 || len(s2.Data.Banks) == 0 {
		t.Error("a'zoliklar/natijalar/banklar yuklanmadi")
	}
}

func TestImportLegacyJSON(t *testing.T) {
	dir := t.TempDir()
	legacy := filepath.Join(dir, "db.json")
	if err := os.WriteFile(legacy, []byte(`{"groups":[{"id":"g1","name":"A"}],"students":[{"id":"s1","name":"Ali","groupId":"g1"}],"tests":[]}`), 0o644); err != nil {
		t.Fatal(err)
	}
	s, err := NewStore(filepath.Join(dir, "new.db"), true, legacy)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if len(s.Data.Groups) != 1 || s.Data.Memberships["s1"]["g1"] != MemberMember {
		t.Fatalf("import noto'g'ri: %+v", s.Data)
	}
	if len(s.Data.Tests) != 0 {
		t.Error("import bo'lganda demo ma'lumot qo'shilmasligi kerak")
	}
	if _, err := os.Stat(legacy); err != nil {
		t.Error("eski fayl o'chib ketdi")
	}
}
