#!/usr/bin/env bash
# Serverni BIR MARTA tayyorlash (Ubuntu/Debian, root sifatida).
# Ishlatish:  bash server-setup.sh 77-216-154-211.sslip.io
# Argument — sayt domeni. O'z domeningiz bo'lmasa, IP asosidagi sslip.io domeni ishlaydi.
set -euo pipefail

DOMAIN="${1:-}"
if [ -z "$DOMAIN" ]; then
  echo "Domen kerak. Masalan: bash server-setup.sh 77-216-154-211.sslip.io"
  exit 1
fi

APP_DIR=/opt/testmarkaz

echo "==> Paketlar yangilanmoqda"
apt-get update -y
apt-get install -y curl ufw debian-keyring debian-archive-keyring apt-transport-https gnupg

echo "==> Caddy o'rnatilmoqda (HTTPS sertifikatni o'zi oladi)"
if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

echo "==> Foydalanuvchi va papkalar"
id -u testmarkaz >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin testmarkaz
mkdir -p "$APP_DIR/data" "$APP_DIR/web"
chown -R testmarkaz:testmarkaz "$APP_DIR"

if [ ! -f "$APP_DIR/.env" ]; then
  SECRET=$(head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 40)
  cat > "$APP_DIR/.env" <<EOF
# Telegram bot tokeni (@BotFather beradi)
BOT_TOKEN=
# Telegram webhook so'rovlarini tekshirish uchun maxfiy kalit (avtomat yaratildi)
WEBHOOK_SECRET=$SECRET
# Mini App havolasi, masalan: https://t.me/TestAI_exambot/app
MINIAPP_LINK=
PORT=8080
DB_PATH=$APP_DIR/data/testmarkaz.db
# To'lov (bo'sh qolsa — o'sha tizim o'chiq). Payme kassa endpoint: https://<domen>/api/pay/payme
PAYME_MERCHANT_ID=
PAYME_KEY=
# 1 — Payme test muhiti (checkout.test.paycom.uz)
PAYME_TEST=
# Click SHOP API: prepare https://<domen>/api/pay/click/prepare, complete .../click/complete
CLICK_SERVICE_ID=
CLICK_MERCHANT_ID=
CLICK_SECRET_KEY=
# To'lovdan keyin qaytish manzili (bo'sh — MINIAPP_LINK?startapp=billing)
PAY_RETURN_URL=
# AI skaner (rasm/PDF/DOCX dan savol o'qish): Groq kaliti (console.groq.com). Bo'sh bo'lsa ANTHROPIC_API_KEY ishlatiladi
GROQ_API_KEY=
EOF
  chmod 600 "$APP_DIR/.env"
  chown testmarkaz:testmarkaz "$APP_DIR/.env"
  echo "    $APP_DIR/.env yaratildi — BOT_TOKEN va MINIAPP_LINK ni to'ldiring"
fi
echo "DOMAIN=$DOMAIN" > "$APP_DIR/domain"

echo "==> systemd xizmati"
cat > /etc/systemd/system/testmarkaz.service <<EOF
[Unit]
Description=TestAI backend
After=network-online.target
Wants=network-online.target

[Service]
User=testmarkaz
Group=testmarkaz
WorkingDirectory=$APP_DIR
EnvironmentFile=$APP_DIR/.env
ExecStart=$APP_DIR/testmarkaz
Restart=always
RestartSec=3
# Ko'p ulanish (jonli musobaqa SSE) va to'xtashda xotiradagi o'zgarishlarni yozib ulgurish
LimitNOFILE=65535
TimeoutStopSec=20
NoNewPrivileges=true
ProtectSystem=full
ReadWritePaths=$APP_DIR/data

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable testmarkaz >/dev/null

echo "==> Caddy sozlamasi"
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
	encode zstd gzip

	handle /api/* {
		reverse_proxy 127.0.0.1:8080
	}

	handle {
		root * $APP_DIR/web
		# index.html keshlanmasin — yangi versiya darhol ko'rinsin
		@html path / /index.html
		header @html Cache-Control "no-cache"
		@assets path /assets/*
		header @assets Cache-Control "public, max-age=31536000, immutable"
		try_files {path} /index.html
		file_server
	}
}
EOF
systemctl reload caddy || systemctl restart caddy

echo "==> Firewall: faqat SSH, HTTP, HTTPS ochiq (8080 tashqaridan yopiq)"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

echo
echo "Tayyor. Keyingi qadamlar:"
echo "  1) nano $APP_DIR/.env   — BOT_TOKEN va MINIAPP_LINK ni yozing"
echo "  2) Kompyuteringizdan deploy.ps1 ni ishga tushiring (kod yuklanadi)"
echo "  3) bash $APP_DIR/set-webhook.sh — Telegram webhookni ulash"
echo "Sayt manzili: https://$DOMAIN"
