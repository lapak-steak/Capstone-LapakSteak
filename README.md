# Lapak Steak — Backend API (A26-CS033)

Backend REST API untuk proyek capstone **Asah 2026 — Tim A26-CS033**, mitra UMKM **Lapak Steak** (Kota Mataram, NTB).

Status saat ini: **Fase D, C, & E selesai** — scaffold Express 5 (Helmet, CORS allowlist, Pino logger + `X-Request-Id`, JSend error handler, `GET /health`, `GET /ready`), dokumentasi kontrak resmi & interaktif **Scalar (`/api/v1/docs`)**, serta **migrasi 13 tabel ERD v1.3 + seeder idempoten** aktif di Supabase PostgreSQL (`lapak-steak-db`, RLS *deny-by-default*). Tahap berikutnya adalah **Fase F (Auth & RBAC)** dan **Fase G (Stok & FIFO)**.

## Prasyarat

- **Node.js 24 LTS** (disarankan `24.22.3`, lihat `.nvmrc`, syarat `"engines": ">=24 <25"`)
- **npm** (bawaan Node 24)
- **PostgreSQL 15+** (Supabase Free Tier atau PostgreSQL lokal sebagai *offline fallback*)

## Cara Menjalankan Lokal

```powershell
Copy-Item .env.example .env
# Lengkapi DATABASE_URL (pooler 6543) dan DIRECT_URL (direct/session 5432) di .env
npm install
npm run migrate:up
npm run seed
npm run lint
npm test
npm run dev
```

Default server berjalan di `http://localhost:3000`.
Dokumentasi interaktif **Scalar OpenAPI** dapat dibuka di **`http://localhost:3000/api/v1/docs`**.

## Daftar Script

| Script | Fungsi |
|---|---|
| `npm run dev` | Menjalankan server dengan auto-reload (`node --watch src/server.js`) |
| `npm start` | Menjalankan server mode standar (`node src/server.js`) |
| `npm run migrate:up` | Menjalankan migrasi skema PostgreSQL ke versi terbaru via `DIRECT_URL` (`5432`) |
| `npm run migrate:down` | Mengembalikan (rollback) 1 langkah migrasi terakhir |
| `npm run seed` | Mengisi data awal secara idempoten (aman dijalankan berulang) |
| `npm run lint` | Audit ESLint (wajib `0 error`, `0 warning`) |
| `npm test` | Menjalankan pengujian otomatis (`node --test` + `supertest`) |
| `npm run test:watch` | Menjalankan pengujian dalam mode watch |

## Akun Demo Awal (Hasil `npm run seed`)

| Peran | Username | Kata Sandi Default |
|---|---|---|
| `owner` (Pemilik Usaha) | `yulia` | `LapakSteak123!` *(bisa dioverride via `SEED_OWNER_PASSWORD`)* |
| `staff` (Karyawan Kasir) | `budi` | `LapakSteak123!` *(bisa dioverride via `SEED_STAFF_PASSWORD`)* |

## Endpoint & Dokumen Kontrak (Tersedia Saat Ini)

- `GET /health` — Liveness check proses Express (tanpa query DB).
- `GET /ready` — Readiness check koneksi PostgreSQL (`pg.Pool`) dan cek opsional layanan AI (`ok`, `degraded`, atau `503` jika DB tidak siap).
- `GET /api/v1/docs` — Dokumentasi interaktif **Scalar API Reference**.
- `GET /api/v1/openapi.yaml` — Spesifikasi OpenAPI 3.0.3 mentah.
- `docs/erd.md` & `docs/erd.drawio` — Spesifikasi & diagram ERD v1.3 (13 tabel: 7 Wajib MVP + 6 Opsional).
- `docs/openapi.yaml` — Kontrak REST API publik (`/api/v1/...`).
- `docs/internal-ai-contract.md` — Kontrak privat `Express <-> FastAPI` (`/internal/v1/...`).

## Konfigurasi Environment

Lihat `.env.example` untuk daftar lengkap variabel konfigurasi (`PORT`, `CORS_ORIGINS`, `DATABASE_URL`, `DIRECT_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `INTERNAL_API_KEY`, `AI_SERVICE_URL`, `AI_TIMEOUT_MS`, `SUPABASE_*`). **Jangan pernah melakukan commit terhadap file `.env`.**

## Standar Teknis & Batasan

- Zona waktu bisnis: `Asia/Makassar` (WITA, UTC+8); seluruh kolom waktu `TIMESTAMPTZ`.
- Presisi angka: kuantitas `NUMERIC(10,3)`, nominal uang `NUMERIC(12,2)` (dilarang `FLOAT`).
- Format respons: JSend + kode error `UPPER_SNAKE_CASE` yang stabil.
- Keamanan tabel: seluruh tabel di schema `public` mengaktifkan RLS (*deny-by-default* untuk role publik `anon`/`authenticated`); perubahan struktur tabel hanya lewat `src/database/migrations/`.
- OCR struk (fitur opsional): **foto-only** (`image/jpeg`, `image/png`, `image/webp`, maks 5 MB); **PDF tidak didukung**.
- Tidak ada registrasi publik: akun `owner` via seed, akun `staff` dibuat oleh `owner`.

## Cakupan Fitur & Non-Goals

**Fitur Wajib (MVP):**
1. Autentikasi JWT (`SHA-256` refresh rotation) + RBAC (`owner` / `staff`)
2. Pencatatan mutasi stok (`in`, `used`, `wasted`) & FIFO (`SELECT ... FOR UPDATE`)
3. Dasbor pemantauan stok & peringatan usia simpan
4. Integrasi prediksi belanja harian & **Rekap XAI 1 arah** (*Explainable AI* + *grounding guardrails*)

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
