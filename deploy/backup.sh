#!/usr/bin/env bash
# TestAI bazasini zaxiralash — ilova ishlab turgan paytda ham xavfsiz (sqlite3 .backup) + Telegram yopiq kanaliga nusxa.
# Serverda: /opt/testai/backup.sh, har kuni 03:30 (Toshkent) — systemd testai-backup.timer.
# Qo'lda:  systemctl start testai-backup
# Tiklash: systemctl stop testai && gunzip -c testai_YYYY-MM-DD_HHMM.db.gz > /opt/testai/data/testmarkaz.db
#          && rm -f /opt/testai/data/testmarkaz.db-wal /opt/testai/data/testmarkaz.db-shm
#          && chown testai:testai /opt/testai/data/testmarkaz.db && systemctl start testai
set -euo pipefail
APP_DIR="${APP_DIR:-/opt/testai}"
DB="${DB:-$APP_DIR/data/testmarkaz.db}"
DEST="${DEST:-$APP_DIR/data/daily}"
KEEP_DAYS="${KEEP_DAYS:-30}"

mkdir -p "$DEST"
umask 077
STAMP="$(date +%Y-%m-%d_%H%M)"
OUT="$DEST/testai_$STAMP.db"

sqlite3 "$DB" ".backup '$OUT.part'"
[ "$(sqlite3 "$OUT.part" 'PRAGMA integrity_check;')" = "ok" ] || { echo "Zaxira butun emas!" >&2; rm -f "$OUT.part"; exit 1; }
mv "$OUT.part" "$OUT"
gzip -f "$OUT"; OUT="$OUT.gz"

# Kartaga to'lov cheklari (fayl sifatida saqlanadi)
UP=""
if [ -d "$APP_DIR/data/receipts" ] && [ -n "$(ls -A "$APP_DIR/data/receipts" 2>/dev/null)" ]; then
  UP="$DEST/receipts_$STAMP.tar.gz"
  tar -czf "$UP" -C "$APP_DIR/data" receipts
fi

find "$DEST" \( -name 'testai_*.db.gz' -o -name 'receipts_*.tar.gz' \) -mtime +"$KEEP_DAYS" -delete
echo "$(date '+%F %T') OK: $OUT ($(du -h "$OUT" | cut -f1))"

# ── Serverdan tashqariga nusxa: Telegram yopiq kanali (BACKUP_TG_TOKEN, BACKUP_TG_CHAT — .env da) ──
envval() { grep -E "^$1=" "$APP_DIR/.env" 2>/dev/null | tail -1 | cut -d= -f2-; }
TG_TOKEN="${BACKUP_TG_TOKEN:-$(envval BACKUP_TG_TOKEN)}"
TG_CHAT="${BACKUP_TG_CHAT:-$(envval BACKUP_TG_CHAT)}"
if [ -n "$TG_TOKEN" ] && [ -n "$TG_CHAT" ]; then
  tg_send() {   # fayl, izoh
    local size; size=$(stat -c %s "$1")
    if [ "$size" -gt $((49 * 1024 * 1024)) ]; then
      echo "Telegram: $1 juda katta ($size bayt, chegara 50 MB) — yuborilmadi" >&2; return 1
    fi
    curl -sS --fail --max-time 300 --retry 3 --retry-delay 10 \
      -F "chat_id=$TG_CHAT" -F "document=@$1" --form-string "caption=$2" \
      "https://api.telegram.org/bot$TG_TOKEN/sendDocument" > /dev/null 2>&1
  }
  FAIL=0
  tg_send "$OUT" "📚 TestAI zaxira · $(date '+%d.%m.%Y %H:%M') · $(du -h "$OUT" | cut -f1)" || FAIL=1
  [ -n "$UP" ] && { tg_send "$UP" "📚 TestAI to'lov cheklari · $(date '+%d.%m.%Y')" || FAIL=1; }
  if [ "$FAIL" = 1 ]; then echo "$(date '+%F %T') XATO: Telegram'ga yuborilmadi" >&2; exit 1; fi
  echo "$(date '+%F %T') Telegram'ga yuborildi"
fi
