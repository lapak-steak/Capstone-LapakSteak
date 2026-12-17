"""
rekomendasi.py
==============
Modul bersama tim Data Science A26-CS033 (Lapak Steak) untuk:
  1. menyusun tabel stok harian per bahan dari data mutasi yang sudah bersih,
  2. menghitung REKOMENDASI BELANJA HARIAN per bahan,
  3. mensimulasikan (backtest) pola belanja untuk membandingkan bahan terbuang.

Dipakai oleh notebook analisis, dashboard Streamlit, dan boleh di-import oleh
tim Gen AI di layanan FastAPI (hanya butuh pandas & numpy).

------------------------------------------------------------------------------
RUMUS REKOMENDASI (bahasa sederhana untuk pemilik usaha)
------------------------------------------------------------------------------
Untuk setiap bahan, setiap malam setelah toko tutup:

  1) Perkiraan pemakaian besok  = rata-rata pemakaian pada HARI YANG SAMA
                                  selama 4 minggu terakhir
                                  (contoh: besok Sabtu -> rata-rata 4 Sabtu terakhir)
  2) Stok pengaman             = 1,28 x akar(jumlah varians pemakaian tiap hari
                                  dalam siklus), varians dari hari yang sama 8 minggu
                                  terakhir (≈ 1,28 x simpangan baku x akar(hari siklus))
                                  -> menutup ±90% hari ramai tanpa kehabisan
  3) Siklus belanja            = berapa hari sekali bahan dibeli, dibatasi umur
                                  simpan bahan - 1 hari (agar tidak busuk)
  4) Titik belanja             = perkiraan pemakaian besok + stok pengaman (1 hari)
  5) Target stok               = perkiraan pemakaian selama siklus + stok pengaman

  Jika SISA STOK < TITIK BELANJA  -> beli (TARGET STOK - SISA STOK),
                                     dibulatkan ke atas kelipatan 0,25 kg
  Jika tidak                      -> tidak perlu belanja besok.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import pandas as pd

Z_LAYANAN = 1.28            # tingkat layanan ±90%
MINGGU_RATA2 = 4            # histori untuk rata-rata hari yang sama
MINGGU_SIMPANGAN = 8        # histori untuk simpangan baku hari yang sama
KELIPATAN_BELI_KG = 0.25     # beli per ¼ kg (lazim di pasar tradisional); 0,5 kg membuat bahan bervolume kecil terbuang

# Berapa hari sekali bahan sebaiknya dibeli (akan dibatasi umur simpan - 1)
SIKLUS_BELANJA_DEFAULT = {
    "Ayam Fillet": 3,
    "Kentang": 3,
    "Wortel": 2,
    "Buncis": 1,
    "Tomat": 1,
}

# Takaran satu porsi dasar (kg) untuk menilai kekurangan stok dalam PORSI, bukan kg, agar bahan bervolume
# kecil (tomat 20 g/burger) dan besar (ayam 120 g/steak) dinilai adil. Dari BOM pemilik (ayam Single 120 g,
# kentang goreng 100 g, buncis & wortel 30 g); tomat 20 g per burger masih asumsi tim.
TAKARAN_PORSI_KG = {
    "Ayam Fillet": 0.120,
    "Kentang": 0.100,
    "Buncis": 0.030,
    "Wortel": 0.030,
    "Tomat": 0.020,
}
TAKARAN_PORSI_LAIN_KG = 0.030   # bahan yang belum ada di daftar di atas

NAMA_HARI = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"]


# ---------------------------------------------------------------------------
# 1. STOK HARIAN
# ---------------------------------------------------------------------------
def hitung_stok_harian(mutasi: pd.DataFrame, master_bahan: pd.DataFrame) -> pd.DataFrame:
    """Ubah data mutasi bersih (format panjang) menjadi tabel stok harian per bahan.

    mutasi       : kolom tanggal, bahan, jenis_mutasi (Masuk/Terpakai/Rusak), jumlah_kg
    master_bahan : kolom nama_bahan, stok_awal_kg

    Hanya bahan yang PUNYA catatan mutasi (bahan yang dilacak) yang dimasukkan, agar bahan
    referensi di master (bumbu, minuman, dll.) tidak muncul sebagai baris nol.

    Hasil: tanggal, bahan, masuk_kg, terpakai_kg, rusak_kg, stok_awal_kg, stok_akhir_kg
    """
    df = mutasi.copy()
    df["tanggal"] = pd.to_datetime(df["tanggal"])
    pivot = (df.pivot_table(index=["tanggal", "bahan"], columns="jenis_mutasi",
                            values="jumlah_kg", aggfunc="sum", fill_value=0.0)
               .reindex(columns=["Masuk", "Terpakai", "Rusak"], fill_value=0.0))
    # pastikan setiap bahan yang dilacak punya baris di setiap tanggal (urutan mengikuti master)
    semua_tgl = pd.date_range(df["tanggal"].min(), df["tanggal"].max(), freq="D")
    dilacak = set(df["bahan"])
    semua_bahan = [b for b in master_bahan["nama_bahan"] if b in dilacak]
    tidak_di_master = dilacak - set(semua_bahan)
    if tidak_di_master:
        raise ValueError(f"Bahan di data mutasi tidak ada di master bahan: {sorted(tidak_di_master)}")
    idx = pd.MultiIndex.from_product([semua_tgl, semua_bahan], names=["tanggal", "bahan"])
    pivot = pivot.reindex(idx, fill_value=0.0).reset_index()
    pivot.columns = ["tanggal", "bahan", "masuk_kg", "terpakai_kg", "rusak_kg"]

    awal = master_bahan.set_index("nama_bahan")["stok_awal_kg"]
    pivot = pivot.sort_values(["bahan", "tanggal"])
    pivot["perubahan"] = pivot["masuk_kg"] - pivot["terpakai_kg"] - pivot["rusak_kg"]
    pivot["stok_akhir_kg"] = pivot.groupby("bahan")["perubahan"].cumsum() + pivot["bahan"].map(awal)
    pivot["stok_awal_kg"] = pivot["stok_akhir_kg"] - pivot["perubahan"]
    pivot = pivot.drop(columns="perubahan")
    num = ["masuk_kg", "terpakai_kg", "rusak_kg", "stok_awal_kg", "stok_akhir_kg"]
    pivot[num] = pivot[num].round(3)
    return pivot[["tanggal", "bahan", "masuk_kg", "terpakai_kg", "rusak_kg",
                  "stok_awal_kg", "stok_akhir_kg"]].reset_index(drop=True)


# ---------------------------------------------------------------------------
# 2. REKOMENDASI BELANJA
# ---------------------------------------------------------------------------
def _pembulatan_atas(x: float, kelipatan: float = KELIPATAN_BELI_KG) -> float:
    if x <= 0:
        return 0.0
    return math.ceil(round(x / kelipatan, 6)) * kelipatan


def perkiraan_pemakaian(riwayat: pd.Series, tanggal_target: pd.Timestamp,
                        minggu_rata2: int = MINGGU_RATA2,
                        minggu_simpangan: int = MINGGU_SIMPANGAN) -> tuple[float, float]:
    """Perkiraan pemakaian & simpangan baku untuk satu tanggal target.

    riwayat : Series pemakaian harian (index = tanggal) yang HANYA berisi data
              sebelum tanggal_target (tidak boleh melihat masa depan).
    """
    riwayat = riwayat[riwayat.index < tanggal_target]
    hari_sama = riwayat[riwayat.index.dayofweek == tanggal_target.dayofweek]
    if len(hari_sama) == 0:                       # histori belum ada
        dasar = riwayat.tail(7)
        return (float(dasar.mean()) if len(dasar) else 0.0,
                float(dasar.std(ddof=1)) if len(dasar) > 1 else 0.0)
    rata2 = float(hari_sama.tail(minggu_rata2).mean())
    sd_data = hari_sama.tail(minggu_simpangan)
    sd = float(sd_data.std(ddof=1)) if len(sd_data) > 1 else 0.0
    return rata2, sd


@dataclass
class ParameterRekomendasi:
    z: float = Z_LAYANAN
    minggu_rata2: int = MINGGU_RATA2
    minggu_simpangan: int = MINGGU_SIMPANGAN
    siklus_belanja: dict | None = None


def siklus_efektif(bahan: str, umur_simpan: int, siklus: dict | None = None) -> int:
    siklus = siklus or SIKLUS_BELANJA_DEFAULT
    return int(max(1, min(siklus.get(bahan, 1), umur_simpan - 1)))


def hitung_rekomendasi_bahan(riwayat_pakai: pd.Series, stok_sekarang: float, tanggal_target,
                             bahan: str, umur_simpan: int, harga_per_kg: float,
                             param: ParameterRekomendasi | None = None) -> dict:
    """Rekomendasi belanja satu bahan untuk tanggal_target (biasanya besok)."""
    param = param or ParameterRekomendasi()
    tanggal_target = pd.Timestamp(tanggal_target)
    siklus = siklus_efektif(bahan, umur_simpan, param.siklus_belanja)

    riwayat = riwayat_pakai[riwayat_pakai.index < tanggal_target]   # hanya data masa lalu
    perkiraan_harian, varians = [], 0.0
    for k in range(siklus):
        tgl = tanggal_target + pd.Timedelta(days=k)
        rata2, sd = perkiraan_pemakaian(riwayat, tgl, param.minggu_rata2, param.minggu_simpangan)
        perkiraan_harian.append(rata2)
        varians += sd ** 2

    sd_besok = perkiraan_pemakaian(riwayat, tanggal_target,
                                   param.minggu_rata2, param.minggu_simpangan)[1]
    stok_pengaman_siklus = param.z * math.sqrt(varians)
    titik_belanja = perkiraan_harian[0] + param.z * sd_besok
    target_stok = sum(perkiraan_harian) + stok_pengaman_siklus

    if stok_sekarang < titik_belanja:
        beli = _pembulatan_atas(target_stok - stok_sekarang)
    else:
        beli = 0.0

    return {
        "tanggal_belanja": tanggal_target.date(),
        "hari": NAMA_HARI[tanggal_target.dayofweek],
        "bahan": bahan,
        "siklus_belanja_hari": siklus,
        "perkiraan_pakai_besok_kg": round(perkiraan_harian[0], 2),
        "perkiraan_pakai_siklus_kg": round(sum(perkiraan_harian), 2),
        "stok_pengaman_kg": round(stok_pengaman_siklus, 2),
        "sisa_stok_layak_kg": round(stok_sekarang, 2),
        "titik_belanja_kg": round(titik_belanja, 2),
        "target_stok_kg": round(target_stok, 2),
        "rekomendasi_beli_kg": beli,
        "estimasi_biaya_rp": int(round(beli * harga_per_kg, -2)),
        "status": "Perlu belanja" if beli > 0 else "Stok cukup",
    }


def umur_stok_fifo(stok_harian_bahan: pd.DataFrame, stok_awal: float) -> list[list]:
    """Rekonstruksi batch stok yang tersisa (FIFO) dari tabel stok harian satu bahan.
    Pemakaian & bahan rusak diambil dari batch paling lama. Stok awal dianggap
    masuk sehari sebelum data dimulai.
    Hasil: list [jumlah_kg, tanggal_masuk] untuk batch yang masih ada.
    """
    g = stok_harian_bahan.sort_values("tanggal")
    batch = [[float(stok_awal), pd.Timestamp(g["tanggal"].iloc[0]) - pd.Timedelta(days=1)]]
    kurang = 0.0   # selisih pencatatan (keluar > stok) dipotong dari batch berikutnya
    for _, r in g.iterrows():
        if r["masuk_kg"] > 0:
            batch.append([float(r["masuk_kg"]), pd.Timestamp(r["tanggal"])])
        keluar = float(r["terpakai_kg"] + r["rusak_kg"]) + kurang
        for b in batch:
            ambil = min(b[0], keluar)
            b[0] -= ambil
            keluar -= ambil
            if keluar <= 1e-9:
                break
        kurang = max(0.0, keluar)
        batch = [b for b in batch if b[0] > 1e-9]
    return batch


def stok_layak_pakai(batch: list[list], tanggal_target, umur_simpan: int) -> float:
    """Jumlah stok yang masih layak dipakai pada tanggal_target (belum mencapai umur simpan)."""
    tanggal_target = pd.Timestamp(tanggal_target)
    return float(sum(j for j, t in batch if (tanggal_target - t).days < umur_simpan))


def rekomendasi_belanja(stok_harian: pd.DataFrame, master_bahan: pd.DataFrame,
                        tanggal_acuan=None, param: ParameterRekomendasi | None = None) -> pd.DataFrame:
    """Rekomendasi belanja SEMUA bahan untuk hari setelah tanggal_acuan.

    stok_harian  : hasil hitung_stok_harian()
    tanggal_acuan: tanggal data terakhir yang dipakai (default: tanggal terakhir di data)
    """
    sh = stok_harian.copy()
    sh["tanggal"] = pd.to_datetime(sh["tanggal"])
    tanggal_acuan = pd.Timestamp(tanggal_acuan) if tanggal_acuan is not None else sh["tanggal"].max()
    target = tanggal_acuan + pd.Timedelta(days=1)
    info = master_bahan.set_index("nama_bahan")
    hasil = []
    for bahan, grp in sh[sh["tanggal"] <= tanggal_acuan].groupby("bahan"):
        riwayat = grp.set_index("tanggal")["terpakai_kg"].sort_index()
        umur = int(info.loc[bahan, "umur_simpan_hari"])
        stok_total = float(grp.sort_values("tanggal")["stok_akhir_kg"].iloc[-1])
        batch = umur_stok_fifo(grp, float(info.loc[bahan, "stok_awal_kg"]))
        stok = min(stok_layak_pakai(batch, target, umur), max(stok_total, 0.0))
        r = hitung_rekomendasi_bahan(riwayat, stok, target, bahan, umur,
                                     float(info.loc[bahan, "harga_per_kg"]), param)
        r["stok_tercatat_kg"] = round(stok_total, 2)
        r["perlu_disortir_kg"] = round(max(0.0, stok_total - stok), 2)
        hasil.append(r)
    urutan = {b: i for i, b in enumerate(master_bahan["nama_bahan"])}
    return pd.DataFrame(hasil).sort_values("bahan", key=lambda s: s.map(urutan)).reset_index(drop=True)


# ---------------------------------------------------------------------------
# 3. SIMULASI / BACKTEST POLA BELANJA
# ---------------------------------------------------------------------------
def _jalankan_fifo(pemakaian: pd.Series, umur_simpan: int, stok_awal: float,
                   fungsi_beli) -> pd.DataFrame:
    """Simulasi stok FIFO harian. Batch dibuang saat umurnya >= umur_simpan.

    fungsi_beli(tanggal, stok_layak_pakai) -> kg yang dibeli pagi itu
    """
    batch = [[stok_awal, pemakaian.index[0] - pd.Timedelta(days=1)]]
    catatan = []
    for tgl, pakai in pemakaian.items():
        # pagi hari: sortir bahan yang sudah mencapai umur simpan
        busuk = sum(j for j, t in batch if (tgl - t).days >= umur_simpan)
        batch = [[j, t] for j, t in batch if (tgl - t).days < umur_simpan]
        stok_layak = sum(j for j, _ in batch)
        # lalu belanja (keputusan memakai sisa stok yang masih layak)
        beli = fungsi_beli(tgl, stok_layak)
        if beli > 0:
            batch.append([beli, tgl])
        sisa = pakai
        for b in batch:
            ambil = min(b[0], sisa)
            b[0] -= ambil
            sisa -= ambil
        batch = [b for b in batch if b[0] > 1e-9]
        catatan.append((tgl, beli, pakai - sisa, sisa, busuk, sum(j for j, _ in batch)))
    return pd.DataFrame(catatan, columns=["tanggal", "beli_kg", "terpenuhi_kg", "kurang_kg",
                                          "terbuang_kg", "stok_akhir_kg"])


def simulasi_kebijakan(stok_harian: pd.DataFrame, master_bahan: pd.DataFrame,
                       mulai, selesai=None, param: ParameterRekomendasi | None = None) -> pd.DataFrame:
    """Bandingkan dua pola belanja pada periode [mulai, selesai] dengan aturan yang SAMA
    (FIFO, bahan dibuang saat mencapai umur simpan):

    - "Pola saat ini"     : memutar ulang belanja yang benar-benar tercatat (masuk_kg).
    - "Rekomendasi harian": belanja mengikuti rumus rekomendasi; setiap hari hanya
                            memakai data sampai kemarin (tanpa melihat masa depan).

    Hasil: ringkasan per bahan & pola (beli, terbuang, kurang, biaya).
      persen_terbuang  = terbuang ÷ (terpakai + terbuang) × 100  (definisi yang sama dengan notebook & dasbor)
      hari_stok_kurang = hari dengan kekurangan ≥ ½ porsi (takaran di TAKARAN_PORSI_KG)
      porsi_terdampak  = total kekurangan ÷ takaran 1 porsi, dibulatkan per hari
    """
    sh = stok_harian.copy()
    sh["tanggal"] = pd.to_datetime(sh["tanggal"])
    mulai = pd.Timestamp(mulai)
    selesai = pd.Timestamp(selesai) if selesai is not None else sh["tanggal"].max()
    info = master_bahan.set_index("nama_bahan")
    param = param or ParameterRekomendasi()
    ringkas = []
    for bahan, grp in sh.groupby("bahan"):
        grp = grp.set_index("tanggal").sort_index()
        pakai_semua = grp["terpakai_kg"]
        pakai = pakai_semua.loc[mulai:selesai]
        umur = int(info.loc[bahan, "umur_simpan_hari"])
        harga = float(info.loc[bahan, "harga_per_kg"])
        stok_awal = float(grp.loc[mulai, "stok_awal_kg"])

        # pola saat ini: belanja tercatat
        beli_tercatat = grp["masuk_kg"]
        hasil_saat_ini = _jalankan_fifo(pakai, umur, stok_awal, lambda t, s: float(beli_tercatat.get(t, 0.0)))

        # pola rekomendasi
        def beli_rekom(t, stok_layak):
            riwayat = pakai_semua.loc[:t - pd.Timedelta(days=1)]
            r = hitung_rekomendasi_bahan(riwayat, stok_layak, t, bahan, umur, harga, param)
            return r["rekomendasi_beli_kg"]

        hasil_rekom = _jalankan_fifo(pakai, umur, stok_awal, beli_rekom)
        takaran = TAKARAN_PORSI_KG.get(bahan, TAKARAN_PORSI_LAIN_KG)

        for pola, h in [("Pola saat ini (belanja mingguan)", hasil_saat_ini),
                        ("Rekomendasi harian (rumus DS)", hasil_rekom)]:
            porsi_kurang = np.floor(h["kurang_kg"] / takaran + 0.5 + 1e-9)   # ≥ ½ porsi dihitung 1 porsi
            ringkas.append({
                "bahan": bahan,
                "pola": pola,
                "total_beli_kg": round(h["beli_kg"].sum(), 1),
                "total_pakai_kg": round(h["terpenuhi_kg"].sum(), 1),
                "terbuang_kg": round(h["terbuang_kg"].sum(), 1),
                "persen_terbuang": round(100 * h["terbuang_kg"].sum()
                                         / max(h["terpenuhi_kg"].sum() + h["terbuang_kg"].sum(), 1e-9), 1),
                "nilai_terbuang_rp": int(round(h["terbuang_kg"].sum() * harga, -2)),
                "biaya_belanja_rp": int(round(h["beli_kg"].sum() * harga, -2)),
                "hari_stok_kurang": int((porsi_kurang >= 1).sum()),
                "porsi_terdampak": int(porsi_kurang.sum()),
                "total_kurang_kg": round(h["kurang_kg"].sum(), 2),
                "frekuensi_belanja": int((h["beli_kg"] > 0).sum()),
            })
    urutan = {b: i for i, b in enumerate(master_bahan["nama_bahan"])}
    return (pd.DataFrame(ringkas)
              .sort_values(["bahan", "pola"], key=lambda s: s.map(urutan) if s.name == "bahan" else s)
              .reset_index(drop=True))
