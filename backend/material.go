package main

import (
	"fmt"
	"log"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Dars materiallari (kurslar): kanal yoki guruhdagi video, PDF/Word, audio va rasm postlari.
//
// Fayl serverga yuklanmaydi — faqat post manzili (chat + xabar raqami) eslab qolinadi. O'quvchi darsni
// bosganda Telegram'ning o'zida post ochiladi (pleyer, PDF ko'ruvchi): serverga yuk yo'q, yopiq kanal
// faqat a'zolarga ochiladi, "saqlashni taqiqlash" yoqilgan bo'lsa video yuklab olinmaydi.
//
// Qayerdan keladi:
//   - bot admin bo'lgan kanalga yangi post (channel_post) yoki guruhga admin tashlagan media;
//   - eski post: o'qituvchi uni botga forward qiladi (bot kanalning eski tarixini o'qiy olmaydi);
//   - dars sozlamasida post havolasi (t.me/c/… yoki t.me/kanal/…) qo'yiladi.

const (
	materialsPerChat = 500
	materialTextMax  = 4000 // Telegram izohi (premium) uzunligi
)

type Material struct {
	GroupID string `json:"groupId"`
	MsgID   int64  `json:"msgId"`
	Kind    string `json:"kind"` // video | document | audio | photo
	Title   string `json:"title"`
	// Post tagidagi to'liq matn (nomi — uning birinchi qatori)
	Text     string `json:"text,omitempty"`
	FileName string `json:"fileName,omitempty"`
	Size     int64  `json:"size,omitempty"`
	Duration int    `json:"duration,omitempty"`
	At       int64  `json:"at"`
	// Rasmlar albomi bitta material: Msgs — undagi hamma xabarlar (MsgID — ro'yxatdagi birinchi kelgani)
	Album string  `json:"album,omitempty"`
	Msgs  []int64 `json:"msgs,omitempty"`
}

// photoCount: albomdagi rasmlar soni (albom bo'lmasa — 0)
func (m *Material) photoCount() int {
	if len(m.Msgs) > 1 {
		return len(m.Msgs)
	}
	return 0
}

func materialKey(gid string, msg int64) string { return gid + ":" + strconv.FormatInt(msg, 10) }

// materialFrom: xabardagi media (yo'q bo'lsa — nil)
func materialFrom(m *tgMsg) *Material {
	mt := &Material{MsgID: m.MessageID}
	var f *tgFile
	switch {
	case m.Video != nil:
		mt.Kind, f = "video", m.Video
	case m.VideoNote != nil:
		mt.Kind, f = "video", m.VideoNote
	case m.Document != nil:
		mt.Kind, f = "document", m.Document
	case m.Audio != nil:
		mt.Kind, f = "audio", m.Audio
	case len(m.Photo) > 0:
		mt.Kind, f = "photo", &m.Photo[len(m.Photo)-1]
	default:
		return nil
	}
	mt.FileName, mt.Size, mt.Duration = f.FileName, f.FileSize, f.Duration
	title := strings.TrimSpace(m.Caption)
	mt.Text = title
	if r := []rune(title); len(r) > materialTextMax {
		mt.Text = string(r[:materialTextMax])
	}
	if mt.Kind == "photo" {
		mt.Album = m.MediaGroupID
	}
	if i := strings.IndexByte(title, '\n'); i > 0 {
		title = title[:i]
	}
	if title == "" {
		title = f.Title
		if title != "" && f.Performer != "" {
			title = f.Performer + " — " + title
		}
	}
	if title == "" {
		title = f.FileName
	}
	if title == "" {
		title = map[string]string{"video": "Video", "document": "Hujjat", "audio": "Audio", "photo": "Rasm"}[mt.Kind]
	}
	if r := []rune(title); len(r) > 120 {
		title = string(r[:119]) + "…"
	}
	mt.Title = title
	return mt
}

func containsInt64(list []int64, v int64) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

// findMaterialLocked: shu post (tahrirlangan yoki qayta yuborilgan) yoki shu albomning oldin kelgan rasmi
func (st *Store) findMaterialLocked(mt Material) *Material {
	if m := st.Data.Materials[materialKey(mt.GroupID, mt.MsgID)]; m != nil {
		return m
	}
	if mt.Kind != "photo" {
		return nil
	}
	for _, m := range st.Data.Materials {
		if m.GroupID == mt.GroupID && (containsInt64(m.Msgs, mt.MsgID) || (mt.Album != "" && m.Album == mt.Album)) {
			return m
		}
	}
	return nil
}

// mergeAlbum: albom rasmlari alohida xabar bo'lib, istalgan tartibda keladi; matn odatda bittasida bo'ladi
func mergeAlbum(old, add Material) Material {
	out := old
	out.Msgs = append([]int64(nil), old.Msgs...)
	if len(out.Msgs) == 0 {
		out.Msgs = []int64{old.MsgID}
	}
	if !containsInt64(out.Msgs, add.MsgID) {
		out.Msgs = append(out.Msgs, add.MsgID)
		sort.Slice(out.Msgs, func(i, j int) bool { return out.Msgs[i] < out.Msgs[j] })
	}
	if add.Text != "" {
		out.Title, out.Text = add.Title, add.Text
	}
	return out
}

// recordMaterialLocked: materialni chat ro'yxatiga yozadi (eng yangi materialsPerChat tasi qoladi)
func (st *Store) recordMaterialLocked(mt Material) {
	key := materialKey(mt.GroupID, mt.MsgID)
	if old := st.findMaterialLocked(mt); old != nil {
		key = materialKey(old.GroupID, old.MsgID)
		if !containsInt64(old.Msgs, mt.MsgID) && old.MsgID != mt.MsgID || len(old.Msgs) > 1 {
			mt = mergeAlbum(*old, mt)
		}
		mt.MsgID, mt.At = old.MsgID, old.At
	} else if mt.Album != "" {
		mt.Msgs = []int64{mt.MsgID}
	}
	st.Data.Materials[key] = &mt
	st.touch("material", key)
	var mine []*Material
	for _, x := range st.Data.Materials {
		if x.GroupID == mt.GroupID {
			mine = append(mine, x)
		}
	}
	if len(mine) > materialsPerChat {
		sort.Slice(mine, func(i, j int) bool { return mine[i].At > mine[j].At })
		for _, x := range mine[materialsPerChat:] {
			k := materialKey(x.GroupID, x.MsgID)
			delete(st.Data.Materials, k)
			st.touch("material", k)
		}
	}
}

// onMediaPost: kanal posti yoki guruhdagi admin xabari — media bo'lsa material sifatida eslab qolinadi
func (s *Server) onMediaPost(m *tgMsg, channel bool) {
	mt := materialFrom(m)
	if mt == nil {
		return
	}
	g, ok := s.groupByChat(m.Chat.ID)
	if !ok || g.Staff {
		return
	}
	if !channel { // guruhda faqat adminlar tashlagani
		if m.From == nil {
			return
		}
		sid := s.studentIDByTg(m.From.ID)
		if sid == "" || s.store.KnownStatus(sid, g.ID) != MemberAdmin {
			return
		}
	}
	mt.GroupID, mt.At = g.ID, time.Now().UnixMilli()
	s.store.mu.Lock()
	s.store.recordMaterialLocked(*mt)
	s.store.mu.Unlock()
}

// onForwardedMaterial: o'qituvchi kanal/guruh postini botga forward qildi — eski postni ham tanlash mumkin
func (s *Server) onForwardedMaterial(m *tgMsg) bool {
	o := m.ForwardOrigin
	if o == nil || o.MessageID == 0 || o.Chat.ID == 0 || m.From == nil {
		return false
	}
	mt := materialFrom(m)
	reply := func(text string) {
		if s.tg != nil {
			s.tg.Post(m.Chat.ID, PrioHigh, text, "", "")
		}
	}
	if mt == nil {
		return false
	}
	g, ok := s.groupByChat(o.Chat.ID)
	if !ok {
		reply("Bu kanal TestAI'ga ulanmagan. Avval botni kanalga admin qilib qo'shing, keyin postni qayta forward qiling.")
		return true
	}
	st := s.store.EnsureStudentByTg(m.From.ID, m.From.FullName())
	if s.members.Status(g, Identity{StudentID: st.ID, TgID: m.From.ID}) != MemberAdmin {
		reply("Materialni faqat kanal/guruh adminlari qo'sha oladi.")
		return true
	}
	mt.GroupID, mt.MsgID, mt.At = g.ID, o.MessageID, time.Now().UnixMilli()
	s.store.mu.Lock()
	old := s.store.findMaterialLocked(*mt)
	again := old != nil && old.Album != "" && old.MsgID != mt.MsgID
	s.store.recordMaterialLocked(*mt)
	s.store.mu.Unlock()
	if again { // albomning qolgan rasmlari: har biriga alohida javob yozilmaydi
		return true
	}
	reply(fmt.Sprintf("✅ «%s» saqlandi (%s).\nEndi kursda dars qo'shayotganda «Kanaldan tanlash» orqali tanlang.", mt.Title, g.Name))
	return true
}

// postLink: Telegram post havolasi. Yopiq kanal/superguruh: t.me/c/<ichki ID>/<xabar>; ochiq kanal — username bilan
func postLink(chatID, msgID int64, username string) string {
	if username != "" {
		return fmt.Sprintf("https://t.me/%s/%d", username, msgID)
	}
	id := strconv.FormatInt(chatID, 10)
	id = strings.TrimPrefix(id, "-100")
	id = strings.TrimPrefix(id, "-")
	return fmt.Sprintf("https://t.me/c/%s/%d", id, msgID)
}

var postLinkRe = regexp.MustCompile(`^https://t\.me/c/(\d+)/(\d+)(?:\?.*)?$`)

// materialByLinkLocked: t.me/c/<id>/<msg> havolasidan kurs chatidagi postni topadi
func (st *Store) chatByInternalLocked(internal string) (Group, bool) {
	for _, g := range st.Data.Groups {
		if strings.TrimPrefix(strconv.FormatInt(g.TgChatID, 10), "-100") == internal {
			return g, true
		}
	}
	return Group{}, false
}

// GET /api/groups/{id}/materials — chatdagi materiallar (faqat admin), eng yangisi birinchi
func (s *Server) handleMaterials(w http.ResponseWriter, r *http.Request) {
	gs := s.groupsByID([]string{r.PathValue("id")})
	if len(gs) == 0 {
		writeErr(w, http.StatusNotFound, "Guruh topilmadi")
		return
	}
	if s.members.Status(gs[0], identityFrom(r)) != MemberAdmin {
		writeErr(w, http.StatusForbidden, "Materiallarni faqat adminlar ko'radi")
		return
	}
	s.store.mu.RLock()
	out := []Material{}
	for _, m := range s.store.Data.Materials {
		if m.GroupID == gs[0].ID {
			out = append(out, *m)
		}
	}
	s.store.mu.RUnlock()
	sort.Slice(out, func(i, j int) bool { return out[i].At > out[j].At })
	writeJSON(w, http.StatusOK, map[string]any{"materials": out, "bot": s.auth.BotUsername})
}

// ensureChannelUpdates: webhook kanal postlarini ham olsin (allowed_updates ga channel_post qo'shiladi)
func (c *TgClient) ensureChannelUpdates(secret string) {
	var info struct {
		URL            string   `json:"url"`
		AllowedUpdates []string `json:"allowed_updates"`
	}
	if err := c.callJSON("getWebhookInfo", map[string]any{}, &info); err != nil || info.URL == "" {
		return
	}
	need := []string{"message", "channel_post", "edited_message", "edited_channel_post", "my_chat_member", "chat_member", "callback_query", "chat_join_request"}
	missing := false
	for _, n := range need {
		if !containsStr(info.AllowedUpdates, n) {
			missing = true
		}
	}
	if !missing {
		return
	}
	payload := map[string]any{"url": info.URL, "allowed_updates": need}
	if secret != "" {
		payload["secret_token"] = secret
	}
	if err := c.callJSON("setWebhook", payload, nil); err != nil {
		log.Printf("⚠️  setWebhook (channel_post): %v", err)
		return
	}
	log.Printf("🔔 Webhook: kanal postlari ham olinadi")
}
