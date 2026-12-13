package main

import (
	"encoding/json"
	"log"
	"strings"
	"sync"
	"time"
)

// 3-etap: kechiktirib yozish (write-behind).
//
// Ilova xotiradan ishlaydi, disk esa orqada yangilanadi: so'rov bazaga yozilishini kutmaydi.
//   - touch(kind, id) — bitta yozuv o'zgardi (issiq yo'llar: /progress, /submit, mashq, a'zolik).
//     Diskka faqat shu yozuv JSON bo'lib yoziladi.
//   - save() — nima o'zgargani noma'lum (kamdan-kam amallar: test yaratish, o'chirish...).
//     Butun holat solishtirilib, faqat farq yoziladi.
// Yozuvchi goroutine o'zgarishlarni flushDelay ichida yig'ib, bitta tranzaksiyada yozadi.
// Server to'satdan o'chsa, oxirgi ~flushDelay dagi o'zgarishlar yo'qolishi mumkin;
// to'g'ri to'xtatilganda (SIGTERM) Close() hammasini yozib bo'ladi.
//
// Lock tartibi: mu -> dmu. Diskka yozish mu ushlanmagan holda bo'ladi.

const flushDelay = 300 * time.Millisecond

type writeBehind struct {
	dmu      sync.Mutex
	dirty    map[string]struct{} // "kind\x00id"
	dirtyAll bool
	kick     chan struct{}
	done     chan struct{}
	flushMu  sync.Mutex // persister'ga bitta yozuvchi
	stopOnce sync.Once
}

func (s *Store) startWriter() {
	s.wb.dirty = map[string]struct{}{}
	s.wb.kick = make(chan struct{}, 1)
	s.wb.done = make(chan struct{})
	go func() {
		for {
			select {
			case <-s.wb.done:
				return
			case <-s.wb.kick:
			}
			time.Sleep(flushDelay) // o'zgarishlar yig'ilsin
			if err := s.Flush(); err != nil {
				log.Printf("❌ Bazaga yozib bo'lmadi: %v", err)
			}
		}
	}()
}

func (s *Store) signalWriter() {
	select {
	case s.wb.kick <- struct{}{}:
	default:
	}
}

// touch: bitta yozuv o'zgardi. store.mu (yozish) ushlab turilganda chaqiriladi.
func (s *Store) touch(kind, id string) {
	s.wb.dmu.Lock()
	s.wb.dirty[kind+"\x00"+id] = struct{}{}
	s.wb.dmu.Unlock()
	s.signalWriter()
}

// save: nima o'zgargani noma'lum — keyingi yozishda butun holat solishtiriladi.
// store.mu (yozish) ushlab turilganda chaqiriladi.
func (s *Store) save() error {
	s.wb.dmu.Lock()
	s.wb.dirtyAll = true
	s.wb.dmu.Unlock()
	s.signalWriter()
	return nil
}

// Flush yig'ilgan o'zgarishlarni hozir yozadi. store.mu ushlanmagan holda chaqiriladi.
func (s *Store) Flush() error {
	s.wb.flushMu.Lock()
	defer s.wb.flushMu.Unlock()

	s.mu.RLock()
	s.wb.dmu.Lock()
	all, keys := s.wb.dirtyAll, s.wb.dirty
	s.wb.dirtyAll, s.wb.dirty = false, map[string]struct{}{}
	s.wb.dmu.Unlock()
	var full map[string]docRow
	var err error
	// Bitta yozuvlar: lock ostida faqat nusxa olinadi, JSON'ga o'girish lock'dan tashqarida
	type pending struct {
		seq int64
		v   any // nil — yozuv o'chirilgan
	}
	var picked map[string]pending
	if all {
		full, err = snapshot(&s.Data)
	} else if len(keys) > 0 {
		picked = make(map[string]pending, len(keys))
		for k := range keys {
			kind, id, _ := strings.Cut(k, "\x00")
			seq, v := s.docLocked(kind, id)
			if _, skip := v.(skipDoc); skip {
				continue // to'liq solishtirishda yoziladi
			}
			picked[k] = pending{seq, v}
		}
	}
	s.mu.RUnlock()

	var part map[string]*docRow // nil qiymat — yozuv o'chirilgan
	if len(picked) > 0 {
		part = make(map[string]*docRow, len(picked))
		for k, p := range picked {
			if p.v == nil {
				part[k] = nil
				continue
			}
			b, merr := json.Marshal(p.v)
			if merr != nil {
				err = merr
				break
			}
			part[k] = &docRow{seq: p.seq, data: b}
		}
	}

	if err == nil {
		switch {
		case all:
			err = s.persist.Save(full)
		case len(part) > 0:
			err = s.persist.SaveRows(part)
		}
	}
	if err != nil { // keyingi safar qayta urinib ko'riladi
		s.wb.dmu.Lock()
		if all {
			s.wb.dirtyAll = true
		}
		for k := range keys {
			s.wb.dirty[k] = struct{}{}
		}
		s.wb.dmu.Unlock()
	}
	return err
}

// docLocked: bitta yozuvning nusxasi va tartib raqami (snapshot bilan bir xil shaklda; nil — o'chirilgan).
// store.mu ushlab turilganda chaqiriladi. Nusxa sayoz: sessiya javoblari va natija qatorlari
// joyida o'zgartirilmaydi (har safar yangisi bilan almashtiriladi), shuning uchun lock'dan keyin
// ham xavfsiz o'qiladi.
func (s *Store) docLocked(kind, id string) (int64, any) {
	d := &s.Data
	switch kind {
	case "session":
		if v, ok := d.Sessions[id]; ok {
			c := *v
			return 0, &c
		}
	case "result":
		if v, ok := d.Results[id]; ok {
			return 0, append([]ResultRow(nil), v...)
		}
	case "gamer":
		if v, ok := d.Gamers[id]; ok {
			return 0, v.clone()
		}
	case "crm":
		if v, ok := d.Crm[id]; ok {
			return 0, v.clone()
		}
	case "att":
		if v, ok := d.Att[id]; ok {
			return 0, v.clone()
		}
	case "ref":
		if v, ok := d.Refs[id]; ok {
			return 0, v.clone()
		}
	case "challenge":
		if v, ok := d.Challenges[id]; ok {
			return 0, v.clone()
		}
	case "course":
		if v, ok := d.Courses[id]; ok {
			return 0, v.clone()
		}
	case "courseprog":
		if v, ok := d.CourseProg[id]; ok {
			return 0, v.clone()
		}
	case "material":
		if v, ok := d.Materials[id]; ok {
			c := *v
			return 0, &c
		}
	case "mistake":
		if v, ok := d.Mistakes[id]; ok {
			return 0, v.clone()
		}
	case "coursepay":
		if v, ok := d.CoursePays[id]; ok {
			c := *v
			return 0, &c
		}
	case "space":
		if v, ok := d.Spaces[id]; ok {
			return 0, v.clone()
		}
	case "book":
		if v, ok := d.Books[id]; ok {
			return 0, v.clone()
		}
	case "bookprog":
		if v, ok := d.BookProg[id]; ok {
			return 0, v.clone()
		}
	case "essayai":
		if v, ok := d.EssayAI[id]; ok {
			c := *v // Items yozilgandan keyin o'zgarmaydi
			return 0, &c
		}
	case "speaking":
		if v, ok := d.Speaking[id]; ok {
			c := *v
			c.Clips = append([]SpeakClip(nil), v.Clips...)
			return 0, &c
		}
	case "profile":
		if v, ok := d.Profiles[id]; ok {
			c := *v
			return 0, &c
		}
	case "calib":
		if v, ok := d.Calib[id]; ok {
			c := *v
			c.B = append([]float64(nil), v.B...)
			return 0, &c
		}
	case "practice":
		if v, ok := d.Practice[id]; ok {
			c := *v
			return 0, &c
		}
	case "parentinv":
		if v, ok := d.ParentInvites[id]; ok {
			c := *v
			return 0, &c
		}
	case "lang":
		if v, ok := d.Langs[id]; ok {
			c := *v
			return 0, &c
		}
	case "websess":
		if v, ok := d.WebSessions[id]; ok {
			c := *v
			return 0, &c
		}
	case "parent":
		if v, ok := d.Parents[id]; ok {
			c := *v
			return 0, &c
		}
	case "cardstat":
		if v, ok := d.Cards[id]; ok {
			c := *v
			c.Known = append([]string(nil), v.Known...)
			c.Hard = map[string]int{}
			for k, n := range v.Hard {
				c.Hard[k] = n
			}
			return 0, &c
		}
	case "subscription":
		if v, ok := d.Subscriptions[id]; ok {
			return 0, v.clone()
		}
	case "order":
		if v, ok := d.Orders[id]; ok {
			c := *v
			c.GroupIDs = append([]string(nil), v.GroupIDs...)
			return 0, &c
		}
	case "membership":
		if v, ok := d.Memberships[id]; ok && len(v) > 0 {
			c := make(map[string]MemberStatus, len(v))
			for g, st := range v {
				c[g] = st
			}
			return 0, c
		}
	case "test":
		for i, t := range d.Tests {
			if t.ID == id {
				return negNum(t.ID, i), t
			}
		}
	case "student":
		for i, st := range d.Students {
			if st.ID == id {
				return int64(i), st
			}
		}
	default:
		// Boshqa turlar uchun touch ishlatilmaydi — to'liq solishtirishga o'tamiz
		s.wb.dmu.Lock()
		s.wb.dirtyAll = true
		s.wb.dmu.Unlock()
		s.signalWriter()
		return 0, skipDoc{}
	}
	return 0, nil
}

// skipDoc: touch qo'llab-quvvatlamaydigan tur — o'chirilgan deb hisoblanmasin
type skipDoc struct{}
