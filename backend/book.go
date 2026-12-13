package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Kitob moduli: o'qituvchi PDF yoki rasmlarni yuklaydi. PDF o'qituvchi brauzerida sahifa-rasmga
// aylantiriladi va serverga sahifama-sahifa keladi — asl fayl serverga ham, o'quvchiga ham
// bormaydi. O'quvchi har sahifani faqat ruxsat bilan va cheklangan tezlikda oladi. Sahifa ustiga
// hech narsa yozilmaydi (suv belgisi o'qishga xalaqit bergani uchun olib tashlangan).

const (
	bookMaxPages     = 1500
	bookPageMaxBytes = 4 << 20
	bookPageMaxSide  = 4000
	bookTitleMax     = 120
	bookMarksMax     = 4000
	bookTasksMax     = 200
	// Bir daqiqada o'quvchi olishi mumkin bo'lgan sahifalar (oldindan yuklash bilan).
	// Undan ko'pi — kitobni ko'chirib olishga urinish belgisi.
	bookRatePerMin = 80
)

type Book struct {
	ID        string     `json:"id"`
	Title     string     `json:"title"`
	Author    string     `json:"author,omitempty"`
	OwnerID   string     `json:"ownerId"`
	OwnerName string     `json:"ownerName,omitempty"`
	Groups    []string   `json:"groups"`
	Total     int        `json:"total"`
	Pages     []BookPage `json:"pages"` // len == Total; W == 0 — hali yuklanmagan
	Ready     bool       `json:"ready"`
	Rights    bool       `json:"rights"` // o'qituvchi tarqatish huquqini tasdiqlagan
	Marks     []BookMark `json:"marks,omitempty"`
	Tasks     []BookTask `json:"tasks,omitempty"`
	CreatedAt int64      `json:"createdAt"`
	UpdatedAt int64      `json:"updatedAt"`
}

type BookPage struct {
	W int `json:"w"`
	H int `json:"h"`
}

// BookMark: o'qituvchi izohi. Koordinatalar sahifa o'lchamiga nisbatan (0..1).
type BookMark struct {
	ID   string `json:"id"`
	Page int    `json:"page"`
	// hl — marker, pen — qalam, note — izoh (belgi ichida), text — sahifadagi yozuv,
	// line/arrow — chiziq va strelka (pts: 2 nuqta), box/oval — ramka va doira (x,y,w,h)
	Kind  string    `json:"kind"`
	Color string    `json:"color"`
	X     float64   `json:"x"`
	Y     float64   `json:"y"`
	W     float64   `json:"w,omitempty"`
	H     float64   `json:"h,omitempty"`
	Pts   []float64 `json:"pts,omitempty"` // pen: x1,y1,x2,y2,...
	S     int       `json:"s,omitempty"`   // chiziq qalinligi / yozuv kattaligi: 1..3
	F     float64   `json:"f,omitempty"`   // yozuv o'lchami (sahifa kengligi 1000 birlik); 0 — S bo'yicha
	Text  string    `json:"text,omitempty"`
	By    string    `json:"by,omitempty"`
	At    int64     `json:"at"`
}

// BookTask: kitobdan vazifa — "12–15-betlarni o'qing, 3–5-mashqlarni bajaring"
type BookTask struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Text  string `json:"text,omitempty"`
	// Yechim: matn yoki havola. O'quvchiga vazifani bajargach yoki muddat o'tgach ko'rinadi
	Solution string `json:"solution,omitempty"`
	From     int    `json:"from"`
	To       int    `json:"to"`
	Due      int64  `json:"due,omitempty"`
	By       string `json:"by,omitempty"`
	At       int64  `json:"at"`
}

// BookProgress: "kitobID:o'quvchiID"
type BookProgress struct {
	BookID    string           `json:"bookId"`
	StudentID string           `json:"studentId"`
	Last      int              `json:"last,omitempty"`
	Seen      map[int]int64    `json:"seen,omitempty"` // sahifa -> birinchi ko'rilgan vaqt
	Done      map[string]int64 `json:"done,omitempty"` // vazifa -> bajarilgan vaqt
	Blocked   int              `json:"blocked,omitempty"`
	LastAt    int64            `json:"lastAt,omitempty"`
}

func (b *Book) clone() *Book {
	c := *b
	c.Groups = append([]string(nil), b.Groups...)
	c.Pages = append([]BookPage(nil), b.Pages...)
	c.Marks = append([]BookMark(nil), b.Marks...)
	c.Tasks = append([]BookTask(nil), b.Tasks...)
	return &c
}

func (p *BookProgress) clone() *BookProgress {
	c := *p
	c.Seen = cloneMap(p.Seen)
	c.Done = cloneMap(p.Done)
	return &c
}

func (b *Book) uploaded() int {
	n := 0
	for _, p := range b.Pages {
		if p.W > 0 {
			n++
		}
	}
	return n
}

func bookProgKey(bookID, sid string) string { return bookID + ":" + sid }

func booksDir() string { return filepath.Join(filepath.Dir(dbPathOrDefault()), "books") }

func bookPagePath(bookID string, n int) string {
	return filepath.Join(booksDir(), bookID, strconv.Itoa(n)+".jpg")
}

func (st *Store) bookProgLocked(bookID, sid string, create bool) *BookProgress {
	k := bookProgKey(bookID, sid)
	p := st.Data.BookProg[k]
	if p == nil && create {
		p = &BookProgress{BookID: bookID, StudentID: sid}
		st.Data.BookProg[k] = p
	}
	return p
}

// bookMembersLocked: kitob guruhlarining a'zolari (o'quvchilar)
func (st *Store) bookMembersLocked(b *Book) []Student {
	seen := map[string]bool{}
	out := []Student{}
	for _, gid := range b.Groups {
		for _, s := range st.GetGroupMembers(gid) {
			if !seen[s.ID] && s.ID != b.OwnerID {
				seen[s.ID] = true
				out = append(out, s)
			}
		}
	}
	return out
}

// ---------- Ruxsat ----------

const (
	BookOwner   = "owner"
	BookTeacher = "teacher"
	BookStudent = "student"
)

// bookRole: kitob egasi, guruh admini (hamkasb o'qituvchi) yoki guruh a'zosi. Bo'sh — ruxsat yo'q.
// store.mu ushlanmagan holda chaqiriladi (Telegram so'rovi bo'lishi mumkin).
func (s *Server) bookRole(b *Book, me Identity) string {
	if b.OwnerID == me.StudentID {
		return BookOwner
	}
	switch s.roleIn(me, b.Groups) {
	case MemberAdmin:
		return BookTeacher
	case MemberMember:
		if b.Ready {
			return BookStudent
		}
	}
	return ""
}

func canEditBook(role string) bool { return role == BookOwner || role == BookTeacher }

// loadBook: kitob nusxasi va foydalanuvchi roli. Ruxsat bo'lmasa javob yozadi va ok=false.
func (s *Server) loadBook(w http.ResponseWriter, r *http.Request) (*Book, string, bool) {
	s.store.mu.RLock()
	b := s.store.Data.Books[r.PathValue("id")]
	if b != nil {
		b = b.clone()
	}
	s.store.mu.RUnlock()
	if b == nil {
		writeErr(w, http.StatusNotFound, "Kitob topilmadi")
		return nil, "", false
	}
	role := s.bookRole(b, identityFrom(r))
	if role == "" {
		writeErr(w, http.StatusForbidden, "Bu kitob sizning guruhingiz uchun emas")
		return nil, "", false
	}
	return b, role, true
}

// ---------- Ko'rinishlar ----------

type BookGroupRef struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type BookTaskView struct {
	BookTask
	Done      bool `json:"done,omitempty"`      // o'quvchi uchun
	DoneCount int  `json:"doneCount,omitempty"` // o'qituvchi uchun
	// Yechim bor, lekin o'quvchiga hali ochilmagan
	SolutionLocked bool `json:"solutionLocked,omitempty"`
}

type BookView struct {
	ID        string         `json:"id"`
	Title     string         `json:"title"`
	Author    string         `json:"author,omitempty"`
	OwnerName string         `json:"ownerName,omitempty"`
	Role      string         `json:"role"`
	Total     int            `json:"total"`
	Uploaded  int            `json:"uploaded"`
	Ready     bool           `json:"ready"`
	Groups    []BookGroupRef `json:"groups"`
	Pages     []BookPage     `json:"pages,omitempty"`
	Marks     []BookMark     `json:"marks,omitempty"`
	Tasks     []BookTaskView `json:"tasks"`
	CreatedAt int64          `json:"createdAt"`
	UpdatedAt int64          `json:"updatedAt"`
	// O'quvchi
	Last int `json:"last,omitempty"`
	Seen int `json:"seen,omitempty"`
	// O'qituvchi
	Members int `json:"members,omitempty"`
	Readers int `json:"readers,omitempty"`
	// Kitob guruhlarining yaqin darslari — vazifa muddatini dars kuniga qo'yish uchun
	Lessons []CourseOcc `json:"lessons,omitempty"`
}

func (st *Store) bookViewLocked(b *Book, role, sid string, full bool) BookView {
	v := BookView{
		ID: b.ID, Title: b.Title, Author: b.Author, OwnerName: b.OwnerName, Role: role,
		Total: b.Total, Uploaded: b.uploaded(), Ready: b.Ready, Groups: []BookGroupRef{},
		Tasks: []BookTaskView{}, CreatedAt: b.CreatedAt, UpdatedAt: b.UpdatedAt,
	}
	for _, gid := range b.Groups {
		if g, ok := st.groupLocked(gid); ok {
			v.Groups = append(v.Groups, BookGroupRef{ID: g.ID, Name: g.Name})
		}
	}
	if full {
		v.Pages = b.Pages
		v.Marks = b.Marks
	}
	teacher := canEditBook(role)
	var members []Student
	if teacher {
		members = st.bookMembersLocked(b)
		v.Members = len(members)
		for _, m := range members {
			if p := st.bookProgLocked(b.ID, m.ID, false); p != nil && len(p.Seen) > 0 {
				v.Readers++
			}
		}
		if full {
			v.Lessons = st.chatLessonsLocked(b.Groups, time.Now(), courseLessonDays)
		}
	} else if p := st.bookProgLocked(b.ID, sid, false); p != nil {
		v.Last, v.Seen = p.Last, len(p.Seen)
	}
	for _, t := range b.Tasks {
		tv := BookTaskView{BookTask: t}
		if teacher {
			for _, m := range members {
				if p := st.bookProgLocked(b.ID, m.ID, false); p != nil && p.Done[t.ID] > 0 {
					tv.DoneCount++
				}
			}
		} else if p := st.bookProgLocked(b.ID, sid, false); p != nil && p.Done[t.ID] > 0 {
			tv.Done = true
		}
		if !teacher && t.Solution != "" && !tv.Done && (t.Due == 0 || t.Due > time.Now().UnixMilli()) {
			tv.Solution, tv.SolutionLocked = "", true
		}
		v.Tasks = append(v.Tasks, tv)
	}
	return v
}

// ---------- Ro'yxat va yaratish ----------

// GET /api/books — o'qituvchi: o'zi yuklagan va admin bo'lgan guruhlardagi kitoblar;
// o'quvchi: a'zo guruhlaridagi tayyor kitoblar.
func (s *Server) handleBooks(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	admin, member := s.myGroups(me)
	adminIDs, memberIDs := map[string]bool{}, map[string]bool{}
	for _, g := range admin {
		adminIDs[g.ID] = true
	}
	for _, g := range member {
		memberIDs[g.ID] = true
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	out := []BookView{}
	for _, b := range s.store.Data.Books {
		role := ""
		switch {
		case b.OwnerID == me.StudentID:
			role = BookOwner
		case anyIn(b.Groups, adminIDs):
			role = BookTeacher
		case b.Ready && anyIn(b.Groups, memberIDs):
			role = BookStudent
		}
		if role != "" {
			out = append(out, s.store.bookViewLocked(b, role, me.StudentID, false))
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].UpdatedAt > out[j].UpdatedAt })
	writeJSON(w, http.StatusOK, map[string]any{"books": out})
}

type bookReq struct {
	Title  *string   `json:"title"`
	Author *string   `json:"author"`
	Groups *[]string `json:"groups"`
	Total  int       `json:"total"`
	Rights bool      `json:"rights"`
}

func (s *Server) checkBookGroups(me Identity, ids []string) string {
	if len(ids) == 0 {
		return "Kamida bitta guruh yoki kanalni tanlang"
	}
	seen := map[string]bool{}
	for _, id := range ids {
		if seen[id] {
			return "Bitta guruh ikki marta tanlangan"
		}
		seen[id] = true
	}
	if !s.adminOfAll(me, ids) {
		return "Kitobni faqat o'zingiz admin bo'lgan guruhlarga berasiz"
	}
	return ""
}

// POST /api/books {title, author, groups, total, rights} — yuklash boshlanadi, sahifalar keyin keladi
func (s *Server) handleCreateBook(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	var req bookReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Title == nil || req.Groups == nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	title := strings.TrimSpace(*req.Title)
	author := ""
	if req.Author != nil {
		author = strings.TrimSpace(*req.Author)
	}
	switch {
	case title == "":
		writeErr(w, http.StatusBadRequest, "Kitob nomini yozing")
		return
	case len([]rune(title)) > bookTitleMax || len([]rune(author)) > bookTitleMax:
		writeErr(w, http.StatusBadRequest, "Nomi juda uzun")
		return
	case req.Total < 1 || req.Total > bookMaxPages:
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("Kitob 1–%d sahifa bo'lsin", bookMaxPages))
		return
	case !req.Rights:
		writeErr(w, http.StatusBadRequest, "Kitobni o'quvchilarga berish huquqingiz borligini tasdiqlang")
		return
	}
	if msg := s.checkBookGroups(me, *req.Groups); msg != "" {
		writeErr(w, http.StatusForbidden, msg)
		return
	}
	now := time.Now().UnixMilli()
	b := &Book{
		ID: newCourseID("bk"), Title: title, Author: author, OwnerID: me.StudentID, OwnerName: me.Name,
		Groups: append([]string(nil), (*req.Groups)...), Total: req.Total, Pages: make([]BookPage, req.Total),
		Rights: true, CreatedAt: now, UpdatedAt: now,
	}
	s.store.mu.Lock()
	s.store.Data.Books[b.ID] = b
	s.store.touch("book", b.ID)
	v := s.store.bookViewLocked(b, BookOwner, me.StudentID, true)
	s.store.mu.Unlock()
	writeJSON(w, http.StatusOK, v)
}

// POST /api/books/{id}/pages/{n} (multipart "file": jpeg yoki png) — faqat kitob egasi
func (s *Server) handleBookPageUpload(w http.ResponseWriter, r *http.Request) {
	b, role, ok := s.loadBook(w, r)
	if !ok {
		return
	}
	if role != BookOwner {
		writeErr(w, http.StatusForbidden, "Sahifalarni faqat kitobni yuklagan o'qituvchi qo'shadi")
		return
	}
	n, err := strconv.Atoi(r.PathValue("n"))
	if err != nil || n < 1 || n > b.Total {
		writeErr(w, http.StatusBadRequest, "Sahifa raqami noto'g'ri")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, bookPageMaxBytes+(1<<20))
	f, _, err := r.FormFile("file")
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("Sahifa %d MB dan oshmasin", bookPageMaxBytes>>20))
		return
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, bookPageMaxBytes+1))
	if err != nil || len(raw) > bookPageMaxBytes {
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("Sahifa %d MB dan oshmasin", bookPageMaxBytes>>20))
		return
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || (format != "jpeg" && format != "png") {
		writeErr(w, http.StatusBadRequest, "Sahifa rasm (jpg yoki png) bo'lsin")
		return
	}
	if cfg.Width < 50 || cfg.Height < 50 || cfg.Width > bookPageMaxSide || cfg.Height > bookPageMaxSide {
		writeErr(w, http.StatusBadRequest, "Sahifa o'lchami noto'g'ri")
		return
	}
	if format != "jpeg" { // hamma sahifa jpeg bo'lib saqlanadi
		img, _, err := image.Decode(bytes.NewReader(raw))
		if err != nil {
			writeErr(w, http.StatusBadRequest, "Rasmni o'qib bo'lmadi")
			return
		}
		var buf bytes.Buffer
		if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 85}); err != nil {
			writeErr(w, http.StatusInternalServerError, "Saqlab bo'lmadi")
			return
		}
		raw = buf.Bytes()
	}
	path := bookPagePath(b.ID, n)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		writeErr(w, http.StatusInternalServerError, "Saqlab bo'lmadi")
		return
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o644); err != nil || os.Rename(tmp, path) != nil {
		_ = os.Remove(tmp)
		writeErr(w, http.StatusInternalServerError, "Saqlab bo'lmadi")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Books[b.ID]
	if cur == nil || n > len(cur.Pages) {
		writeErr(w, http.StatusNotFound, "Kitob topilmadi")
		return
	}
	cur.Pages[n-1] = BookPage{W: cfg.Width, H: cfg.Height}
	cur.UpdatedAt = time.Now().UnixMilli()
	s.store.touch("book", cur.ID)
	writeJSON(w, http.StatusOK, map[string]int{"uploaded": cur.uploaded(), "total": cur.Total})
}

// POST /api/books/{id}/finish {notify} — hamma sahifa yuklangach kitob o'quvchilarga ochiladi
func (s *Server) handleBookFinish(w http.ResponseWriter, r *http.Request) {
	b, role, ok := s.loadBook(w, r)
	if !ok {
		return
	}
	if role != BookOwner {
		writeErr(w, http.StatusForbidden, "Faqat kitob egasi")
		return
	}
	var req struct {
		Notify bool `json:"notify"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	if up := b.uploaded(); up < b.Total {
		writeErr(w, http.StatusConflict, fmt.Sprintf("Hali %d ta sahifa yuklanmagan", b.Total-up))
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Books[b.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Kitob topilmadi")
		return
	}
	first := !cur.Ready
	cur.Ready = true
	cur.UpdatedAt = time.Now().UnixMilli()
	s.store.touch("book", cur.ID)
	if first && req.Notify && s.bot != nil {
		text := fmt.Sprintf("📖 Yangi kitob: %s", cur.Title)
		if cur.Author != "" {
			text += "\n✍️ " + cur.Author
		}
		text += fmt.Sprintf("\n\n%d sahifa. Kitob ilova ichida ochiladi.", cur.Total)
		s.bot.recordAndSend(cur.Groups, "book_published", text, "📖 Kitobni ochish", s.bot.bookLink(cur.ID))
		_ = s.store.save()
	}
	writeJSON(w, http.StatusOK, s.store.bookViewLocked(cur, role, identityFrom(r).StudentID, true))
}

func (b *BotNotifier) bookLink(bookID string) string {
	if b == nil || b.miniAppLink == "" {
		return ""
	}
	return b.miniAppLink + "?startapp=book_" + bookID
}

// GET /api/books/{id}
func (s *Server) handleBook(w http.ResponseWriter, r *http.Request) {
	b, role, ok := s.loadBook(w, r)
	if !ok {
		return
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	writeJSON(w, http.StatusOK, s.store.bookViewLocked(b, role, identityFrom(r).StudentID, true))
}

// POST /api/books/{id}/settings {title, author, groups}
func (s *Server) handleBookSettings(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	b, role, ok := s.loadBook(w, r)
	if !ok {
		return
	}
	if role != BookOwner {
		writeErr(w, http.StatusForbidden, "Faqat kitob egasi")
		return
	}
	var req bookReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if req.Groups != nil {
		// Yangi qo'shilgan guruhlarda admin bo'lish shart; eskilari qolishi mumkin
		add := []string{}
		for _, id := range *req.Groups {
			if !containsStr(b.Groups, id) {
				add = append(add, id)
			}
		}
		if len(*req.Groups) == 0 {
			writeErr(w, http.StatusBadRequest, "Kamida bitta guruh qolsin")
			return
		}
		if len(add) > 0 {
			if msg := s.checkBookGroups(me, add); msg != "" {
				writeErr(w, http.StatusForbidden, msg)
				return
			}
		}
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Books[b.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Kitob topilmadi")
		return
	}
	if req.Title != nil {
		t := strings.TrimSpace(*req.Title)
		if t == "" || len([]rune(t)) > bookTitleMax {
			writeErr(w, http.StatusBadRequest, "Kitob nomi 1–120 belgi bo'lsin")
			return
		}
		cur.Title = t
	}
	if req.Author != nil {
		a := strings.TrimSpace(*req.Author)
		if len([]rune(a)) > bookTitleMax {
			writeErr(w, http.StatusBadRequest, "Muallif nomi juda uzun")
			return
		}
		cur.Author = a
	}
	if req.Groups != nil {
		cur.Groups = dedupStrs(*req.Groups)
	}
	cur.UpdatedAt = time.Now().UnixMilli()
	s.store.touch("book", cur.ID)
	s.store.syncAllBookStepsLocked()
	writeJSON(w, http.StatusOK, s.store.bookViewLocked(cur, role, me.StudentID, true))
}

func dedupStrs(xs []string) []string {
	out := []string{}
	for _, x := range xs {
		if x != "" && !containsStr(out, x) {
			out = append(out, x)
		}
	}
	return out
}

// DELETE /api/books/{id} — faqat egasi; sahifa fayllari ham o'chadi
func (s *Server) handleDeleteBook(w http.ResponseWriter, r *http.Request) {
	b, role, ok := s.loadBook(w, r)
	if !ok {
		return
	}
	if role != BookOwner {
		writeErr(w, http.StatusForbidden, "Kitobni faqat uni yuklagan o'qituvchi o'chiradi")
		return
	}
	s.store.mu.Lock()
	delete(s.store.Data.Books, b.ID)
	s.store.touch("book", b.ID)
	for k, p := range s.store.Data.BookProg {
		if p.BookID == b.ID {
			delete(s.store.Data.BookProg, k)
			s.store.touch("bookprog", k)
		}
	}
	s.store.syncAllBookStepsLocked()
	s.store.mu.Unlock()
	_ = os.RemoveAll(filepath.Join(booksDir(), b.ID))
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// ---------- Sahifa berish ----------

type rateWin struct {
	start int64
	n     int
}

var bookRate = struct {
	sync.Mutex
	m map[string]*rateWin
}{m: map[string]*rateWin{}}

// bookRateOK: o'quvchi bir daqiqada bookRatePerMin dan ko'p sahifa olmasin
func bookRateOK(key string, now int64) bool {
	bookRate.Lock()
	defer bookRate.Unlock()
	if len(bookRate.m) > 20000 { // eski oynalar to'planib qolmasin
		for k, v := range bookRate.m {
			if now-v.start > 60_000 {
				delete(bookRate.m, k)
			}
		}
	}
	w := bookRate.m[key]
	if w == nil || now-w.start > 60_000 {
		bookRate.m[key] = &rateWin{start: now, n: 1}
		return true
	}
	w.n++
	return w.n <= bookRatePerMin
}

// GET /api/books/{id}/pages/{n} — sahifa rasmi, o'zgartirilmagan holda.
// Sarlavha bilan so'raladi (img teg emas) — havolani nusxalab boshqa joyda ochib bo'lmaydi.
func (s *Server) handleBookPage(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	b, role, ok := s.loadBook(w, r)
	if !ok {
		return
	}
	n, err := strconv.Atoi(r.PathValue("n"))
	if err != nil || n < 1 || n > b.Total || b.Pages[n-1].W == 0 {
		writeErr(w, http.StatusNotFound, "Sahifa topilmadi")
		return
	}
	now := time.Now()
	if role == BookStudent && !bookRateOK(b.ID+":"+me.StudentID, now.UnixMilli()) {
		s.store.mu.Lock()
		p := s.store.bookProgLocked(b.ID, me.StudentID, true)
		p.Blocked++
		s.store.touch("bookprog", bookProgKey(b.ID, me.StudentID))
		s.store.mu.Unlock()
		writeErr(w, http.StatusTooManyRequests, "Juda tez varaqlayapsiz — bir daqiqadan keyin davom eting")
		return
	}
	out, err := os.ReadFile(bookPagePath(b.ID, n))
	if err != nil && b.ID == demoBookID {
		out, err = demoPageBytes(n)
	}
	if err != nil {
		writeErr(w, http.StatusNotFound, "Sahifa fayli topilmadi")
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Disposition", "inline")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(out)
}

// POST /api/books/{id}/progress {page} — o'quvchi sahifani ko'rdi
func (s *Server) handleBookProgress(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	b, role, ok := s.loadBook(w, r)
	if !ok {
		return
	}
	var req struct {
		Page int `json:"page"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Page < 1 || req.Page > b.Total {
		writeErr(w, http.StatusBadRequest, "Sahifa raqami noto'g'ri")
		return
	}
	if role != BookStudent {
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
		return
	}
	now := time.Now().UnixMilli()
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	p := s.store.bookProgLocked(b.ID, me.StudentID, true)
	if p.Seen == nil {
		p.Seen = map[int]int64{}
	}
	if p.Seen[req.Page] == 0 {
		p.Seen[req.Page] = now
	}
	p.Last, p.LastAt = req.Page, now
	s.store.touch("bookprog", bookProgKey(b.ID, me.StudentID))
	writeJSON(w, http.StatusOK, map[string]int{"seen": len(p.Seen)})
}

// ---------- Izohlar ----------

var bookColors = map[string]bool{"yellow": true, "green": true, "pink": true, "blue": true, "red": true}

func clamp01(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 1 {
		return 1
	}
	return float64(int(v*10000+0.5)) / 10000 // JSON ixcham bo'lsin
}

// cleanBookMark: belgini tekshiradi va keraksiz maydonlarni tozalaydi; xato matni yoki bo'sh satr
func cleanBookMark(m *BookMark, total int) string {
	if m.Page < 1 || m.Page > total {
		return "Sahifa raqami noto'g'ri"
	}
	if !bookColors[m.Color] {
		m.Color = "yellow"
	}
	m.X, m.Y, m.W, m.H = clamp01(m.X), clamp01(m.Y), clamp01(m.W), clamp01(m.H)
	m.Text = strings.TrimSpace(m.Text)
	m.S = min(3, max(1, m.S))
	if m.Kind != "text" || m.F <= 0 {
		m.F = 0
	} else {
		m.F = min(160, max(10, m.F))
	}
	if len([]rune(m.Text)) > 1000 {
		return "Izoh 1000 belgidan oshmasin"
	}
	switch m.Kind {
	case "hl":
		if m.W < 0.005 || m.H < 0.003 {
			return "Belgilangan joy juda kichik"
		}
		m.Pts, m.Text = nil, ""
	case "pen":
		if len(m.Pts) < 4 || len(m.Pts)%2 != 0 || len(m.Pts) > 4000 {
			return "Chiziq noto'g'ri"
		}
		for i := range m.Pts {
			m.Pts[i] = clamp01(m.Pts[i])
		}
		m.W, m.H, m.Text = 0, 0, ""
	case "line", "arrow":
		if len(m.Pts) != 4 {
			return "Chiziq noto'g'ri"
		}
		for i := range m.Pts {
			m.Pts[i] = clamp01(m.Pts[i])
		}
		m.X, m.Y, m.W, m.H, m.Text = 0, 0, 0, 0, ""
	case "box", "oval":
		if m.W < 0.005 || m.H < 0.003 {
			return "Belgilangan joy juda kichik"
		}
		m.Pts, m.Text = nil, ""
	case "note", "text":
		if m.Text == "" {
			return "Izoh matnini yozing"
		}
		m.W, m.H, m.Pts = 0, 0, nil
	default:
		return "Noma'lum izoh turi"
	}
	return ""
}

// POST /api/books/{id}/marks {page, kind, color, x, y, w, h, pts, text}
func (s *Server) handleAddBookMark(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	b, role, ok := s.loadBook(w, r)
	if !ok {
		return
	}
	if !canEditBook(role) {
		writeErr(w, http.StatusForbidden, "Izohni faqat o'qituvchi qo'shadi")
		return
	}
	var m BookMark
	if err := json.NewDecoder(io.LimitReader(r.Body, 256<<10)).Decode(&m); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if msg := cleanBookMark(&m, b.Total); msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	m.ID = newCourseID("mk")
	m.By = me.Name
	m.At = time.Now().UnixMilli()
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Books[b.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Kitob topilmadi")
		return
	}
	if len(cur.Marks) >= bookMarksMax {
		writeErr(w, http.StatusBadRequest, "Izohlar soni chegarasiga yetdi")
		return
	}
	cur.Marks = append(cur.Marks, m)
	cur.UpdatedAt = m.At
	s.store.touch("book", cur.ID)
	writeJSON(w, http.StatusOK, m)
}

// PUT /api/books/{id}/marks/{mid} — belgini surish, o'lchamini, rangini yoki matnini o'zgartirish (turi o'zgarmaydi)
func (s *Server) handleUpdateBookMark(w http.ResponseWriter, r *http.Request) {
	b, role, ok := s.loadBook(w, r)
	if !ok {
		return
	}
	if !canEditBook(role) {
		writeErr(w, http.StatusForbidden, "Izohni faqat o'qituvchi o'zgartiradi")
		return
	}
	var m BookMark
	if err := json.NewDecoder(io.LimitReader(r.Body, 256<<10)).Decode(&m); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	mid := r.PathValue("mid")
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Books[b.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Kitob topilmadi")
		return
	}
	for i, old := range cur.Marks {
		if old.ID != mid {
			continue
		}
		m.ID, m.Kind, m.Page, m.By, m.At = old.ID, old.Kind, old.Page, old.By, old.At
		if msg := cleanBookMark(&m, cur.Total); msg != "" {
			writeErr(w, http.StatusBadRequest, msg)
			return
		}
		// Yangi slice: eski ro'yxatni o'qiyotganlar (diskka yozish) buzilmasin
		cur.Marks = append([]BookMark(nil), cur.Marks...)
		cur.Marks[i] = m
		cur.UpdatedAt = time.Now().UnixMilli()
		s.store.touch("book", cur.ID)
		writeJSON(w, http.StatusOK, m)
		return
	}
	writeErr(w, http.StatusNotFound, "Izoh topilmadi")
}

// DELETE /api/books/{id}/marks/{mid}
func (s *Server) handleDeleteBookMark(w http.ResponseWriter, r *http.Request) {
	b, role, ok := s.loadBook(w, r)
	if !ok {
		return
	}
	if !canEditBook(role) {
		writeErr(w, http.StatusForbidden, "Izohni faqat o'qituvchi o'chiradi")
		return
	}
	mid := r.PathValue("mid")
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Books[b.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Kitob topilmadi")
		return
	}
	for i, m := range cur.Marks {
		if m.ID == mid {
			cur.Marks = append(cur.Marks[:i:i], cur.Marks[i+1:]...)
			cur.UpdatedAt = time.Now().UnixMilli()
			s.store.touch("book", cur.ID)
			writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
			return
		}
	}
	writeErr(w, http.StatusNotFound, "Izoh topilmadi")
}

// ---------- Vazifalar ----------

// cleanBookTask: vazifa maydonlarini tekshiradi; xato matni yoki bo'sh satr
func cleanBookTask(t *BookTask, total int) string {
	t.Title, t.Text, t.Solution = strings.TrimSpace(t.Title), strings.TrimSpace(t.Text), strings.TrimSpace(t.Solution)
	switch {
	case t.From < 1 || t.To < t.From || t.To > total:
		return fmt.Sprintf("Sahifalar 1–%d oralig'ida bo'lsin", total)
	case len([]rune(t.Title)) > 120:
		return "Vazifa nomi 120 belgidan oshmasin"
	case len([]rune(t.Text)) > 2000:
		return "Vazifa matni juda uzun"
	case len([]rune(t.Solution)) > 4000:
		return "Yechim 4000 belgidan oshmasin"
	}
	if t.Title == "" {
		t.Title = pagesLabel(t.From, t.To) + "ni bajaring"
	}
	return ""
}

func pagesLabel(from, to int) string {
	if to > from {
		return fmt.Sprintf("%d–%d-betlar", from, to)
	}
	return fmt.Sprintf("%d-bet", from)
}

// POST /api/books/{id}/tasks {title, text, solution, from, to, due, notify}
func (s *Server) handleAddBookTask(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	b, role, ok := s.loadBook(w, r)
	if !ok {
		return
	}
	if !canEditBook(role) {
		writeErr(w, http.StatusForbidden, "Vazifani faqat o'qituvchi beradi")
		return
	}
	var req struct {
		BookTask
		Notify bool `json:"notify"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	t := req.BookTask
	if msg := cleanBookTask(&t, b.Total); msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	t.ID = newCourseID("bt")
	t.By = me.Name
	t.At = time.Now().UnixMilli()
	if t.Due != 0 && t.Due <= t.At {
		writeErr(w, http.StatusBadRequest, "Muddat o'tib ketgan vaqtga qo'yilgan")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Books[b.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Kitob topilmadi")
		return
	}
	if len(cur.Tasks) >= bookTasksMax {
		writeErr(w, http.StatusBadRequest, "Vazifalar soni chegarasiga yetdi")
		return
	}
	cur.Tasks = append(cur.Tasks, t)
	cur.UpdatedAt = t.At
	s.store.touch("book", cur.ID)
	s.store.syncAllBookStepsLocked()
	if req.Notify && cur.Ready && s.bot != nil {
		text := fmt.Sprintf("📖 Kitobdan vazifa: %s\n«%s», %s", t.Title, cur.Title, pagesLabel(t.From, t.To))
		if t.Text != "" {
			text += "\n\n" + t.Text
		}
		if t.Due > 0 {
			d := time.UnixMilli(t.Due).In(uzTime)
			text += fmt.Sprintf("\n\n⏰ Muddat: %s, %s", uzWeekdays[d.Weekday()], d.Format("02.01 15:04"))
		}
		s.bot.recordAndSend(cur.Groups, "book_task", text, "📖 Kitobni ochish", s.bot.bookLink(cur.ID))
		_ = s.store.save()
	}
	writeJSON(w, http.StatusOK, s.store.bookViewLocked(cur, role, me.StudentID, true))
}

// PUT /api/books/{id}/tasks/{tid} — vazifani tahrirlash yoki yechim qo'shish (bajarganlar saqlanadi)
func (s *Server) handleEditBookTask(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	b, role, ok := s.loadBook(w, r)
	if !ok {
		return
	}
	if !canEditBook(role) {
		writeErr(w, http.StatusForbidden, "Faqat o'qituvchi")
		return
	}
	var t BookTask
	if err := json.NewDecoder(r.Body).Decode(&t); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if msg := cleanBookTask(&t, b.Total); msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	tid := r.PathValue("tid")
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Books[b.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Kitob topilmadi")
		return
	}
	now := time.Now().UnixMilli()
	for i := range cur.Tasks {
		old := &cur.Tasks[i]
		if old.ID != tid {
			continue
		}
		if t.Due != 0 && t.Due != old.Due && t.Due <= now {
			writeErr(w, http.StatusBadRequest, "Muddat o'tib ketgan vaqtga qo'yilgan")
			return
		}
		old.Title, old.Text, old.Solution, old.From, old.To, old.Due = t.Title, t.Text, t.Solution, t.From, t.To, t.Due
		cur.UpdatedAt = now
		s.store.touch("book", cur.ID)
		s.store.syncAllBookStepsLocked()
		writeJSON(w, http.StatusOK, s.store.bookViewLocked(cur, role, me.StudentID, true))
		return
	}
	writeErr(w, http.StatusNotFound, "Vazifa topilmadi")
}

// DELETE /api/books/{id}/tasks/{tid}
func (s *Server) handleDeleteBookTask(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	b, role, ok := s.loadBook(w, r)
	if !ok {
		return
	}
	if !canEditBook(role) {
		writeErr(w, http.StatusForbidden, "Faqat o'qituvchi")
		return
	}
	tid := r.PathValue("tid")
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	cur := s.store.Data.Books[b.ID]
	if cur == nil {
		writeErr(w, http.StatusNotFound, "Kitob topilmadi")
		return
	}
	for i, t := range cur.Tasks {
		if t.ID == tid {
			cur.Tasks = append(cur.Tasks[:i:i], cur.Tasks[i+1:]...)
			cur.UpdatedAt = time.Now().UnixMilli()
			s.store.touch("book", cur.ID)
			s.store.syncAllBookStepsLocked()
			writeJSON(w, http.StatusOK, s.store.bookViewLocked(cur, role, me.StudentID, true))
			return
		}
	}
	writeErr(w, http.StatusNotFound, "Vazifa topilmadi")
}

// POST /api/books/{id}/tasks/{tid}/done {done} — o'quvchi vazifani bajardi
func (s *Server) handleBookTaskDone(w http.ResponseWriter, r *http.Request) {
	me := identityFrom(r)
	b, role, ok := s.loadBook(w, r)
	if !ok {
		return
	}
	if role != BookStudent {
		writeErr(w, http.StatusForbidden, "Vazifani o'quvchi belgilaydi")
		return
	}
	var req struct {
		Done bool `json:"done"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	tid := r.PathValue("tid")
	found := false
	for _, t := range b.Tasks {
		found = found || t.ID == tid
	}
	if !found {
		writeErr(w, http.StatusNotFound, "Vazifa topilmadi")
		return
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	p := s.store.bookProgLocked(b.ID, me.StudentID, true)
	if req.Done {
		if p.Done == nil {
			p.Done = map[string]int64{}
		}
		if p.Done[tid] == 0 {
			p.Done[tid] = time.Now().UnixMilli()
		}
	} else {
		delete(p.Done, tid)
	}
	s.store.touch("bookprog", bookProgKey(b.ID, me.StudentID))
	s.store.bookTaskToggledLocked(b.ID, tid, me.StudentID, req.Done, s.bot, time.Now())
	writeJSON(w, http.StatusOK, map[string]bool{"done": req.Done})
}

// ---------- O'qituvchi: kim qancha o'qidi ----------

type BookReader struct {
	StudentID string           `json:"studentId"`
	Name      string           `json:"name"`
	Seen      int              `json:"seen"`
	Last      int              `json:"last,omitempty"`
	LastAt    int64            `json:"lastAt,omitempty"`
	Done      map[string]int64 `json:"done,omitempty"`
	Blocked   int              `json:"blocked,omitempty"`
}

// GET /api/books/{id}/readers
func (s *Server) handleBookReaders(w http.ResponseWriter, r *http.Request) {
	b, role, ok := s.loadBook(w, r)
	if !ok {
		return
	}
	if !canEditBook(role) {
		writeErr(w, http.StatusForbidden, "Faqat o'qituvchi")
		return
	}
	s.store.mu.RLock()
	defer s.store.mu.RUnlock()
	out := []BookReader{}
	for _, m := range s.store.bookMembersLocked(b) {
		row := BookReader{StudentID: m.ID, Name: m.Name}
		if p := s.store.bookProgLocked(b.ID, m.ID, false); p != nil {
			row.Seen, row.Last, row.LastAt, row.Blocked = len(p.Seen), p.Last, p.LastAt, p.Blocked
			row.Done = p.Done
		}
		out = append(out, row)
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Seen != out[j].Seen {
			return out[i].Seen > out[j].Seen
		}
		return out[i].Name < out[j].Name
	})
	writeJSON(w, http.StatusOK, map[string]any{"readers": out})
}
