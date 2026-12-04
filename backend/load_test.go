package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// Yuklama testi (3-etap): N ta virtual o'quvchi bitta testni bir vaqtda ishlaydi.
// Har biri testni ochadi, har INTERVAL'da bitta savolga javob beradi (/progress) va oxirida topshiradi.
// Haqiqiy HTTP (loopback), haqiqiy SQLite. Oddiy `go test` da o'tkazib yuboriladi:
//
//	LOAD=1 LOAD_N=10000 LOAD_INTERVAL=10s LOAD_Q=6 go test -run TestLoad -v -timeout 30m
//
// Maqsad (ROADMAP): p95 < 150 ms.

func envInt(k string, def int) int {
	if v, err := strconv.Atoi(os.Getenv(k)); err == nil && v > 0 {
		return v
	}
	return def
}

type latencies struct {
	mu sync.Mutex
	ms map[string][]float64
}

func (l *latencies) add(kind string, d time.Duration) {
	l.mu.Lock()
	l.ms[kind] = append(l.ms[kind], float64(d.Microseconds())/1000)
	l.mu.Unlock()
}

func pct(xs []float64, p float64) float64 {
	if len(xs) == 0 {
		return 0
	}
	i := int(float64(len(xs)-1) * p)
	return xs[i]
}

func TestLoad(t *testing.T) {
	if os.Getenv("LOAD") != "1" {
		t.Skip("yuklama testi: LOAD=1 bilan ishga tushiring")
	}
	n := envInt("LOAD_N", 10000)
	qn := envInt("LOAD_Q", 6)
	interval := 10 * time.Second
	if d, err := time.ParseDuration(os.Getenv("LOAD_INTERVAL")); err == nil {
		interval = d
	}

	store, err := NewStore(filepath.Join(t.TempDir(), "load.db"), false, "")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	// Guruh, N o'quvchi, savollar banki
	store.mu.Lock()
	store.Data.Groups = []Group{{ID: "gl", Name: "Yuklama", Subject: "Matematika"}}
	for i := 0; i < n; i++ {
		id := fmt.Sprintf("u%d", i)
		store.Data.Students = append(store.Data.Students, Student{ID: id, Name: "O'quvchi " + strconv.Itoa(i), GroupID: "gl"})
		store.Data.Memberships[id] = map[string]MemberStatus{"gl": MemberMember}
	}
	_ = store.save()
	store.mu.Unlock()

	bot := NewBotNotifier(store, nil, "")
	srv := &Server{
		live: NewLiveHub(store, bot), asks: NewAskBook(), store: store, bot: bot,
		auth: AuthConfig{DevAuth: true}, members: DevMembership{store: store},
	}
	defer srv.live.Close()
	ts := httptest.NewServer(srv.routes())
	defer ts.Close()

	client := &http.Client{
		Timeout:   30 * time.Second,
		// Caddy kabi: backendga cheklangan, qayta ishlatiladigan ulanishlar
		Transport: &http.Transport{MaxIdleConns: 512, MaxIdleConnsPerHost: 512, MaxConnsPerHost: 512},
	}
	var firstErr atomic.Value
	call := func(role, sid, method, path string, body any) (int, []byte, time.Duration) {
		var buf bytes.Buffer
		if body != nil {
			_ = json.NewEncoder(&buf).Encode(body)
		}
		req, _ := http.NewRequest(method, ts.URL+path, &buf)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Role", role)
		req.Header.Set("X-Student-Id", sid)
		start := time.Now()
		res, err := client.Do(req)
		if err != nil {
			firstErr.CompareAndSwap(nil, err.Error())
			return 0, nil, time.Since(start)
		}
		b, _ := io.ReadAll(res.Body)
		res.Body.Close()
		return res.StatusCode, b, time.Since(start)
	}

	bank := make([]map[string]any, qn)
	for i := range bank {
		bank[i] = map[string]any{"id": fmt.Sprintf("q%d", i), "text": fmt.Sprintf("%d+%d?", i, i), "options": []string{"1", "2", "3", "4"}, "correct": i % 4}
	}
	durMin := int(interval.Minutes()*float64(qn+2)) + 2
	c, b, _ := call("teacher", "", "POST", "/api/tests", map[string]any{
		"test": map[string]any{"title": "Yuklama", "groupIds": []string{"gl"}, "durationMin": durMin, "status": "active", "mode": "questions", "antiCheat": true},
		"bank": bank,
	})
	if c != http.StatusCreated {
		t.Fatalf("test yaratilmadi: %d %s", c, b)
	}
	var created struct{ ID string }
	_ = json.Unmarshal(b, &created)
	id := created.ID

	lat := &latencies{ms: map[string][]float64{}}
	var errs, reqs atomic.Int64
	var codesMu sync.Mutex
	codes := map[int]int{} // xato kodlari (0 — ulanish xatosi)
	var memPeak atomic.Uint64
	stopMem := make(chan struct{})
	go func() {
		for {
			select {
			case <-stopMem:
				return
			case <-time.After(500 * time.Millisecond):
				var m runtime.MemStats
				runtime.ReadMemStats(&m)
				if m.HeapInuse > memPeak.Load() {
					memPeak.Store(m.HeapInuse)
				}
			}
		}
	}()

	begin := time.Now()
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			sid := fmt.Sprintf("u%d", i)
			r := rand.New(rand.NewSource(int64(i)))
			// Hamma birdan kirmaydi: birinchi interval davomida tarqaladi
			time.Sleep(time.Duration(r.Int63n(int64(interval))))
			do := func(kind, method, path string, body any) {
				c, _, d := call("student", sid, method, path, body)
				reqs.Add(1)
				if c != http.StatusOK {
					errs.Add(1)
					codesMu.Lock()
					codes[c]++
					codesMu.Unlock()
				}
				lat.add(kind, d)
			}
			do("exam", "GET", "/api/tests/"+id+"/exam", nil)
			answers := map[string]any{}
			for q := 0; q < qn; q++ {
				time.Sleep(interval)
				answers[fmt.Sprintf("q%d", q)] = map[string]any{"c": r.Intn(4)}
				do("progress", "POST", "/api/tests/"+id+"/progress", map[string]any{"answers": answers})
			}
			do("submit", "POST", "/api/tests/"+id+"/submit", map[string]any{"answers": answers})
		}(i)
	}
	wg.Wait()
	close(stopMem)
	took := time.Since(begin)

	t.Logf("%d o'quvchi, %d savol, har %s: %d so'rov %s da (%.0f so'rov/s), xato: %d, heap cho'qqisi: %d MB",
		n, qn, interval, reqs.Load(), took.Round(time.Second), float64(reqs.Load())/took.Seconds(), errs.Load(), memPeak.Load()>>20)
	kinds := []string{"exam", "progress", "submit"}
	for _, k := range kinds {
		xs := lat.ms[k]
		sort.Float64s(xs)
		t.Logf("  %-8s n=%-6d p50=%6.1f ms  p95=%6.1f ms  p99=%6.1f ms  max=%6.1f ms", k, len(xs), pct(xs, .5), pct(xs, .95), pct(xs, .99), pct(xs, 1))
	}
	store.mu.RLock()
	rows := len(store.Data.Results[id])
	store.mu.RUnlock()
	if rows != n {
		t.Errorf("natijalar: %d / %d", rows, n)
	}
	if errs.Load() > 0 {
		t.Errorf("%d ta so'rov xato bilan tugadi: %v (birinchisi: %v)", errs.Load(), codes, firstErr.Load())
	}
}
