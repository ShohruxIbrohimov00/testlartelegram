package main

import (
	"fmt"
	"os"
	"sort"
	"sync"
	"testing"
	"time"
)

// Jonli musobaqa yuklamasi: N o'yinchi (har biri SSE obunachi) bitta savolga deyarli bir vaqtda javob beradi.
//
//	LOAD=1 LIVE_N=2000 go test -run TestLiveLoad -v
func TestLiveLoad(t *testing.T) {
	if os.Getenv("LOAD") != "1" {
		t.Skip("LOAD=1 bilan ishga tushiring")
	}
	n := envInt("LIVE_N", 1000)
	srv, h := newTestServer(t)
	_, b := do(t, h, teacher, "POST", "/api/tests", liveReq(20, liveBank))
	test, _ := srv.snapshotTest(b["id"].(string))
	g := srv.live.game(test)
	g.mu.Lock()
	subs := make([]*liveSub, n)
	for i := 0; i < n; i++ {
		id := fmt.Sprintf("s%d", i)
		g.addPlayerLocked(id, "O'quvchi "+id)
		subs[i] = &liveSub{studentID: id, ch: make(chan []byte, 1)}
		g.subs[subs[i]] = true
	}
	g.nextLocked() // 1-savol
	g.mu.Unlock()

	// Obunachilar xabarlarni o'qib turadi (telefonlar)
	stop := make(chan struct{})
	var got sync.WaitGroup
	for _, s := range subs {
		got.Add(1)
		go func(s *liveSub) {
			defer got.Done()
			for {
				select {
				case <-s.ch:
				case <-stop:
					return
				}
			}
		}(s)
	}

	lat := make([]float64, n)
	var wg sync.WaitGroup
	t0 := time.Now()
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			s := time.Now()
			g.mu.Lock()
			g.answerLocked(g.players[fmt.Sprintf("s%d", i)], 0, Answer{C: &[]int{i % 3}[0]})
			g.mu.Unlock()
			lat[i] = float64(time.Since(s).Microseconds()) / 1000
		}(i)
	}
	wg.Wait()
	all := time.Since(t0)

	bs := time.Now()
	g.mu.Lock()
	g.broadcastLocked() // savol davomida (hisoblagich)
	g.revealLocked()    // natija: taqsimot + top + har kimga o'z o'rni
	g.mu.Unlock()
	bt := time.Since(bs)
	close(stop)
	got.Wait()
	sort.Float64s(lat)
	t.Logf("%d o'yinchi javobi %v da; javob p50=%.2f ms p99=%.2f ms max=%.2f ms; 2 ta tarqatish (har biri %d obunachiga) %v",
		n, all, pct(lat, .5), pct(lat, .99), lat[n-1], n, bt)
}
