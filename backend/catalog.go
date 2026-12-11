package main

import (
	"embed"
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"sync"
	"unicode/utf8"
)

// Tayyor testlar katalogi: har yo'nalish (DTM, Milliy sertifikat, IELTS, CEFR, maktab fanlari) bo'yicha
// TestAI tuzgan namunaviy testlar. O'qituvchi bir bosishda testni oladi: savollar qoralamaga tushadi,
// keyin odatdagidek guruhga yuboradi yoki kutubxonaga qo'yadi (obuna limiti odatdagidek ishlaydi).
//
// Testlar backend/catalog/*.json fayllarida (bitta fayl — bitta test). Kod o'zgarmasdan yangi test qo'shiladi.

//go:embed catalog/*.json
var catalogFS embed.FS

type CatalogItem struct {
	ID       string        `json:"id"`
	Category string        `json:"category"` // dtm | cert | sat | ielts | cefr | school
	Subject  string        `json:"subject"`
	Title    string        `json:"title"`
	Desc     string        `json:"desc"`
	Level    string        `json:"level,omitempty"`
	Minutes  int           `json:"minutes"`
	Format   ExamFormat    `json:"format,omitempty"`
	Sections []ExamSection `json:"sections,omitempty"`
	// Ro'yxatda: savollar soni va birinchi savollar matni; to'liq ko'rinishda — savollar
	Count     int        `json:"count"`
	Preview   []string   `json:"preview,omitempty"`
	Questions []Question `json:"questions,omitempty"`
}

var catalogOrder = map[string]int{"dtm": 0, "cert": 1, "sat": 2, "ielts": 3, "cefr": 4, "school": 5}

var (
	catalogOnce  sync.Once
	catalogItems []CatalogItem
	catalogErr   error
)

// loadCatalog: fayllarni o'qiydi va har testni oddiy test yaratish qoidalari bilan tekshiradi
func loadCatalog() ([]CatalogItem, error) {
	catalogOnce.Do(func() {
		files, err := catalogFS.ReadDir("catalog")
		if err != nil {
			catalogErr = err
			return
		}
		ids := map[string]bool{}
		for _, f := range files {
			if !strings.HasSuffix(f.Name(), ".json") {
				continue
			}
			raw, err := catalogFS.ReadFile("catalog/" + f.Name())
			if err != nil {
				catalogErr = err
				return
			}
			var it CatalogItem
			dec := json.NewDecoder(strings.NewReader(string(raw)))
			dec.DisallowUnknownFields()
			if err := dec.Decode(&it); err != nil {
				catalogErr = fmt.Errorf("%s: %w", f.Name(), err)
				return
			}
			if it.ID == "" || ids[it.ID] {
				catalogErr = fmt.Errorf("%s: id bo'sh yoki takror", f.Name())
				return
			}
			ids[it.ID] = true
			if _, ok := catalogOrder[it.Category]; !ok {
				catalogErr = fmt.Errorf("%s: noma'lum bo'lim %q", f.Name(), it.Category)
				return
			}
			if msg := it.check(); msg != "" {
				catalogErr = fmt.Errorf("%s: %s", f.Name(), msg)
				return
			}
			catalogItems = append(catalogItems, it)
		}
		sort.SliceStable(catalogItems, func(i, j int) bool {
			a, b := catalogItems[i], catalogItems[j]
			if catalogOrder[a.Category] != catalogOrder[b.Category] {
				return catalogOrder[a.Category] < catalogOrder[b.Category]
			}
			return a.ID < b.ID
		})
	})
	return catalogItems, catalogErr
}

// check: test yaratishdagi kabi tekshiruv (qoralama sifatida, guruhsiz)
func (it *CatalogItem) check() string {
	bank := make([]Question, len(it.Questions))
	copy(bank, it.Questions)
	t := Test{Title: it.Title, GroupIDs: []string{"catalog"}, Mode: ModeQuestions, Status: StatusDraft, DurationMin: it.Minutes, Format: it.Format,
		Sections: append([]ExamSection(nil), it.Sections...)}
	if t.Title == "" || it.Subject == "" || it.Desc == "" {
		return "nom, fan va tavsif kerak"
	}
	if len(bank) == 0 {
		return "savollar yo'q"
	}
	if it.Minutes < 5 || it.Minutes > 240 {
		return "vaqt 5–240 daqiqa"
	}
	if msg := validateNewTest(&t, bank, nil, 0); msg != "" {
		return msg
	}
	it.Questions, it.Sections = bank, t.Sections
	it.Count = len(bank)
	for _, q := range bank {
		if len(it.Preview) == 3 {
			break
		}
		if q.Kind() == QEssay {
			continue
		}
		txt := strings.TrimSpace(q.Text)
		if utf8.RuneCountInString(txt) > 140 {
			txt = string([]rune(txt)[:140]) + "…"
		}
		it.Preview = append(it.Preview, txt)
	}
	return ""
}

func (s *Server) catalogAllowed(me Identity) bool {
	if s.auth.DevAuth {
		return true
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	return s.store.isTeacherLocked(me.StudentID)
}

// GET /api/catalog — ro'yxat (savollarsiz)
func (s *Server) handleCatalog(w http.ResponseWriter, r *http.Request) {
	if !s.catalogAllowed(identityFrom(r)) {
		writeErr(w, http.StatusForbidden, "Tayyor testlar guruh adminlari uchun")
		return
	}
	items, err := loadCatalog()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Katalog yuklanmadi")
		return
	}
	out := make([]CatalogItem, len(items))
	for i, it := range items {
		it.Questions = nil
		secs := make([]ExamSection, len(it.Sections))
		for k, sec := range it.Sections {
			sec.Passage, sec.Intro = "", ""
			secs[k] = sec
		}
		it.Sections = secs
		out[i] = it
	}
	writeJSON(w, http.StatusOK, out)
}

// GET /api/catalog/{id} — to'liq test (javoblar bilan: o'qituvchi uchun)
func (s *Server) handleCatalogItem(w http.ResponseWriter, r *http.Request) {
	if !s.catalogAllowed(identityFrom(r)) {
		writeErr(w, http.StatusForbidden, "Tayyor testlar guruh adminlari uchun")
		return
	}
	items, err := loadCatalog()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Katalog yuklanmadi")
		return
	}
	id := r.PathValue("id")
	for _, it := range items {
		if it.ID == id {
			writeJSON(w, http.StatusOK, it)
			return
		}
	}
	writeErr(w, http.StatusNotFound, "Test topilmadi")
}
