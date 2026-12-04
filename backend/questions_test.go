package main

import (
	"encoding/json"
	"testing"
)

func TestNormalizeQuestionTypes(t *testing.T) {
	cases := []struct {
		name string
		q    Question
		ok   bool
	}{
		{"single 8", Question{Text: "a", Options: []string{"1", "2", "3", "4", "5", "6", "7", "8"}, Correct: 7}, true},
		{"single 9", Question{Text: "a", Options: []string{"1", "2", "3", "4", "5", "6", "7", "8", "9"}}, false},
		{"multi 2 opts", Question{Type: QMulti, Text: "a", Options: []string{"1", "2"}, Corrects: []int{0}}, false},
		{"multi ok", Question{Type: QMulti, Text: "a", Options: []string{"1", "2", "3"}, Corrects: []int{2, 0, 2}}, true},
		{"text no hint", Question{Type: QText, Text: "a", Accept: []string{"5"}}, false},
		{"text ok", Question{Type: QText, Text: "a", Accept: []string{"5"}, Hint: "Son"}, true},
		{"cloze mismatch", Question{Type: QCloze, Text: "a .... b ....", Gaps: []Gap{{Options: []string{"x", "y"}}}}, false},
		{"cloze select", Question{Type: QCloze, Text: "a .... b ___", Gaps: []Gap{{Options: []string{"x", "y"}, Correct: 1}, {Options: []string{"x", "y"}}}}, true},
		{"cloze typed no hint", Question{Type: QCloze, Text: "a ....", Gaps: []Gap{{Accept: []string{"x"}}}}, false},
		{"passage", Question{Type: QPassage, Text: "Matnni o'qing", Passage: "Uzun matn", Items: []SubQuestion{{Text: "?", Options: []string{"a", "b"}, Correct: 1}}}, true},
		{"match dup right", Question{Type: QMatch, Text: "a", Pairs: []Pair{{"a", "1"}, {"b", "1"}}}, false},
		{"match ok", Question{Type: QMatch, Text: "a", Pairs: []Pair{{"a", "1"}, {"b", "2"}, {"c", "3"}}}, true},
		{"card in questions", Question{Type: QCard, Text: "a", Back: "b"}, false},
	}
	for _, c := range cases {
		q := c.q
		msg := NormalizeQuestion(&q, false)
		if (msg == "") != c.ok {
			t.Errorf("%s: ok=%v, msg=%q", c.name, c.ok, msg)
		}
	}
	card := Question{Type: QCard, Text: "old", Back: "orqa"}
	if msg := NormalizeQuestion(&card, true); msg != "" {
		t.Fatal(msg)
	}
}

func TestGradeAllTypes(t *testing.T) {
	multi := Question{Type: QMulti, Text: "a", Options: []string{"1", "2", "3", "4"}, Corrects: []int{1, 3}}
	text := Question{Type: QText, Text: "a", Accept: []string{"0.5", "Toshkent"}, Hint: "h"}
	cloze := Question{Type: QCloze, Text: "a .... b ....", Hint: "h", Gaps: []Gap{{Options: []string{"x", "y"}, Correct: 1}, {Accept: []string{"o'zbek"}}}}
	passage := Question{Type: QPassage, Text: "t", Passage: "p", Items: []SubQuestion{{Text: "1", Options: []string{"a", "b"}, Correct: 0}, {Text: "2", Options: []string{"a", "b"}, Correct: 1}}}
	match := Question{Type: QMatch, Text: "m", Pairs: []Pair{{"a", "1"}, {"b", "2"}, {"c", "3"}}}
	for _, q := range []*Question{&multi, &text, &cloze, &passage, &match} {
		if msg := NormalizeQuestion(q, false); msg != "" {
			t.Fatal(msg)
		}
	}

	grade := func(q Question, raw string) int {
		var a Answer
		if err := json.Unmarshal([]byte(raw), &a); err != nil {
			t.Fatal(err)
		}
		clean, ok := SanitizeAnswer(q, a)
		return Grade(q, clean, ok)
	}

	if g := grade(multi, `{"m":[3,1]}`); g != 1 {
		t.Errorf("multi to'liq: %d", g)
	}
	if g := grade(multi, `{"m":[1]}`); g != 0 {
		t.Errorf("multi qisman: %d", g)
	}
	if g := grade(text, `{"t":" ,5 "}`); g != 1 {
		t.Errorf("text son: %d", g)
	}
	if g := grade(text, `{"t":"toshkent."}`); g != 1 {
		t.Errorf("text so'z: %d", g)
	}
	if g := grade(cloze, `{"g":["1","O‘zbek"]}`); g != 2 {
		t.Errorf("cloze: %d", g)
	}
	if g := grade(cloze, `{"g":["7","o'zbek"]}`); g != 1 {
		t.Errorf("cloze noto'g'ri indeks: %d", g)
	}
	if g := grade(passage, `{"m":[0,0]}`); g != 1 {
		t.Errorf("passage: %d", g)
	}

	// match: o'quvchi ko'rsatilgan tartib bo'yicha javob beradi
	safe := match.Safe()
	m := make([]int, 3)
	for i, p := range match.Pairs {
		for k, r := range safe.Rights {
			if r == p.Right {
				m[i] = k
			}
		}
	}
	b, _ := json.Marshal(Answer{M: m})
	if g := grade(match, string(b)); g != 3 {
		t.Errorf("match to'liq: %d", g)
	}
	if isIdentity(match.Perm) {
		t.Error("match tartibi aralashtirilmagan")
	}
	if len(safe.Rights) != 3 || safe.Options != nil {
		t.Error("safe match noto'g'ri")
	}
}

func TestAnswerLegacyJSON(t *testing.T) {
	var m map[string]Answer
	if err := json.Unmarshal([]byte(`{"q1":2,"q2":{"c":1},"q3":{"m":[0,2]}}`), &m); err != nil {
		t.Fatal(err)
	}
	if *m["q1"].C != 2 || *m["q2"].C != 1 || len(m["q3"].M) != 2 {
		t.Fatalf("%+v", m)
	}
}

func TestCountGaps(t *testing.T) {
	if n := CountGaps("Men .... bordim, u esa ___ keldi... va hokazo"); n != 2 {
		t.Fatalf("got %d", n)
	}
}
