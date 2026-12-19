"""
generate_dummy_data.py
======================
Generator DATA SIMULASI (DUMMY) untuk capstone A26-CS033 - Lapak Steak.

⚠️  LABEL DATA: SIMULASI / DUMMY — BUKAN DATA ASLI UMKM.
    Buku catatan Lapak Steak hanya mencakup Agustus–September 2026 (34 hari asli: 1–18 Agustus dan
    15–30 September) dan tidak mencatat stok harian, sehingga data 6 bulan dibuat dengan simulasi.
    Sumber parameter:
      - DARI PEMILIK (data/raw/asli/, baris berlabel 'asli'): daftar menu & harga, takaran bahan per porsi
        (BOM), komposisi penjualan (Single/Double, variasi saus, pilihan karbo, minuman & tambahan per porsi
        steak), harga beli kentang segar (Rp25.000–28.000/kg).
      - DARI FILE EXCEL (baris 'asli' + 'tambahan' pada 34 tanggal asli): skala ±7–10 porsi makanan per hari.
        Baris 'tambahan' adalah estimasi tim untuk penjualan yang tidak tercatat di buku catatan
        (GoFood/ShopeeFood, menu & minuman lain), disimpan di sheet 'Transaksi Tambahan Tim'.
      - DARI WAWANCARA: bahan segar utama, pola belanja ±7 hari berdasarkan perkiraan, sayur sering busuk.
      - DITETAPKAN TIM: porsi menu yang tidak ada di buku catatan (mac & cheese, burger, 7 minuman), pembagian
        kanal, pola hari & gajian, umur simpan & harga bahan lain.
    Ganti nilai di bagian KONFIGURASI dengan angka asli bila sudah tersedia, lalu jalankan ulang.

INPUT (TIDAK diubah skrip ini):
    data/raw/master_bahan.csv                  -> daftar bahan, umur simpan, harga, stok awal
    data/raw/menu_resep.csv                    -> menu, harga, takaran per porsi, tanggal menu mulai dijual
    data/raw/asli/transaksi_buku_catatan.csv   -> hasil src/ekstrak_buku_catatan.py (untuk kalibrasi)

OUTPUT (ditimpa setiap kali skrip dijalankan):
    data/raw/penjualan_harian_raw.csv  -> rekap porsi terjual per menu per kanal per hari
    data/raw/mutasi_stok_raw.csv       -> catatan bahan masuk / terpakai / rusak per hari
    data/raw/_kunci_verifikasi/*.csv   -> versi "benar" sebelum kesalahan disisipkan
                                          (JANGAN diedit manual; hanya untuk menguji wrangling)

Penjualan dan mutasi stok disimulasikan BERSAMAAN dari satu sumber (porsi terjual x resep),
sehingga keduanya selalu konsisten. Mutasi stok hanya dicatat untuk BAHAN_DILACAK.

Cara menjalankan (dari folder root proyek):
    python src/ekstrak_buku_catatan.py   # setiap file Excel atau daftar tanggal asli berubah
    python src/generate_dummy_data.py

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

# Bahan segar yang dicatat mutasi stoknya setiap hari (fokus masalah overstock).
# Bahan lain di master_bahan.csv tetap dipakai sebagai referensi resep/harga.
BAHAN_DILACAK = ["Ayam Fillet", "Kentang", "Buncis", "Wortel", "Tomat"]

# Skala porsi makanan per hari TIDAK diketik di sini: dihitung dari file Excel (baris 'asli' + 'tambahan'
# pada tanggal asli, ±7–10 porsi/hari) dibagi rata-rata pengali hari, gajian, dan tren pada tanggal yang sama.
# Lihat skala_dari_buku_catatan().
LABEL_SKALA = ["asli", "tambahan"]

# ---- Komposisi dari buku catatan pemilik (dihitung otomatis dari transaksi_buku_catatan.csv) ----
# Pemetaan ukuran x variasi saus di buku catatan -> nama menu proyek
PETA_VARIAN_STEAK = {
    ("Chicken Steak Single", "Blackpepper"): "Chicken Steak Single BPR",
    ("Chicken Steak Single", "BBQ Original"): "Chicken Steak Single BBQ",
    ("Chicken Steak Single", "BBQ Pedas"): "Chicken Steak Single BBQ PDS",
    ("Chicken Steak Double", "Blackpepper"): "Chicken Steak Double BPR",
    ("Chicken Steak Double", "BBQ Original"): "Chicken Steak Double BBQ",
    ("Chicken Steak Double", "BBQ Pedas"): "Chicken Steak Double BBQ PDS",
}
MENU_PER_PORSI_STEAK = ["Es Teh", "Air Mineral", "Keju Leleh", "Telur", "Saus Extra"]  # dijual bersama steak
KENTANG_PER_PORSI_KARBO_KG = 0.100   # BOM pemilik: kentang segar 100 g bila memilih karbo kentang goreng

# ---- DITETAPKAN TIM untuk menu yang tidak ada di buku catatan (dijual sejak awal, belum ada catatan) ----
PORSI_MENU_MAKANAN_LAIN = {"Chicken Crispy Mac & Cheese": 0.12, "Burger Lapak Spesial": 0.12}  # dari total makanan
RASIO_MINUMAN_LAIN = 0.20            # minuman di luar buku catatan per porsi makanan
PROPORSI_MINUMAN_LAIN = {
    "Jamu Segar Waras": 0.22, "Es Kopi Susu": 0.16, "Jeruk Nipis": 0.14, "Es Milo": 0.13,
    "Frestea": 0.12, "Es Sirup": 0.12, "Fanta": 0.11,
}

# Keacakan jumlah pembeli harian (Gamma-Poisson): makin besar nilainya, makin dekat ke Poisson murni.
KEACAKAN_GAMMA = 60
# Pengali per hari dalam seminggu (0 = Senin ... 6 = Minggu)
PENGALI_HARI = {0: 0.85, 1: 0.86, 2: 0.90, 3: 0.95, 4: 1.12, 5: 1.38, 6: 1.30}
# Efek tanggal gajian (tanggal 25 s.d. akhir bulan dan tanggal 1-3)
PENGALI_GAJIAN = 1.12
# Hari khusus (contoh: HUT RI 17 Agustus ramai)
HARI_KHUSUS = {"2026-08-17": 1.25}
# Tren pertumbuhan pelan selama periode (5% dari awal ke akhir)
TREN_TOTAL = 0.05

# Pembagian kanal (asumsi tim; penjualan GoFood/ShopeeFood tidak tercatat di buku catatan)
KANAL = {"Dine-in": 0.50, "GoFood": 0.30, "ShopeeFood": 0.20}

# Pola belanja SAAT INI (hasil wawancara): belanja tiap Senin untuk ±7 hari,
# jumlah berdasarkan perkiraan (cenderung lebih), sisa stok hanya dilihat sekilas.
HARI_BELANJA_MINGGUAN = 0          # Senin
PERKIRAAN_LEBIH = (1.15, 1.40)     # faktor perkiraan pemilik (acak per minggu)
PERHATIAN_SISA_STOK = 0.5          # 0 = abaikan sisa stok, 1 = hitung penuh
SUSUT_PERSIAPAN = (0.02, 0.015)    # rata-rata & sd susut saat persiapan (kupas, potong)
SUSUT_SORTIR = (0.01, 0.04)        # porsi stok sayur tua yang dibuang saat dipilah


# ---------------------------------------------------------------------------
# MEMUAT INPUT & KALIBRASI
# ---------------------------------------------------------------------------
def pengali_harian(tanggal: pd.DatetimeIndex) -> np.ndarray:
    """Pengali permintaan per tanggal: hari dalam seminggu x tren x gajian x hari khusus (rata-rata = RATA2 x pengali)."""
    semua = pd.date_range(TANGGAL_MULAI, TANGGAL_AKHIR, freq="D")
    tren = pd.Series(1 + TREN_TOTAL * np.arange(len(semua)) / (len(semua) - 1), index=semua)
    m = np.array([PENGALI_HARI[t.dayofweek] for t in tanggal]) * tren.reindex(tanggal).to_numpy()
    m *= np.where((tanggal.day >= 25) | (tanggal.day <= 3), PENGALI_GAJIAN, 1.0)
    m *= np.array([HARI_KHUSUS.get(t.strftime("%Y-%m-%d"), 1.0) for t in tanggal])
    return m


def skala_dari_buku_catatan(trx: pd.DataFrame) -> tuple[float, float, int]:
    """Rata-rata porsi makanan per hari biasa (sebelum pengali), dari file Excel pada tanggal asli.
    Memakai baris LABEL_SKALA ('asli' + 'tambahan'); tanggal asli = tanggal yang punya baris 'asli'."""
    tgl_asli = pd.DatetimeIndex(sorted(pd.to_datetime(trx.loc[trx["jenis_data"] == "asli", "tanggal"]).unique()))
    assert len(tgl_asli), "Belum ada baris berlabel 'asli' di transaksi_buku_catatan.csv"
    mak = trx[trx["jenis_data"].isin(LABEL_SKALA) & (trx["kategori"] == "Makanan")]
    porsi = mak.groupby(pd.to_datetime(mak["tanggal"]))["qty"].sum().reindex(tgl_asli, fill_value=0)
    return float(porsi.sum() / pengali_harian(tgl_asli).sum()), float(porsi.mean()), len(tgl_asli)


def kalibrasi_dari_buku_catatan(path: Path) -> dict:
    """Hitung skala (baris asli + tambahan) dan komposisi penjualan (hanya baris asli bila ada) dari buku catatan."""
    trx = pd.read_csv(path)
    rata2, porsi_file, n_hari = skala_dari_buku_catatan(trx)
    if (trx["jenis_data"] == "asli").any():
        trx = trx[trx["jenis_data"] == "asli"]
    steak = trx[trx["kategori"] == "Makanan"]
    n_steak = steak["qty"].sum()
    varian = steak.groupby(["menu", "variasi_saus"])["qty"].sum()
    proporsi_steak = {PETA_VARIAN_STEAK[k]: v / n_steak for k, v in varian.items()}
    assert set(proporsi_steak) == set(PETA_VARIAN_STEAK.values()), "Ada varian steak yang tidak muncul di buku catatan"
    p_kentang = steak.loc[steak["pilihan_karbo"] == "Kentang Goreng Renyah", "qty"].sum() / n_steak
    per_steak = {m: trx.loc[trx["menu"] == m, "qty"].sum() / n_steak for m in MENU_PER_PORSI_STEAK}
    return {"proporsi_steak": proporsi_steak, "p_kentang": p_kentang, "per_steak": per_steak,
            "n_transaksi": trx["id_transaksi"].nunique(), "label": trx["jenis_data"].iloc[0],
            "rata2_porsi_makanan": rata2, "porsi_per_hari_file": porsi_file, "n_hari_asli": n_hari}


def muat_input(dir_raw: Path):
    """Baca master bahan, resep, dan kalibrasi; periksa kecocokannya."""
    master = pd.read_csv(dir_raw / "master_bahan.csv")
    resep_long = pd.read_csv(dir_raw / "menu_resep.csv")
    kal = kalibrasi_dari_buku_catatan(dir_raw / "asli" / "transaksi_buku_catatan.csv")

    menu = resep_long.drop_duplicates("menu")[["menu", "harga_menu", "tersedia_mulai"]].rename(columns={"harga_menu": "harga"})
    menu["tersedia_mulai"] = pd.to_datetime(menu["tersedia_mulai"])
    dikenal = set(kal["proporsi_steak"]) | set(MENU_PER_PORSI_STEAK) | set(PORSI_MENU_MAKANAN_LAIN) | set(PROPORSI_MINUMAN_LAIN)
    assert set(menu["menu"]) == dikenal, (
        f"Menu di menu_resep.csv dan KONFIGURASI berbeda: hanya di resep {sorted(set(menu['menu']) - dikenal)}, "
        f"hanya di konfigurasi {sorted(dikenal - set(menu['menu']))}")
    assert abs(sum(PROPORSI_MINUMAN_LAIN.values()) - 1) < 1e-9, "PROPORSI_MINUMAN_LAIN harus berjumlah 1"
    assert set(BAHAN_DILACAK) <= set(master["nama_bahan"]), "Ada BAHAN_DILACAK yang tidak ada di master_bahan.csv"
    assert set(resep_long["bahan"]) <= set(master["nama_bahan"]), "Ada bahan resep yang tidak ada di master"
    return master, resep_long, menu, kal


def komposisi_periode(kal: dict, menu_lain_aktif: bool) -> tuple[dict, dict]:
    """Proporsi menu makanan (berjumlah 1) dan jumlah item lain per 1 porsi makanan.
    menu_lain_aktif=False hanya dipakai bila menu di luar buku catatan diberi tanggal mulai dijual yang lebih lambat."""
    if menu_lain_aktif:
        porsi_steak = 1 - sum(PORSI_MENU_MAKANAN_LAIN.values())
        makanan = {m: p * porsi_steak for m, p in kal["proporsi_steak"].items()} | PORSI_MENU_MAKANAN_LAIN
        # es teh, air mineral, & tambahan: rasio per porsi steak sama dengan buku catatan
        lain = {m: r * porsi_steak for m, r in kal["per_steak"].items()}
        # minuman yang tidak tercatat di buku catatan: tambahan di luar itu (asumsi tim)
        lain |= {m: p * RASIO_MINUMAN_LAIN for m, p in PROPORSI_MINUMAN_LAIN.items()}
    else:
        makanan = dict(kal["proporsi_steak"])
        lain = dict(kal["per_steak"])
    return makanan, lain


# ---------------------------------------------------------------------------
# SIMULASI
# ---------------------------------------------------------------------------
def _pembulatan_atas(x: float, kelipatan: float = 0.5) -> float:
    return math.ceil(x / kelipatan) * kelipatan


def simulasi(rng: np.random.Generator, master: pd.DataFrame, resep_long: pd.DataFrame, menu: pd.DataFrame, kal: dict):
    tanggal = pd.date_range(TANGGAL_MULAI, TANGGAL_AKHIR, freq="D")
    pengali = pengali_harian(tanggal)
    rata2 = kal["rata2_porsi_makanan"]
    menu_lain = list(PORSI_MENU_MAKANAN_LAIN) + list(PROPORSI_MINUMAN_LAIN)
    tgl_menu_lain = menu.loc[menu["menu"].isin(menu_lain), "tersedia_mulai"].min()

    # matriks resep menu x bahan (kg per porsi), hanya untuk bahan yang dilacak
    resep = (resep_long[resep_long["bahan"].isin(BAHAN_DILACAK)]
             .pivot_table(index="menu", columns="bahan", values="kebutuhan_kg_per_porsi", aggfunc="sum")
             .reindex(index=menu["menu"], columns=BAHAN_DILACAK).fillna(0.0))
    menu_steak = list(kal["proporsi_steak"])
    periode = {aktif: komposisi_periode(kal, aktif) for aktif in (False, True)}
    # kebutuhan rata-rata per 1 porsi makanan per periode (dipakai pemilik memperkirakan belanja)
    kebutuhan_rata2 = {aktif: pd.Series(mak) @ resep.loc[list(mak)] for aktif, (mak, _) in periode.items()}
    harga_menu = menu.set_index("menu")["harga"]
    info = master.set_index("nama_bahan").loc[BAHAN_DILACAK]

    # batch stok FIFO per bahan: list [jumlah_kg, tanggal_masuk]
    batch = {b: [[info.loc[b, "stok_awal_kg"], tanggal[0] - pd.Timedelta(days=1)]] for b in BAHAN_DILACAK}
    # sisa pembulatan catatan bahan rusak per bahan (lihat langkah 3)
    sisa_bulat_rusak = {b: 0.0 for b in BAHAN_DILACAK}

    penjualan, mutasi = [], []
    for i, tgl in enumerate(tanggal):
        aktif = tgl >= tgl_menu_lain
        prop_makanan, per_makanan = periode[aktif]
        keb_rata2 = kebutuhan_rata2[aktif]

        # ---------- 1. Permintaan / penjualan ----------
        mu = rata2 * pengali[i]
        # Gamma-Poisson (overdispersi) agar jumlah pembeli harian "tidak menentu"
        total_makanan = rng.poisson(rng.gamma(shape=KEACAKAN_GAMMA, scale=mu / KEACAKAN_GAMMA))
        porsi_menu = dict(zip(prop_makanan, rng.multinomial(total_makanan, list(prop_makanan.values()))))
        porsi_steak = sum(porsi_menu[m] for m in menu_steak)
        for m, r in per_makanan.items():          # minuman & tambahan: r = jumlah per 1 porsi makanan
            porsi_menu[m] = int(rng.poisson(r * total_makanan))
        for m in menu.loc[menu["tersedia_mulai"] <= tgl, "menu"]:
            jml = porsi_menu.get(m, 0)
            per_kanal = rng.multinomial(jml, list(KANAL.values()))
            for k, jk in zip(KANAL, per_kanal):
                penjualan.append((tgl, m, k, int(jk), int(harga_menu[m])))
        # pilihan karbo: pembeli steak memilih nasi atau kentang goreng
        porsi_kentang = rng.binomial(porsi_steak, kal["p_kentang"])

        # ---------- 2. Belanja mingguan (pola saat ini) ----------
        if tgl.dayofweek == HARI_BELANJA_MINGGUAN:
            for b in BAHAN_DILACAK:
                stok_sekarang = sum(x[0] for x in batch[b])
                faktor = rng.uniform(*PERKIRAAN_LEBIH)
                perkiraan = rata2 * 7 * keb_rata2[b] * faktor
                beli = max(0.0, perkiraan - PERHATIAN_SISA_STOK * stok_sekarang)
                beli = _pembulatan_atas(beli, 1.0 if b in ("Ayam Fillet", "Kentang") else 0.5) if beli > 0.05 else 0.0
                if beli > 0:
                    batch[b].append([beli, tgl])
                    mutasi.append((tgl, b, "Masuk", beli, beli * info.loc[b, "harga_per_kg"], "Belanja mingguan"))

        for b in BAHAN_DILACAK:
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
                # Dicatat 2 desimal dengan pembulatan KE BAWAH, dan sisa pembulatannya dibawa ke catatan rusak berikutnya.
                # Dengan round() biasa, total yang dicatat bisa lebih besar dari yang benar-benar dibuang sehingga stok
                # tercatat lama-lama negatif (terlihat pada tomat). Cara ini tidak mengubah jalannya simulasi.
                total_rusak = rusak + sisa_bulat_rusak[b]
                dicatat = math.floor(total_rusak * 100 + 1e-9) / 100
                sisa_bulat_rusak[b] = total_rusak - dicatat
                mutasi.append((tgl, b, "Rusak", dicatat, np.nan, "Busuk/lewat umur simpan"))

            # ---------- 4. Pemakaian sesuai porsi terjual (FIFO) ----------
            if b == "Kentang":   # steak: kentang hanya untuk pembeli yang memilih kentang goreng
                kebutuhan = porsi_kentang * KENTANG_PER_PORSI_KARBO_KG + sum(
                    porsi_menu[m] * resep.loc[m, b] for m in prop_makanan if m not in menu_steak)
            else:
                kebutuhan = sum(porsi_menu[m] * resep.loc[m, b] for m in porsi_menu)
            kebutuhan *= 1 + max(0.0, rng.normal(*SUSUT_PERSIAPAN))
            kebutuhan = round(kebutuhan, 2)
            stok_sekarang = sum(x[0] for x in batch[b])
            if stok_sekarang < kebutuhan:   # stok kurang -> belanja tambahan hari itu
                tambah = _pembulatan_atas(kebutuhan - stok_sekarang + keb_rata2[b] * rata2, 0.5)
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
VARIASI_MENU = {
    "Chicken Steak Single BPR": ["chicken steak single bpr", "CS Single BPR", "Chicken Steak Single BPR "],
    "Chicken Steak Single BBQ": ["chicken steak single bbq", "CS Single BBQ"],
    "Chicken Steak Single BBQ PDS": ["CS Single BBQ PDS", "chicken steak single bbq pds"],
    "Chicken Steak Double BPR": ["CS Double BPR", "chicken steak double bpr"],
    "Chicken Steak Double BBQ": ["CS Double BBQ", "Chicken Steak Double BBQ "],
    "Chicken Steak Double BBQ PDS": ["CS Double BBQ PDS", "steak double bbq pds"],
    "Chicken Crispy Mac & Cheese": ["Chicken Crispy Mac and Cheese", "mac & cheese"],
    "Burger Lapak Spesial": ["Burger Spesial", "burger lapak spesial"],
    "Es Teh": ["es teh", "Teh"],
    "Air Mineral": ["air mineral", "Aqua"],
    "Keju Leleh": ["keju leleh", "Extra Keju"],
    "Telur": ["telur", "Tambah Telur"],
    "Saus Extra": ["saus extra", "Extra Saus"],
    "Jamu Segar Waras": ["Jamu", "jamu segar waras"],
    "Es Kopi Susu": ["Kopi Susu", "es kopi susu"],
    "Jeruk Nipis": ["Es Jeruk Nipis", "es jeruk"],
    "Es Milo": ["Milo", "es milo"],
    "Frestea": ["frestea", "Es Frestea"],
    "Es Sirup": ["es sirup", "Sirup"],
    "Fanta": ["Es Fanta", "fanta"],
}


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
    n_menu = 0
    for asli, vars_ in VARIASI_MENU.items():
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
        if asli not in BAHAN_DILACAK:
            continue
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
    kandidat = df[(df["satuan"] == "kg") & (df["jenis_mutasi"] == "Terpakai") & (df["jumlah"] > 0)].drop(idx)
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

    master, resep_long, menu, kal = muat_input(out)
    df_jual, df_mutasi = simulasi(rng, master, resep_long, menu, kal)

    # simpan versi "kebenaran" (bersih) untuk keperluan verifikasi internal tim
    truth = out / "_kunci_verifikasi"
    truth.mkdir(exist_ok=True)
    df_jual.to_csv(truth / "penjualan_harian_asli_simulasi.csv", index=False)
    df_mutasi.to_csv(truth / "mutasi_stok_asli_simulasi.csv", index=False)

    log: list[str] = []
    jual_raw = kotori_penjualan(df_jual, rng, log)
    mutasi_raw = kotori_mutasi(df_mutasi, rng, log)
    jual_raw.to_csv(out / "penjualan_harian_raw.csv", index=False)
    mutasi_raw.to_csv(out / "mutasi_stok_raw.csv", index=False)

    print("Data simulasi tersimpan di", out.relative_to(root))
    print(f"  skala dari file Excel    : {kal['porsi_per_hari_file']:.2f} porsi makanan/hari pada {kal['n_hari_asli']} tanggal "
          f"asli (label {' + '.join(LABEL_SKALA)}) -> rata-rata hari biasa {kal['rata2_porsi_makanan']:.3f}")
    print(f"  komposisi buku catatan   : {kal['n_transaksi']} transaksi (label '{kal['label']}'), "
          f"kentang goreng dipilih {kal['p_kentang']:.1%} pembeli steak")
    print(f"  menu                     : {len(menu)} menu, dijual sejak {menu['tersedia_mulai'].min().date()}"
          + (f" (sebagian mulai {menu['tersedia_mulai'].max().date()})" if menu['tersedia_mulai'].nunique() > 1 else ""))
    print(f"  bahan dilacak            : {', '.join(BAHAN_DILACAK)}")
    print(f"  penjualan_harian_raw.csv : {len(jual_raw):,} baris")
    print(f"  mutasi_stok_raw.csv      : {len(mutasi_raw):,} baris")
    print("Kesalahan pencatatan yang disisipkan:")
    for baris in log:
        print("  -", baris)


if __name__ == "__main__":
    main()
