package main

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	_ "modernc.org/sqlite" // sof Go SQLite drayveri (cgo shart emas)
)

// SQLite saqlash qatlami.
//
// Ilova ma'lumotlarni xotirada (Store.Data) ushlab ishlaydi. Har bir obyekt (guruh, o'quvchi,
// test, natijalar, sessiya...) "docs" jadvalida alohida qator bo'lib turadi. save() chaqirilganda
// oxirgi saqlangan holat bilan solishtiriladi va FAQAT o'zgargan qatorlar bitta tranzaksiyada
// yoziladi: server yozish paytida o'chsa ham baza buzilmaydi (WAL), disk yozuvi esa kichik.

const schema = `
CREATE TABLE IF NOT EXISTS docs (
	kind TEXT    NOT NULL,
	id   TEXT    NOT NULL,
	seq  INTEGER NOT NULL, -- tartib (ro'yxatlar uchun)
	data TEXT    NOT NULL, -- JSON
	PRIMARY KEY (kind, id)
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`

type docRow struct {
	seq  int64
	data []byte
}

type SQLPersister struct {
	db   *sql.DB
	last map[string]docRow // "kind\x00id" -> oxirgi saqlangan holat
}

// Backup bazaning izchil nusxasini yozadi (VACUUM INTO: server ishlab turganda ham xavfsiz)
func (p *SQLPersister) Backup(dst string) error {
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	_ = os.Remove(dst)
	_, err := p.db.Exec("VACUUM INTO ?", dst)
	return err
}

func OpenSQL(path string) (*SQLPersister, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	dsn := "file:" + filepath.ToSlash(path) +
		"?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(on)"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1) // bitta yozuvchi — Store.mu bilan mos
	if _, err := db.Exec(schema); err != nil {
		db.Close()
		return nil, fmt.Errorf("sxema: %w", err)
	}
	return &SQLPersister{db: db, last: map[string]docRow{}}, nil
}

func (p *SQLPersister) Close() error { return p.db.Close() }

// Empty baza bo'shmi (birinchi ishga tushirish)
func (p *SQLPersister) Empty() (bool, error) {
	var n int
	err := p.db.QueryRow(`SELECT COUNT(*) FROM docs`).Scan(&n)
	return n == 0, err
}

func negNum(s string, fallback int) int64 {
	if n, err := strconv.ParseInt(strings.TrimPrefix(s, "msg_"), 10, 64); err == nil {
		return -n // kattasi (yangisi) oldinda
	}
	return int64(fallback)
}

// snapshot holatni qatorlarga ajratadi
func snapshot(d *PersistedState) (map[string]docRow, error) {
	out := map[string]docRow{}
	var err error
	put := func(kind, id string, seq int64, v any) {
		if err != nil {
			return
		}
		var b []byte
		b, err = json.Marshal(v)
		out[kind+"\x00"+id] = docRow{seq: seq, data: b}
	}
	for i, g := range d.Groups {
		put("group", g.ID, int64(i), g)
	}
	for i, s := range d.Students {
		put("student", s.ID, int64(i), s)
	}
	for id, m := range d.Memberships {
		if len(m) > 0 {
			put("membership", id, 0, m)
		}
	}
	for i, t := range d.Tests {
		put("test", t.ID, negNum(t.ID, i), t)
	}
	for id, b := range d.Banks {
		put("bank", id, 0, b)
	}
	for id, sh := range d.Sheets {
		put("sheet", id, 0, sh)
	}
	for id, r := range d.Results {
		put("result", id, 0, r)
	}
	for id, s := range d.Sessions {
		put("session", id, 0, s)
	}
	for id, p := range d.Practice {
		put("practice", id, 0, p)
	}
	for id, p := range d.ParentInvites {
		put("parentinv", id, 0, p)
	}
	for id, p := range d.Langs {
		put("lang", id, 0, p)
	}
	for id, p := range d.WebSessions {
		put("websess", id, 0, p)
	}
	for id, p := range d.Parents {
		put("parent", id, 0, p)
	}
	for id, p := range d.Cards {
		put("cardstat", id, 0, p)
	}
	for id, v := range d.Subscriptions {
		put("subscription", id, 0, v)
	}
	for id, v := range d.Orders {
		put("order", id, 0, v)
	}
	for id, v := range d.Centers {
		put("center", id, 0, v)
	}
	if d.LastTestID > 0 {
		put("meta", "lastTestID", 0, d.LastTestID)
	}
	if d.RegionDone != "" {
		put("meta", "regionDone", 0, d.RegionDone)
	}
	if d.RatingChannel != nil {
		put("meta", "ratingChannel", 0, d.RatingChannel)
	}
	if d.LeagueDone != "" {
		put("meta", "leagueDone", 0, d.LeagueDone)
	}
	if d.GameBackfilled {
		put("meta", "gameBackfilled", 0, true)
	}
	for id, v := range d.Gamers {
		put("gamer", id, 0, v)
	}
	for id, v := range d.Crm {
		put("crm", id, 0, v)
	}
	for id, v := range d.Att {
		put("att", id, 0, v)
	}
	for id, v := range d.Calib {
		put("calib", id, 0, v)
	}
	for id, v := range d.Refs {
		put("ref", id, 0, v)
	}
	for id, v := range d.Profiles {
		put("profile", id, 0, v)
	}
	for id, v := range d.Challenges {
		put("challenge", id, 0, v)
	}
	for id, v := range d.Courses {
		put("course", id, 0, v)
	}
	for id, v := range d.CourseProg {
		put("courseprog", id, 0, v)
	}
	for id, v := range d.Materials {
		put("material", id, 0, v)
	}
	for id, v := range d.Mistakes {
		put("mistake", id, 0, v)
	}
	for id, v := range d.EssayAI {
		put("essayai", id, 0, v)
	}
	for id, v := range d.Speaking {
		put("speaking", id, 0, v)
	}
	for id, v := range d.Books {
		put("book", id, 0, v)
	}
	for id, v := range d.BookProg {
		put("bookprog", id, 0, v)
	}
	for id, v := range d.CoursePays {
		put("coursepay", id, 0, v)
	}
	for id, v := range d.Spaces {
		put("space", id, 0, v)
	}
	for i, l := range d.TgLogs {
		put("tglog", l.ID, negNum(l.ID, i), l)
	}
	return out, err
}

// Save to'liq holatni (snapshot) oxirgi yozilgani bilan solishtirib, faqat farqni yozadi (bitta tranzaksiya)
func (p *SQLPersister) Save(cur map[string]docRow) error {
	tx, err := p.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	up, err := tx.Prepare(`INSERT INTO docs(kind,id,seq,data) VALUES(?,?,?,?)
		ON CONFLICT(kind,id) DO UPDATE SET seq=excluded.seq, data=excluded.data`)
	if err != nil {
		return err
	}
	defer up.Close()
	for k, r := range cur {
		if old, ok := p.last[k]; ok && old.seq == r.seq && bytes.Equal(old.data, r.data) {
			continue
		}
		kind, id, _ := strings.Cut(k, "\x00")
		if _, err := up.Exec(kind, id, r.seq, string(r.data)); err != nil {
			return err
		}
	}
	for k := range p.last {
		if _, ok := cur[k]; !ok {
			kind, id, _ := strings.Cut(k, "\x00")
			if _, err := tx.Exec(`DELETE FROM docs WHERE kind=? AND id=?`, kind, id); err != nil {
				return err
			}
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	p.last = cur
	return nil
}

// SaveRows faqat berilgan yozuvlarni yozadi (nil — o'chirilgan), bitta tranzaksiyada
func (p *SQLPersister) SaveRows(rows map[string]*docRow) error {
	tx, err := p.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for k, r := range rows {
		kind, id, _ := strings.Cut(k, "\x00")
		if r == nil {
			if _, ok := p.last[k]; ok {
				if _, err := tx.Exec(`DELETE FROM docs WHERE kind=? AND id=?`, kind, id); err != nil {
					return err
				}
			}
			continue
		}
		if old, ok := p.last[k]; ok && old.seq == r.seq && bytes.Equal(old.data, r.data) {
			continue
		}
		if _, err := tx.Exec(`INSERT INTO docs(kind,id,seq,data) VALUES(?,?,?,?)
			ON CONFLICT(kind,id) DO UPDATE SET seq=excluded.seq, data=excluded.data`, kind, id, r.seq, string(r.data)); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	for k, r := range rows {
		if r == nil {
			delete(p.last, k)
		} else {
			p.last[k] = *r
		}
	}
	return nil
}

// Load butun holatni bazadan o'qiydi
func (p *SQLPersister) Load(d *PersistedState) error {
	rows, err := p.db.Query(`SELECT kind, id, seq, data FROM docs ORDER BY kind, seq, rowid`)
	if err != nil {
		return err
	}
	defer rows.Close()
	*d = PersistedState{
		Memberships:   map[string]map[string]MemberStatus{},
		Banks:         map[string][]Question{},
		Sheets:        map[string]SheetInfo{},
		Results:       map[string][]ResultRow{},
		Sessions:      map[string]*ExamSession{},
		Practice:      map[string]*PracticeStat{},
		Cards:         map[string]*CardStat{},
		Parents:       map[string]*ParentLink{},
		ParentInvites: map[string]*ParentInvite{},
		Langs:         map[string]*ChatLang{},
		WebSessions:   map[string]*WebSession{},
		Subscriptions: map[string]*Subscription{},
		Orders:        map[string]*Order{},
		Centers:       map[string]*Center{},
		Gamers:        map[string]*Gamer{},
		Crm:           map[string]*CenterCRM{},
		Att:           map[string]*AttSheet{},
		Calib:         map[string]*ExamCalib{},
		Refs:          map[string]*RefAccount{},
		Challenges:    map[string]*Challenge{},
		Profiles:      map[string]*TeacherProfile{},
		Courses:       map[string]*Course{},
		CourseProg:    map[string]*CourseProgress{},
		Materials:     map[string]*Material{},
		Speaking:      map[string]*SpeakingRec{},
		Mistakes:      map[string]*MistakeBook{},
		EssayAI:       map[string]*EssayReview{},
		Spaces:        map[string]*Space{},
		CoursePays:    map[string]*CoursePayment{},
		Books:         map[string]*Book{},
		BookProg:      map[string]*BookProgress{},
	}
	last := map[string]docRow{}
	for rows.Next() {
		var kind, id, data string
		var seq int64
		if err := rows.Scan(&kind, &id, &seq, &data); err != nil {
			return err
		}
		b := []byte(data)
		var uerr error
		switch kind {
		case "group":
			var v Group
			uerr = json.Unmarshal(b, &v)
			d.Groups = append(d.Groups, v)
		case "student":
			var v Student
			uerr = json.Unmarshal(b, &v)
			d.Students = append(d.Students, v)
		case "membership":
			var v map[string]MemberStatus
			uerr = json.Unmarshal(b, &v)
			d.Memberships[id] = v
		case "test":
			var v Test
			uerr = json.Unmarshal(b, &v)
			d.Tests = append(d.Tests, v)
		case "bank":
			var v []Question
			uerr = json.Unmarshal(b, &v)
			d.Banks[id] = v
		case "sheet":
			var v SheetInfo
			uerr = json.Unmarshal(b, &v)
			d.Sheets[id] = v
		case "result":
			var v []ResultRow
			uerr = json.Unmarshal(b, &v)
			d.Results[id] = v
		case "session":
			var v ExamSession
			uerr = json.Unmarshal(b, &v)
			d.Sessions[id] = &v
		case "practice":
			var v PracticeStat
			uerr = json.Unmarshal(b, &v)
			d.Practice[id] = &v
		case "parentinv":
			var v ParentInvite
			uerr = json.Unmarshal(b, &v)
			d.ParentInvites[id] = &v
		case "lang":
			var v ChatLang
			uerr = json.Unmarshal(b, &v)
			d.Langs[id] = &v
		case "websess":
			var v WebSession
			uerr = json.Unmarshal(b, &v)
			d.WebSessions[id] = &v
		case "parent":
			var v ParentLink
			uerr = json.Unmarshal(b, &v)
			d.Parents[id] = &v
		case "cardstat":
			var v CardStat
			uerr = json.Unmarshal(b, &v)
			d.Cards[id] = &v
		case "subscription":
			var v Subscription
			uerr = json.Unmarshal(b, &v)
			d.Subscriptions[id] = &v
		case "order":
			var v Order
			uerr = json.Unmarshal(b, &v)
			d.Orders[id] = &v
		case "center":
			var v Center
			uerr = json.Unmarshal(b, &v)
			d.Centers[id] = &v
		case "meta":
			switch id {
			case "lastTestID":
				uerr = json.Unmarshal(b, &d.LastTestID)
			case "leagueDone":
				uerr = json.Unmarshal(b, &d.LeagueDone)
			case "regionDone":
				uerr = json.Unmarshal(b, &d.RegionDone)
			case "ratingChannel":
				uerr = json.Unmarshal(b, &d.RatingChannel)
			case "gameBackfilled":
				uerr = json.Unmarshal(b, &d.GameBackfilled)
			}
		case "gamer":
			var v Gamer
			uerr = json.Unmarshal(b, &v)
			d.Gamers[id] = &v
		case "crm":
			var v CenterCRM
			uerr = json.Unmarshal(b, &v)
			d.Crm[id] = &v
		case "att":
			var v AttSheet
			uerr = json.Unmarshal(b, &v)
			d.Att[id] = &v
		case "calib":
			var v ExamCalib
			uerr = json.Unmarshal(b, &v)
			d.Calib[id] = &v
		case "ref":
			var v RefAccount
			uerr = json.Unmarshal(b, &v)
			d.Refs[id] = &v
		case "challenge":
			var v Challenge
			uerr = json.Unmarshal(b, &v)
			d.Challenges[id] = &v
		case "profile":
			var v TeacherProfile
			uerr = json.Unmarshal(b, &v)
			d.Profiles[id] = &v
		case "course":
			var v Course
			uerr = json.Unmarshal(b, &v)
			d.Courses[id] = &v
		case "courseprog":
			var v CourseProgress
			uerr = json.Unmarshal(b, &v)
			d.CourseProg[id] = &v
		case "material":
			var v Material
			uerr = json.Unmarshal(b, &v)
			d.Materials[id] = &v
		case "mistake":
			var v MistakeBook
			uerr = json.Unmarshal(b, &v)
			d.Mistakes[id] = &v
		case "essayai":
			var v EssayReview
			uerr = json.Unmarshal(b, &v)
			d.EssayAI[id] = &v
		case "speaking":
			var v SpeakingRec
			uerr = json.Unmarshal(b, &v)
			d.Speaking[id] = &v
		case "book":
			var v Book
			uerr = json.Unmarshal(b, &v)
			d.Books[id] = &v
		case "bookprog":
			var v BookProgress
			uerr = json.Unmarshal(b, &v)
			d.BookProg[id] = &v
		case "coursepay":
			var v CoursePayment
			uerr = json.Unmarshal(b, &v)
			d.CoursePays[id] = &v
		case "space":
			var v Space
			uerr = json.Unmarshal(b, &v)
			d.Spaces[id] = &v
		case "tglog":
			var v TgLogMessage
			uerr = json.Unmarshal(b, &v)
			d.TgLogs = append(d.TgLogs, v)
		default:
			continue // noma'lum tur — keyingi versiyalar uchun
		}
		if uerr != nil {
			return fmt.Errorf("%s/%s: %w", kind, id, uerr)
		}
		last[kind+"\x00"+id] = docRow{seq: seq, data: b}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	// Bazadagi JSON kanonik shaklda bo'lmasligi mumkin — birinchi save'da qayta yozilmasligi uchun
	// "last"ni xotiradagi holatdan qayta hisoblaymiz.
	if cur, err := snapshot(d); err == nil {
		p.last = cur
	} else {
		p.last = last
	}
	return nil
}
