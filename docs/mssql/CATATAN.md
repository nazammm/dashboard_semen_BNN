# Catatan pindah ke SQL Server

Urutan skrip (jalankan di SSMS, database MARKETING_ANALIS):

| File | Isi | Cek |
|---|---|---|
| 01_tabel.sql | 31 tabel, relasi, aturan isian | jumlah tabel per skema |
| (tools/salin_mssql) | salin data dari PostgreSQL | `node salin.cjs` |
| 02_sellin.sql | Sell In BNN, Outstanding DO | `node salin.cjs --banding sellin` |
| 03_sellout.sql | Sell Out BNN, J073, target | `node salin.cjs --banding sellout` |
| 04_transaksi.sql | Penjualan Toko, Rekap Harian, Tim Sales, toko | `node salin.cjs --banding transaksi` |
| 05_kelola_view.sql | status data, riwayat Kelola Data | `node salin.cjs --banding kelola` |
| 06_upload_transaksi.sql | upload transaksi J028 | `node salin.cjs --uji transaksi` |
| 07_upload_sellin.sql | upload Sell In BNN, Outstanding DO, peta region | `node salin.cjs --uji sellin` |
| 08_kelola_tulis.sql | hapus data, status sinkron, DO FAS, Sub ERP, J073, target | `node salin.cjs --uji kelola` |
| 09_kelola_tabel.sql | Kelola Data → Tabel (edit langsung) | `node salin.cjs --uji tabel` |
| 10_kode_erp.sql | kolom `distributor.kode_erp` untuk upload mentah J028 / J028B | daftar kode di akhir skrip |
| 11_stock.sql | Stock semen: tabel daerah stok + region, upload stok harian, view untuk halaman Stock dan Overview | `SELECT * FROM sementrack.v_stock_info` |
| 12_toko_channel.sql | Penjualan Toko: toko per cara order (offline / online / keduanya) | query cek di akhir skrip |
| 13_tanya_data.sql | Halaman Tanya Data: hak halaman untuk role yang diatur manual (tanpa tabel baru) | hasil SELECT di akhir skrip |
| 14_penjualan_toko_tanpa_subdist.sql | Penjualan Toko dan Tanya Data tanpa subdist: fungsi *_range menyaring subdist, dua view bulanan baru | query cek di akhir skrip |
| 15_salesman_tanpa_target.sql | Tim Sales: salesman yang ada di transaksi tapi belum punya target ikut tampil (status Tanpa target) | query cek di akhir skrip |
| 16_toko_sales_baru.sql | Kelola Data → Toko & sales baru: view toko yang baru order dan salesman baru / tanpa target | query cek di akhir skrip |
| 17_ongkos_kirim.sql | Ongkos Kirim: J073 dengan kolom pengiriman (semua distributor, retail + proyek), tabel ORDB019, view per perjalanan / DO, hak halaman | `SELECT * FROM sementrack.v_ongkos_info` |
| 18_harga_loco.sql | Harga ERP (Price & Promo Simulation) per PT x produk x masa berlaku: LOCO GUDANG di harga_loco, FRANCO dan tipe lain (tarif ongkir per zona) di harga_kirim, pasangan kode tipe J073 di harga_tipe_map; v_outstanding_do_harga + nilai di v_outstanding_do_ringkas. Jalankan lagi setiap kali 02_sellin.sql dijalankan ulang, lalu 20 | `SELECT * FROM sementrack.v_harga_loco_info` |
| 19_ongkos_mulai_2026.sql | Ongkos Kirim dilacak mulai 2026: hapus ORDB019 dan J073 khusus ongkos sebelum 2026 (J073 RETAIL INSA/PKB tetap), tolak upload ORDB019 sebelum 2026 | `SELECT MIN(periode) FROM sementrack.ongkos_kirim` |
| 20_ongkos_insight.sql | Ongkos Kirim: angkutan ke gudang dipisah, status transporter (armada sendiri / truk toko), J073 Product Price, ongkir dibayar toko: rincian J073, lalu tarif resmi per zona (harga_kirim), lalu Product Price − Loco; J073 menyimpan Product Price dan Qty Remains. Jalankan setelah 18; jalankan lagi kalau 17 atau 18 dijalankan ulang, lalu 22 (view Ongkos Kirim ada di 22) | `SELECT tagih_sumber, COUNT(*) FROM sementrack.v_ongkos_do GROUP BY tagih_sumber` |
| 21_os_do_toko.sql | OS DO toko: DO J073 yang belum dikirim (Qty Remains, kolom qty_sisa dari 20) + selisih harga DO vs harga ERP hari ini (harga_loco + harga_kirim) untuk halaman OS DO Toko. Jalankan setelah 18 dan 20 |
| 22_logistik.sql | Rekap logistik distributor (upload di Kelola Data → Ongkos kirim → Rekap logistik): tabel logistik_kirim + logistik_simpan; view Ongkos Kirim (v_ongkos_baris, v_ongkos_trip, v_ongkos_do, v_ongkos_info) pindah ke sini: biaya ORDB019 didahulukan, FOAD yang di ORDB 0 / belum diunduh memakai Jml Harga rekap; jalur (gudang / pelabuhan → toko) dan waktu kirim. Jalankan setelah 20 dan 21; jalankan lagi kalau 17, 18, 19, atau 20 dijalankan ulang | `SELECT sumber_biaya, COUNT(*) FROM sementrack.v_ongkos_trip GROUP BY sumber_biaya` |
| 23_sellin_asal.sql | v_sellin_bnn_daily dapat kolom asal (asal pengiriman): halaman Sell In BNN membagi realisasi per tipe pesanan (gudang / langsung ke toko / project) dan asal kirim (Terminal Palembang, CCY, ...). Definisi sama dengan 02 | `SELECT asal, SUM(ton) FROM sementrack.v_sellin_bnn_daily WHERE region = N'Sumsel' GROUP BY asal` |
| 24_harga_produk.sql | Halaman Harga Produk: v_harga_produk = riwayat harga Loco gudang (harga_loco) + harga kirim per zona (harga_kirim) dengan harga sebelumnya. Jalankan setelah 18 | `SELECT delivery_type, COUNT(*) FROM sementrack.v_harga_produk GROUP BY delivery_type` |
| 25_efektivitas.sql | Halaman Efektivitas Ongkos & Promo: tabel promo_do + promo_simpan (job J078), view v_promo_bulanan, v_promo_efek, v_ongkos_zona, v_isi_truk. Jalankan setelah 22 (22 sekarang juga menyimpan kolom J082: tipe & kapasitas truk). Kalau 22 dijalankan ulang, jalankan 25 lagi | `SELECT kelompok, SUM(trip) FROM sementrack.v_isi_truk GROUP BY kelompok` |
| 26_status_data.sql | Status data (badge & sidebar) ditambah Harga ERP, J082 dan J078. Jalankan setelah 25 | `SELECT * FROM sementrack.v_data_status` |
| 27_stok_erp_kapal.sql | Stok gudang langsung dari ERP (stock_erp, stock_gudang = gudang ERP → daerah, bisa diedit di Kelola Data → Tabel → Gudang ERP stok; stock_erp_simpan) dan barang di kapal (kapal_voyage, kapal_jadwal, kapal_po, kapal_simpan, v_kapal, v_kapal_waktu), status data + Kapal. Jalankan setelah 26 | `SELECT * FROM sementrack.v_kapal` |
| 28_sellout_tiro.sql | Sell out Belitung (TIRO 7392+7393) dan JAN (TIRO 7395) langsung dari Sell In BNN per tanggal order, tidak lagi dari tempelan DO FAS korin (kolom baru sellout_bnn_peta.tiro_kode, sumber "TIRO"). Jalankan setelah 27 | `SELECT nama, sumber FROM sementrack.v_sellout_bnn_peta WHERE sumber LIKE N'%TIRO%'` |
| 29_gudang_peta.sql | Titik gudang (gudang_lokasi, dari daftar logistik; bisa diedit di Kelola Data → Tabel → Lokasi gudang) dan v_stock_peta untuk peta stok di halaman Stok Gudang & Kapal. Jalankan setelah 27 | `SELECT TOP 20 * FROM sementrack.v_stock_peta ORDER BY tanggal DESC` |
| 30_lacak.sql | Lacak Pesanan: v_alur_ringkas (posisi barang per tahap) dan fungsi lacak_cari (cari order TIRO / SDO / plat / PO / kapal / voyage / DO / SJ / kode toko), plus indeks nomor dokumen. Jalankan setelah 29 | `SELECT * FROM sementrack.v_alur_ringkas` |
| 31_peta_alur.sql | Peta alur barang: titik_peta (pabrik, terminal, gudang Indocement, pelabuhan; pelabuhan tujuan masih perkiraan, bisa diedit di Kelola Data → Tabel → Titik peta), v_titik_peta, v_arus_kirim (kiriman pabrik 30 hari), v_gudang_titik. Jalankan setelah 30 | `SELECT * FROM sementrack.v_titik_peta` |
| 32_logistik_hub.sql | Halaman Logistik: v_logistik_hari (kegiatan hari data terakhir: kirim pabrik, DO toko, kirim toko) dan v_vendor_rapor (rapor transporter per bulan dari ORDB019 + J082). Jalankan setelah 31 | `SELECT * FROM sementrack.v_logistik_hari` |
| 33_kapal_riwayat.sql | Riwayat pelayaran per voyage (v_kapal_riwayat): rute, lama muat / berlayar / bongkar, telat dari jadwal, ton PO. Jalankan setelah 27 | `SELECT TOP 20 * FROM sementrack.v_kapal_riwayat` |
| 34_kinerja.sql | v_ongkos_info lebih cepat (agregat sekali per distributor x bulan; hasil sama). Jalankan setelah 22 | `SELECT * FROM sementrack.v_ongkos_info` |

## Untuk tahap 5 (backend)

- Kolom array PostgreSQL disimpan sebagai teks JSON. Backend harus mengubahnya kembali menjadi array
  sebelum dikirim ke halaman: `sellout_bnn_peta.j028_customers`, `sellout_bnn_peta.dofas_kode`
  (juga di `v_sellout_bnn_peta`), `v_target_ringkas.bulan`, `kelola_log.dist_codes`, `tabel_edit.pk/kolom/filter`.
- Fungsi bernama sama dengan argumen berbeda tidak ada di SQL Server:
  `sellin_rule(tipe, distributor, asal, produk)` menjadi `sellin_rule_produk`.
- `public.calc_tonase` menjadi `dbo.calc_tonase`.
- Kolom terhitung (PERSISTED) tidak boleh diisi saat INSERT: `sellin_bnn.ton/mortar`,
  `sellin_po.kg/mortar/semen/jalur/dist_nama`.
- Tanggal `CURRENT_DATE` menjadi tanggal server SQL Server (`GETDATE()`); pastikan jam server benar.
- Materialized view `mv_*` menjadi view biasa (dihitung saat dibaca); `refresh_mv_*` tidak diperlukan lagi.
- `v_cement_targets_ext` dan `v_delivery_ext` tidak dipindah (tabel sumbernya tidak dipakai); hapus dari `AllowedTables`.
- Fungsi `dashboard_*` adalah table-valued function: dipanggil `SELECT * FROM skema.fn(@p1, @p2, ...)` berurutan sesuai
  `AllowedFunctions`, array dikirim sebagai teks JSON. ORDER BY tidak bisa di dalam fungsi, jadi backend menambahkan:
  | Fungsi | Urutan |
  |---|---|
  | dashboard_top_customers_v2, dashboard_top_customers_range | total_qty DESC |
  | dashboard_delivery_type_breakdown(_range), dashboard_product_breakdown_range | total_qty DESC |
  | dashboard_channel_breakdown(_range) | num_do DESC |
  | dashboard_payment_breakdown(_range) | net_amount DESC |
  | dashboard_store_year | [month] |
- `public.transaksi` di query backend menjadi `dbo.transaksi`.
- Prosedur tulis dipanggil `EXEC skema.prosedur @p1, @p2, ...` (berurutan). Pesan untuk pengguna dilempar dengan
  nomor 52023 (PostgreSQL: errcode 22023): tampilkan apa adanya sebagai HTTP 400.
- Mode `--uji <grup>` menjalankan skenario tulis di kedua database di dalam transaksi yang dibatalkan (ROLLBACK).
- salin.cjs mematikan trigger selama menyalin (trigger stamp sellin_region_map tidak mengubah updated_at hasil salinan).
- status_sync_set: jam kosong disimpan 00:00 (PostgreSQL menolak karena kolom wajib terisi).
- tabel_baca / tabel_opsi mengembalikan satu kolom j berisi teks JSON (sama dengan ::text di PostgreSQL).
