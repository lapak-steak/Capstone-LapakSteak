# Lapak Steak — Backend API (A26-CS033)

Backend REST API untuk proyek capstone **Asah 2026 — Tim A26-CS033**, mitra UMKM **Lapak Steak** (Kota Mataram, NTB).

Status saat ini: **Scaffold Fase D selesai lokal** (Express 5, Helmet, CORS allowlist, Pino logger + `X-Request-Id`, error handler JSend, `GET /health`, `GET /ready`, unit test, dan GitHub Actions CI). Migrasi database dan endpoint domain (`/api/v1/...`) akan dibangun pada Fase C & E–I.

## Prasyarat

- **Node.js 24 LTS** (disarankan `24.22.3`, lihat `.nvmrc`, syarat `"engines": ">=24 <25"`)
- **npm** (bawaan Node 24)

## Cara Menjalankan Lokal

```powershell
Copy-Item .env.example .env
npm install
npm run lint
npm test
npm run dev
```

Default server berjalan di `http://localhost:3000`.

## Daftar Script

| Script | Fungsi |
|---|---|
| `npm run dev` | Menjalankan server dengan auto-reload (`node --watch src/server.js`) |
| `npm start` | Menjalankan server mode standar (`node src/server.js`) |
| `npm run lint` | Audit ESLint (wajib `0 error`, `0 warning`) |
| `npm test` | Menjalankan pengujian (`node --test` + `supertest`) |
| `npm run test:watch` | Menjalankan pengujian dalam mode watch |

## Endpoint Infrastruktur (Tersedia Saat Ini)

- `GET /health` — Liveness check proses Express (tanpa query DB).
- `GET /ready` — Readiness check koneksi PostgreSQL (`pg.Pool`) dan cek opsional layanan AI (mengembalikan `ok`, `degraded`, atau `503` jika DB tidak siap).

## Konfigurasi Environment

Lihat `.env.example` untuk daftar lengkap variabel konfigurasi (`PORT`, `CORS_ORIGINS`, `DATABASE_URL`, `DIRECT_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `INTERNAL_API_KEY`, `AI_SERVICE_URL`, `AI_TIMEOUT_MS`, `SUPABASE_*`). Jangan pernah melakukan commit terhadap file `.env`.

## Standar Teknis & Batasan

- Zona waktu bisnis: `Asia/Makassar` (WITA, UTC+8); seluruh kolom waktu `TIMESTAMPTZ`.
- Presisi angka: kuantitas `NUMERIC(10,3)`, nominal uang `NUMERIC(12,2)` (dilarang `FLOAT`).
- Format respons: JSend + kode error `UPPER_SNAKE_CASE` yang stabil.
- OCR struk (fitur opsional): **foto-only** (`image/jpeg`, `image/png`, `image/webp`, maks 5 MB); **PDF tidak didukung**.
- Tidak ada registrasi publik: akun `owner` via seed, akun `staff` dibuat oleh `owner`.

## Cakupan Fitur & Non-Goals

**Fitur Wajib (MVP):**
1. Autentikasi JWT + RBAC (`owner` / `staff`)
2. Pencatatan mutasi stok (`in`, `used`, `wasted`) & FIFO
3. Dasbor pemantauan stok & peringatan usia simpan
4. Integrasi prediksi belanja harian & asisten AI dengan *guardrails*

**Fitur Opsional:**
1. Pencatatan transaksi & dasbor keuangan
2. Display Menu Kasir terintegrasi resep (BOM)
3. OCR stok masuk dari foto struk (`image/jpeg`, `image/png`, `image/webp`; maks 5 MB)

**Non-Goals (Out of Scope):**
- Integrasi otomatis dengan Kasir Pintar, GoFood, atau ShopeeFood
- Pengelolaan data gaji karyawan
- POS pembayaran pelanggan (tunai/QRIS/kembalian)
- Pemesanan/pembayaran otomatis ke pemasok
- Unggah struk berformat PDF