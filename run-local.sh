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

# Production endi VPS'da (https://testai.sh0hrux.uz, deploy-vps.sh). Bu skript webhook'ni telefonga
# ko'chirib oladi — faqat ataylab: FORCE_LOCAL=1 bash run-local.sh
if [ "${FORCE_LOCAL:-}" != "1" ]; then
  echo "Production serverda ishlaydi: https://testai.sh0hrux.uz (yangilash: bash deploy-vps.sh)."
  echo "Telefonda ishga tushirish webhook'ni serverdan tortib oladi. Baribir kerak bo'lsa: FORCE_LOCAL=1 bash run-local.sh"
  exit 1
fi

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

# 3. Tunnel. Asosiy: Tailscale Funnel — doimiy manzil (https://testai.<tailnet>.ts.net).
#    Zaxira: TUNNEL=cloudflare — Cloudflare tezkor tunneli (manzil har safar o'zgaradi).
TS_DIR=/root/ts
TS="$TS_DIR/tailscale --socket=$TS_DIR/state/tailscaled.sock"
URL=""
if [ "${TUNNEL:-tailscale}" = "tailscale" ] && [ -x "$TS_DIR/tailscaled" ]; then
  if ! pgrep -x tailscaled >/dev/null; then
    # PRoot'da TUN ishlamaydi — userspace rejimi
    setsid nohup "$TS_DIR/tailscaled" --tun=userspace-networking --state="$TS_DIR/state/tailscaled.state" \
      --socket="$TS_DIR/state/tailscaled.sock" --statedir="$TS_DIR/state" > "$LOGS/tailscaled.log" 2>&1 < /dev/null &
    for _ in $(seq 1 30); do $TS status >/dev/null 2>&1 && break; sleep 1; done
  fi
  $TS funnel --bg 8081 > "$LOGS/tailscale-funnel.log" 2>&1
  HOST=$($TS status --json 2>/dev/null | python3 -c 'import json,sys;print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))' 2>/dev/null)
  [ -n "$HOST" ] && URL="https://$HOST"
  [ -n "$URL" ] || echo "Tailscale ishlamadi ($LOGS/tailscale-funnel.log) — Cloudflare'ga o'tilmoqda"
fi
if [ -z "$URL" ]; then
  # http2: bu tarmoqda QUIC tez-tez uziladi
  setsid nohup /root/cfd/cloudflared tunnel --no-autoupdate --protocol http2 --url http://localhost:8081 > "$LOGS/tunnel.log" 2>&1 < /dev/null &
  for _ in $(seq 1 30); do
    URL=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$LOGS/tunnel.log" | head -1)
    [ -n "$URL" ] && break
    sleep 1
  done
  [ -n "$URL" ] || { echo "Tunnel manzili chiqmadi, qarang: $LOGS/tunnel.log"; exit 1; }
fi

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
    --data-urlencode 'allowed_updates=["message","channel_post","my_chat_member","chat_member"]')
  case "$RES" in *'"ok":true'*) break;; esac
  sleep 5
done
echo "Webhook: $RES"
# Bot menyu tugmasi (shaxsiy chatdagi "Ilova" tugmasi) ham shu manzilga — matni saqlanadi
MB_TEXT=$(curl -s "https://api.telegram.org/bot${BOT_TOKEN}/getChatMenuButton" | python3 -c 'import json,sys
try: print(json.load(sys.stdin)["result"].get("text") or "Ilova")
except Exception: print("Ilova")')
MB=$(python3 -c 'import json,sys;print(json.dumps({"type":"web_app","text":sys.argv[1],"web_app":{"url":sys.argv[2]}}))' "$MB_TEXT" "$URL")
curl -s "https://api.telegram.org/bot${BOT_TOKEN}/setChatMenuButton" --data-urlencode "menu_button=$MB" | grep -q '"ok":true' && echo "Menyu tugmasi: $URL" || echo "Menyu tugmasi yangilanmadi"

# 5. Manzilni eslab qolish (o'zgargan bo'lsa — backend yangi PUBLIC_URL bilan qayta ishga tushadi)
if [ "${PUBLIC_URL:-}" != "$URL" ]; then
  sed -i '/^PUBLIC_URL=/d' .env && echo "PUBLIC_URL=$URL" >> .env
  pgrep -x testmarkaz | xargs -r kill; sleep 2
  set -a; . ./.env; set +a
  setsid nohup ./testmarkaz > "$LOGS/backend.log" 2>&1 < /dev/null &
  for _ in $(seq 1 30); do curl -fs -o /dev/null localhost:8081/api/health && break; sleep 1; done
fi

echo
echo "=============================================================="
echo " Ilova manzili:  $URL"
echo
case "$URL" in *.ts.net) echo " Doimiy manzil (Tailscale). BotFather'da bir marta o'rnatilgan bo'lsa, o'zgartirish shart emas:";; *) echo " BotFather'da yangilang (manzil har safar o'zgaradi):";; esac
echo "   /myapps -> @TestAI_exambot -> Edit Web App URL -> $URL"
echo "=============================================================="
