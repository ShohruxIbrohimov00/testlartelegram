package main

import "strings"

// Bot savollari: "Tasdiqlash / Rad etish" tugmali xabarlar. Qaror ilovada (yoki boshqa xabardagi tugmada)
// qabul qilinsa, botdagi xabar ham yangilanadi: tugmalari yo'qoladi, o'rniga natija yoziladi.

type BotMsg struct {
	Chat int64 `json:"chat"`
	ID   int64 `json:"id"`
}

// sendAsk: tugmali xabar yuboradi va yangilash uchun uning manzilini qaytaradi
func (c *TgClient) sendAsk(chat int64, text, okText, okData, noText, noData string) (BotMsg, error) {
	var msg struct {
		MessageID int64 `json:"message_id"`
	}
	err := c.callJSON("sendMessage", map[string]any{
		"chat_id": chat, "text": text,
		"reply_markup": map[string]any{"inline_keyboard": [][]map[string]string{{
			{"text": okText, "callback_data": okData},
			{"text": noText, "callback_data": noData},
		}}},
	}, &msg)
	return BotMsg{Chat: chat, ID: msg.MessageID}, err
}

// closeAsks: tugmalarni olib, natijani yozadi. Xabar allaqachon shu holatda yoki o'chirilgan bo'lsa — xato emas.
func (c *TgClient) closeAsks(msgs []BotMsg, text string) {
	if c == nil {
		return
	}
	for _, m := range msgs {
		if m.ID == 0 {
			continue
		}
		c.Queue(m.Chat, PrioHigh, "editMessageText", func() error {
			err := c.callJSON("editMessageText", map[string]any{"chat_id": m.Chat, "message_id": m.ID, "text": text}, nil)
			if err != nil && (strings.Contains(err.Error(), "not modified") || strings.Contains(err.Error(), "not found") || strings.Contains(err.Error(), "can't be edited")) {
				return nil
			}
			return err
		})
	}
}

// answerAsk: bosilgan tugmaga javob va shu xabarning o'zini yangilash
func (c *TgClient) answerAsk(cb *tgCallback, text string) {
	if c == nil {
		return
	}
	c.Queue(cb.From.ID, PrioHigh, "answerCallbackQuery", func() error {
		_ = c.callJSON("answerCallbackQuery", map[string]any{"callback_query_id": cb.ID}, nil)
		return nil
	})
	if cb.Message == nil {
		c.Post(cb.From.ID, PrioHigh, text, "", "")
		return
	}
	c.closeAsks([]BotMsg{{Chat: cb.Message.Chat.ID, ID: cb.Message.MessageID}}, text)
}
