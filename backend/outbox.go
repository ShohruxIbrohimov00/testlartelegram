package main

import (
	"errors"
	"log"
	"net/http"
	"sort"
	"sync"
	"time"
)

// Outbox — Telegram'ga yuboriladigan xabarlar navbati.
//
// Telegram cheklovlari (Bot API FAQ): bot jami ~30 xabar/s, bitta guruhga ~20 xabar/daqiqa,
// bitta shaxsiy chatga ~1 xabar/s. Oshib ketsa — 429 "Too Many Requests" (retry_after bilan).
// Navbatsiz yuborishda (har xabarga goroutine) ommaviy yuborishda xabarlar jimgina yo'qolardi.
//
//   - Har chatning o'z yo'lagi (lane): xabarlar tartibi saqlanadi, chat tezligi chegaralanadi.
//   - Umumiy tezlik — token bucket.
//   - Muhimlik: PrioHigh (foydalanuvchi javob kutyapti) > PrioNormal (guruh e'lonlari) > PrioBulk
//     (ota-ona hisobotlari va boshqa ommaviy xabarlar).
//   - 429 — retry_after kutib qayta; tarmoq/5xx — bir necha marta, oraliq oshib boradi;
//     400/403 (chat yo'q, bot bloklangan) — qayta urinilmaydi.
//   - Navbat xotirada: server to'xtaganda Close() qolganini yuborishga ulgurishga harakat qiladi.

type Prio int

const (
	PrioBulk Prio = iota
	PrioNormal
	PrioHigh
)

type OutboxLimits struct {
	GlobalPerSec float64       // jami xabar/s
	GroupPerMin  float64       // bitta guruh/kanalga xabar/daqiqa
	GroupBurst   float64       // guruhga ketma-ket darhol yuborish mumkin bo'lgan soni
	PrivPerSec   float64       // bitta shaxsiy chatga xabar/s
	PrivBurst    float64       // shaxsiy chatga ketma-ket
	MaxTries     int           // tarmoq/5xx xatosida urinishlar soni
	MaxTries429  int           // 429 da urinishlar soni
	Backoff      time.Duration // birinchi qayta urinishgacha (keyin ikki baravar)
	MaxPending   int           // navbat to'lsa — ommaviy (PrioBulk) xabarlar qabul qilinmaydi
	Tick         time.Duration // navbat bo'sh bo'lmaganda tekshirish oralig'i
}

func DefaultOutboxLimits() OutboxLimits {
	return OutboxLimits{
		GlobalPerSec: 25, // 30 dan biroz past — sinxron chaqiruvlar (getChatMember...) uchun zaxira
		GroupPerMin:  18,
		GroupBurst:   3,
		PrivPerSec:   1,
		PrivBurst:    3,
		MaxTries:     4,
		MaxTries429:  8,
		Backoff:      2 * time.Second,
		MaxPending:   200_000,
		Tick:         20 * time.Millisecond,
	}
}

var ErrOutboxFull = errors.New("xabarlar navbati to'lgan")

type outJob struct {
	chat  int64
	prio  Prio
	what  string // log uchun (masalan, "sendMessage")
	run   func() error
	done  chan error // nil — natija kutilmaydi
	tries int
	seq   uint64 // navbatga qo'yilish tartibi
}

type chatLane struct {
	jobs      []*outJob
	tokens    float64
	refilled  time.Time
	notBefore time.Time // 429 yoki qayta urinishdan keyin shu paytgacha kutadi
	busy      bool      // xabar yuborilmoqda (chatda bir vaqtda bittadan — tartib saqlanadi)
	idleSince time.Time
}

type Outbox struct {
	lim OutboxLimits

	mu       sync.Mutex
	lanes    map[int64]*chatLane
	pending  int // navbatda + yuborilayotgan
	tokens   float64
	refilled time.Time
	seq      uint64
	closed   bool
	idle     *sync.Cond // pending == 0 bo'lganda

	wake chan struct{}
	stop chan struct{}
	now  func() time.Time // testlarda almashtiriladi
}

func NewOutbox(lim OutboxLimits) *Outbox {
	o := &Outbox{
		lim:    lim,
		lanes:  map[int64]*chatLane{},
		tokens: lim.GlobalPerSec,
		wake:   make(chan struct{}, 1),
		stop:   make(chan struct{}),
		now:    time.Now,
	}
	o.idle = sync.NewCond(&o.mu)
	o.refilled = o.now()
	go o.loop()
	return o
}

// isPrivate: Telegram'da shaxsiy chat ID musbat, guruh/kanal — manfiy
func isPrivate(chat int64) bool { return chat > 0 }

func (o *Outbox) signal() {
	select {
	case o.wake <- struct{}{}:
	default:
	}
}

func (o *Outbox) push(j *outJob) error {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.closed {
		return errors.New("xabarlar navbati yopilgan")
	}
	if j.prio == PrioBulk && o.pending >= o.lim.MaxPending {
		return ErrOutboxFull
	}
	ln := o.lanes[j.chat]
	if ln == nil {
		ln = &chatLane{tokens: o.burst(j.chat), refilled: o.now()}
		o.lanes[j.chat] = ln
	}
	o.seq++
	j.seq = o.seq
	ln.jobs = append(ln.jobs, j)
	o.pending++
	o.signal()
	return nil
}

// Enqueue: amal navbatga qo'yiladi, natija kutilmaydi (xato logga yoziladi)
func (o *Outbox) Enqueue(chat int64, prio Prio, what string, fn func() error) {
	if err := o.push(&outJob{chat: chat, prio: prio, what: what, run: fn}); err != nil {
		log.Printf("[outbox] %s -> %d: %v", what, chat, err)
	}
}

// Do: amal navbat orqali bajariladi, natijasi kutiladi (masalan, so'rovnoma ID'si kerak bo'lsa)
func (o *Outbox) Do(chat int64, prio Prio, what string, fn func() error) error {
	j := &outJob{chat: chat, prio: prio, what: what, run: fn, done: make(chan error, 1)}
	if err := o.push(j); err != nil {
		return err
	}
	return <-j.done
}

// Close: yangi xabar qabul qilinmaydi, navbatdagilar timeout gacha yuboriladi
func (o *Outbox) Close(timeout time.Duration) {
	o.mu.Lock()
	if o.closed {
		o.mu.Unlock()
		return
	}
	o.closed = true
	o.mu.Unlock()

	finished := make(chan struct{})
	go func() {
		o.mu.Lock()
		for o.pending > 0 {
			o.idle.Wait()
		}
		o.mu.Unlock()
		close(finished)
	}()
	select {
	case <-finished:
	case <-time.After(timeout):
		o.mu.Lock()
		log.Printf("[outbox] to'xtatildi, %d ta xabar yuborilmay qoldi", o.pending)
		o.mu.Unlock()
	}
	close(o.stop)
}

// Pending: navbatdagi va yuborilayotgan xabarlar soni
func (o *Outbox) Pending() int {
	o.mu.Lock()
	defer o.mu.Unlock()
	return o.pending
}

func (o *Outbox) burst(chat int64) float64 {
	if isPrivate(chat) {
		return o.lim.PrivBurst
	}
	return o.lim.GroupBurst
}

func (o *Outbox) ratePerSec(chat int64) float64 {
	if isPrivate(chat) {
		return o.lim.PrivPerSec
	}
	return o.lim.GroupPerMin / 60
}

func (o *Outbox) loop() {
	for {
		busy := o.dispatch()
		var tick <-chan time.Time
		if busy {
			tick = time.After(o.lim.Tick)
		}
		select {
		case <-o.stop:
			return
		case <-o.wake:
		case <-tick:
		}
	}
}

// dispatch: tayyor yo'laklardan xabarlarni yuborishga chiqaradi. Navbatda xabar qolgan bo'lsa true.
func (o *Outbox) dispatch() bool {
	o.mu.Lock()
	defer o.mu.Unlock()
	now := o.now()

	o.tokens += now.Sub(o.refilled).Seconds() * o.lim.GlobalPerSec
	if o.tokens > o.lim.GlobalPerSec {
		o.tokens = o.lim.GlobalPerSec
	}
	o.refilled = now

	type cand struct {
		chat int64
		ln   *chatLane
	}
	var ready []cand
	for chat, ln := range o.lanes {
		ln.tokens += now.Sub(ln.refilled).Seconds() * o.ratePerSec(chat)
		if b := o.burst(chat); ln.tokens > b {
			ln.tokens = b
		}
		ln.refilled = now
		if len(ln.jobs) == 0 {
			// Bo'sh yo'lak bir oz saqlanadi: guruh chegarasini qayta yaratib aylanib o'tib bo'lmasin
			if !ln.busy && now.Sub(ln.idleSince) > 2*time.Minute {
				delete(o.lanes, chat)
			}
			continue
		}
		if ln.busy || now.Before(ln.notBefore) || ln.tokens < 1 {
			continue
		}
		ready = append(ready, cand{chat, ln})
	}
	// Avval muhimrog'i, keyin navbatga ertaroq qo'yilgani
	sort.Slice(ready, func(i, j int) bool {
		a, b := ready[i].ln.jobs[0], ready[j].ln.jobs[0]
		if a.prio != b.prio {
			return a.prio > b.prio
		}
		return a.seq < b.seq
	})
	for _, c := range ready {
		if o.tokens < 1 {
			break
		}
		o.tokens--
		c.ln.tokens--
		c.ln.busy = true
		j := c.ln.jobs[0]
		c.ln.jobs = c.ln.jobs[1:]
		go o.exec(c.ln, j)
	}
	return o.pending > 0
}

func (o *Outbox) exec(ln *chatLane, j *outJob) {
	err := j.run()
	j.tries++

	o.mu.Lock()
	defer o.mu.Unlock()
	ln.busy = false
	if delay, retry := o.retryAfter(j, err); retry {
		// Qayta urinish — chat navbatining boshiga (tartib buzilmasin)
		ln.notBefore = o.now().Add(delay)
		ln.jobs = append([]*outJob{j}, ln.jobs...)
		o.signal()
		return
	}
	if len(ln.jobs) == 0 {
		ln.idleSince = o.now()
	}
	o.pending--
	if err != nil && j.done == nil {
		log.Printf("[outbox] %s -> %d: %v (%d urinish)", j.what, j.chat, err, j.tries)
	}
	if j.done != nil {
		j.done <- err
	}
	if o.pending == 0 {
		o.idle.Broadcast()
	}
	o.signal()
}

// retryAfter: xatodan keyin qayta urinish kerakmi va qancha kutib
func (o *Outbox) retryAfter(j *outJob, err error) (time.Duration, bool) {
	if err == nil {
		return 0, false
	}
	var te *TgError
	if errors.As(err, &te) {
		switch {
		case te.Code == http.StatusTooManyRequests:
			if j.tries >= o.lim.MaxTries429 {
				return 0, false
			}
			d := time.Duration(te.RetryAfter) * time.Second
			if d <= 0 {
				d = o.lim.Backoff
			}
			return d, true
		case te.Code >= 500:
			// pastda — tarmoq xatosi kabi
		default:
			return 0, false // 400/403: chat yo'q, bot bloklangan, huquq yo'q — qayta urinish foydasiz
		}
	} else if err.Error() == "BOT_TOKEN yo'q" {
		return 0, false
	}
	if j.tries >= o.lim.MaxTries {
		return 0, false
	}
	return o.lim.Backoff << (j.tries - 1), true
}
