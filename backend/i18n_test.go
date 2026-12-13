package main

import (
	"encoding/json"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

func TestRuText(t *testing.T) {
	for uz, ru := range map[string]string{
		"Guruh topilmadi":         "Группа не найдена",
		"2 soat":                  "2 часа",
		"5 soat":                  "5 часов",
		"21 daqiqa":               "21 мин",
		"17.12 (payshanba) 20:00": "17.12 (четверг) 20:00",
		"8–14-dekabr":             "8–14 декабря",
		"Dekabr 2026":             "Декабрь 2026",
		"Du, Cho":                 "Пн, Ср",
		"149 000 so'm":            "149 000 сум",
		"5–7-betlar":              "стр. 5–7",
		// odam yozgan matn o'zgarmaydi
		"Yaxshi bolalar": "Yaxshi bolalar",
		"Juma namozi":    "Juma namozi",
	} {
		if got := trRu(uz); got != ru {
			t.Errorf("%q => %q, kutilgan %q", uz, got, ru)
		}
	}
}

func TestRuPlural(t *testing.T) {
	for n, w := range map[int]string{1: "тест", 2: "теста", 5: "тестов", 11: "тестов", 12: "тестов", 21: "тест", 104: "теста", 0: "тестов"} {
		if got := ruPlural(n, "тест", "теста", "тестов"); got != w {
			t.Errorf("%d: %s", n, got)
		}
	}
}

func ruCall(t *testing.T, h http.Handler, method, path, lang, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Role", "teacher")
	if lang != "" {
		req.Header.Set("X-Lang", lang)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	return w
}

// Ruscha so'rov: server matni ruscha, fan ruscha ko'rinadi va bazaga o'zbekcha yoziladi, odam yozgani tegilmaydi
func TestLangAPI(t *testing.T) {
	s, _ := newTestServer(t)
	h := s.routes()
	if w := ruCall(t, h, "GET", "/api/groups/yoq", LangRu, ""); !strings.Contains(w.Body.String(), "Группа не найдена") {
		t.Errorf("xato ruscha emas: %s", w.Body)
	}
	if w := ruCall(t, h, "GET", "/api/groups/yoq", "", ""); !strings.Contains(w.Body.String(), "Guruh topilmadi") {
		t.Errorf("xato o'zbekcha emas: %s", w.Body)
	}
	w := ruCall(t, h, "POST", "/api/groups/g1/subject", LangRu, `{"subject":"Английский язык"}`)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "Английский язык") || !strings.Contains(w.Body.String(), "Dush-Chor-Jum 14:00") {
		t.Fatalf("fan: %d %s", w.Code, w.Body)
	}
	if g := s.groupsByID([]string{"g1"}); g[0].Subject != "Ingliz tili" {
		t.Errorf("bazada fan: %q", g[0].Subject)
	}
	if w := ruCall(t, h, "POST", "/api/groups/g1/settings", "", `{"lang":"en"}`); w.Code != 400 {
		t.Errorf("noto'g'ri til qabul qilindi: %d", w.Code)
	}
	if w := ruCall(t, h, "POST", "/api/groups/g1/settings", "", `{"lang":"ru"}`); w.Code != 200 {
		t.Errorf("guruh tili: %d %s", w.Code, w.Body)
	}
}

// Bot: bitta xabar har kimga o'z tilida boradi
func TestLangTelegram(t *testing.T) {
	var got []map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		m := map[string]any{}
		if strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
			_ = json.NewDecoder(r.Body).Decode(&m)
		} else {
			_ = r.ParseForm()
			for k := range r.Form {
				m[k] = r.Form.Get(k)
			}
		}
		got = append(got, m)
		_, _ = w.Write([]byte(`{"ok":true,"result":{"message_id":1}}`))
	}))
	defer srv.Close()
	c := NewTgClient("x")
	c.base = srv.URL
	c.langOf = func(chat int64) string { return map[int64]string{7: LangRu}[chat] }
	for _, chat := range []int64{7, 8} {
		if err := c.SendMessage(chat, "Guruh topilmadi\nYaxshi bolalar", "📱 Ilovani ochish", "https://t.me/x"); err != nil {
			t.Fatal(err)
		}
	}
	ru, _ := json.Marshal(got[0])
	uz, _ := json.Marshal(got[1])
	if !strings.Contains(string(ru), "Группа не найдена") || !strings.Contains(string(ru), "Yaxshi bolalar") || strings.Contains(string(ru), "Ilovani ochish") {
		t.Errorf("ruscha: %s", ru)
	}
	if !strings.Contains(string(uz), "Guruh topilmadi") || !strings.Contains(string(uz), "Ilovani ochish") {
		t.Errorf("o'zbekcha: %s", uz)
	}
}

func TestProfilePageRu(t *testing.T) {
	var b strings.Builder
	p := profilePage{P: TeacherProfile{Name: "A", Subject: "Fizika", Years: 3, Contact: "aaaaa"}, ShowStats: true, Since: "x", Bio: []string{"b"}}
	if err := profileTplRu.ExecuteTemplate(&b, "page", p); err != nil {
		t.Fatal(err)
	}
	_ = profileTplRu.ExecuteTemplate(&b, "missing", nil)
	if m := regexp.MustCompile(`\S*(o'|ingiz|yozish|beri|lar)\b.*`).FindString(b.String()[strings.Index(b.String(), "</style>"):]); m != "" {
		t.Errorf("tarjimasiz: %s", m)
	}
}

// Kodda writeErr yoki bot xabariga yozilgan har bir matn lug'atda bo'lishi shart
func TestI18nSources(t *testing.T) {
	send := map[string]int{"writeErr": 2, "Post": 2, "SendPrivate": 2, "NotifyOwner": 2, "SendMessage": 1}
	pkgs, err := parser.ParseDir(token.NewFileSet(), ".", nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	letters := regexp.MustCompile(`[a-z]{3}`)
	skip := regexp.MustCompile(`^(bad |Click|JSON)`)
	for name, f := range pkgs["main"].Files {
		if strings.HasSuffix(name, "_test.go") {
			continue
		}
		ast.Inspect(f, func(n ast.Node) bool {
			c, ok := n.(*ast.CallExpr)
			if !ok {
				return true
			}
			fn := ""
			switch x := c.Fun.(type) {
			case *ast.Ident:
				fn = x.Name
			case *ast.SelectorExpr:
				fn = x.Sel.Name
			}
			from, ok := send[fn]
			if !ok {
				return true
			}
			for i := from; i < len(c.Args); i++ {
				arg := c.Args[i]
				if sp, ok := arg.(*ast.CallExpr); ok && len(sp.Args) > 0 {
					if sel, ok := sp.Fun.(*ast.SelectorExpr); !ok || sel.Sel.Name != "Sprintf" {
						continue
					}
					arg = sp.Args[0]
				}
				lit, ok := arg.(*ast.BasicLit)
				if !ok || lit.Kind != token.STRING {
					continue
				}
				s, _ := strconv.Unquote(lit.Value)
				for _, line := range strings.Split(s, "\n") {
					line = strings.TrimSpace(line)
					if !letters.MatchString(goVerb.ReplaceAllString(line, "")) || strings.HasPrefix(line, "http") || skip.MatchString(line) {
						continue
					}
					if !ruSources[line] && !ruSources[strings.ReplaceAll(line, "%", "%%")] {
						t.Errorf("%s: i18n_ru.json da yo'q: %q", name, line)
					}
				}
			}
			return true
		})
	}
}

// Botning birinchi xabari ruschada to'liq o'giriladi
func TestWelcomeRu(t *testing.T) {
	got := trRu(fmt.Sprintf(welcomeText, trialDays))
	if m := regexp.MustCompile(`[a-z]{3,}`).FindString(strings.NewReplacer("TestAI", "", "Telegram", "", "Multilevel", "", "Writing", "", "Speaking", "", "band", "").Replace(got)); m != "" {
		t.Errorf("tarjimasiz %q:\n%s", m, got)
	}
	if !strings.Contains(got, "7 дней") {
		t.Error(got)
	}
	t.Log("\n" + fmt.Sprintf(welcomeText, trialDays) + "\n\n" + got)
}
