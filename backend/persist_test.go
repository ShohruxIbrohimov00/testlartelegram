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

	// O'zgarish: test qo'shish, sessiya qo'shish
	s.mu.Lock()
	s.Data.Tests = append([]Test{{ID: "99", Title: "Yangi", Mode: ModeQuestions, Status: StatusDraft}}, s.Data.Tests...)
	s.Data.Sessions["x:y"] = &ExamSession{TestID: "x"}
	_ = s.save()
	s.mu.Unlock()
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	s.mu.Lock()
	delete(s.Data.Sessions, "x:y")
	_ = s.save()
	s.mu.Unlock()

	// Faqat o'zgargan qatorlar yoziladi: hech narsa o'zgarmasa — 0 yozuv
	changes := func() int {
		var n int
		_ = s.persist.db.QueryRow(`SELECT total_changes()`).Scan(&n)
		return n
	}
	before := changes()
	_ = s.Flush()
	after := changes()
	if after-before != 1 { // faqat sessiya o'chirilishi
		t.Errorf("kutilgan 1 ta o'zgarish, bo'ldi %d", after-before)
	}
	s.mu.Lock()
	_ = s.save()
	s.mu.Unlock()
	_ = s.Flush()
	if changes() != after {
		t.Errorf("o'zgarishsiz save bazaga yozdi: %d", changes()-after)
	}

	// touch: faqat bitta yozuv yoziladi (butun holat solishtirilmaydi)
	s.mu.Lock()
	s.Data.Sessions["99:s1"] = &ExamSession{TestID: "99", StudentID: "s1", Answers: map[string]Answer{"a": {C: intp(2)}}}
	s.touch("session", "99:s1")
	s.mu.Unlock()
	before = changes()
	_ = s.Flush()
	if changes()-before != 1 {
		t.Errorf("touch: kutilgan 1 ta yozuv, bo'ldi %d", changes()-before)
	}
	s.Close() // yopilganda yozilmaganlar ham yoziladi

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
	if ss := s2.Data.Sessions["99:s1"]; ss == nil || *ss.Answers["a"].C != 2 {
		t.Error("touch bilan yozilgan sessiya yo'qoldi")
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
