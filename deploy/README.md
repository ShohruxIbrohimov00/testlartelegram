# Serverga joylash (Contabo VPS)

Sxema: **Caddy** (80/443, HTTPS sertifikatni o'zi oladi) → frontend fayllari + `/api` → **Go backend** (127.0.0.1:8080, systemd xizmati).
Baza: `/opt/testmarkaz/data/testmarkaz.db` (SQLite).

Telegram Mini App faqat **HTTPS** bilan ishlaydi, shuning uchun domen kerak.
O'z domeningiz bo'lmasa, IP asosidagi bepul domen ishlaydi: `77-216-154-211.sslip.io`.

Barcha buyruqlar **kompyuteringizdagi PowerShell**da, loyiha papkasida (`D:\test`) bajariladi.

## 1. SSH kalit (bir marta, ixtiyoriy)

Har safar parol so'ramasligi uchun:

```powershell
ssh-keygen -t ed25519
```

```powershell
type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh root@77.216.154.211 "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"
```

Root paroli Contabo yuborgan emailda bor.

## 2. Serverni tayyorlash (bir marta)

```powershell
scp deploy\server-setup.sh root@77.216.154.211:/root/
```

```powershell
ssh root@77.216.154.211 "bash /root/server-setup.sh 77-216-154-211.sslip.io"
```

Caddy, firewall, `testmarkaz` xizmati va `/opt/testmarkaz/.env` yaratiladi.

## 3. Telegram bot va Mini App

@BotFather'da:
1. `/newbot`: bot yarating va **token**ni oling.
2. `/newapp`: shu botni tanlang. Web App URL: `https://77-216-154-211.sslip.io`. Qisqa nomi masalan: `app`.
   Natijada havola chiqadi: `https://t.me/BotNomi/app`.

## 4. Sozlamalarni yozish

```powershell
ssh root@77.216.154.211
```

```bash
nano /opt/testmarkaz/.env
```

`BOT_TOKEN=` va `MINIAPP_LINK=` ni to'ldiring (`WEBHOOK_SECRET` avtomat yaratilgan). Saqlash: `Ctrl+O`, `Enter`, `Ctrl+X`. Keyin `exit`.

**To'lov (Payme / Click).** Kassa ochilgach `.env`ga qo'shing (bo'sh bo'lsa — tugma ko'rinmaydi):

```bash
PAYME_MERCHANT_ID=...   # Payme kabinetidagi kassa ID
PAYME_KEY=...           # kassa kaliti (test uchun test kaliti va PAYME_TEST=1)
CLICK_SERVICE_ID=...
CLICK_MERCHANT_ID=...
CLICK_SECRET_KEY=...
```

Kassa sozlamalarida manzillar: Payme — `https://<domen>/api/pay/payme`, hisob maydoni `order_id`;
Click — Prepare `https://<domen>/api/pay/click/prepare`, Complete `https://<domen>/api/pay/click/complete`.
**O'quv markaz uchun bot huquqlari.** Sinf guruhlarida botni admin qilganda "Foydalanuvchilarni taklif qilish" va "A'zolarni cheklash (ban)" huquqlarini yoqing — aks holda markazdan o'quvchini qo'shish/chiqarish shu guruhda ishlamaydi.

Eski serverda `.env` allaqachon bor bo'lsa, shu qatorlarni qo'lda qo'shing va `systemctl restart testmarkaz`.

## 5. Kodni yuklash (har yangilanishda shu bitta buyruq)

```powershell
.\deploy\deploy.ps1
```

Frontend va backend build qilinadi, serverga yuklanadi, xizmat qayta ishga tushadi.
Oxirida `{"status":"ok"}` chiqsa, hammasi ishlayapti.

## 6. Webhookni ulash (bir marta)

```powershell
ssh root@77.216.154.211 "bash /opt/testmarkaz/set-webhook.sh"
```

`"ok":true` chiqishi kerak.

## 7. Tekshirish

- Brauzerda: `https://77-216-154-211.sslip.io/api/health` sahifasi `{"status":"ok"}` ko'rsatishi kerak.
- Botni Telegram guruhga qo'shib, admin qiling. Keyin Mini App havolasini (`https://t.me/BotNomi/app`) oching: guruh "Guruhlar" bo'limida ko'rinishi kerak.

## Foydali buyruqlar (serverda)

| Nima | Buyruq |
|---|---|
| Backend loglari | `journalctl -u testmarkaz -f` |
| Holat | `systemctl status testmarkaz` |
| Qayta ishga tushirish | `systemctl restart testmarkaz` |
| Caddy loglari (HTTPS muammosi) | `journalctl -u caddy -n 50` |
| Bazadan nusxa olish | `cp /opt/testmarkaz/data/testmarkaz.db ~/backup-$(date +%F).db` |

O'z domeningizni ulasangiz: domenning A yozuvini `77.216.154.211` ga qarating, keyin 2-qadamni yangi domen bilan qayta bajaring, BotFather'da Mini App URL'ini yangilang va 6-qadamni takrorlang.
