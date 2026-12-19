"""
Dasbor Pemantauan Bisnis — Lapak Steak (Capstone Asah 2026, Tim A26-CS033, Data Science)

Jalankan dari folder root proyek:
    streamlit run dashboard/app.py

Sematkan (embed) di website tim Full-Stack:
    https://<nama-app>.streamlit.app/?embed=true                       -> seluruh dasbor
    https://<nama-app>.streamlit.app/?embed=true&halaman=rekomendasi   -> satu halaman saja
    nilai halaman: ringkasan | pemakaian | penjualan | rekomendasi | simulasi | data
"""

from __future__ import annotations

import sys
from datetime import timedelta
from pathlib import Path

import numpy as np
import pandas as pd
import plotly.graph_objects as go
import streamlit as st

ROOT = Path(__file__).resolve().parents[1]
sys.path.append(str(ROOT / "src"))
from rekomendasi import (NAMA_HARI, SIKLUS_BELANJA_DEFAULT, ParameterRekomendasi,  # noqa: E402
                         hitung_stok_harian, rekomendasi_belanja, simulasi_kebijakan)
# aturan pembersihan yang sama dengan notebook 01 (data unggahan dibersihkan dengan cara yang sama)
from pembersihan import (PETA_BAHAN, PETA_JENIS, PETA_KANAL, PETA_MENU, PETA_SATUAN,  # noqa: E402
                         baca_tanggal, harga_ke_angka, kunci_teks)

DIR_DATA = ROOT / "data" / "processed"

# ---------------------------------------------------------------------------
# Gaya & warna (palet kategorikal tetap, sudah divalidasi aman buta warna)
# ---------------------------------------------------------------------------
BAHAN_URUT = ["Ayam Fillet", "Kentang", "Buncis", "Wortel", "Tomat"]
WARNA_BAHAN = dict(zip(BAHAN_URUT, ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"]))
KANAL_URUT = ["Dine-in", "GoFood", "ShopeeFood"]
WARNA_KANAL = dict(zip(KANAL_URUT, ["#257de0", "#f47230", "#00b894"]))
WARNA_PAKAI, WARNA_BUANG = "#257de0", "#f47230"
TINTA, TINTA_2, GRID, SUMBU = "#191919", "#666666", "#e7e7e7", "#c2c2c2"

st.set_page_config(page_title="Dasbor Stok Lapak Steak", page_icon="🥩", layout="wide")
st.markdown("""
<style>
.block-container {padding-top: 1.6rem; padding-bottom: 2rem;}
[data-testid="stMetricValue"] {font-size: 1.55rem;}
[data-testid="stMetricLabel"] p {font-size: 0.85rem; color: #666666;}
</style>
""", unsafe_allow_html=True)


BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober",
         "November", "Desember"]


def rupiah(x: float) -> str:
    return f"Rp{x:,.0f}".replace(",", ".")


def rupiah_selisih(x: float) -> str:
    return ("-" if x < 0 else "+") + rupiah(abs(x))


def tgl_id(t, dengan_hari: bool = True) -> str:
    t = pd.Timestamp(t)
    teks = f"{t.day} {BULAN[t.month - 1]} {t.year}"
    return f"{NAMA_HARI[t.dayofweek]}, {teks}" if dengan_hari else teks


def judul_grafik(teks: str):
    st.markdown(f"<div style='font-weight:600;color:#191919;margin:0.4rem 0 -0.4rem'>{teks}</div>",
                unsafe_allow_html=True)


def gaya_grafik(fig: go.Figure, tinggi: int = 360, judul_y: str | None = None) -> go.Figure:
    fig.update_layout(
        height=tinggi, margin=dict(l=8, r=8, t=36, b=8), plot_bgcolor="white", paper_bgcolor="white",
        font=dict(family="system-ui, -apple-system, Segoe UI, sans-serif", size=12, color=TINTA_2),
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="left", x=0, title=None, traceorder="normal", font=dict(color="#000000")),
        hoverlabel=dict(bgcolor="white", font_color=TINTA, bordercolor=SUMBU),
        bargap=0.25, bargroupgap=0.08,
    )
    fig.update_xaxes(showgrid=False, linecolor=SUMBU, ticks="", tickformat="%d/%m", tickfont=dict(color="#000000"), title_font=dict(color="#000000"))
    fig.update_yaxes(gridcolor=GRID, zeroline=True, zerolinecolor=SUMBU, title=judul_y, tickfont=dict(color="#000000"), title_font=dict(color="#000000"))
    return fig


# ---------------------------------------------------------------------------
# Memuat & memvalidasi data
# ---------------------------------------------------------------------------
@st.cache_data(show_spinner=False)
def muat_data_contoh():
    mutasi = pd.read_csv(DIR_DATA / "mutasi_stok_bersih.csv", parse_dates=["tanggal"])
    penjualan = pd.read_csv(DIR_DATA / "penjualan_bersih.csv", parse_dates=["tanggal"])
    master = pd.read_csv(DIR_DATA / "master_bahan.csv")
    return mutasi, penjualan, master


@st.cache_data(show_spinner=False)
def muat_menu_makanan() -> set:
    """Menu makanan = menu yang resepnya memakai bahan segar yang dilacak (steak, mac & cheese, burger).
    Minuman & tambahan tidak dihitung sebagai porsi makanan (sama dengan notebook 01)."""
    resep = pd.read_csv(DIR_DATA / "menu_resep.csv")
    return set(resep.loc[resep["bahan"].isin(BAHAN_URUT), "menu"])


@st.cache_data(ttl=600, show_spinner=False)
def baca_csv_url(url: str) -> pd.DataFrame:
    return pd.read_csv(url)


class DataTidakValid(Exception):
    pass


def _baca_tanggal_unggahan(seri: pd.Series, nama_file: str) -> pd.Series:
    try:
        return baca_tanggal(seri)   # YYYY-MM-DD atau DD/MM/YYYY; tidak menebak urutan hari/bulan
    except ValueError as e:
        raise DataTidakValid(f"File {nama_file}: {e}") from None


def validasi_mutasi(df: pd.DataFrame, master: pd.DataFrame) -> pd.DataFrame:
    """Bersihkan & periksa file mutasi stok dengan aturan yang sama seperti notebook 01 (src/pembersihan.py).
    Catatan pembersihan disimpan di df.attrs["catatan"] untuk ditampilkan di sidebar."""
    catatan = []
    if "jumlah_kg" not in df.columns and {"jumlah", "satuan"} <= set(df.columns):
        df = df.rename(columns={"jumlah": "jumlah_kg"})   # format catatan manual: jumlah + satuan
    wajib = {"tanggal", "bahan", "jenis_mutasi", "jumlah_kg"}
    kurang = wajib - set(df.columns)
    if kurang:
        raise DataTidakValid(f"File mutasi stok belum punya kolom: {', '.join(sorted(kurang))}. "
                             "Unduh template di sidebar untuk melihat format yang benar.")
    df = df.copy()
    df["tanggal"] = _baca_tanggal_unggahan(df["tanggal"], "mutasi stok")
    # nama bahan: huruf besar/kecil & spasi diseragamkan, nama lain dipetakan (mis. "ayam" -> "Ayam Fillet")
    kunci = kunci_teks(df["bahan"])
    nama_master = {n.lower(): n for n in master["nama_bahan"]}
    baku = kunci.map(PETA_BAHAN).fillna(kunci.map(nama_master))
    tidak_dikenal = sorted(df.loc[baku.isna() | ~baku.isin(master["nama_bahan"]), "bahan"].astype(str).unique())
    if tidak_dikenal:
        raise DataTidakValid(f"Bahan tidak ada di master bahan: {', '.join(tidak_dikenal)}.")
    df["bahan"] = baku
    df["jenis_mutasi"] = kunci_teks(df["jenis_mutasi"]).map(PETA_JENIS)
    if df["jenis_mutasi"].isna().any():
        raise DataTidakValid("Kolom jenis_mutasi hanya boleh berisi Masuk, Terpakai, atau Rusak.")
    df["jumlah_kg"] = pd.to_numeric(df["jumlah_kg"], errors="coerce")
    if "satuan" in df.columns:   # jumlah dicatat dalam gram -> kg
        satuan = kunci_teks(df["satuan"]).map(PETA_SATUAN)
        if satuan.isna().any():
            raise DataTidakValid(f"Satuan tidak dikenal: {', '.join(sorted(df.loc[satuan.isna(), 'satuan'].astype(str).unique()))}. "
                                 "Gunakan kg atau gram.")
        gram = satuan == "gram"
        df.loc[gram, "jumlah_kg"] = df.loc[gram, "jumlah_kg"] / 1000
        if gram.any():
            catatan.append(f"{int(gram.sum())} baris dalam gram diubah ke kg")
    if df["jumlah_kg"].isna().any() or (df["jumlah_kg"] < 0).any():
        raise DataTidakValid("Kolom jumlah_kg harus berupa angka ≥ 0 dan tidak boleh kosong.")
    harga = master.set_index("nama_bahan")["harga_per_kg"]
    if "nilai_rp" not in df.columns:
        df["nilai_rp"] = df["harga_total"] if "harga_total" in df.columns else np.nan
    df["nilai_rp"] = pd.to_numeric(df["nilai_rp"], errors="coerce").fillna(df["jumlah_kg"] * df["bahan"].map(harga))
    if "keterangan" not in df.columns:
        df["keterangan"] = "-"
    df = df[["tanggal", "bahan", "jenis_mutasi", "jumlah_kg", "nilai_rp", "keterangan"]]
    n = len(df)
    df = df.drop_duplicates().reset_index(drop=True)   # rekap yang terunggah dua kali
    if n > len(df):
        catatan.append(f"{n - len(df)} baris duplikat persis dihapus")
    df.attrs["catatan"] = catatan
    return df


def validasi_penjualan(df: pd.DataFrame) -> pd.DataFrame:
    """Bersihkan & periksa file penjualan dengan aturan yang sama seperti notebook 01 (src/pembersihan.py)."""
    catatan = []
    wajib = {"tanggal", "menu", "kanal", "jumlah_porsi"}
    kurang = wajib - set(df.columns)
    if kurang:
        raise DataTidakValid(f"File penjualan belum punya kolom: {', '.join(sorted(kurang))}.")
    df = df.copy()
    df["tanggal"] = _baca_tanggal_unggahan(df["tanggal"], "penjualan")
    # nama menu: variasi penulisan dipetakan ke nama baku; menu baru tetap dipakai apa adanya
    baku = kunci_teks(df["menu"]).map(PETA_MENU)
    belum = sorted(df.loc[baku.isna(), "menu"].astype(str).str.strip().unique())
    if belum:
        catatan.append(f"menu belum ada di kamus (dipakai apa adanya): {', '.join(belum[:5])}"
                       + (" …" if len(belum) > 5 else ""))
    df["menu"] = baku.fillna(df["menu"].astype(str).str.strip())
    kanal_asli = df["kanal"].astype(str)
    df["kanal"] = kunci_teks(kanal_asli, buang_spasi=True).map(PETA_KANAL)
    if df["kanal"].isna().any():
        tidak_dikenal = sorted(kanal_asli[df["kanal"].isna()].unique())
        raise DataTidakValid(f"Kanal tidak dikenal: {', '.join(tidak_dikenal)}. Gunakan Dine-in, GoFood, atau ShopeeFood.")
    df["jumlah_porsi"] = pd.to_numeric(df["jumlah_porsi"], errors="coerce")
    if df["jumlah_porsi"].isna().any() or (df["jumlah_porsi"] < 0).any():
        raise DataTidakValid("Kolom jumlah_porsi harus berupa angka ≥ 0 dan tidak boleh kosong.")
    if "pendapatan" not in df.columns:
        if "harga_satuan" not in df.columns:
            raise DataTidakValid("Tambahkan kolom harga_satuan atau pendapatan pada file penjualan.")
        try:
            df["harga_satuan"] = harga_ke_angka(df["harga_satuan"])   # "Rp18.000" -> 18000
        except (ValueError, TypeError):
            raise DataTidakValid("Kolom harga_satuan harus berupa angka (boleh ditulis Rp18.000).") from None
        df["pendapatan"] = df["jumlah_porsi"] * df["harga_satuan"]
    n = len(df)
    df = df.drop_duplicates().reset_index(drop=True)
    if n > len(df):
        catatan.append(f"{n - len(df)} baris duplikat persis dihapus")
    df.attrs["catatan"] = catatan
    return df


def validasi_master(df: pd.DataFrame) -> pd.DataFrame:
    wajib = {"nama_bahan", "umur_simpan_hari", "harga_per_kg", "stok_awal_kg"}
    kurang = wajib - set(df.columns)
    if kurang:
        raise DataTidakValid(f"File master bahan belum punya kolom: {', '.join(sorted(kurang))}.")
    return df


def template_csv() -> dict[str, bytes]:
    # contoh sesuai data proyek: nama menu & harga dari daftar menu, harga buncis Rp14.000/kg, jumlah 3 desimal (gram)
    mutasi = pd.DataFrame({"tanggal": ["2026-12-01", "2026-12-01", "2026-12-01"],
                           "bahan": ["Buncis", "Buncis", "Tomat"],
                           "jenis_mutasi": ["Masuk", "Terpakai", "Rusak"],
                           "jumlah_kg": [0.25, 0.214, 0.04], "nilai_rp": [3500, "", ""],
                           "keterangan": ["Belanja harian", "Pemakaian harian", "Busuk/lewat umur simpan"]})
    jual = pd.DataFrame({"tanggal": ["2026-12-01", "2026-12-01", "2026-12-01"],
                         "menu": ["Chicken Steak Single BBQ", "Chicken Steak Single BBQ", "Es Teh"],
                         "kanal": ["Dine-in", "GoFood", "Dine-in"], "jumlah_porsi": [4, 2, 3],
                         "harga_satuan": [18000, 18000, 5000]})
    master = pd.read_csv(DIR_DATA / "master_bahan.csv")
    return {"template_mutasi_stok.csv": mutasi.to_csv(index=False).encode(),
            "template_penjualan.csv": jual.to_csv(index=False).encode(),
            "template_master_bahan.csv": master.to_csv(index=False).encode()}


@st.cache_data(show_spinner=False)
def olah_stok(mutasi: pd.DataFrame, master: pd.DataFrame) -> pd.DataFrame:
    return hitung_stok_harian(mutasi, master)


@st.cache_data(show_spinner="Menjalankan simulasi…")
def jalankan_simulasi(stok_harian, master, mulai, siklus: tuple, z: float):
    param = ParameterRekomendasi(z=z, siklus_belanja=dict(siklus))
    return simulasi_kebijakan(stok_harian, master, mulai=mulai, param=param)


# ---------------------------------------------------------------------------
# Sidebar: sumber data & filter
# ---------------------------------------------------------------------------
halaman_param = st.query_params.get("halaman", "").lower()

with st.sidebar:
    st.header("Sumber data")
    sumber = st.radio("Pilih sumber", ["Data contoh (simulasi)", "Unggah file CSV", "Tautan CSV (Google Sheets/Supabase)"],
                      label_visibility="collapsed")
    mutasi_c, jual_c, master_c = muat_data_contoh()
    jenis_data = "simulasi"
    try:
        if sumber == "Unggah file CSV":
            f_mutasi = st.file_uploader("Mutasi stok (wajib)", type="csv")
            f_jual = st.file_uploader("Penjualan (opsional)", type="csv")
            f_master = st.file_uploader("Master bahan (opsional)", type="csv")
            master = validasi_master(pd.read_csv(f_master)) if f_master else master_c
            if f_mutasi is None:
                st.info("Unggah file mutasi stok untuk memperbarui dasbor. Sementara ini menampilkan data contoh.")
                mutasi, penjualan, master = mutasi_c, jual_c, master_c
            else:
                mutasi = validasi_mutasi(pd.read_csv(f_mutasi), master)
                penjualan = validasi_penjualan(pd.read_csv(f_jual)) if f_jual else None
                jenis_data = "unggahan"
        elif sumber.startswith("Tautan"):
            url_mutasi = st.text_input("URL CSV mutasi stok (wajib)")
            url_jual = st.text_input("URL CSV penjualan (opsional)")
            master = master_c
            if not url_mutasi:
                st.info("Tempel tautan CSV (mis. Google Sheets → File → Bagikan → Publikasikan ke web → CSV).")
                mutasi, penjualan = mutasi_c, jual_c
            else:
                mutasi = validasi_mutasi(baca_csv_url(url_mutasi), master)
                penjualan = validasi_penjualan(baca_csv_url(url_jual)) if url_jual else None
                jenis_data = "tautan"
        else:
            mutasi, penjualan, master = mutasi_c, jual_c, master_c
        for df_ in (mutasi, penjualan):   # perbaikan otomatis pada data unggahan
            for c in (df_.attrs.get("catatan", []) if df_ is not None else []):
                st.caption(f"🧹 {c}")
    except DataTidakValid as e:
        st.error(f"⚠️ {e}")
        st.caption("Dasbor sementara menampilkan data contoh.")
        mutasi, penjualan, master, jenis_data = mutasi_c, jual_c, master_c, "simulasi"
    except Exception as e:  # file rusak / URL tidak bisa dibuka
        st.error(f"⚠️ Data tidak bisa dibaca: {e}")
        mutasi, penjualan, master, jenis_data = mutasi_c, jual_c, master_c, "simulasi"

    with st.expander("Unduh template CSV"):
        for nama, isi in template_csv().items():
            st.download_button(nama, isi, file_name=nama, mime="text/csv", width="stretch")

    stok_harian = olah_stok(mutasi, master)
    tgl_min, tgl_max = stok_harian["tanggal"].min().date(), stok_harian["tanggal"].max().date()

    st.header("Filter")
    rentang = st.date_input("Rentang tanggal", value=(max(tgl_min, tgl_max - timedelta(days=89)), tgl_max),
                            min_value=tgl_min, max_value=tgl_max, format="DD/MM/YYYY")
    if isinstance(rentang, tuple) and len(rentang) == 2:
        awal, akhir = pd.Timestamp(rentang[0]), pd.Timestamp(rentang[1])
    else:
        awal, akhir = pd.Timestamp(tgl_min), pd.Timestamp(tgl_max)
    # hanya bahan yang punya catatan mutasi stok (bahan referensi di master tidak ditampilkan)
    bahan_dilacak = list(stok_harian["bahan"].unique())
    bahan_ada = [b for b in BAHAN_URUT if b in bahan_dilacak] + [b for b in bahan_dilacak if b not in BAHAN_URUT]
    bahan_pilih = st.multiselect("Bahan", bahan_ada, default=bahan_ada)
    kanal_pilih = st.multiselect("Kanal penjualan", KANAL_URUT, default=KANAL_URUT)
    if not bahan_pilih:
        bahan_pilih = bahan_ada
    if not kanal_pilih:
        kanal_pilih = KANAL_URUT

for b in master["nama_bahan"]:
    WARNA_BAHAN.setdefault(b, "#6a4ce2")

# data terfilter
sh = stok_harian[(stok_harian["tanggal"].between(awal, akhir)) & stok_harian["bahan"].isin(bahan_pilih)]
panjang = (akhir - awal).days + 1
sh_lalu = stok_harian[(stok_harian["tanggal"].between(awal - timedelta(days=panjang), awal - timedelta(days=1)))
                      & stok_harian["bahan"].isin(bahan_pilih)]
mut_f = mutasi[mutasi["tanggal"].between(awal, akhir) & mutasi["bahan"].isin(bahan_pilih)]
mut_lalu = mutasi[mutasi["tanggal"].between(awal - timedelta(days=panjang), awal - timedelta(days=1))
                  & mutasi["bahan"].isin(bahan_pilih)]
if penjualan is not None:
    jual_f = penjualan[penjualan["tanggal"].between(awal, akhir) & penjualan["kanal"].isin(kanal_pilih)]
    jual_lalu = penjualan[penjualan["tanggal"].between(awal - timedelta(days=panjang), awal - timedelta(days=1))
                          & penjualan["kanal"].isin(kanal_pilih)]
    # KPI porsi memakai porsi MAKANAN (sama dengan notebook & README); minuman & tambahan tidak dihitung.
    # Bila nama menu unggahan tidak cocok sama sekali dengan menu proyek, pakai semua item.
    MENU_MAKANAN = muat_menu_makanan()
    ADA_MAKANAN = penjualan["menu"].isin(MENU_MAKANAN).any()
    LABEL_PORSI = "porsi makanan" if ADA_MAKANAN else "porsi (semua item)"
else:
    jual_f = jual_lalu = None
    ADA_MAKANAN, LABEL_PORSI, MENU_MAKANAN = False, "porsi", set()


def makanan(df: pd.DataFrame) -> pd.DataFrame:
    """Baris penjualan menu makanan saja (atau semua baris bila nama menu tidak dikenali)."""
    return df[df["menu"].isin(MENU_MAKANAN)] if ADA_MAKANAN else df
harga = master.set_index("nama_bahan")["harga_per_kg"]


def delta_persen(baru, lama):
    if lama is None or lama == 0 or pd.isna(lama):
        return None
    return f"{100 * (baru - lama) / lama:+.1f}% vs periode sebelumnya"


# ---------------------------------------------------------------------------
# Header
# ---------------------------------------------------------------------------
if not halaman_param:
    st.title("Dasbor Stok & Bahan Segar — Lapak Steak")
    st.caption(f"Periode {tgl_id(awal, False)} – {tgl_id(akhir, False)} · {panjang} hari · {len(bahan_pilih)} bahan")
if jenis_data == "simulasi":
    st.info("ℹ️ **Data simulasi (dummy)** — disusun tim Data Science mengikuti pola wawancara Lapak Steak. "
            "Angka adalah evaluasi prototipe, bukan kondisi asli usaha.")


# ---------------------------------------------------------------------------
# Halaman
# ---------------------------------------------------------------------------
def hal_ringkasan():
    pakai = sh["terpakai_kg"].sum()
    buang = sh["rusak_kg"].sum()
    nilai_buang = (sh["rusak_kg"] * sh["bahan"].map(harga)).sum()
    nilai_buang_lalu = (sh_lalu["rusak_kg"] * sh_lalu["bahan"].map(harga)).sum() if len(sh_lalu) else None
    belanja = mut_f.loc[mut_f["jenis_mutasi"] == "Masuk", "nilai_rp"].sum()
    belanja_lalu = mut_lalu.loc[mut_lalu["jenis_mutasi"] == "Masuk", "nilai_rp"].sum() if len(mut_lalu) else None
    persen_buang = 100 * buang / max(buang + pakai, 1e-9)
    persen_buang_lalu = (100 * sh_lalu["rusak_kg"].sum() / max(sh_lalu["rusak_kg"].sum() + sh_lalu["terpakai_kg"].sum(), 1e-9)
                         if len(sh_lalu) else None)

    k = st.columns(4)
    if jual_f is not None:
        porsi = makanan(jual_f)["jumlah_porsi"].sum()
        k[0].metric(f"{LABEL_PORSI.capitalize()} terjual", f"{porsi:,.0f}".replace(",", "."),
                    delta_persen(porsi, makanan(jual_lalu)["jumlah_porsi"].sum() if len(jual_lalu) else None),
                    help="Menu yang memakai bahan segar dilacak (steak, mac & cheese, burger); minuman & tambahan "
                         "tidak dihitung." if ADA_MAKANAN else None)
    else:
        k[0].metric("Bahan terpakai", f"{pakai:,.1f} kg")
    k[1].metric("Belanja bahan", rupiah(belanja), delta_persen(belanja, belanja_lalu), delta_color="inverse")
    k[2].metric("Nilai bahan terbuang", rupiah(nilai_buang), delta_persen(nilai_buang, nilai_buang_lalu),
                delta_color="inverse")
    k[3].metric("Porsi bahan terbuang", f"{persen_buang:.1f}%",
                (f"{persen_buang - persen_buang_lalu:+.1f} poin vs periode sebelumnya" if persen_buang_lalu is not None else None),
                delta_color="inverse",
                help="Bahan terbuang ÷ (terpakai + terbuang), dalam kg.")

    c1, c2 = st.columns([3, 2])
    with c1:
        per_bahan = sh.groupby("bahan")[["terpakai_kg", "rusak_kg"]].sum().reindex(bahan_pilih)
        fig = go.Figure()
        fig.add_bar(x=per_bahan.index, y=per_bahan["terpakai_kg"], name="Terpakai", marker_color=WARNA_PAKAI,
                    hovertemplate="%{x}<br>Terpakai: %{y:.1f} kg<extra></extra>")
        fig.add_bar(x=per_bahan.index, y=per_bahan["rusak_kg"], name="Terbuang", marker_color=WARNA_BUANG,
                    hovertemplate="%{x}<br>Terbuang: %{y:.1f} kg<extra></extra>")
        judul_grafik("Bahan terpakai vs terbuang (kg)")
        fig.update_layout(barmode="group")
        st.plotly_chart(gaya_grafik(fig, judul_y="kg"), width="stretch")
    with c2:
        persen = (100 * per_bahan["rusak_kg"] / (per_bahan["rusak_kg"] + per_bahan["terpakai_kg"])).sort_values()
        fig = go.Figure(go.Bar(x=persen.values, y=persen.index, orientation="h",
                               marker_color=[WARNA_BAHAN[b] for b in persen.index],
                               text=[f"{v:.1f}%" for v in persen.values], textposition="outside",
                               textfont=dict(color=TINTA), cliponaxis=False,
                               hovertemplate="%{y}: %{x:.1f}% terbuang<extra></extra>"))
        judul_grafik("% bahan terbuang (terbuang ÷ terpakai + terbuang)")
        fig.update_layout(showlegend=False)
        fig = gaya_grafik(fig)
        fig.update_xaxes(ticksuffix="%", gridcolor=GRID, range=[0, max(5, persen.max() * 1.25)])
        fig.update_yaxes(showgrid=False)
        st.plotly_chart(fig, width="stretch")

    st.subheader("Pergerakan stok per bahan")
    b = st.selectbox("Bahan", bahan_pilih, index=bahan_pilih.index("Buncis") if "Buncis" in bahan_pilih else 0,
                     key="bahan_stok")
    s = stok_harian[(stok_harian["bahan"] == b) & stok_harian["tanggal"].between(awal, akhir)]
    fig = go.Figure()
    fig.add_scatter(x=s["tanggal"], y=s["stok_akhir_kg"], mode="lines", line=dict(shape="hv", width=2, color=WARNA_BAHAN[b]),
                    name="Stok akhir hari", hovertemplate="Stok akhir: %{y:.2f} kg<extra></extra>")
    fig.add_bar(x=s["tanggal"], y=s["rusak_kg"], name="Terbuang", marker_color=WARNA_BUANG,
                hovertemplate="Terbuang: %{y:.2f} kg<extra></extra>")
    fig.add_scatter(x=s.loc[s["masuk_kg"] > 0, "tanggal"], y=s.loc[s["masuk_kg"] > 0, "stok_akhir_kg"], mode="markers",
                    marker=dict(size=9, color="white", line=dict(width=2, color=TINTA_2)), name="Hari belanja",
                    customdata=s.loc[s["masuk_kg"] > 0, "masuk_kg"],
                    hovertemplate="Belanja: %{customdata:.1f} kg<extra></extra>")
    fig.update_layout(hovermode="x unified")
    fig = gaya_grafik(fig, 340, "kg")
    fig.update_xaxes(hoverformat="%d/%m/%Y")
    st.plotly_chart(fig, width="stretch")


def hal_pemakaian():
    st.subheader("Pemakaian harian per bahan")
    rata7 = st.toggle("Tampilkan rata-rata 7 hari", value=True)
    fig = go.Figure()
    for b in bahan_pilih:
        s = sh[sh["bahan"] == b].sort_values("tanggal")
        y = s["terpakai_kg"].rolling(7, min_periods=1).mean() if rata7 else s["terpakai_kg"]
        fig.add_scatter(x=s["tanggal"], y=y, mode="lines", name=b, line=dict(color=WARNA_BAHAN[b], width=2),
                        hovertemplate=f"{b}: " + "%{y:.2f} kg<extra></extra>")
    fig.update_layout(hovermode="x unified")
    st.plotly_chart(gaya_grafik(fig, 360, "kg per hari"), width="stretch")

    c1, c2 = st.columns([3, 2])
    with c1:
        st.subheader("Rata-rata pemakaian per hari dalam seminggu")
        pola = (sh.assign(hari=sh["tanggal"].dt.dayofweek).groupby(["bahan", "hari"])["terpakai_kg"].mean()
                  .unstack("hari").reindex(index=bahan_pilih, columns=range(7)))
        fig = go.Figure()
        for b in bahan_pilih:
            fig.add_bar(x=NAMA_HARI, y=pola.loc[b], name=b, marker_color=WARNA_BAHAN[b],
                        hovertemplate=f"{b}" + " · %{x}: %{y:.2f} kg<extra></extra>")
        fig.update_layout(barmode="group")
        st.plotly_chart(gaya_grafik(fig, 340, "kg"), width="stretch")
    with c2:
        st.subheader("Statistik pemakaian")
        stat = sh.groupby("bahan")["terpakai_kg"].agg(["mean", "std", "max"]).reindex(bahan_pilih)
        stat.columns = ["Rata-rata (kg)", "Simpangan baku", "Maks"]
        hari_puncak = pola.idxmax(axis=1).map(dict(enumerate(NAMA_HARI)))
        stat["Hari tertinggi"] = hari_puncak
        st.dataframe(stat.round(2).rename_axis("Bahan"), width="stretch")
        st.caption("Simpangan baku besar = pemakaian sulit ditebak → perlu stok pengaman lebih besar.")


def hal_penjualan():
    if jual_f is None:
        st.warning("Data penjualan belum diunggah — halaman ini membutuhkan file penjualan.")
        return
    mak_f = makanan(jual_f)
    harian = mak_f.groupby(["tanggal", "kanal"])["jumlah_porsi"].sum().unstack("kanal").reindex(columns=kanal_pilih).fillna(0)
    mingguan = panjang > 45
    if mingguan:   # rata-rata per hari dalam tiap minggu (aman untuk minggu yang tidak penuh)
        harian = harian.resample("W-MON", label="left", closed="left").mean()
    k = st.columns(4)
    total_hari = mak_f.groupby("tanggal")["jumlah_porsi"].sum()
    k[0].metric("Pendapatan (semua item)", rupiah(jual_f["pendapatan"].sum()),
                delta_persen(jual_f["pendapatan"].sum(), jual_lalu["pendapatan"].sum() if len(jual_lalu) else None))
    k[1].metric(f"Rata-rata {LABEL_PORSI}/hari", f"{total_hari.mean():.1f}")
    k[2].metric("Hari paling ramai", tgl_id(total_hari.idxmax()).rsplit(" ", 1)[0])
    k[2].caption(f"{total_hari.max():.0f} {LABEL_PORSI} terjual")
    online = mak_f.loc[mak_f["kanal"] != "Dine-in", "jumlah_porsi"].sum() / max(mak_f["jumlah_porsi"].sum(), 1)
    k[3].metric(f"Online (GoFood + ShopeeFood), % {LABEL_PORSI}", f"{100 * online:.0f}%")

    fig = go.Figure()
    for kn in kanal_pilih:
        fig.add_bar(x=harian.index, y=harian[kn], name=kn, marker_color=WARNA_KANAL[kn],
                    marker_line=dict(color="white", width=1),
                    hovertemplate=f"{kn}" + ": %{y:.1f} porsi<extra></extra>")
    judul_grafik(f"Rata-rata {LABEL_PORSI} per hari, per minggu (mulai Senin), menurut kanal" if mingguan
                 else f"{LABEL_PORSI.capitalize()} per hari menurut kanal")
    fig.update_layout(barmode="stack", hovermode="x unified")
    fig = gaya_grafik(fig, 360, f"{LABEL_PORSI} per hari")
    fig.update_xaxes(hoverformat=("Minggu mulai %d/%m/%Y" if mingguan else "%d/%m/%Y"))
    st.plotly_chart(fig, width="stretch")

    c1, c2 = st.columns(2)
    with c1:
        menu = jual_f.groupby("menu")["jumlah_porsi"].sum().sort_values()
        fig = go.Figure(go.Bar(x=menu.values, y=menu.index, orientation="h", marker_color="#257de0",
                               text=[f"{v:,.0f}".replace(",", ".") for v in menu.values], textposition="outside",
                               textfont=dict(color=TINTA), cliponaxis=False,
                               hovertemplate="%{y}: %{x:,} porsi<extra></extra>"))
        judul_grafik("Porsi per menu")
        fig = gaya_grafik(fig, 320)
        fig.update_xaxes(gridcolor=GRID, range=[0, menu.max() * 1.2]); fig.update_yaxes(showgrid=False)
        st.plotly_chart(fig, width="stretch")
    with c2:
        h = mak_f.groupby("tanggal")["jumlah_porsi"].sum().reset_index()
        h["hari"] = h["tanggal"].dt.dayofweek
        h["gajian"] = np.where((h["tanggal"].dt.day >= 25) | (h["tanggal"].dt.day <= 3), "Periode gajian (25–3)", "Bukan gajian")
        rata = h.groupby(["hari", "gajian"])["jumlah_porsi"].mean().unstack("gajian")
        fig = go.Figure()
        for nama, warna in [("Bukan gajian", "#257de0"), ("Periode gajian (25–3)", "#f47230")]:
            if nama in rata:
                fig.add_bar(x=NAMA_HARI, y=rata[nama].reindex(range(7)), name=nama, marker_color=warna,
                            hovertemplate="%{x}: %{y:.1f} porsi<extra>" + nama + "</extra>")
        judul_grafik(f"Rata-rata {LABEL_PORSI}: hari & periode gajian")
        fig.update_layout(barmode="group")
        st.plotly_chart(gaya_grafik(fig, 320, f"{LABEL_PORSI}/hari"), width="stretch")


def hal_rekomendasi():
    st.subheader("Rekomendasi belanja")
    c1, c2 = st.columns([1, 2])
    with c1:
        acuan = st.date_input("Data dipakai sampai tanggal", value=tgl_max, min_value=tgl_min + timedelta(days=14),
                              max_value=tgl_max, format="DD/MM/YYYY", key="tgl_acuan")
    rek = rekomendasi_belanja(stok_harian, master, tanggal_acuan=pd.Timestamp(acuan))
    rek = rek[rek["bahan"].isin(bahan_pilih)]
    target = pd.Timestamp(acuan) + timedelta(days=1)
    with c2:
        st.markdown(f"#### Untuk belanja **{tgl_id(target)}**")
        perlu = rek[rek["rekomendasi_beli_kg"] > 0]
        m = st.columns(2)
        m[0].metric("Bahan perlu dibeli", f"{len(perlu)} dari {len(rek)}")
        m[1].metric("Estimasi biaya belanja", rupiah(rek["estimasi_biaya_rp"].sum()))

    if rek["rekomendasi_beli_kg"].sum() == 0:
        st.success("✅ Stok semua bahan masih cukup untuk besok. Cek lagi besok malam setelah pemakaian hari itu dicatat.")
    sortir = rek[rek["perlu_disortir_kg"] > 0]
    for _, r in sortir.iterrows():
        st.warning(f"⚠️ **{r['bahan']}**: {r['perlu_disortir_kg']:.2f} kg stok sudah mencapai batas umur simpan — "
                   "periksa dan sortir pagi ini.")

    tampil = rek[["bahan", "status", "rekomendasi_beli_kg", "estimasi_biaya_rp", "perkiraan_pakai_besok_kg",
                  "stok_pengaman_kg", "sisa_stok_layak_kg", "siklus_belanja_hari"]].rename(columns={
        "bahan": "Bahan", "status": "Status", "rekomendasi_beli_kg": "Beli (kg)", "estimasi_biaya_rp": "Biaya (Rp)",
        "perkiraan_pakai_besok_kg": "Perkiraan pakai besok (kg)", "stok_pengaman_kg": "Stok pengaman (kg)",
        "sisa_stok_layak_kg": "Sisa stok layak (kg)", "siklus_belanja_hari": "Cukup untuk (hari)"})
    tampil["Status"] = np.where(tampil["Status"] == "Perlu belanja", "🛒 Perlu belanja", "✅ Stok cukup")
    st.dataframe(tampil, hide_index=True, width="stretch",
                 column_config={"Biaya (Rp)": st.column_config.NumberColumn(format="Rp %d")})
    st.download_button("Unduh rekomendasi (CSV)", rek.to_csv(index=False).encode(),
                       file_name=f"rekomendasi_belanja_{target:%Y%m%d}.csv", mime="text/csv")
    with st.expander("Bagaimana angka ini dihitung?"):
        st.markdown("""
1. **Perkiraan pakai besok** = rata-rata pemakaian pada *hari yang sama* selama 4 minggu terakhir.
2. **Stok pengaman** = 1,28 × simpangan baku pemakaian hari yang sama (8 minggu) × √(hari siklus) — menutup ±90% hari ramai.
3. **Cukup untuk (hari)** = siklus belanja: buncis & tomat harian, wortel 2 hari, ayam & kentang 3 hari (maks. umur simpan − 1).
4. Jika **sisa stok layak < perkiraan pakai besok + stok pengaman**, beli sampai stok cukup untuk satu siklus
   (dibulatkan ke atas kelipatan 0,25 kg). Jika tidak, tidak perlu belanja.

*Sisa stok layak* tidak menghitung bahan yang sudah mencapai umur simpan (dihitung dengan prinsip FIFO).
""")


def hal_simulasi():
    st.subheader("Simulasi pola belanja")
    st.caption("Bandingkan pola belanja mingguan yang tercatat dengan rumus rekomendasi. Ubah siklus belanja dan tingkat "
               "layanan untuk melihat kompromi antara bahan terbuang dan risiko kehabisan.")
    info = master.set_index("nama_bahan")
    siklus = {}
    PER_BARIS = 5
    for awal_i in range(0, len(bahan_pilih), PER_BARIS):
        kolom = st.columns(PER_BARIS)
        for c_, b in zip(kolom, bahan_pilih[awal_i:awal_i + PER_BARIS]):
            maks = int(max(1, info.loc[b, "umur_simpan_hari"] - 1))
            siklus[b] = c_.number_input(f"Siklus {b} (hari)", 1, maks, min(SIKLUS_BELANJA_DEFAULT.get(b, 1), maks),
                                        key=f"sik_{b}")
    layanan = st.selectbox("Tingkat layanan", ["80%", "90%", "95%"], index=1,
                           help="Semakin tinggi, stok pengaman semakin besar (jarang kehabisan, tapi lebih banyak stok).")
    z = {"80%": 0.84, "90%": 1.28, "95%": 1.645}[layanan]
    mulai_min = tgl_min + timedelta(days=56)
    mulai = max(pd.Timestamp(awal), pd.Timestamp(mulai_min))
    if mulai > akhir:
        st.warning("Rentang tanggal terlalu awal — simulasi butuh minimal 8 minggu histori. Geser rentang tanggal.")
        return
    hasil = jalankan_simulasi(stok_harian[stok_harian["bahan"].isin(bahan_pilih)], master, mulai,
                              tuple(sorted(siklus.items())), z)
    hasil = hasil[hasil["bahan"].isin(bahan_pilih)]
    st.caption(f"Periode simulasi: {tgl_id(mulai, False)} – {tgl_id(stok_harian['tanggal'].max(), False)}")
    pola = ["Pola saat ini (belanja mingguan)", "Rekomendasi harian (rumus DS)"]
    tot = hasil.groupby("pola")[["terbuang_kg", "nilai_terbuang_rp", "hari_stok_kurang", "porsi_terdampak",
                                 "total_kurang_kg", "frekuensi_belanja"]].sum().reindex(pola)
    k = st.columns(3)
    selisih = tot.loc[pola[1], "nilai_terbuang_rp"] - tot.loc[pola[0], "nilai_terbuang_rp"]
    k[0].metric("Nilai terbuang — rekomendasi", rupiah(tot.loc[pola[1], "nilai_terbuang_rp"]),
                f"{rupiah_selisih(selisih)} vs pola saat ini", delta_color="inverse")
    k[1].metric("Hari stok kurang — rekomendasi", f"{int(tot.loc[pola[1], 'hari_stok_kurang'])} hari",
                help="Hari dengan kekurangan minimal ½ porsi bahan (takaran 1 porsi: ayam 120 g, kentang 100 g, "
                     "buncis & wortel 30 g, tomat 20 g).")
    k[2].metric("Frekuensi belanja — rekomendasi", f"{int(tot.loc[pola[1], 'frekuensi_belanja'])} kali")
    k[1].caption(f"{int(tot.loc[pola[1], 'porsi_terdampak'])} porsi terdampak "
                 f"({tot.loc[pola[1], 'total_kurang_kg']:.2f} kg); pola saat ini "
                 f"{int(tot.loc[pola[0], 'hari_stok_kurang'])} hari (ditutup belanja mendadak)")
    k[2].caption(f"Pola saat ini {int(tot.loc[pola[0], 'frekuensi_belanja'])} kali (semua bahan)")
    piv = hasil.pivot(index="bahan", columns="pola", values="terbuang_kg").reindex(bahan_pilih)
    fig = go.Figure()
    for p, w in zip(pola, ["#257de0", "#f47230"]):
        fig.add_bar(x=piv.index, y=piv[p], name=p, marker_color=w, text=[f"{v:.1f}" for v in piv[p]],
                    textposition="outside", textfont=dict(color=TINTA), cliponaxis=False,
                    hovertemplate="%{x}: %{y:.1f} kg terbuang<extra>" + p + "</extra>")
    judul_grafik("Bahan terbuang selama periode simulasi (kg)")
    fig.update_layout(barmode="group")
    st.plotly_chart(gaya_grafik(fig, 340, "kg"), width="stretch")
    tabel = hasil[["bahan", "pola", "total_beli_kg", "terbuang_kg", "persen_terbuang", "nilai_terbuang_rp",
                   "hari_stok_kurang", "porsi_terdampak", "frekuensi_belanja"]]
    st.dataframe(tabel, hide_index=True, width="stretch", column_config={
        "bahan": "Bahan", "pola": "Pola belanja",
        "total_beli_kg": st.column_config.NumberColumn("Dibeli (kg)", format="%.1f"),
        "terbuang_kg": st.column_config.NumberColumn("Terbuang (kg)", format="%.1f"),
        "persen_terbuang": st.column_config.NumberColumn("% terbuang", format="%.1f%%",
                                                         help="Terbuang ÷ (terpakai + terbuang)"),
        "nilai_terbuang_rp": st.column_config.NumberColumn("Nilai terbuang", format="Rp %d"),
        "hari_stok_kurang": st.column_config.NumberColumn("Stok kurang (hari)"),
        "porsi_terdampak": st.column_config.NumberColumn("Porsi terdampak"),
        "frekuensi_belanja": st.column_config.NumberColumn("Frekuensi belanja"),
    })
    st.caption("Catatan: simulasi menganggap bahan dibuang tepat saat mencapai umur simpan (FIFO). Hasil adalah estimasi.")


def hal_data():
    st.subheader("Tabel data")
    pilihan = st.radio("Tabel", ["Stok harian", "Mutasi stok", "Penjualan"], horizontal=True)
    if pilihan == "Stok harian":
        df = sh
    elif pilihan == "Mutasi stok":
        df = mut_f
    else:
        df = jual_f if jual_f is not None else pd.DataFrame()
    st.dataframe(df, hide_index=True, width="stretch", height=420)
    st.download_button("Unduh tabel (CSV)", df.to_csv(index=False).encode(), file_name=f"{pilihan.lower().replace(' ', '_')}.csv",
                       mime="text/csv")


HALAMAN = {"ringkasan": ("📊 Ringkasan", hal_ringkasan), "pemakaian": ("🥕 Pola Pemakaian", hal_pemakaian),
           "penjualan": ("🧾 Penjualan", hal_penjualan), "rekomendasi": ("🛒 Rekomendasi Belanja", hal_rekomendasi),
           "simulasi": ("🧪 Simulasi", hal_simulasi), "data": ("📋 Data", hal_data)}

if halaman_param in HALAMAN:
    HALAMAN[halaman_param][1]()
else:
    tabs = st.tabs([v[0] for v in HALAMAN.values()])
    for tab, (_, fungsi) in zip(tabs, HALAMAN.values()):
        with tab:
            fungsi()
