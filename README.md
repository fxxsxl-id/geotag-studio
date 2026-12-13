# GeoTag Studio

Website **All-in-One Geotagging Foto** berbasis browser (*100% client-side & privacy-first*) untuk membaca metadata EXIF GPS, memilih/menyunting koordinat di peta interaktif, menempelkan *stamp/watermark* lokasi resolusi penuh, hingga mengekspor data spasial.

## Fitur Utama

- **Editor & Stamp Studio (3-Panel Responsif)**:
  - Sinkronisasi 2 arah koordinat **DD**, **DMS**, dan **UTM (WGS84)** lengkap dengan *Smart Paste* (koordinat maupun tautan Google Maps).
  - *Reverse Geocoding* otomatis (OpenStreetMap Nominatim) & ambil elevasi medan otomatis (Open-Meteo).
  - Telemetri lengkap: Elevasi (`mdpl`), Akurasi (`±m`), Kompas/Azimuth interaktif (`0°–359°`) dengan kerucut arah pandang (*FOV cone*) pada peta, serta Tanggal & Waktu lokal (`WIB/WITA/WIT/UTC`).
  - **4 Preset Template Stamp Resolusi Penuh**:
    1. **Classic Map Bar** (*GPS Map Camera* dengan *mini-map* otomatis)
    2. **Minimal Glass Pill**
    3. **Survey Resmi** (slot Logo Instansi, Judul Proyek, UTM + DD, Surveyor & Catatan)
    4. **Telemetry Pro** (HUD geospasial + kompas grafis)
  - Kontrol posisi 6-jangkar, skala ukuran, opasitas, tema *stamp*, *Zoom*, *Rotasi 90°*, dan **Before / After** (tahan `Spasi`).
- **Batch Peta (Multi-Foto)**: Unggah banyak foto sekaligus, lihat seluruh titik foto di peta, terapkan koordinat massal ke foto tanpa GPS, dan unduh sebagai `.zip` + `.geojson`.
- **Inspektor EXIF & Privasi**: Audit metadata kamera/GPS mentah, salin ringkasan EXIF, serta fitur **Hapus EXIF & Unduh Bersih**.
- **Ekspor Fleksibel**: Foto + Stamp + EXIF GPS tertanam (`.jpg`/`.png`), EXIF GPS murni tanpa stamp, Paket Batch `.zip`, serta ekspor spasial **GeoJSON**, **KML**, dan **CSV**.
- **Light & Dark Mode** tersimpan otomatis.

## Cara Menjalankan Secara Lokal

1. **Cara Tercepat (Tanpa Instalasi)**: Klik dua kali langsung berkas `geotag-foto/index.html` di File Explorer untuk membukanya di Chrome / Edge / Firefox.
2. **Atau melalui Server Lokal** (opsional, direkomendasikan agar fitur Geolocation GPS browser aktif penuh):

```bash
# Menggunakan npx serve (jika Node.js terpasang)
npx serve geotag-foto

# Atau menggunakan Python
python -m http.server 8080 --directory geotag-foto
```

## Deploy

Seluruh folder `geotag-foto/` adalah situs statis murni tanpa backend — dapat langsung diunggah ke **Cloudflare Pages**, **Vercel**, **Netlify**, atau **GitHub Pages**.
