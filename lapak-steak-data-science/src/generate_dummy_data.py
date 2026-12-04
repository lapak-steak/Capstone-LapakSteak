"""
generate_dummy_data.py
======================
Generator DATA SIMULASI (DUMMY) untuk capstone A26-CS033 - Lapak Steak.

⚠️  LABEL DATA: SIMULASI / DUMMY — BUKAN DATA ASLI UMKM.
    Data dibuat karena pencatatan stok harian Lapak Steak belum terdokumentasi.
    Parameter di bagian KONFIGURASI disusun dari pola hasil wawancara:
      - menjual chicken steak (dine-in, GoFood, ShopeeFood) di Kota Mataram,
      - bahan segar utama: ayam, kentang, buncis, wortel, tomat,
      - pemilik belanja untuk kebutuhan ±7 hari berdasarkan perkiraan,
      - jumlah pembeli harian tidak menentu, sayuran sering busuk sebelum terpakai.
    Harga menu, harga bahan, resep per porsi, dan rata-rata porsi harian adalah
    ASUMSI tim. Ganti nilainya dengan angka asli dari pemilik bila sudah tersedia,
    lalu jalankan ulang skrip ini.

Cara menjalankan (dari folder root proyek):
    python src/generate_dummy_data.py

Output (folder data/raw/):
    master_bahan.csv          -> daftar bahan, satuan, umur simpan, harga, stok awal
    menu_resep.csv            -> harga menu & kebutuhan bahan per porsi
    penjualan_harian_raw.csv  -> rekap porsi terjual per menu per kanal per hari
    mutasi_stok_raw.csv       -> catatan bahan masuk / terpakai / rusak per hari

Data mentah SENGAJA berisi kesalahan pencatatan manual yang umum terjadi
(nama tidak seragam, satuan gram vs kg, format tanggal campur, duplikasi,
nilai kosong, salah ketik) agar tahap data wrangling bisa dipraktikkan.
Daftar kesalahan yang disisipkan dicetak di akhir proses.
"""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np
import pandas as pd

# ---------------------------------------------------------------------------
# KONFIGURASI (ubah di sini bila ada data asli dari pemilik)
# ---------------------------------------------------------------------------
SEED = 2026
TANGGAL_MULAI = "2026-06-01"
TANGGAL_AKHIR = "2026-11-30"

# Rata-rata porsi terjual per hari (semua menu & kanal) pada hari biasa
RATA2_PORSI_HARIAN = 46

# Pengali per hari dalam seminggu (0 = Senin ... 6 = Minggu)
PENGALI_HARI = {0: 0.85, 1: 0.86, 2: 0.90, 3: 0.95, 4: 1.12, 5: 1.38, 6: 1.30}
# Efek tanggal gajian (tanggal 25 s.d. akhir bulan dan tanggal 1-3)
PENGALI_GAJIAN = 1.12
# Hari khusus (contoh: HUT RI 17 Agustus ramai)
HARI_KHUSUS = {"2026-08-17": 1.25}
# Tren pertumbuhan pelan selama periode (5% dari awal ke akhir)
TREN_TOTAL = 0.05

MENU = pd.DataFrame(
    [
        # menu, harga (Rp), porsi relatif
        ("Chicken Steak Original", 22000, 0.25),
        ("Chicken Steak Blackpepper", 25000, 0.25),
        ("Chicken Steak BBQ", 25000, 0.18),
        ("Chicken Steak Mushroom", 27000, 0.12),
        ("Crispy Chicken Steak", 25000, 0.20),
    ],
    columns=["menu", "harga", "proporsi"],
)

KANAL = {"Dine-in": 0.50, "GoFood": 0.30, "ShopeeFood": 0.20}

BAHAN = pd.DataFrame(
    [
        # id, nama, kategori, satuan, umur simpan (hari), harga per kg (Rp), stok awal kg, penyimpanan
        ("B01", "Ayam Fillet", "Protein", "kg", 30, 48000, 25.0, "Freezer (beku)"),
        ("B02", "Kentang", "Sayur/Umbi", "kg", 10, 18000, 15.0, "Suhu ruang, kering"),
        ("B03", "Buncis", "Sayur", "kg", 6, 16000, 4.0, "Chiller"),
        ("B04", "Wortel", "Sayur/Umbi", "kg", 9, 14000, 5.0, "Chiller"),
        ("B05", "Tomat", "Sayur", "kg", 6, 15000, 3.0, "Suhu ruang"),
    ],
    columns=[
        "id_bahan", "nama_bahan", "kategori", "satuan", "umur_simpan_hari",
        "harga_per_kg", "stok_awal_kg", "penyimpanan",
    ],
)

# Kebutuhan bahan per porsi (kg). Kentang 100 g/porsi sesuai skenario uji project plan.
RESEP = {
    "Chicken Steak Original":    {"Ayam Fillet": 0.15, "Kentang": 0.10, "Buncis": 0.03, "Wortel": 0.025, "Tomat": 0.02},
    "Chicken Steak Blackpepper": {"Ayam Fillet": 0.15, "Kentang": 0.10, "Buncis": 0.03, "Wortel": 0.025, "Tomat": 0.02},
    "Chicken Steak BBQ":         {"Ayam Fillet": 0.15, "Kentang": 0.10, "Buncis": 0.03, "Wortel": 0.025, "Tomat": 0.03},
    "Chicken Steak Mushroom":    {"Ayam Fillet": 0.15, "Kentang": 0.10, "Buncis": 0.035, "Wortel": 0.02, "Tomat": 0.01},
    "Crispy Chicken Steak":      {"Ayam Fillet": 0.16, "Kentang": 0.10, "Buncis": 0.025, "Wortel": 0.03, "Tomat": 0.02},
}

# Pola belanja SAAT INI (hasil wawancara): belanja tiap Senin untuk ±7 hari,
# jumlah berdasarkan perkiraan (cenderung lebih), sisa stok hanya dilihat sekilas.
HARI_BELANJA_MINGGUAN = 0          # Senin
PERKIRAAN_LEBIH = (1.15, 1.40)     # faktor perkiraan pemilik (acak per minggu)
PERHATIAN_SISA_STOK = 0.5          # 0 = abaikan sisa stok, 1 = hitung penuh
SUSUT_PERSIAPAN = (0.02, 0.015)    # rata-rata & sd susut saat persiapan (kupas, potong)
SUSUT_SORTIR = (0.01, 0.04)        # porsi stok sayur tua yang dibuang saat dipilah


# ---------------------------------------------------------------------------
# SIMULASI
# ---------------------------------------------------------------------------
def _pembulatan_atas(x: float, kelipatan: float = 0.5) -> float:
    return math.ceil(x / kelipatan) * kelipatan


def simulasi(rng: np.random.Generator):
    tanggal = pd.date_range(TANGGAL_MULAI, TANGGAL_AKHIR, freq="D")
    n = len(tanggal)
    tren = 1 + TREN_TOTAL * np.arange(n) / (n - 1)

    resep = pd.DataFrame(RESEP).T.fillna(0)                      # menu x bahan
    kebutuhan_rata2 = (MENU.set_index("menu")["proporsi"] @ resep)  # kg per porsi rata-rata
    info = BAHAN.set_index("nama_bahan")

    # batch stok FIFO per bahan: list [jumlah_kg, tanggal_masuk]
    batch = {b: [[info.loc[b, "stok_awal_kg"], tanggal[0] - pd.Timedelta(days=1)]] for b in info.index}

    penjualan, mutasi = [], []
    for i, tgl in enumerate(tanggal):
        # ---------- 1. Permintaan / penjualan ----------
        mu = RATA2_PORSI_HARIAN * PENGALI_HARI[tgl.dayofweek] * tren[i]
        if tgl.day >= 25 or tgl.day <= 3:
            mu *= PENGALI_GAJIAN
        mu *= HARI_KHUSUS.get(tgl.strftime("%Y-%m-%d"), 1.0)
        # Gamma-Poisson (overdispersi) agar jumlah pembeli harian "tidak menentu"
        total_porsi = rng.poisson(rng.gamma(shape=18, scale=mu / 18))
        per_menu = rng.multinomial(total_porsi, MENU["proporsi"].values)
        porsi_menu = {}
        for m, jml in zip(MENU["menu"], per_menu):
            per_kanal = rng.multinomial(jml, list(KANAL.values()))
            porsi_menu[m] = jml
            for k, jk in zip(KANAL, per_kanal):
                harga = int(MENU.set_index("menu").loc[m, "harga"])
                penjualan.append((tgl, m, k, int(jk), harga))

        # ---------- 2. Belanja mingguan (pola saat ini) ----------
        if tgl.dayofweek == HARI_BELANJA_MINGGUAN:
            for b in info.index:
                stok_sekarang = sum(x[0] for x in batch[b])
                faktor = rng.uniform(*PERKIRAAN_LEBIH)
                perkiraan = RATA2_PORSI_HARIAN * 7 * kebutuhan_rata2[b] * faktor
                beli = max(0.0, perkiraan - PERHATIAN_SISA_STOK * stok_sekarang)
                beli = _pembulatan_atas(beli, 1.0 if b in ("Ayam Fillet", "Kentang") else 0.5)
                if beli > 0:
                    batch[b].append([beli, tgl])
                    mutasi.append((tgl, b, "Masuk", beli, beli * info.loc[b, "harga_per_kg"], "Belanja mingguan"))

        for b in info.index:
            umur_simpan = info.loc[b, "umur_simpan_hari"]
            # ---------- 3. Buang batch yang melewati umur simpan ----------
            rusak = 0.0
            sisa_batch = []
            for jml, tgl_masuk in batch[b]:
                if (tgl - tgl_masuk).days >= umur_simpan:
                    rusak += jml
                else:
                    sisa_batch.append([jml, tgl_masuk])
            batch[b] = sisa_batch
            # susut saat sortir sayur tua (karyawan memilah bahan)
            if info.loc[b, "kategori"] != "Protein":
                for x in batch[b]:
                    if (tgl - x[1]).days >= umur_simpan - 2:
                        susut = x[0] * rng.uniform(*SUSUT_SORTIR)
                        x[0] -= susut
                        rusak += susut
            if rusak > 0.0005:
                mutasi.append((tgl, b, "Rusak", round(rusak, 2), np.nan, "Busuk/lewat umur simpan"))

            # ---------- 4. Pemakaian sesuai porsi terjual (FIFO) ----------
            kebutuhan = sum(porsi_menu[m] * RESEP[m].get(b, 0) for m in porsi_menu)
            kebutuhan *= 1 + max(0.0, rng.normal(*SUSUT_PERSIAPAN))
            kebutuhan = round(kebutuhan, 2)
            stok_sekarang = sum(x[0] for x in batch[b])
            if stok_sekarang < kebutuhan:   # stok kurang -> belanja tambahan hari itu
                tambah = _pembulatan_atas(kebutuhan - stok_sekarang + kebutuhan_rata2[b] * RATA2_PORSI_HARIAN, 0.5)
                batch[b].append([tambah, tgl])
                mutasi.append((tgl, b, "Masuk", tambah, tambah * info.loc[b, "harga_per_kg"] * 1.05,
                               "Belanja tambahan (stok habis)"))
            sisa = kebutuhan
            for x in batch[b]:
                ambil = min(x[0], sisa)
                x[0] -= ambil
                sisa -= ambil
                if sisa <= 1e-9:
                    break
            batch[b] = [x for x in batch[b] if x[0] > 1e-9]
            mutasi.append((tgl, b, "Terpakai", kebutuhan, np.nan, "Pemakaian harian"))

    df_jual = pd.DataFrame(penjualan, columns=["tanggal", "menu", "kanal", "jumlah_porsi", "harga_satuan"])
    df_mutasi = pd.DataFrame(mutasi, columns=["tanggal", "bahan", "jenis_mutasi", "jumlah", "harga_total", "keterangan"])
    df_mutasi["satuan"] = "kg"
    df_mutasi["harga_total"] = df_mutasi["harga_total"].round(-2)
    return df_jual, df_mutasi


# ---------------------------------------------------------------------------
# SISIPKAN KESALAHAN PENCATATAN MANUAL (untuk latihan data wrangling)
# ---------------------------------------------------------------------------
def kotori_penjualan(df: pd.DataFrame, rng: np.random.Generator, log: list) -> pd.DataFrame:
    df = df.copy()
    df["tanggal"] = df["tanggal"].dt.strftime("%Y-%m-%d").astype(object)
    df["harga_satuan"] = df["harga_satuan"].astype(object)
    df["jumlah_porsi"] = df["jumlah_porsi"].astype(float)

    # format tanggal campur (rekap dari Kasir Pintar memakai DD/MM/YYYY)
    idx = df.sample(frac=0.08, random_state=1).index
    df.loc[idx, "tanggal"] = pd.to_datetime(df.loc[idx, "tanggal"]).dt.strftime("%d/%m/%Y")
    log.append(f"penjualan: {len(idx)} baris tanggal berformat DD/MM/YYYY")

    # penulisan nama menu & kanal tidak seragam
    variasi_menu = {
        "Chicken Steak Original": ["chicken steak original", "Chicken Steak Original ", "CS Original"],
        "Chicken Steak Blackpepper": ["Chicken Steak Black Pepper", "blackpepper", "CS Blackpepper"],
        "Chicken Steak BBQ": ["chicken steak bbq", "CS BBQ"],
        "Chicken Steak Mushroom": ["Chicken Steak Jamur", "CS Mushroom"],
        "Crispy Chicken Steak": ["crispy chicken steak", "Crispy Chicken"],
    }
    n_menu = 0
    for asli, vars_ in variasi_menu.items():
        idx = df[df["menu"] == asli].sample(frac=0.07, random_state=2).index
        df.loc[idx, "menu"] = rng.choice(vars_, size=len(idx))
        n_menu += len(idx)
    log.append(f"penjualan: {n_menu} baris nama menu tidak seragam")

    variasi_kanal = {"GoFood": ["Gofood", "GOFOOD", "Go Food"], "ShopeeFood": ["Shopee Food", "shopeefood"],
                     "Dine-in": ["dine in", "Dine In", "Makan di tempat"]}
    n_kanal = 0
    for asli, vars_ in variasi_kanal.items():
        idx = df[df["kanal"] == asli].sample(frac=0.06, random_state=3).index
        df.loc[idx, "kanal"] = rng.choice(vars_, size=len(idx))
        n_kanal += len(idx)
    log.append(f"penjualan: {n_kanal} baris nama kanal tidak seragam")

    # harga tertulis sebagai teks "Rp25.000"
    idx = df.sample(frac=0.05, random_state=4).index
    df.loc[idx, "harga_satuan"] = df.loc[idx, "harga_satuan"].map(lambda x: f"Rp{int(x):,}".replace(",", "."))
    log.append(f"penjualan: {len(idx)} baris harga berupa teks 'RpXX.XXX'")

    # jumlah porsi kosong
    idx = df.sample(frac=0.012, random_state=5).index
    df.loc[idx, "jumlah_porsi"] = np.nan
    log.append(f"penjualan: {len(idx)} baris jumlah_porsi kosong")

    # duplikasi baris (rekap terunggah dua kali)
    dup = df.sample(frac=0.01, random_state=6)
    df = pd.concat([df, dup]).sort_index(kind="stable").reset_index(drop=True)
    log.append(f"penjualan: {len(dup)} baris duplikat")
    return df


def kotori_mutasi(df: pd.DataFrame, rng: np.random.Generator, log: list) -> pd.DataFrame:
    df = df.copy()
    df["tanggal"] = df["tanggal"].dt.strftime("%Y-%m-%d").astype(object)
    df["jumlah"] = df["jumlah"].astype(float)

    idx = df.sample(frac=0.06, random_state=11).index
    df.loc[idx, "tanggal"] = pd.to_datetime(df.loc[idx, "tanggal"]).dt.strftime("%d/%m/%Y")
    log.append(f"mutasi: {len(idx)} baris tanggal berformat DD/MM/YYYY")

    variasi_bahan = {
        "Ayam Fillet": ["ayam fillet", "Ayam", "AYAM FILLET"],
        "Kentang": ["kentang", "Kentang "],
        "Buncis": ["buncis", "BUNCIS", " Buncis"],
        "Wortel": ["wortel", "Wortel "],
        "Tomat": ["tomat", "Tomat Merah"],
    }
    n = 0
    for asli, vars_ in variasi_bahan.items():
        idx = df[df["bahan"] == asli].sample(frac=0.08, random_state=12).index
        df.loc[idx, "bahan"] = rng.choice(vars_, size=len(idx))
        n += len(idx)
    log.append(f"mutasi: {n} baris nama bahan tidak seragam")

    variasi_jenis = {"Masuk": ["masuk", "Beli"], "Terpakai": ["terpakai", "Pakai"], "Rusak": ["rusak", "Busuk", "Terbuang"]}
    n = 0
    for asli, vars_ in variasi_jenis.items():
        idx = df[df["jenis_mutasi"] == asli].sample(frac=0.08, random_state=13).index
        df.loc[idx, "jenis_mutasi"] = rng.choice(vars_, size=len(idx))
        n += len(idx)
    log.append(f"mutasi: {n} baris jenis mutasi tidak seragam")

    # sebagian dicatat dalam gram
    idx = df[df["jumlah"] < 5].sample(frac=0.05, random_state=14).index
    df.loc[idx, "jumlah"] = (df.loc[idx, "jumlah"] * 1000).round(0)
    df.loc[idx, "satuan"] = rng.choice(["gram", "gr", "g"], size=len(idx))
    log.append(f"mutasi: {len(idx)} baris dicatat dalam gram")

    # satuan 'Kg' / 'kilo'
    idx = df[df["satuan"] == "kg"].sample(frac=0.05, random_state=15).index
    df.loc[idx, "satuan"] = rng.choice(["Kg", "kilo", "KG"], size=len(idx))
    log.append(f"mutasi: {len(idx)} baris satuan kg ditulis berbeda")

    # pemakaian kosong (lupa dicatat)
    pakai = df[df["jenis_mutasi"].str.lower().isin(["terpakai", "pakai"])]
    idx = pakai.sample(frac=0.02, random_state=16).index
    df.loc[idx, "jumlah"] = np.nan
    log.append(f"mutasi: {len(idx)} baris jumlah pemakaian kosong")

    # harga belanja kosong
    masuk = df[df["jenis_mutasi"].str.lower().isin(["masuk", "beli"])]
    idx = masuk.sample(frac=0.06, random_state=17).index
    df.loc[idx, "harga_total"] = np.nan
    log.append(f"mutasi: {len(idx)} baris harga_total belanja kosong")

    # salah ketik: koma desimal hilang (2.4 -> 24) dan tanda minus
    kandidat = df[(df["satuan"] == "kg") & (df["jumlah"].between(1, 9.9)) &
                  (df["jenis_mutasi"].isin(["Terpakai"]))]
    idx = kandidat.sample(n=4, random_state=18).index
    df.loc[idx, "jumlah"] = df.loc[idx, "jumlah"] * 10
    log.append(f"mutasi: {len(idx)} baris salah ketik (desimal hilang, nilai x10) -> index {list(idx)}")
    kandidat = df[(df["satuan"] == "kg") & (df["jenis_mutasi"] == "Terpakai") & df["jumlah"].notna()].drop(idx)
    idx2 = kandidat.sample(n=2, random_state=19).index
    df.loc[idx2, "jumlah"] = -df.loc[idx2, "jumlah"]
    log.append(f"mutasi: {len(idx2)} baris jumlah negatif -> index {list(idx2)}")

    dup = df.sample(frac=0.01, random_state=20)
    df = pd.concat([df, dup]).sort_index(kind="stable").reset_index(drop=True)
    log.append(f"mutasi: {len(dup)} baris duplikat")

    return df[["tanggal", "bahan", "jenis_mutasi", "jumlah", "satuan", "harga_total", "keterangan"]]


def main():
    root = Path(__file__).resolve().parents[1]
    out = root / "data" / "raw"
    out.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(SEED)

    df_jual, df_mutasi = simulasi(rng)

    # simpan versi "kebenaran" (bersih) untuk keperluan verifikasi internal tim
    truth = root / "data" / "raw" / "_kunci_verifikasi"
    truth.mkdir(exist_ok=True)
    df_jual.to_csv(truth / "penjualan_harian_asli_simulasi.csv", index=False)
    df_mutasi.to_csv(truth / "mutasi_stok_asli_simulasi.csv", index=False)

    log: list[str] = []
    jual_raw = kotori_penjualan(df_jual, rng, log)
    mutasi_raw = kotori_mutasi(df_mutasi, rng, log)

    BAHAN.to_csv(out / "master_bahan.csv", index=False)
    resep_long = (pd.DataFrame(RESEP).T.rename_axis("menu").reset_index()
                  .melt(id_vars="menu", var_name="bahan", value_name="kebutuhan_kg_per_porsi"))
    resep_long = resep_long.merge(MENU[["menu", "harga"]].rename(columns={"harga": "harga_menu"}), on="menu")
    resep_long.to_csv(out / "menu_resep.csv", index=False)
    jual_raw.to_csv(out / "penjualan_harian_raw.csv", index=False)
    mutasi_raw.to_csv(out / "mutasi_stok_raw.csv", index=False)

    print("Data simulasi tersimpan di", out)
    print(f"  penjualan_harian_raw.csv : {len(jual_raw):,} baris")
    print(f"  mutasi_stok_raw.csv      : {len(mutasi_raw):,} baris")
    print("Kesalahan pencatatan yang disisipkan:")
    for baris in log:
        print("  -", baris)


if __name__ == "__main__":
    main()
