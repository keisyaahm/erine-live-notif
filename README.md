# Erine JKT48 Live Notifier (IDN Live & SHOWROOM)

Bot notifikasi Discord otomatis 24 jam via **GitHub Actions** untuk memantau:
- **SHOWROOM**: `JKT48_Erine` (`room_id: 510000`)
- **IDN Live**: `jkt48_erine`

Dilengkapi anti-spam (`state.json`) supaya setiap sesi live hanya mengirim **1 notifikasi** (tidak spam terus-terusan).

## Cara Pasang di GitHub (Gratis 24 Jam)

1. Buat repository baru di GitHub — **pilih Public** supaya GitHub Actions unlimited gratis (Webhook kamu tetap 100% aman karena disimpan di **Secrets**, bukan di kode).
2. Upload / push semua file di folder ini ke repo tersebut.
3. Buka repo di GitHub → **Settings** → **Secrets and variables** → **Actions** → klik **New repository secret**:
   - **Name**: `DISCORD_WEBHOOK_URL`
   - **Secret**: paste Webhook URL Discord kamu.
4. Masuk ke tab **Actions** → aktifkan workflow jika diminta → klik **Cek Live Erine JKT48 (IDN & Showroom)** → **Run workflow** untuk cek manual (centang `Kirim pesan test ke Discord?` kalau mau tes bunyi di HP).

## Tes Lokal di Laptop

```powershell
$env:DISCORD_WEBHOOK_URL="https://discord.com/api/webhooks/..."
node check-live.mjs --test
```
