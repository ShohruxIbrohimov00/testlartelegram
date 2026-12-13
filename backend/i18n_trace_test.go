package main

import (
	"fmt"
	"os"
	"sync"
	"testing"
)

// TR_TRACE=fayl: testlarda chiqqan, lug'atda yo'q matnlar ro'yxati
func TestMain(m *testing.M) {
	if p := os.Getenv("TR_TRACE"); p != "" {
		f, err := os.Create(p)
		if err != nil {
			panic(err)
		}
		var mu sync.Mutex
		seen := map[string]bool{}
		trTrace = func(kind, line string) {
			mu.Lock()
			defer mu.Unlock()
			if k := kind + "|" + line; !seen[k] {
				seen[k] = true
				fmt.Fprintln(f, k)
			}
		}
	}
	os.Exit(m.Run())
}
