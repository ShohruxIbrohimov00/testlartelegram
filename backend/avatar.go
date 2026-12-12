package main

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"time"
)

// Profil rasmlari: foydalanuvchining Telegram'dagi rasmi bot orqali olinadi va diskda keshlanadi.
// Rasmni faqat o'zi va u bilan bir guruhdagilar ko'radi. Telegram'da rasmi yo'q yoki yashirgan bo'lsa — 204,
// ilova bosh harflarni chizadi. Rasm hech qachon ochiq /api/media papkasiga tushmaydi.

const (
	avatarTTL     = 3 * 24 * time.Hour
	avatarNoneTTL = 24 * time.Hour
	avatarMax     = 1 << 20
)

var avatarSlots = make(chan struct{}, 4) // Telegram'ga bir vaqtda ko'pi bilan 4 ta so'rov

func avatarFile(sid string) string {
	h := sha256.Sum256([]byte(sid))
	return filepath.Join(filepath.Dir(dbPathOrDefault()), "avatars", hex.EncodeToString(h[:12])+".jpg")
}

// GetUserPhoto: profil rasmining kichik nusxasi; rasm yo'q bo'lsa nil
func (c *TgClient) GetUserPhoto(userID int64) ([]byte, error) {
	var ph struct {
		Photos [][]struct {
			FileID string `json:"file_id"`
			Width  int    `json:"width"`
		} `json:"photos"`
	}
	if err := c.call("getUserProfilePhotos", url.Values{"user_id": {strconv.FormatInt(userID, 10)}, "limit": {"1"}}, &ph); err != nil {
		return nil, err
	}
	if len(ph.Photos) == 0 || len(ph.Photos[0]) == 0 {
		return nil, nil
	}
	pick := ph.Photos[0][0]
	for _, s := range ph.Photos[0] { // o'sish tartibida: 160 dan kichik bo'lmagan birinchisi
		if pick = s; s.Width >= 160 {
			break
		}
	}
	var f struct {
		Path string `json:"file_path"`
	}
	if err := c.call("getFile", url.Values{"file_id": {pick.FileID}}, &f); err != nil {
		return nil, err
	}
	resp, err := c.http.Get(fmt.Sprintf("%s/file/bot%s/%s", c.base, c.token, f.Path))
	if err != nil {
		return nil, c.hideToken(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, errors.New("telegram fayl: " + resp.Status)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, avatarMax+1))
	if err != nil || len(data) > avatarMax {
		return nil, errors.New("profil rasmi o'qilmadi")
	}
	return data, nil
}

// canSeeAvatarLocked: o'zi yoki umumiy guruhi bor odam
func (st *Store) canSeeAvatarLocked(viewer, sid string) bool {
	if viewer == sid {
		return true
	}
	in := func(m MemberStatus) bool { return m == MemberMember || m == MemberAdmin }
	mine := st.Data.Memberships[viewer]
	for gid, m := range st.Data.Memberships[sid] {
		if in(m) && in(mine[gid]) {
			return true
		}
	}
	return false
}

// GET /api/avatar/{sid}
func (s *Server) handleAvatar(w http.ResponseWriter, r *http.Request) {
	me, sid := identityFrom(r), r.PathValue("sid")
	none := func(sec int) {
		w.Header().Set("Cache-Control", fmt.Sprintf("private, max-age=%d", sec))
		w.WriteHeader(http.StatusNoContent)
	}
	s.store.mu.RLock()
	u, ok := s.store.studentByID(sid)
	allowed := ok && (s.store.canSeeAvatarLocked(me.StudentID, sid) || isPlatformAdmin(me, s.auth.DevAuth))
	s.store.mu.RUnlock()
	if !allowed || u.TgID == 0 {
		none(300)
		return
	}
	path := avatarFile(sid)
	send := func(data []byte) {
		if len(data) == 0 {
			none(3600)
			return
		}
		w.Header().Set("Content-Type", "image/jpeg")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "private, max-age=86400")
		_, _ = w.Write(data)
	}
	old, err := os.ReadFile(path)
	if info, e := os.Stat(path); err == nil && e == nil {
		ttl := avatarTTL
		if len(old) == 0 {
			ttl = avatarNoneTTL
		}
		if time.Since(info.ModTime()) < ttl {
			send(old)
			return
		}
	}
	if s.tg == nil {
		send(old)
		return
	}
	select {
	case avatarSlots <- struct{}{}:
		defer func() { <-avatarSlots }()
	case <-r.Context().Done():
		return
	}
	data, err := s.tg.GetUserPhoto(u.TgID)
	if err != nil {
		var te *TgError
		if !errors.As(err, &te) || te.Code != http.StatusBadRequest { // 400 — foydalanuvchi topilmadi: rasmsiz deb eslab qolamiz
			log.Printf("[avatar] %v", err)
			if len(old) > 0 {
				send(old)
			} else {
				none(60)
			}
			return
		}
		data = nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err == nil {
		tmp := fmt.Sprintf("%s.%d", path, time.Now().UnixNano())
		if os.WriteFile(tmp, data, 0o600) == nil {
			_ = os.Rename(tmp, path)
		}
	}
	send(data)
}
