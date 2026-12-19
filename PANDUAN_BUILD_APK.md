# Panduan Build APK — Takhta Benih (via GitHub Actions)

Proyek ini sudah disiapkan penuh agar bisa langsung diubah menjadi file **Android `.apk`** otomatis di GitHub tanpa perlu menginstal Android Studio di komputer.

## Apa yang Sudah Siap di Proyek Ini
- **`capacitor.config.json`** — Konfigurasi pembungkus native Android (`id.takhtabenih.sandbox`, nama `Takhta Benih`, offline-ready).
- **`.github/workflows/build-apk.yml`** — Workflow GitHub Actions otomatis yang memeriksa TypeScript, membangun web app (`dist/`), menyiapkan proyek Android Capacitor 7, mengompilasi `.apk`, dan mengunggahnya sebagai *artifact* siap unduh.
- **`scripts/generate-icons.mjs`** — Pembuat ikon launcher PNG (`192px`, `512px`, `maskable`) dan semua densitas mipmap Android tanpa dependensi eksternal.
- **`scripts/prepare-android.mjs`** — Otomatis mengonfigurasi:
  - `android:hardwareAccelerated="true"` agar canvas 2D berjalan mulus di GPU.
  - Kunci orientasi **landscape** (`sensorLandscape`) dan `configChanges` lengkap agar layar tidak mereset game.
  - Mode **layar penuh imersif** (status bar & navigation bar disembunyikan otomatis + dukungan *notch* / kamera depan `shortEdges`).
  - Jembatan **tombol Back Android** agar membuka menu jeda / menutup panel / keluar dari istana, bukan langsung keluar dari game.
  - `setTextZoom(100)` agar ukuran huruf HP tidak merusak tata letak tombol game.
  - Penyimpanan otomatis saat aplikasi masuk latar belakang & kontrol **cubit 2 jari (pinch-to-zoom)**.
- **Aset 100% lokal (`base: './'`)** — Tidak bergantung pada font atau server eksternal saat berjalan di dalam APK.

## Cara Membuat APK di GitHub (Gratis & Otomatis)
1. **Push/Sinkronkan proyek ini ke repositori GitHub** (branch `main` atau `master`).
2. Buka repositori di GitHub → pilih tab **Actions**.
3. Workflow **Build Android APK** akan berjalan otomatis setiap kali ada `push`, atau klik **Build Android APK** → **Run workflow** untuk menjalankannya secara manual.
4. Tunggu sekitar 4–7 menit sampai status berubah menjadi centang hijau.
5. Klik hasil run tersebut → gulir ke bagian **Artifacts** → unduh **`TakhtaBenih-Debug-APK`**.
6. Ekstrak file `.zip`, pindahkan `app-debug.apk` ke HP Android, lalu install (aktifkan izin *Install from unknown sources* jika diminta).

## Opsional: Build APK Release (Bertanda Tangan)
Jika nanti ingin mengunggah ke Google Play Store atau memakai APK rilis bertanda tangan, tambahkan 4 **Repository Secrets** di GitHub (`Settings → Secrets and variables → Actions`):
- `ANDROID_KEYSTORE_BASE64` — isi file `.jks`/`.keystore` yang sudah di-encode base64.
- `ANDROID_KEYSTORE_PASSWORD` — password keystore.
- `ANDROID_KEY_ALIAS` — alias kunci.
- `ANDROID_KEY_PASSWORD` — password alias kunci.

Saat secret tersebut terisi, workflow akan otomatis ikut menghasilkan artifact **`TakhtaBenih-Release-APK`**.

## Opsional: Menjalankan Skrip Secara Lokal
```bash
npm run lint
npm run build:icons
npm run build
npm install --no-save @capacitor/core@7 @capacitor/cli@7 @capacitor/android@7
npx cap add android
npx cap sync android
npm run android:prepare
```
