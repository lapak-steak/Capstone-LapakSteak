"""
ekstrak_buku_catatan.py
=======================
Mengubah file Excel rekap buku catatan Lapak Steak (Agustus–September 2026) menjadi CSV rapi
yang bisa dibaca notebook dan generator.

INPUT (tidak diubah):
    data/raw/asli/Transaksi_Penjualan_Lapak_Steak_Agt_Sep_2026-v2.xlsx
        - sheet 'Transaksi Penjualan'    : transaksi yang ditulis di buku catatan (+ transaksi simulasi tim
                                           pada tanggal di luar daftar tanggal asli)
        - sheet 'Transaksi Tambahan Tim' : estimasi tim untuk penjualan yang TIDAK tercatat di buku catatan
                                           (pesanan GoFood/ShopeeFood, menu & minuman lain) agar total
                                           ±7–10 porsi makanan per hari. Bukan salinan buku catatan.
    data/raw/asli/tanggal_dari_buku_catatan.csv   -> daftar tanggal yang BENAR-BENAR dari buku catatan
    data/raw/menu_resep.csv                       -> harga menu yang tidak ada di sheet 'Daftar Menu'

OUTPUT:
    data/raw/asli/transaksi_buku_catatan.csv  -> 1 baris = 1 item dalam 1 transaksi
    data/raw/asli/daftar_menu_pemilik.csv     -> menu & harga jual dari pemilik
    data/raw/asli/bom_pemilik.csv             -> takaran bahan per porsi (Bill of Materials) dari pemilik,
                                                 beserta harga beli bila sudah diisi di Excel

LABEL `jenis_data` pada transaksi:
    asli      -> sheet 'Transaksi Penjualan' pada tanggal di tanggal_dari_buku_catatan.csv
    tambahan  -> sheet 'Transaksi Tambahan Tim' pada tanggal yang sama (estimasi tim)
    simulasi  -> semua baris pada tanggal lain
    campuran  -> dipakai bila tanggal_dari_buku_catatan.csv masih kosong (belum bisa dipisah)
Kolom `kanal` diturunkan dari metode pembayaran: Tunai/QRIS = Dine-in, GoFood, ShopeeFood.

Catatan: sel rumus di Excel tidak menyimpan hasil hitung (file dibuat oleh program), sehingga
kategori, harga satuan, dan total dihitung ulang di sini dari sheet 'Daftar Menu'.

Cara menjalankan (dari folder root proyek):
    python src/ekstrak_buku_catatan.py
"""

from __future__ import annotations

from pathlib import Path

import openpyxl
import pandas as pd

NAMA_FILE = "Transaksi_Penjualan_Lapak_Steak_Agt_Sep_2026-v2.xlsx"
SHEET_TAMBAHAN = "Transaksi Tambahan Tim"
PETA_KANAL = {"Tunai": "Dine-in", "QRIS": "Dine-in", "GoFood": "GoFood", "ShopeeFood": "ShopeeFood"}


def _baca_tabel(ws, baris_judul: int, kolom: list[str], baris_akhir: int | None = None) -> pd.DataFrame:
    """Ambil tabel dari sheet mulai baris setelah judul kolom, berhenti di baris kosong pertama."""
    data = []
    for baris in ws.iter_rows(min_row=baris_judul + 1, max_row=baris_akhir, values_only=True):
        nilai = list(baris[: len(kolom)])
        if all(v is None for v in nilai):
            break
        data.append(nilai)
    return pd.DataFrame(data, columns=kolom)


def main():
    root = Path(__file__).resolve().parents[1]
    folder = root / "data" / "raw" / "asli"
    wb = openpyxl.load_workbook(folder / NAMA_FILE, data_only=False)

    # ---------- daftar menu ----------
    menu = _baca_tabel(wb["Daftar Menu"], 4, ["kode_menu", "menu", "kategori", "harga_satuan", "keterangan"])
    menu["harga_satuan"] = menu["harga_satuan"].astype(int)

    # ---------- transaksi ----------
    ws = wb["Transaksi Penjualan"]
    trx = _baca_tabel(ws, 4, ["id_transaksi", "tanggal", "_hari", "_bulan", "_kategori", "menu", "variasi_saus",
                              "pilihan_karbo", "qty", "_harga", "_total", "metode_pembayaran"])
    trx = trx[trx["id_transaksi"].astype(str).str.startswith("TRX-")].copy()     # buang baris TOTAL
    trx = trx.drop(columns=[c for c in trx.columns if c.startswith("_")])
    trx["tanggal"] = pd.to_datetime(trx["tanggal"]).dt.date
    trx["qty"] = trx["qty"].astype(int)
    tidak_dikenal = set(trx["menu"]) - set(menu["menu"])
    assert not tidak_dikenal, f"Menu transaksi tidak ada di Daftar Menu: {tidak_dikenal}"
    trx = trx.merge(menu[["menu", "kategori", "harga_satuan"]], on="menu", how="left")
    trx["total_harga"] = trx["qty"] * trx["harga_satuan"]
    for kol in ["variasi_saus", "pilihan_karbo"]:
        trx[kol] = trx[kol].replace("-", pd.NA)

    # ---------- transaksi tambahan tim (bila ada) ----------
    kolom_tmb = ["id_transaksi", "tanggal", "_hari", "_bulan", "kategori", "menu", "variasi_saus", "pilihan_karbo",
                 "qty", "harga_satuan", "_total", "metode_pembayaran"]
    if SHEET_TAMBAHAN in wb.sheetnames:
        tmb = _baca_tabel(wb[SHEET_TAMBAHAN], 4, kolom_tmb)
        tmb = tmb[tmb["id_transaksi"].astype(str).str.startswith("TMB-")].copy()
        tmb = tmb.drop(columns=[c for c in tmb.columns if c.startswith("_")])
        tmb["tanggal"] = pd.to_datetime(tmb["tanggal"]).dt.date
        tmb[["qty", "harga_satuan"]] = tmb[["qty", "harga_satuan"]].astype(int)
        tmb["total_harga"] = tmb["qty"] * tmb["harga_satuan"]
        for kol in ["variasi_saus", "pilihan_karbo"]:
            tmb[kol] = tmb[kol].replace("-", pd.NA)
        # harga harus sama dengan Daftar Menu (steak & menu pemilik) atau menu_resep.csv (menu lain)
        harga_resep = pd.read_csv(root / "data" / "raw" / "menu_resep.csv").drop_duplicates("menu").set_index("menu")["harga_menu"]
        acuan = harga_resep.to_dict() | menu.set_index("menu")["harga_satuan"].to_dict()
        salah = tmb[tmb["harga_satuan"] != tmb["menu"].map(acuan)]
        assert salah.empty, f"Harga/menu tambahan tidak cocok dengan Daftar Menu atau menu_resep.csv:\n{salah.head()}"
    else:
        tmb = trx.iloc[0:0].copy()

    # label asli / tambahan / simulasi / campuran
    daftar = pd.read_csv(folder / "tanggal_dari_buku_catatan.csv")
    tanggal_asli = set(pd.to_datetime(daftar["tanggal"]).dt.date) if len(daftar) else set()
    if tanggal_asli:
        trx["jenis_data"] = trx["tanggal"].map(lambda t: "asli" if t in tanggal_asli else "simulasi")
        tmb["jenis_data"] = tmb["tanggal"].map(lambda t: "tambahan" if t in tanggal_asli else "simulasi")
    else:
        trx["jenis_data"] = tmb["jenis_data"] = "campuran"
    trx = pd.concat([trx, tmb], ignore_index=True)
    tidak_dikenal = set(trx["metode_pembayaran"]) - set(PETA_KANAL)
    assert not tidak_dikenal, f"Metode pembayaran tidak dikenal: {tidak_dikenal}"
    trx["kanal"] = trx["metode_pembayaran"].map(PETA_KANAL)

    kolom = ["id_transaksi", "tanggal", "menu", "kategori", "variasi_saus", "pilihan_karbo", "qty",
             "harga_satuan", "total_harga", "metode_pembayaran", "kanal", "jenis_data"]
    # urutan per tanggal: transaksi buku catatan dulu (TRX-), lalu tambahan tim (TMB-)
    trx = (trx.assign(_urut=trx["id_transaksi"].str.startswith("TMB-"))
              .sort_values(["tanggal", "_urut", "id_transaksi"], kind="stable")[kolom])

    # ---------- BOM: matriks takaran per porsi ----------
    ws = wb["Bill of Materials (BOM)"]
    bahan = _baca_tabel(ws, 7, ["kode_bahan", "nama_bahan", "kategori", "satuan_beli", "isi_per_satuan_beli",
                                "satuan_pakai", "harga_beli_per_satuan_beli"])
    # harga beli diisi pemilik di kolom G (sel rumus, mis. saus extra, tidak ikut karena tidak tersimpan nilainya)
    bahan["harga_beli_per_satuan_beli"] = pd.to_numeric(bahan["harga_beli_per_satuan_beli"], errors="coerce").round().astype("Int64")
    bahan = bahan[bahan["kode_bahan"].astype(str).str.startswith("BH-")]
    judul = next(r for r in range(1, ws.max_row + 1) if ws.cell(r, 1).value == "Menu / Komponen")
    bom = _baca_tabel(ws, judul, ["menu_komponen", "kode_bahan", "_nama", "takaran_per_porsi", "_satuan"])
    bom = bom.drop(columns=["_nama", "_satuan"]).merge(
        bahan[["kode_bahan", "nama_bahan", "kategori", "satuan_pakai", "satuan_beli", "harga_beli_per_satuan_beli"]],
        on="kode_bahan", how="left")
    assert bom["nama_bahan"].notna().all(), "Ada kode bahan BOM yang tidak ada di daftar bahan"

    menu.to_csv(folder / "daftar_menu_pemilik.csv", index=False)
    trx.to_csv(folder / "transaksi_buku_catatan.csv", index=False)
    bom.to_csv(folder / "bom_pemilik.csv", index=False)

    print("Tersimpan di", folder.relative_to(root))
    print(f"  daftar_menu_pemilik.csv    : {len(menu)} menu")
    print(f"  transaksi_buku_catatan.csv : {len(trx)} item, {trx['id_transaksi'].nunique()} transaksi, "
          f"{trx['tanggal'].min()} s.d. {trx['tanggal'].max()}")
    print(f"  bom_pemilik.csv            : {len(bom)} baris takaran; harga beli terisi untuk "
          f"{bahan['harga_beli_per_satuan_beli'].notna().sum()} dari {len(bahan)} bahan")
    print("  label jenis_data           :", trx["jenis_data"].value_counts().to_dict(), "(item)")
    harian = trx[trx["kategori"] == "Makanan"].groupby("tanggal")["qty"].sum()
    print(f"  porsi makanan per hari     : rata-rata {harian.mean():.2f}, rentang {harian.min()}–{harian.max()} "
          f"(semua sheet, {harian.size} hari)")
    if not tanggal_asli:
        print("  ! tanggal_dari_buku_catatan.csv masih kosong -> semua transaksi berlabel 'campuran'")


if __name__ == "__main__":
    main()
