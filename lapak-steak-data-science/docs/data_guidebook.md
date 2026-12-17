# Data Guidebook --- Pengendalian Overstock Bahan Segar

## Lapak Steak \| Capstone Asah 2026

**Tim:** A26-CS033\
**Dokumen:** Panduan data, fitur, alur kerja, dan penggunaan dataset
model\
**Periode data:** 1 Juni--30 November 2026\
**Status data:** SIMULASI (dummy), bukan catatan operasional aktual

------------------------------------------------------------------------

## 1. Tujuan dokumen

Guidebook ini menjelaskan data yang digunakan dalam proyek Pengendalian
Overstock Bahan Segar Lapak Steak, proses pengolahannya, arti setiap
fitur, cara menjalankan notebook, cara menggunakan dataset untuk
pemodelan AI, serta batasan interpretasi hasil.

Dokumen ini ditujukan untuk anggota tim Data Science, tim Gen
AI/backend, tim dashboard, dan pihak yang perlu memahami struktur data
proyek.

## 2. Gambaran umum proyek

Lapak Steak merupakan studi kasus UMKM makanan yang menghadapi tantangan
pengadaan bahan segar. Pembelian bahan untuk beberapa hari ke depan
berisiko menyebabkan stok berlebih, bahan rusak, atau kekurangan stok
apabila perkiraan kebutuhan tidak tepat.

Proyek ini membangun prototipe analisis dan prediksi untuk membantu: -
memahami pola penjualan dan pemakaian bahan; - memantau pembelian,
pemakaian, stok, dan bahan rusak; - mengidentifikasi pola hari atau
kanal penjualan yang berkaitan dengan permintaan; - menyusun rekomendasi
pembelian bahan; - menyediakan dataset historis untuk model prediksi
pemakaian bahan pada hari berikutnya.

**Penting:** seluruh angka dalam dataset saat ini berasal dari data
simulasi/dummy. Hasilnya digunakan untuk menguji metode dan alur sistem.
Hasil tersebut tidak boleh diklaim sebagai kondisi aktual operasional
Lapak Steak.

## 3. Struktur notebook dan alur kerja

Proyek menggunakan dua notebook utama.

  -----------------------------------------------------------------------
  File                                Fungsi
  ----------------------------------- -----------------------------------
  `01_analisis_data.ipynb`            Memuat, memeriksa, membersihkan,
                                      menganalisis, dan memvalidasi data;
                                      menghasilkan data bersih, stok
                                      harian, EDA, simulasi kebijakan,
                                      dan ringkasan untuk tim lain.

  `02_penyediaan_data_model.ipynb`    Membentuk target dan fitur model,
                                      membuat fitur historis, membagi
                                      data latih/uji secara kronologis,
                                      memeriksa kelayakan dataset, dan
                                      mengekspor dataset model.
  -----------------------------------------------------------------------

Alur ringkas:

``` text
data mentah / simulasi
        |
        v
01_analisis_data.ipynb
  - pemeriksaan kualitas
  - pembersihan dan standardisasi
  - perhitungan stok harian
  - EDA dan simulasi rekomendasi
        |
        v
data/processed/
        |
        v
02_penyediaan_data_model.ipynb
  - pelabelan target
  - fitur kalender, bahan, historis, dan penjualan
  - pembagian latih dan uji berdasarkan waktu
  - pemeriksaan dataset
        |
        v
data/model/
  - train.csv
  - test.csv
  - dataset_model_lengkap.csv
  - kamus_data_model.csv
  - ambang_label_dari_latih.csv
        |
        v
tim Gen AI / backend / dashboard
```

## 4. Struktur folder yang digunakan

Struktur yang diharapkan:

``` text
project/
├── data/
│   ├── raw/
│   │   ├── master_bahan.csv
│   │   ├── menu_resep.csv
│   │   ├── penjualan_harian_raw.csv
│   │   └── mutasi_stok_raw.csv
│   ├── processed/
│   │   ├── penjualan_bersih.csv
│   │   ├── mutasi_stok_bersih.csv
│   │   ├── stok_harian.csv
│   │   ├── master_bahan.csv
│   │   └── menu_resep.csv
│   └── model/
│       ├── dataset_model_lengkap.csv
│       ├── train.csv
│       ├── test.csv
│       ├── kamus_data_model.csv
│       └── ambang_label_dari_latih.csv
├── src/
│   └── rekomendasi.py
├── 01_analisis_data.ipynb
└── 02_penyediaan_data_model.ipynb
```

Nama atau lokasi file dapat berbeda sesuai pengaturan `ROOT`, `DIR_RAW`,
`DIR_PROC`, dan `DIR_MODEL` di notebook. Pastikan folder input tersedia
sebelum menjalankan notebook.

## 5. Sumber dan isi data

### 5.1 Data mentah

  ----------------------------------------------------------------------------
  File                         Isi utama               Kegunaan
  ---------------------------- ----------------------- -----------------------
  `master_bahan.csv`           Identitas bahan, kode   Referensi atribut dan
                               bahan, umur simpan, dan karakteristik bahan.
                               informasi bahan         
                               lainnya.                

  `menu_resep.csv`             Hubungan menu dengan    Menghitung kebutuhan
                               bahan serta kebutuhan   resep dari penjualan.
                               bahan per porsi.        

  `penjualan_harian_raw.csv`   Tanggal, menu, kanal,   Analisis penjualan dan
                               jumlah porsi, dan       estimasi kebutuhan
                               harga.                  bahan.

  `mutasi_stok_raw.csv`        Catatan pergerakan      Menghitung stok dan
                               stok, misalnya Masuk,   nilai mutasi.
                               Terpakai, dan Rusak.    
  ----------------------------------------------------------------------------

### 5.2 Data hasil pembersihan

  --------------------------------------------------------------------------
  File                       Isi                     Penggunaan
  -------------------------- ----------------------- -----------------------
  `penjualan_bersih.csv`     Penjualan yang telah    Analisis penjualan dan
                             distandardisasi dan     fitur jumlah porsi.
                             dibersihkan.            

  `mutasi_stok_bersih.csv`   Mutasi yang telah       Perhitungan stok harian
                             distandardisasi satuan  dan analisis mutasi.
                             dan kategorinya.        

  `stok_harian.csv`          Rekap harian per bahan, Sumber target model
                             termasuk pemakaian dan  prediksi pemakaian.
                             stok.                   

  `master_bahan.csv`         Referensi bahan bersih. Atribut bahan model dan
                                                     rekomendasi.

  `menu_resep.csv`           Referensi resep bersih. Perhitungan kebutuhan
                                                     resep.
  --------------------------------------------------------------------------

### 5.3 Jenis mutasi

Arti kategori harus mengikuti nilai yang ada pada file proyek. Secara
umum dalam notebook: - `Masuk`: stok bertambah karena
pembelian/penerimaan. - `Terpakai`: stok berkurang karena pemakaian
bahan. - `Rusak`: stok berkurang karena bahan rusak/terbuang.

Kolom `jenis_mutasi` menentukan arah perubahan stok. Karena itu, tanda
jumlah dan kategori mutasi perlu konsisten.

## 6. Proses pembersihan dan validasi data

Notebook analisis melakukan tahapan utama berikut:

1.  **Memuat data** dari folder `data/raw/`.
2.  **Standardisasi tanggal dan kategori**, termasuk penyeragaman nama
    bahan, jenis mutasi, satuan, serta format harga.
3.  **Pemeriksaan nilai kosong** pada kolom penting.
4.  **Pemeriksaan duplikasi** berdasarkan kunci data yang relevan.
5.  **Normalisasi satuan**, misalnya mengubah gram menjadi kilogram.
6.  **Pemeriksaan nilai tidak wajar**, termasuk jumlah negatif dan
    ketidaksesuaian pemakaian dengan kebutuhan resep.
7.  **Imputasi nilai kosong** sesuai aturan yang ditulis di notebook.
8.  **Perhitungan nilai rupiah** untuk mutasi yang relevan.
9.  **Perhitungan stok harian** dengan memperhitungkan stok awal, barang
    masuk, pemakaian, dan barang rusak.
10. **Validasi hasil**, termasuk pemeriksaan stok akhir dan uji silang
    terhadap kunci verifikasi simulasi apabila tersedia.

### Catatan penting tentang rasio resep

Notebook menghitung:

`rasio_resep = jumlah_kg / kebutuhan_kg`

Rasio ini hanya informatif apabila `jumlah_kg` dan `kebutuhan_kg`
merupakan dua pengukuran yang cukup independen. Pemeriksaan pada data
yang dibahas menunjukkan 4.103 baris `Terpakai` memiliki `jumlah_kg`
sama dengan `kebutuhan_kg` (rasio sekitar 1). Oleh sebab itu:

-   jangan menyimpulkan bahwa rasio 1 membuktikan pemakaian aktual
    selalu tepat;
-   jangan menggunakan rasio tersebut sebagai bukti independen bahwa
    tidak ada pemborosan atau salah catat;
-   jelaskan bahwa rasio pada data ini menunjukkan kesesuaian catatan
    pemakaian dengan perhitungan kebutuhan resep;
-   untuk mengukur susut atau pemborosan aktual, dibutuhkan pencatatan
    pemakaian aktual yang terpisah dari kebutuhan resep.

Data stok yang sudah selesai tidak perlu diubah hanya untuk membuat
rasio terlihat bervariasi.

## 7. Notebook 01 --- analisis data

Notebook pertama menjawab pertanyaan bisnis deskriptif dan mendukung
rekomendasi persediaan.

### 7.1 Analisis yang dilakukan

-   Pola penjualan harian dan jumlah porsi.
-   Komposisi menu dan kanal penjualan.
-   Pemakaian, pembelian, dan bahan rusak per bahan.
-   Pola pemakaian menurut hari dan faktor permintaan.
-   Estimasi bahan terbuang dalam kg, persentase, dan nilai rupiah
    sesuai definisi data.
-   Rekomendasi belanja harian dan simulasi kebijakan.
-   Evaluasi rumus perkiraan pemakaian besok serta verifikasi manual
    contoh rekomendasi.

### 7.2 Cara menjalankan notebook 01

1.  Pastikan file sumber tersedia di `data/raw/`.
2.  Buka `01_analisis_data.ipynb` menggunakan Jupyter Notebook atau
    JupyterLab.
3.  Periksa konfigurasi direktori pada bagian import/pengaturan.
4.  Jalankan sel dari atas ke bawah menggunakan **Run All**.
5.  Jika ada error, baca pesan error dan periksa sel pertama yang gagal.
    Jangan langsung menjalankan sel secara acak karena beberapa variabel
    bergantung pada sel sebelumnya.
6.  Periksa tabel validasi dan ringkasan hasil.
7.  Pastikan file hasil tersimpan di `data/processed/`.
8.  Periksa kembali tanggal, jumlah baris, nilai kosong, duplikasi, dan
    kewajaran stok.

### 7.3 Output penting notebook 01

Output utama yang digunakan notebook kedua adalah: -
`penjualan_bersih.csv` - `stok_harian.csv` - `master_bahan.csv` -
`menu_resep.csv`

Notebook juga menghasilkan visualisasi, ringkasan analisis, serta
keluaran simulasi/rekomendasi sesuai sel yang dijalankan.

## 8. Notebook 02 --- penyediaan data untuk model AI

Notebook kedua menyiapkan dataset untuk memprediksi pemakaian bahan pada
satu hari ke depan.

### 8.1 Kontrak prediksi

  -----------------------------------------------------------------------
  Aspek                               Ketentuan
  ----------------------------------- -----------------------------------
  Tujuan                              Memprediksi pemakaian bahan pada
                                      hari H.

  Horizon                             Satu hari ke depan.

  Unit satu baris                     Satu bahan pada satu tanggal.

  Jumlah bahan                        Lima bahan: Ayam Fillet, Kentang,
                                      Buncis, Wortel, Tomat.

  Target regresi                      `target_pemakaian_kg`.

  Target klasifikasi opsional         `label_tingkat_pemakaian`.

  Satuan target                       Kilogram (kg).

  Periode latih                       15 Juni--31 Oktober 2026.

  Periode uji                         1--30 November 2026.

  Metrik evaluasi                     MAE dan RMSE, dihitung pada data
                                      uji.

  Baseline                            `rata2_hari_sama_4mg_kg`.
  -----------------------------------------------------------------------

Empat belas hari pertama dalam rentang data digunakan untuk membentuk
histori fitur, sehingga tidak seluruh tanggal awal masuk ke dataset
model.

### 8.2 Target model

**`target_pemakaian_kg`** adalah nilai pemakaian bahan pada tanggal yang
sedang diprediksi. Target ini berasal dari kolom `terpakai_kg` pada
`stok_harian.csv`.

**`label_tingkat_pemakaian`** adalah target klasifikasi opsional dengan
tiga kelas: - `Rendah` - `Normal` - `Tinggi`

Batas kelas dihitung per bahan menggunakan persentil 33 dan 67 dari data
latih saja. Kolom ini bukan fitur masukan jika sedang melatih model
klasifikasi; kolom tersebut menjadi label yang ingin diprediksi.

### 8.3 Penjelasan fitur model

Semua fitur model tercatat dalam `kamus_data_model.csv`. Ringkasannya:

#### A. Fitur kalender

  -----------------------------------------------------------------------
  Fitur                   Arti                    Contoh/rentang
  ----------------------- ----------------------- -----------------------
  `hari_ke`               Hari dalam minggu.      0=Senin sampai
                                                  6=Minggu.

  `is_akhir_pekan`        Penanda Sabtu/Minggu.   1 jika akhir pekan,
                                                  selain itu 0.

  `is_gajian`             Penanda periode tanggal 0/1.
                          25 sampai akhir bulan   
                          atau tanggal 1--3.      

  `is_hari_khusus`        Penanda tanggal khusus  1 untuk 17 Agustus 2026
                          yang ditetapkan di      pada konfigurasi saat
                          konfigurasi.            ini.

  `tanggal_bulan`         Tanggal dalam bulan.    1--31.

  `bulan`                 Bulan kalender.         1--12.
  -----------------------------------------------------------------------

Fitur kalender dapat diketahui sebelum hari prediksi sehingga secara
konsep dapat digunakan untuk memperkirakan perubahan permintaan.

#### B. Fitur bahan

  --------------------------------------------------------------------------
  Fitur                      Arti                    Satuan
  -------------------------- ----------------------- -----------------------
  `bahan`                    Nama bahan yang         Kategori/teks.
                             diprediksi.             

  `umur_simpan_hari`         Umur simpan bahan dari  Hari.
                             master bahan.           

  `kebutuhan_per_porsi_kg`   Perkiraan kebutuhan     kg/porsi.
                             bahan per porsi         
                             berdasarkan resep dan   
                             bobot proporsi menu.    
  --------------------------------------------------------------------------

`bahan` merupakan fitur kategorikal dan perlu diubah menggunakan
encoding, misalnya one-hot encoding, sebelum digunakan oleh model yang
memerlukan angka.

#### C. Fitur historis pemakaian

  --------------------------------------------------------------------------
  Fitur                      Arti                    Satuan
  -------------------------- ----------------------- -----------------------
  `lag_1_kg`                 Pemakaian satu hari     kg
                             sebelumnya (H−1).       

  `lag_2_kg`                 Pemakaian dua hari      kg
                             sebelumnya (H−2).       

  `lag_7_kg`                 Pemakaian tujuh hari    kg
                             sebelumnya (H−7).       

  `lag_14_kg`                Pemakaian empat belas   kg
                             hari sebelumnya (H−14). 

  `rata2_7hari_kg`           Rata-rata pemakaian     kg
                             tujuh hari sebelum      
                             tanggal prediksi.       

  `rata2_14hari_kg`          Rata-rata pemakaian     kg
                             empat belas hari        
                             sebelum tanggal         
                             prediksi.               

  `sd_7hari_kg`              Simpangan baku          kg
                             pemakaian tujuh hari    
                             sebelumnya.             

  `rata2_hari_sama_4mg_kg`   Rata-rata pemakaian     kg
                             pada hari dalam minggu  
                             yang sama, dari histori 
                             hingga empat minggu     
                             terakhir.               
  --------------------------------------------------------------------------

Semua fitur historis menggunakan `shift(1)`. Dengan demikian, nilai pada
tanggal H hanya menggunakan data yang tersedia sampai H−1.
`rata2_hari_sama_4mg_kg` juga berfungsi sebagai baseline pembanding.

#### D. Fitur penjualan

  -----------------------------------------------------------------------
  Fitur                   Arti                    Satuan
  ----------------------- ----------------------- -----------------------
  `porsi_lag_1`           Total porsi terjual     porsi
                          pada H−1, seluruh menu  
                          dan kanal.              

  `porsi_lag_7`           Total porsi terjual     porsi
                          pada H−7.               

  `porsi_rata2_7hari`     Rata-rata total porsi   porsi
                          harian selama H−7       
                          sampai H−1.             

  `porsi_online_lag_1`    Total porsi kanal       porsi
                          selain Dine-in pada H−1 
                          (misalnya GoFood dan    
                          ShopeeFood sesuai       
                          kategori data).         
  -----------------------------------------------------------------------

Fitur porsi merupakan informasi historis penjualan, bukan penjualan pada
hari yang sedang diprediksi.

### 8.4 Kolom identitas, fitur, dan target

  ---------------------------------------------------------------------------
  Kelompok                Kolom                       Perlakuan
  ----------------------- --------------------------- -----------------------
  Identitas               `tanggal`, `id_bahan`,      Untuk pelacakan, bukan
                          `jenis_data`, `set`         masukan model.

  Kategorikal             `bahan`                     Dapat digunakan sebagai
                                                      fitur setelah encoding.

  Fitur numerik           Semua fitur kalender, bahan Masukan model setelah
                          numerik, historis, dan      preprocessing yang
                          penjualan                   sesuai.

  Target regresi          `target_pemakaian_kg`       Nilai yang diprediksi
                                                      untuk regresi.

  Target klasifikasi      `label_tingkat_pemakaian`   Label yang diprediksi
                                                      untuk klasifikasi.
  ---------------------------------------------------------------------------

**Jangan memasukkan kolom target ke dalam fitur.** Kolom `tanggal`,
`id_bahan`, `jenis_data`, dan `set` juga tidak digunakan sebagai fitur
model pada kontrak saat ini.

## 9. Cara menjalankan notebook 02

Prasyarat: - Notebook 01 sudah dijalankan tanpa error. - File hasil
bersih tersedia di `data/processed/`. - Struktur folder proyek sesuai
dengan pengaturan direktori notebook.

Langkah: 1. Buka `02_penyediaan_data_model.ipynb`. 2. Jalankan sel
import dan konfigurasi. 3. Pastikan `DIR_PROC` mengarah ke folder
`data/processed/` dan `DIR_MODEL` mengarah ke folder `data/model/`. 4.
Jalankan sel pemuatan data. 5. Jalankan sel pelabelan dan transformasi.
6. Jalankan sel feature engineering. 7. Jalankan pembagian data latih
dan uji. 8. Periksa hasil validasi kebocoran data dan kelayakan dataset.
9. Tinjau nilai baseline. 10. Jalankan sel ekspor dataset dan pastikan
file CSV terbentuk di `data/model/`.

**Jalankan notebook dari atas ke bawah.** Jika mengubah sumber data atau
konstanta, jalankan ulang sel-sel setelah perubahan agar variabel tidak
mencampur hasil dari eksekusi sebelumnya.

## 10. Pembagian data latih dan uji

Pembagian dilakukan berdasarkan waktu, bukan secara acak.

  -----------------------------------------------------------------------
  Set                     Periode                 Kegunaan
  ----------------------- ----------------------- -----------------------
  Latih (`train`)         15 Juni--31 Oktober     Melatih model dan
                          2026                    menyesuaikan
                                                  preprocessing.

  Uji (`test`)            1--30 November 2026     Mengevaluasi kemampuan
                                                  model pada periode
                                                  setelah data latih.
  -----------------------------------------------------------------------

Jangan mengacak baris sebelum pembagian. Pengacakan dapat menyebabkan
informasi dari masa depan masuk ke data latih dan membuat evaluasi tidak
mencerminkan penggunaan nyata.

Saat melakukan validasi silang untuk data deret waktu, gunakan
pendekatan yang mempertahankan urutan waktu, misalnya `TimeSeriesSplit`.

## 11. File keluaran notebook 02

  -------------------------------------------------------------------------------
  File                            Isi                     Penggunaan
  ------------------------------- ----------------------- -----------------------
  `dataset_model_lengkap.csv`     Gabungan baris latih    Pemeriksaan dan
                                  dan uji dengan kolom    analisis keseluruhan
                                  identitas, fitur, dan   dataset.
                                  target.                 

  `train.csv`                     Baris periode latih.    Pelatihan model dan
                                                          fitting preprocessing.

  `test.csv`                      Baris periode uji.      Evaluasi akhir model.

  `kamus_data_model.csv`          Nama kolom, tipe,       Referensi fitur dan
                                  satuan/rentang,         integrasi.
                                  deskripsi, dan peran.   

  `ambang_label_dari_latih.csv`   Ambang persentil per    Referensi klasifikasi
                                  bahan untuk label       dan konsistensi label.
                                  Rendah/Normal/Tinggi.   
  -------------------------------------------------------------------------------

Jumlah baris aktual sebaiknya dibaca dari file hasil, bukan diasumsikan,
karena dapat berubah jika periode atau sumber data berubah.

## 12. Tutorial menggunakan dataset untuk model AI

Contoh membaca file:

``` python
import pandas as pd

train = pd.read_csv(
    "data/model/train.csv",
    parse_dates=["tanggal"]
)
test = pd.read_csv(
    "data/model/test.csv",
    parse_dates=["tanggal"]
)
kamus = pd.read_csv("data/model/kamus_data_model.csv")
```

### 12.1 Menentukan fitur dan target regresi

``` python
FITUR = [
    "bahan",
    "hari_ke",
    "is_akhir_pekan",
    "is_gajian",
    "is_hari_khusus",
    "tanggal_bulan",
    "bulan",
    "umur_simpan_hari",
    "kebutuhan_per_porsi_kg",
    "lag_1_kg",
    "lag_2_kg",
    "lag_7_kg",
    "lag_14_kg",
    "rata2_7hari_kg",
    "rata2_14hari_kg",
    "sd_7hari_kg",
    "rata2_hari_sama_4mg_kg",
    "porsi_lag_1",
    "porsi_lag_7",
    "porsi_rata2_7hari",
    "porsi_online_lag_1",
]

TARGET = "target_pemakaian_kg"

X_train = train[FITUR]
y_train = train[TARGET]

X_test = test[FITUR]
y_test = test[TARGET]
```

### 12.2 Preprocessing

-   Ubah `bahan` menjadi fitur numerik, misalnya menggunakan one-hot
    encoding.
-   Lakukan scaling untuk fitur numerik jika algoritma memerlukannya.
-   Proses `fit` preprocessing hanya pada `X_train`.
-   Gunakan preprocessing yang sudah di-fit untuk mentransformasi
    `X_test`.
-   Jangan melakukan fitting preprocessing pada gabungan train dan test.

Contoh pola menggunakan scikit-learn:

``` python
from sklearn.compose import ColumnTransformer
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.pipeline import Pipeline
from sklearn.impute import SimpleImputer

kolom_kategori = ["bahan"]
kolom_numerik = [c for c in FITUR if c not in kolom_kategori]

preprocessor = ColumnTransformer(
    transformers=[
        ("kategori", OneHotEncoder(handle_unknown="ignore"), kolom_kategori),
        ("numerik", Pipeline([
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
        ]), kolom_numerik),
    ]
)
```

Preprocessor tersebut kemudian dimasukkan ke dalam `Pipeline` bersama
algoritma regresi. Fitting pipeline dilakukan dengan data latih saja.

### 12.3 Evaluasi regresi

Gunakan MAE dan RMSE pada data uji:

``` python
from sklearn.metrics import mean_absolute_error, mean_squared_error
import numpy as np

mae = mean_absolute_error(y_test, prediksi)
rmse = np.sqrt(mean_squared_error(y_test, prediksi))

print("MAE (kg):", mae)
print("RMSE (kg):", rmse)
```

Interpretasi: - MAE adalah rata-rata besar kesalahan absolut dalam kg. -
RMSE juga dalam kg, tetapi memberi penalti lebih besar pada kesalahan
yang besar. - Semakin kecil MAE dan RMSE, semakin dekat prediksi dengan
target pada data uji.

Bandingkan hasil model dengan baseline `rata2_hari_sama_4mg_kg`. Model
sebaiknya mengungguli baseline pada periode uji sebelum dipertimbangkan
untuk menggantikan komponen perkiraan pemakaian pada sistem rekomendasi.

### 12.4 Prediksi tidak boleh negatif

Pemakaian bahan tidak mungkin bernilai negatif. Jika model regresi
menghasilkan prediksi negatif, aturan pascaproses dapat membatasi hasil
minimum menjadi nol:

``` python
prediksi = np.maximum(prediksi, 0)
```

Catat aturan ini dalam dokumentasi evaluasi agar hasil model dapat
direproduksi.

## 13. Panduan penggunaan saat prediksi harian / integrasi API

Saat sistem digunakan untuk memprediksi pemakaian hari H:

1.  Ambil histori penjualan dan pemakaian bahan yang tersedia sampai
    H−1.
2.  Hitung fitur lag dan rolling dengan definisi yang sama seperti
    notebook.
3.  Bentuk fitur kalender untuk tanggal H.
4.  Sertakan identitas bahan dan atribut statis bahan.
5.  Jalankan preprocessing yang sama dengan preprocessing saat
    pelatihan.
6.  Jalankan model untuk memperoleh prediksi pemakaian dalam kg.
7.  Terapkan batas minimum nol jika diperlukan.
8.  Kirim prediksi ke modul rekomendasi persediaan.
9.  Simpan tanggal prediksi, bahan, nilai prediksi, versi model, dan
    sumber data agar hasil dapat diaudit.

Jangan menghitung fitur lag menggunakan pemakaian pada hari H karena
nilai tersebut belum diketahui saat prediksi dibuat.

## 14. Pemeriksaan kualitas sebelum dataset digunakan

Gunakan daftar periksa berikut setiap kali dataset diperbarui:

-   [ ] Notebook 01 selesai dijalankan tanpa error.
-   [ ] File input dan output berada pada folder yang benar.
-   [ ] Tanggal terbaca sebagai tanggal, bukan teks.
-   [ ] Satuan pemakaian konsisten dalam kg.
-   [ ] Tidak ada duplikasi kunci `(tanggal, bahan)` pada dataset model.
-   [ ] Tidak ada target negatif.
-   [ ] Fitur dan target tidak memiliki nilai kosong.
-   [ ] Semua fitur historis hanya menggunakan data sampai H−1.
-   [ ] Tanggal latih lebih awal daripada tanggal uji.
-   [ ] Tidak ada baris yang sama pada train dan test.
-   [ ] Ambang label klasifikasi dihitung dari data latih saja.
-   [ ] Preprocessing model di-fit hanya pada data latih.
-   [ ] Hasil model dibandingkan dengan baseline.
-   [ ] Sumber data diberi label `simulasi` atau `asli` secara benar.

## 15. Catatan pemeriksaan dan hal yang perlu diperhatikan

### 15.1 Pencegahan kebocoran data pada fitur proporsi menu

Pada versi notebook penyediaan data yang diperiksa, `porsi_rel` dihitung
dari seluruh data penjualan:

``` python
porsi_rel = (
    penjualan.groupby("menu")["jumlah_porsi"].sum()
    / penjualan["jumlah_porsi"].sum()
)
```

Karena data tersebut mencakup periode uji, fitur
`kebutuhan_per_porsi_kg` berpotensi menggunakan informasi dari periode
November. Untuk menghindari kebocoran, hitung proporsi menu hanya dari
data sebelum atau sampai akhir periode latih, kemudian gunakan proporsi
tersebut untuk membentuk fitur.

Contoh perbaikan:

``` python
penjualan_latih = penjualan[
    penjualan["tanggal"] <= AKHIR_LATIH
].copy()

porsi_rel = (
    penjualan_latih.groupby("menu")["jumlah_porsi"].sum()
    / penjualan_latih["jumlah_porsi"].sum()
)
```

Setelah mengubah sel tersebut, jalankan ulang notebook 02 dari atas dan
periksa kembali seluruh hasil validasi.

### 15.2 Target dan keterbatasan data simulasi

Target model berasal dari `terpakai_kg` pada `stok_harian.csv`. Dalam
pemeriksaan data yang dibahas pada proses pengembangan, seluruh 4.103
catatan `Terpakai` memiliki jumlah yang sama dengan kebutuhan resep.
Kondisi ini menunjukkan bahwa data pemakaian sangat terkait dengan
perhitungan resep.

Implikasinya: - model mempelajari pola dari data simulasi yang
tersedia; - performa evaluasi belum membuktikan kemampuan pada data
operasional nyata; - variasi pemakaian aktual, susut persiapan,
kesalahan pencatatan, dan pemborosan perlu diukur dengan pencatatan
independen saat sistem diterapkan; - hasil prototipe perlu diuji ulang
setelah tersedia data asli.

### 15.3 Data asli di masa depan

Saat data operasional tersedia: 1. gunakan skema kolom yang konsisten;
2. pertahankan satuan dan definisi target; 3. ganti label `jenis_data`
menjadi `asli` untuk baris yang benar-benar berasal dari aplikasi; 4.
jangan mencampur simulasi dan data asli tanpa penanda sumber; 5.
evaluasi ulang distribusi fitur, kualitas data, baseline, dan performa
model; 6. dokumentasikan perubahan definisi kolom atau proses
pencatatan.

## 16. Glosarium

  -----------------------------------------------------------------------
  Istilah                             Penjelasan
  ----------------------------------- -----------------------------------
  Data mentah                         Data sebelum proses pembersihan.

  Data bersih                         Data yang telah distandardisasi dan
                                      diperiksa.

  Mutasi stok                         Pergerakan stok masuk atau keluar.

  Stok harian                         Rekap posisi dan pergerakan stok
                                      per bahan per tanggal.

  Feature engineering                 Proses membentuk fitur yang dapat
                                      digunakan model.

  Fitur                               Variabel masukan model.

  Target/label                        Nilai yang ingin diprediksi model.

  Lag                                 Nilai historis pada beberapa
                                      periode sebelumnya.

  Rolling mean                        Rata-rata bergerak pada jendela
                                      waktu tertentu.

  Data latih                          Data untuk mempelajari parameter
                                      model.

  Data uji                            Data terpisah untuk mengukur
                                      performa model.

  Data leakage                        Informasi yang seharusnya belum
                                      tersedia saat prediksi ikut masuk
                                      ke fitur atau proses pelatihan.

  MAE                                 Rata-rata kesalahan absolut
                                      prediksi.

  RMSE                                Akar rata-rata kuadrat kesalahan
                                      prediksi.

  Baseline                            Metode pembanding sederhana yang
                                      harus dikalahkan model.

  One-hot encoding                    Mengubah kategori menjadi beberapa
                                      kolom indikator numerik.

  Simulasi/dummy                      Data buatan untuk menguji metode
                                      dan prototipe.
  -----------------------------------------------------------------------

## 17. Ringkasan untuk pengguna

-   Jalankan notebook 01 terlebih dahulu untuk menghasilkan data bersih
    dan stok harian.
-   Jalankan notebook 02 untuk membentuk fitur, target, serta file train
    dan test.
-   Gunakan `train.csv` untuk melatih model dan `test.csv` untuk
    evaluasi.
-   Gunakan `kamus_data_model.csv` untuk memahami setiap kolom.
-   Jangan memasukkan kolom identitas atau target ke dalam fitur.
-   Pertahankan urutan waktu dan hindari data leakage.
-   Bandingkan MAE/RMSE model dengan baseline.
-   Perlakukan seluruh hasil saat ini sebagai evaluasi prototipe
    berbasis data simulasi.

------------------------------------------------------------------------

**Dokumen ini mengikuti struktur dan nama kolom pada notebook proyek
yang diperiksa.** Jika kode, periode data, nama fitur, atau skema CSV
berubah, perbarui guidebook ini agar tetap sesuai dengan implementasi
terbaru.