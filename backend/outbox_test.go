package main

import (
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// testlar uchun tez chegaralar
func fastLimits() OutboxLimits {
	return OutboxLimits{
		GlobalPerSec: 1000,
		GroupPerMin:  60_000,
		GroupBurst:   100,
		PrivPerSec:   1000,
		PrivBurst:    100,
		MaxTries:     3,
		MaxTries429:  3,
		Backoff:      5 * time.Millisecond,
		MaxPending:   1000,
		Tick:         time.Millisecond,
	}
}

func TestOutboxKeepsOrderPerChat(t *testing.T) {
	o := NewOutbox(fastLimits())
	var mu sync.Mutex
	got := map[int64][]int{}
	for i := 0; i < 20; i++ {
		for _, chat := range []int64{1, -100} {
			i, chat := i, chat
			o.Enqueue(chat, PrioNormal, "t", func() error {
				mu.Lock()
				got[chat] = append(got[chat], i)
				mu.Unlock()
				return nil
			})
		}
	}
	o.Close(2 * time.Second)
	for _, chat := range []int64{1, -100} {
		if len(got[chat]) != 20 {
			t.Fatalf("chat %d: %d ta xabar, 20 kutilgan", chat, len(got[chat]))
		}
		for i, v := range got[chat] {
			if v != i {
				t.Fatalf("chat %d: tartib buzilgan: %v", chat, got[chat])
			}
		}
	}
}

func TestOutboxRetries429ThenSucceeds(t *testing.T) {
	o := NewOutbox(fastLimits())
	defer o.Close(time.Second)
	var n int32
	err := o.Do(5, PrioHigh, "t", func() error {
		if atomic.AddInt32(&n, 1) < 3 {
			return &TgError{Method: "sendMessage", Code: 429, Desc: "Too Many Requests"}
		}
		return nil
	})
	if err != nil || n != 3 {
		t.Fatalf("err=%v urinish=%d, kutilgan: nil va 3", err, n)
	}
}

func TestOutboxNoRetryOn403(t *testing.T) {
	o := NewOutbox(fastLimits())
	defer o.Close(time.Second)
	var n int32
	err := o.Do(5, PrioHigh, "t", func() error {
		atomic.AddInt32(&n, 1)
		return &TgError{Method: "sendMessage", Code: 403, Desc: "bot was blocked by the user"}
	})
	var te *TgError
	if !errors.As(err, &te) || te.Code != 403 || n != 1 {
		t.Fatalf("err=%v urinish=%d, kutilgan: 403 va 1", err, n)
	}
}

func TestOutboxRetriesNetworkErrorLimited(t *testing.T) {
	o := NewOutbox(fastLimits())
	defer o.Close(time.Second)
	var n int32
	err := o.Do(-7, PrioNormal, "t", func() error {
		atomic.AddInt32(&n, 1)
		return errors.New("connection refused")
	})
	if err == nil || n != 3 {
		t.Fatalf("err=%v urinish=%d, kutilgan: xato va 3 (MaxTries)", err, n)
	}
}

func TestOutboxRejectsBulkWhenFull(t *testing.T) {
	lim := fastLimits()
	lim.MaxPending = 1
	o := NewOutbox(lim)
	block := make(chan struct{})
	o.Enqueue(1, PrioNormal, "t", func() error { <-block; return nil })
	if err := o.push(&outJob{chat: 2, prio: PrioBulk, what: "t", run: func() error { return nil }}); !errors.Is(err, ErrOutboxFull) {
		t.Fatalf("to'lgan navbatga ommaviy xabar: err=%v", err)
	}
	// muhim xabar baribir qabul qilinadi
	if err := o.push(&outJob{chat: 2, prio: PrioHigh, what: "t", run: func() error { return nil }}); err != nil {
		t.Fatalf("muhim xabar rad etildi: %v", err)
	}
	close(block)
	o.Close(time.Second)
	if p := o.Pending(); p != 0 {
		t.Fatalf("Close dan keyin %d ta xabar qoldi", p)
	}
}

func TestOutboxRejectsAfterClose(t *testing.T) {
	o := NewOutbox(fastLimits())
	o.Close(time.Second)
	if err := o.Do(1, PrioHigh, "t", func() error { return nil }); err == nil {
		t.Fatal("yopilgan navbat xabar qabul qildi")
	}
}

func TestOutboxPrivateChatRateLimited(t *testing.T) {
	lim := fastLimits()
	lim.PrivPerSec = 20 // 50 ms oralig'
	lim.PrivBurst = 1
	o := NewOutbox(lim)
	start := time.Now()
	for i := 0; i < 5; i++ {
		o.Enqueue(9, PrioNormal, "t", func() error { return nil })
	}
	o.Close(2 * time.Second)
	if d := time.Since(start); d < 150*time.Millisecond {
		t.Fatalf("5 xabar %v da ketdi — chat tezlik chegarasi ishlamadi", d)
	}
}
