# Erine JKT48 Live Notifier (IDN Live & SHOWROOM → Gmail & Discord)

Bot notifikasi otomatis 24 jam via **GitHub Actions** untuk memantau:
- **SHOWROOM**: `JKT48_Erine` (`room_id: 510000`)
- **IDN Live**: `jkt48_erine`

Bisa kirim notif ke **Gmail (langsung bunyi di HP)** dan/atau **Discord Webhook** sekaligus! Dilengkapi anti-spam (`state.json`) supaya tiap sesi live hanya mengirim **1 notifikasi**.

## 1. Cara Buat Gmail App Password
1. Buka https://myaccount.google.com/security dan pastikan **2-Step Verification (Verifikasi 2 Langkah)** sudah **ON**.
2. Buka https://myaccount.google.com/apppasswords
3. Isi App name (misal `Erine Live Notif`) lalu klik **Create**.
4. Salin **16 huruf App Password** yang muncul (bukan password utama Gmail kamu).

## 2. Pasang di GitHub (Gratis 24 Jam)
1. Buat repository baru di GitHub — **pilih Public** agar GitHub Actions unlimited gratis (semua akun & password aman di Secrets, tidak ada di kode).
2. Push semua file di folder ini ke repo tersebut.
3. Buka repo di GitHub → **Settings** → **Secrets and variables** → **Actions** → klik **New repository secret**, lalu tambahkan:
   - `GMAIL_USER` → alamat Gmail kamu (contoh: `nama@gmail.com`)
   - `GMAIL_APP_PASSWORD` → 16 huruf App Password dari langkah 1
   - *(Opsional)* `GMAIL_TO` → email tujuan lain (kalau kosong, otomatis kirim ke `GMAIL_USER`)
   - *(Opsional)* `DISCORD_WEBHOOK_URL` → link Webhook Discord kalau mau tetap masuk ke Discord juga
4. Masuk tab **Actions** → klik **Cek Live Erine JKT48 (IDN & Showroom)** → **Run workflow** → centang **Kirim pesan test** untuk tes masuk ke HP!
