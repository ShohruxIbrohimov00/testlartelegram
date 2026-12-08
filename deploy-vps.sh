#!/usr/bin/env bash
# TestAI — production serverga yangilash (https://testai.sh0hrux.uz, NovaPOS bilan bitta VPS).
# Ishlatish: bash /root/testlartelegram/deploy-vps.sh          — backend + frontend
#            bash /root/testlartelegram/deploy-vps.sh front    — faqat frontend
# Serverda: /opt/testai (foydalanuvchi testai), systemd "testai", nginx sayti "testai".
set -euo pipefail
ROOT=$(cd "$(dirname "$0")" && pwd)
HOST=${DEPLOY_HOST:-testai.sh0hrux.uz}
KEY=${DEPLOY_KEY:-$HOME/.ssh/novapos_vps}
SSH="ssh -i $KEY -o BatchMode=yes root@$HOST"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

echo "1/4 Frontend yig'ilmoqda..."
(cd "$ROOT/frontend" && npm run build >/dev/null)
if [ "${1:-}" != "front" ]; then
  echo "2/4 Backend yig'ilmoqda (linux/amd64)..."
  (cd "$ROOT/backend" && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags='-s -w' -o "$TMP/testmarkaz" .)
fi

echo "3/4 Serverga yuklanmoqda (avval baza zaxirasi)..."
$SSH 'mkdir -p /opt/testai/data/backups && cp /opt/testai/data/testmarkaz.db /opt/testai/data/backups/pre-deploy-$(date +%Y%m%d-%H%M%S).db && chown -R testai:testai /opt/testai/data/backups'
tar -C "$ROOT/frontend/dist" -czf - . | $SSH 'rm -rf /opt/testai/dist.new && mkdir /opt/testai/dist.new && tar -xzf - -C /opt/testai/dist.new && chmod 755 /opt/testai/dist.new && rm -rf /opt/testai/dist.old && mv /opt/testai/dist /opt/testai/dist.old && mv /opt/testai/dist.new /opt/testai/dist && rm -rf /opt/testai/dist.old'
if [ "${1:-}" != "front" ]; then
  $SSH 'cat > /opt/testai/testmarkaz.new && chmod 755 /opt/testai/testmarkaz.new && chown testai:testai /opt/testai/testmarkaz.new && mv /opt/testai/testmarkaz.new /opt/testai/testmarkaz && systemctl restart testai' < "$TMP/testmarkaz"
fi

echo "4/4 Tekshiruv..."
for _ in $(seq 1 30); do curl -fs -m 5 -o /dev/null "https://$HOST/api/health" && break; sleep 1; done
curl -fs -m 5 "https://$HOST/api/health" && echo " — https://$HOST ishlayapti" || { echo "Javob yo'q! Qarang: ssh ... journalctl -u testai -n 50"; exit 1; }
