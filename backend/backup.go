package main

import (
	"log"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const (
	backupEvery = 6 * time.Hour
	backupKeep  = 28 // ~7 kun
)

func dbPathOrDefault() string {
	if p := os.Getenv("DB_PATH"); p != "" {
		return p
	}
	return "data/testmarkaz.db"
}

// StartBackups: bazaning nusxasi har 6 soatda data/backups ga yoziladi, eskilari o'chiriladi.
// Cheklar (data/receipts) fayl sifatida alohida turadi — ularni ham server zaxirasiga qo'shing.
func StartBackups(store *Store, dbPath string) {
	dir := filepath.Join(filepath.Dir(dbPath), "backups")
	run := func() {
		// Xotiradagi o'zgarishlar avval diskka tushsin
		_ = store.Flush()
		name := filepath.Join(dir, "testmarkaz-"+time.Now().Format("20060102-1504")+".db")
		if err := store.persist.Backup(name); err != nil {
			log.Printf("[backup] %v", err)
			return
		}
		ents, _ := os.ReadDir(dir)
		var files []string
		for _, e := range ents {
			if strings.HasPrefix(e.Name(), "testmarkaz-") && strings.HasSuffix(e.Name(), ".db") {
				files = append(files, e.Name())
			}
		}
		sort.Strings(files)
		for len(files) > backupKeep {
			_ = os.Remove(filepath.Join(dir, files[0]))
			files = files[1:]
		}
		log.Printf("💾 Zaxira nusxa: %s", name)
	}
	go func() {
		time.Sleep(30 * time.Second)
		run()
		for range time.Tick(backupEvery) {
			run()
		}
	}()
}
