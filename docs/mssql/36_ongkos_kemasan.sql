/* 36_ongkos_kemasan.sql — ongkos kirim per kemasan yang sebenarnya (zak 40 kg dan zak 50 kg), jalankan setelah 22 dan 34.
   Aman dijalankan ulang.
   v_ongkos_kemasan: per distributor x bulan x zona x tipe kirim x kemasan (kg per zak dari produk J073):
     zak, ton, ongkir yang ditagih ke toko (dari harga kirim per baris DO = per zak sebenarnya; kalau DO tanpa rincian,
     ongkir DO dibagi menurut berat), bayar truk (dibayar per perjalanan, jadi dibagi menurut berat muatan).
   Per zak = jumlah rupiah / jumlah zak kemasan itu, bukan ton x 0,04 / 0,05. */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW sementrack.v_ongkos_kemasan AS
WITH d AS (
  SELECT o.dist_code, o.periode, o.do_no, o.biaya, o.ton_kirim, o.ton_do, o.tagih, UPPER(TRIM(ISNULL(o.zona_kirim, N''))) AS zona, o.tipe_kirim,
         CASE WHEN o.tagih_sumber = N'floor' THEN 1 ELSE 0 END AS is_floor
  FROM sementrack.v_ongkos_do o
  WHERE o.ton_do > 0
), l AS (
  SELECT s.dist_code, s.do_no, s.order_qty, x.ton,
         CAST(ROUND(x.ton * 1000 / s.order_qty, 0) AS int) AS kg,
         CASE WHEN ISNULL(s.harga_kirim, 0) <> 0 OR ISNULL(s.diskon_kirim, 0) <> 0 OR ISNULL(s.tambah_kirim, 0) <> 0
              THEN (ISNULL(s.harga_kirim, 0) - ISNULL(s.diskon_kirim, 0) + ISNULL(s.tambah_kirim, 0)) * s.order_qty END AS tagih_baris   -- tanpa handling
  FROM sementrack.sellout_j073 s
  CROSS APPLY (SELECT sementrack.j073_ton(s.product_code, s.product_name, s.order_qty) AS ton) x
  WHERE s.order_qty > 0 AND x.ton > 0
)
SELECT d.dist_code, d.periode, d.zona, d.tipe_kirim, l.kg AS kemasan_kg,
       COUNT(DISTINCT d.do_no) AS jumlah_do,
       SUM(l.order_qty * d.ton_kirim / d.ton_do) AS zak,
       SUM(l.ton * d.ton_kirim / d.ton_do) AS ton,
       SUM(d.biaya * l.ton / d.ton_do) AS biaya,
       SUM(CASE WHEN d.is_floor = 0 THEN COALESCE(l.tagih_baris * d.ton_kirim / d.ton_do, d.tagih * l.ton / d.ton_do) END) AS tagih,
       SUM(CASE WHEN d.is_floor = 0 AND (l.tagih_baris IS NOT NULL OR d.tagih IS NOT NULL) THEN l.order_qty * d.ton_kirim / d.ton_do END) AS zak_tagih,
       SUM(CASE WHEN d.is_floor = 0 AND l.tagih_baris IS NOT NULL THEN l.order_qty * d.ton_kirim / d.ton_do END) AS zak_rincian
FROM d
JOIN l ON l.dist_code = d.dist_code AND l.do_no = d.do_no
GROUP BY d.dist_code, d.periode, d.zona, d.tipe_kirim, l.kg;
GO
