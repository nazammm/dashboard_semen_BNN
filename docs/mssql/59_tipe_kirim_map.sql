/* 59_tipe_kirim_map.sql — lengkapi pemetaan kode tipe kirim J073 (kata pertama Delivery Type) -> nama tipe di daftar harga ERP.
   Sebelumnya hanya FF, FT, FTK1, LG, LK, sehingga DO dengan kode lain (mis. FS Franco Silo 6984, Way Kanan) tidak pernah dicarikan tarifnya
   dan tampil "-". Semua padanan di bawah dibaca dari kolom "Cara Pengiriman" di layar DO ERP (Inquiry DO & SJ), 7 Des 2026:
     FS 6984 DO 2624273, LC 6984 DO 2614891, LK1 4094 DO 2603606, LP 6984 DO 2625155, LD 9757 DO 2605066, LGP 1001P DO 2612055,
     FP 9757 DO 2600285, FD 6981 DO 2618393, FTP 1001P DO 2600244, FK 1001P DO 2607601, FOB 6987 DO 2600495, CIFK 4403 DO S2500072, FASC 9757 DO S2600010, KL 6980 DO 2611832.
   Tipe yang namanya diawali LOCO otomatis dihitung ambil sendiri (ongkir 0). CIF/FAS (penjualan subdist) dan KL (klaim) tidak ada di
   daftar harga, jadi tetap tanpa tarif. View tidak perlu dijalankan ulang: pemetaan dibaca langsung oleh view. Aman diulang. */
SET NOCOUNT ON;
MERGE sementrack.harga_tipe_map AS t
USING (VALUES
  (N'FS',   N'FRANCO SILO',              N'kirim langsung dari silo'),
  (N'FP',   N'FRANCO PABRIK',            N'kirim langsung dari pabrik'),
  (N'FD',   N'FRANCO DERMAGA',           N'kirim dari dermaga'),
  (N'FTP',  N'FRANCO TRUK PALET',        N'kirim tanpa bongkar, palet'),
  (N'FK',   N'FRANCO KAPAL',             N'kirim tanpa bongkar dari kapal'),
  (N'FOB',  N'FREE ON BOARD',            N'kirim dibongkar ke kapal'),
  (N'LC',   N'LOCO GUDANG CILEGON',      N'ambil di gudang Cilegon'),
  (N'LK1',  N'LOCO - 1 KONTAINER',       N'ambil sendiri, 1 kontainer'),
  (N'LP',   N'LOCO PABRIK',              N'ambil di pabrik'),
  (N'LD',   N'LOCO DERMAGA',             N'ambil di dermaga'),
  (N'LGP',  N'LOCO GUDANG PALET',        N'ambil di gudang, palet (tidak ada di daftar harga)'),
  (N'CIFK', N'CIF KAPAL',                N'subdist, kirim langsung dari kapal (tidak ada di daftar harga)'),
  (N'FASC', N'FAS CONTAINER',            N'subdist, FAS kontainer (tidak ada di daftar harga)')
) AS s (kode, delivery_type, catatan)
ON t.kode = s.kode
WHEN MATCHED AND t.delivery_type <> s.delivery_type THEN UPDATE SET delivery_type = s.delivery_type, catatan = s.catatan
WHEN NOT MATCHED THEN INSERT (kode, delivery_type, catatan) VALUES (s.kode, s.delivery_type, s.catatan);
GO
/* Cek: semua kode di J073 2026 dan apakah sudah terpetakan + punya baris di daftar harga */
SELECT k.kode, m.delivery_type, CASE WHEN EXISTS (SELECT 1 FROM sementrack.harga_kirim h WHERE h.delivery_type = m.delivery_type)
                                       OR m.delivery_type = N'LOCO GUDANG' THEN N'ada' ELSE N'-' END AS di_daftar_harga,
       COUNT(*) AS baris_j073
FROM (SELECT UPPER(LEFT(LTRIM(delivery_type), CHARINDEX(N' ', LTRIM(delivery_type) + N' ') - 1)) AS kode
      FROM sementrack.sellout_j073 WHERE do_date >= '2026-01-01' AND delivery_type IS NOT NULL) k
LEFT JOIN sementrack.harga_tipe_map m ON m.kode = k.kode
GROUP BY k.kode, m.delivery_type ORDER BY COUNT(*) DESC;
