#!/usr/bin/env bash
# Telegram botni serverdagi webhookka ulaydi. Serverda root sifatida ishga tushiriladi.
# .env dagi BOT_TOKEN va WEBHOOK_SECRET, domain faylidagi DOMAIN ishlatiladi.
set -euo pipefail

APP_DIR=/opt/testmarkaz
set -a
. "$APP_DIR/.env"
. "$APP_DIR/domain"
set +a

if [ -z "${BOT_TOKEN:-}" ]; then
  echo "BOT_TOKEN bo'sh. Avval: nano $APP_DIR/.env"
  exit 1
fi

curl -sS "https://api.telegram.org/bot${BOT_TOKEN}/setWebhook" \
  --data-urlencode "url=https://${DOMAIN}/api/telegram/webhook" \
  --data-urlencode "secret_token=${WEBHOOK_SECRET}" \
  --data-urlencode 'allowed_updates=["message","channel_post","my_chat_member","chat_member","callback_query","chat_join_request"]'
echo
echo "Tekshirish:"
curl -sS "https://api.telegram.org/bot${BOT_TOKEN}/getWebhookInfo"
echo
