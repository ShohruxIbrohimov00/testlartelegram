package main

import (
	"encoding/hex"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"
)

// signInitData Telegram qanday imzolasa, xuddi shunday imzolaydi (test uchun)
func signInitData(t *testing.T, botToken string, fields map[string]string) string {
	t.Helper()
	keys := make([]string, 0, len(fields))
	for k := range fields {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	lines := make([]string, 0, len(keys))
	for _, k := range keys {
		lines = append(lines, k+"="+fields[k])
	}
	secret := hmacSHA256([]byte("WebAppData"), []byte(botToken))
	hash := hex.EncodeToString(hmacSHA256(secret, []byte(strings.Join(lines, "\n"))))
	v := url.Values{}
	for k, val := range fields {
		v.Set(k, val)
	}
	v.Set("hash", hash)
	return v.Encode()
}

func TestValidateInitData(t *testing.T) {
	const token = "123456:TEST-TOKEN"
	now := time.Unix(1_800_000_000, 0)
	fields := map[string]string{
		"auth_date": strconv.FormatInt(now.Add(-time.Minute).Unix(), 10),
		"query_id":  "AAH",
		"user":      `{"id":42,"first_name":"Ali","last_name":"Valiyev"}`,
	}
	good := signInitData(t, token, fields)

	u, err := ValidateInitData(good, token, now)
	if err != nil {
		t.Fatalf("to'g'ri initData rad etildi: %v", err)
	}
	if u.ID != 42 || u.FullName() != "Ali Valiyev" {
		t.Fatalf("user noto'g'ri: %+v", u)
	}

	if _, err := ValidateInitData(good, "boshqa:token", now); err == nil {
		t.Fatal("boshqa token bilan qabul qilindi")
	}

	tampered := strings.Replace(good, "42", "43", 1)
	if _, err := ValidateInitData(tampered, token, now); err == nil {
		t.Fatal("o'zgartirilgan user qabul qilindi")
	}

	if _, err := ValidateInitData(good, token, now.Add(25*time.Hour)); err == nil {
		t.Fatal("eskirgan initData qabul qilindi")
	}

	if _, err := ValidateInitData("user=%7B%7D", token, now); err == nil {
		t.Fatal("hash'siz initData qabul qilindi")
	}
}
