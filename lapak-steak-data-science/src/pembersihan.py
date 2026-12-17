"""
pembersihan.py
==============
Aturan pembersihan data bersama tim Data Science A26-CS033 (Lapak Steak).

Dipakai oleh notebook 01 (bagian 4.3), dasbor Streamlit (unggah file / tautan CSV), dan boleh di-import
layanan FastAPI tim Gen AI, sehingga data asli dari aplikasi dibersihkan dengan aturan yang SAMA seperti
data simulasi. Hanya butuh pandas.

Isi:
  - kamus penyeragaman nama menu, kanal, bahan, jenis mutasi, dan satuan,
  - baca_tanggal()   : membaca tanggal YYYY-MM-DD dan DD/MM/YYYY (format catatan Indonesia),
  - petakan()        : menyeragamkan penulisan kategori; berhenti bila ada nilai yang belum dikenal,
  - harga_ke_angka() : "Rp18.000" / "18000" -> 18000.

Menambah variasi penulisan baru: tambahkan pasangan "tulisan huruf kecil": "nama baku" di kamus yang sesuai.
"""

from __future__ import annotations

import pandas as pd

PETA_MENU = {
    "chicken steak single bpr": "Chicken Steak Single BPR", "cs single bpr": "Chicken Steak Single BPR",
    "steak single bpr": "Chicken Steak Single BPR", "chicken steak single bbq pds": "Chicken Steak Single BBQ PDS",
    "cs single bbq pds": "Chicken Steak Single BBQ PDS", "steak single bbq pds": "Chicken Steak Single BBQ PDS",
    "chicken steak single bbq": "Chicken Steak Single BBQ", "cs single bbq": "Chicken Steak Single BBQ",
    "steak single bbq": "Chicken Steak Single BBQ", "chicken steak double bpr": "Chicken Steak Double BPR",
    "cs double bpr": "Chicken Steak Double BPR", "steak double bpr": "Chicken Steak Double BPR",
    "chicken steak double bbq pds": "Chicken Steak Double BBQ PDS", "cs double bbq pds": "Chicken Steak Double BBQ PDS",
    "steak double bbq pds": "Chicken Steak Double BBQ PDS", "chicken steak double bbq": "Chicken Steak Double BBQ",
    "cs double bbq": "Chicken Steak Double BBQ", "steak double bbq": "Chicken Steak Double BBQ",
    "burger lapak spesial": "Burger Lapak Spesial", "burger spesial": "Burger Lapak Spesial", "burger lapak": "Burger Lapak Spesial",
    "chicken crispy mac & cheese": "Chicken Crispy Mac & Cheese", "chicken crispy mac and cheese": "Chicken Crispy Mac & Cheese",
    "crispy mac & cheese": "Chicken Crispy Mac & Cheese", "mac & cheese": "Chicken Crispy Mac & Cheese",
    "mac and cheese": "Chicken Crispy Mac & Cheese", "es kopi susu": "Es Kopi Susu", "kopi susu": "Es Kopi Susu", "es milo": "Es Milo",
    "milo": "Es Milo", "es sirup": "Es Sirup", "sirup": "Es Sirup", "es teh": "Es Teh", "teh": "Es Teh", "fanta": "Fanta", "es fanta": "Fanta",
    "frestea": "Frestea", "es frestea": "Frestea", "jamu segar waras": "Jamu Segar Waras", "jamu": "Jamu Segar Waras",
    "jeruk nipis": "Jeruk Nipis", "es jeruk nipis": "Jeruk Nipis", "es jeruk": "Jeruk Nipis",
    "air mineral": "Air Mineral", "aqua": "Air Mineral", "keju leleh": "Keju Leleh", "extra keju": "Keju Leleh",
    "telur": "Telur", "tambah telur": "Telur", "saus extra": "Saus Extra", "extra saus": "Saus Extra",
}
# kunci kanal = huruf kecil tanpa spasi/tanda hubung (mis. "Go Food", "dine in", "Makan di tempat")
PETA_KANAL = {"dinein": "Dine-in", "makanditempat": "Dine-in", "gofood": "GoFood", "shopeefood": "ShopeeFood"}
PETA_BAHAN = {
    "ayam fillet": "Ayam Fillet", "ayam": "Ayam Fillet", "kentang": "Kentang", "buncis": "Buncis", "wortel": "Wortel", "tomat": "Tomat",
    "tomat merah": "Tomat", "saus bpr": "Saus BPR", "saus bbq": "Saus BBQ", "bawang putih": "Bawang Putih", "garam": "Garam",
    "lada bubuk": "Lada Bubuk", "lada": "Lada Bubuk", "kaldu bubuk": "Kaldu Bubuk", "kaldu": "Kaldu Bubuk", "kecap manis": "Kecap Manis",
    "kecap": "Kecap Manis", "minyak goreng": "Minyak Goreng", "minyak": "Minyak Goreng", "margarin": "Margarin", "mentega": "Margarin",
    "bawang bombay": "Bawang Bombay", "bombay": "Bawang Bombay", "roti burger": "Roti Burger", "roti": "Roti Burger",
    "daging sapi patty": "Daging Sapi Patty", "patty": "Daging Sapi Patty", "daging sapi": "Daging Sapi Patty", "selada": "Selada",
    "timun": "Timun", "keju": "Keju", "saus burger": "Saus Burger", "mayones": "Mayones", "mayo": "Mayones", "macaroni": "Macaroni",
    "makaroni": "Macaroni", "keju cheddar": "Keju Cheddar", "cheddar": "Keju Cheddar", "susu cair": "Susu Cair",
    "tepung terigu": "Tepung Terigu", "terigu": "Tepung Terigu", "tepung roti": "Tepung Roti", "panir": "Tepung Roti", "telur": "Telur",
    "saus keju": "Saus Keju", "bubuk kopi": "Bubuk Kopi", "kopi": "Bubuk Kopi", "susu kental manis": "Susu Kental Manis",
    "skm": "Susu Kental Manis", "gula pasir": "Gula Pasir", "gula": "Gula Pasir", "air": "Air", "es batu": "Es Batu", "es": "Es Batu",
    "sirup": "Sirup", "teh celup": "Teh Celup", "teh": "Teh Celup", "fanta": "Fanta", "frestea": "Frestea", "kunyit": "Kunyit",
    "jahe": "Jahe", "asam jawa": "Asam Jawa", "asam": "Asam Jawa", "gula merah": "Gula Merah", "gula jawa": "Gula Merah", "madu": "Madu",
    "jeruk nipis": "Jeruk Nipis", "bubuk milo": "Bubuk Milo", "milo": "Bubuk Milo",
}
PETA_JENIS = {"masuk": "Masuk", "beli": "Masuk", "terpakai": "Terpakai", "pakai": "Terpakai",
              "rusak": "Rusak", "busuk": "Rusak", "terbuang": "Rusak"}
PETA_SATUAN = {"kg": "kg", "kilo": "kg", "gram": "gram", "gr": "gram", "g": "gram"}


def baca_tanggal(seri: pd.Series) -> pd.Series:
    """Baca tanggal dengan dua format yang dipakai di catatan: YYYY-MM-DD dan DD/MM/YYYY.

    Format ditentukan eksplisit (bukan ditebak) agar 05/06/2026 selalu dibaca 5 Juni, bukan 6 Mei.
    """
    s = seri.astype(str).str.strip()
    # YYYY-MM-DD, boleh diikuti jam (mis. ekspor database "2026-12-01 00:00:00"); jamnya diabaikan
    iso = pd.to_datetime(s.str.extract(r"^(\d{4}-\d{2}-\d{2})")[0], format="%Y-%m-%d", errors="coerce")
    dmy = pd.to_datetime(s, format="%d/%m/%Y", errors="coerce")
    hasil = iso.fillna(dmy)
    if hasil.isna().any():
        contoh = s[hasil.isna()].unique()[:5].tolist()
        raise ValueError(f"{int(hasil.isna().sum())} tanggal tidak terbaca (contoh: {contoh}). "
                         "Gunakan format YYYY-MM-DD atau DD/MM/YYYY.")
    return hasil


def kunci_teks(seri: pd.Series, buang_spasi: bool = False) -> pd.Series:
    """Huruf kecil tanpa spasi di awal/akhir (dan tanpa spasi/tanda hubung bila buang_spasi=True)."""
    kunci = seri.astype(str).str.strip().str.lower()
    return kunci.str.replace(r"[\s\-]", "", regex=True) if buang_spasi else kunci


def petakan(seri: pd.Series, peta: dict, buang_spasi: bool = False, nama: str = "nilai") -> pd.Series:
    """Seragamkan penulisan kategori memakai kamus `peta`. Berhenti bila ada nilai yang belum dikenal,
    agar kategori baru tidak diam-diam terhitung terpisah."""
    hasil = kunci_teks(seri, buang_spasi).map(peta)
    belum = seri[hasil.isna()].astype(str).unique().tolist()
    if belum:
        raise ValueError(f"{nama} belum dikenal: {belum}. Tambahkan ke kamus di src/pembersihan.py.")
    return hasil


def harga_ke_angka(seri: pd.Series) -> pd.Series:
    """Ubah harga teks ("Rp18.000", "18000", 18000) menjadi bilangan bulat Rupiah."""
    s = seri.astype(str).str.strip()
    rp = s.str.startswith("Rp")
    s = s.str.replace("Rp", "", regex=False).where(~rp, s.str.replace("Rp", "", regex=False).str.replace(".", "", regex=False))
    return pd.to_numeric(s).round().astype(int)
