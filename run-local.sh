#!/usr/bin/env bash
# TestAI — lokal ishga tushirish: backend + frontend server + Cloudflare tezkor tunnel + Telegram webhook.
# Ishlatish:  bash /root/testlartelegram/run-local.sh
# To'xtatish: bash /root/testlartelegram/run-local.sh stop
set -uo pipefail

ROOT=/root/testlartelegram
LOGS=$ROOT/logs
mkdir -p "$LOGS"

stop_all() {
  for n in cloudflared tmserve testmarkaz; do pgrep -x "$n" | xargs -r kill 2>/dev/null; done
  sleep 1
}

stop_all
if [ "${1:-}" = "stop" ]; then echo "To'xtatildi."; exit 0; fi

cd "$ROOT"
[ -f .env ] || { echo ".env topilmadi ($ROOT/.env)"; exit 1; }
set -a; . ./.env; set +a
[ -n "${BOT_TOKEN:-}" ] || { echo ".env da BOT_TOKEN bo'sh"; exit 1; }

# 1. Backend (8080)
setsid nohup ./testmarkaz > "$LOGS/backend.log" 2>&1 < /dev/null &
# 2. Frontend + /api proksi (8081)
DIST=$ROOT/frontend/dist setsid nohup /root/tm-serve/tmserve > "$LOGS/serve.log" 2>&1 < /dev/null &
# Backend katta bazani bir necha soniya yuklaydi — 30 s gacha kutamiz
for _ in $(seq 1 30); do
  curl -fs -o /dev/null localhost:8081/api/health && break
  sleep 1
done
curl -fs -o /dev/null localhost:8081/api/health || { echo "Backend javob bermadi, qarang: $LOGS/backend.log"; exit 1; }

# 3. Tunnel (http2: bu tarmoqda QUIC tez-tez uziladi)
setsid nohup /root/cfd/cloudflared tunnel --no-autoupdate --protocol http2 --url http://localhost:8081 > "$LOGS/tunnel.log" 2>&1 < /dev/null &
URL=""
for _ in $(seq 1 30); do
  URL=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$LOGS/tunnel.log" | head -1)
  [ -n "$URL" ] && break
  sleep 1
done
[ -n "$URL" ] || { echo "Tunnel manzili chiqmadi, qarang: $LOGS/tunnel.log"; exit 1; }

# 4. Telegram webhook ni yangi manzilga ulash
echo "Manzil DNS'da tarqalishi kutilmoqda..."
for _ in $(seq 1 60); do
  curl -fs -m 5 -o /dev/null "$URL/api/health" && break
  sleep 2
done
RES=""
for _ in 1 2 3 4 5; do
  RES=$(curl -sS "https://api.telegram.org/bot${BOT_TOKEN}/setWebhook" \
    --data-urlencode "url=$URL/api/telegram/webhook" \
    --data-urlencode "secret_token=${WEBHOOK_SECRET}" \
    --data-urlencode 'allowed_updates=["message","my_chat_member","chat_member"]')
  case "$RES" in *'"ok":true'*) break;; esac
  sleep 5
done
echo "Webhook: $RES"

# 5. Manzilni eslab qolish
sed -i '/^PUBLIC_URL=/d' .env && echo "PUBLIC_URL=$URL" >> .env

echo
echo "=============================================================="
echo " Ilova manzili:  $URL"
echo
echo " BotFather'da yangilang (manzil har safar o'zgaradi):"
echo "   /myapps -> @TestAI_exambot -> Edit Web App URL -> $URL"
echo "=============================================================="
