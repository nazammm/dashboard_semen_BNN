/* 34_kinerja.sql — mempercepat halaman Biaya & Harga (jalankan setelah 22). Aman dijalankan ulang.
   v_ongkos_info: hasil sama dengan versi 22_logistik.sql, tetapi DO lengkap (v_ongkos_do) dan J073 terakhir dihitung
   sekali per distributor x bulan, bukan per perjalanan (sebelumnya bisa puluhan detik). */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW sementrack.v_ongkos_info AS
WITH t AS (
  SELECT t.dist_code, t.periode,
         SUM(CASE WHEN t.ke_gudang = 0 THEN 1 ELSE 0 END) AS trip,
         SUM(CASE WHEN t.ke_gudang = 0 THEN t.ton ELSE 0 END) AS ton,
         SUM(CASE WHEN t.ke_gudang = 0 AND t.biaya > 0 THEN t.ton ELSE 0 END) AS ton_berbiaya,
         SUM(CASE WHEN t.ke_gudang = 0 THEN t.biaya ELSE 0 END) AS biaya,
         SUM(CASE WHEN t.ke_gudang = 1 THEN 1 ELSE 0 END) AS trip_gudang,
         SUM(CASE WHEN t.ke_gudang = 1 THEN t.ton ELSE 0 END) AS ton_gudang,
         SUM(CASE WHEN t.ke_gudang = 1 THEN t.biaya ELSE 0 END) AS biaya_gudang,
         SUM(CASE WHEN t.ke_gudang = 0 AND t.sumber_biaya = N'logistik' THEN t.ton ELSE 0 END) AS ton_biaya_rekap,
         SUM(CASE WHEN t.ke_gudang = 0 AND t.jalur IS NOT NULL THEN t.ton ELSE 0 END) AS ton_rekap,
         SUM(CASE WHEN t.ke_gudang = 0 AND t.dari_erp = 0 THEN t.ton ELSE 0 END) AS ton_tanpa_ordb
  FROM sementrack.v_ongkos_trip t
  WHERE t.ton > 0 AND t.periode >= '20260101'
  GROUP BY t.dist_code, t.periode
), l AS (
  SELECT o.dist_code, o.periode, SUM(o.biaya) AS real_lengkap, SUM(o.ton_kirim) AS ton_lengkap,
         SUM(CASE WHEN o.tagih IS NOT NULL THEN o.tagih END) AS tagih_lengkap, SUM(CASE WHEN o.tagih IS NOT NULL THEN o.ton_kirim END) AS ton_tagih
  FROM sementrack.v_ongkos_do o
  WHERE o.trip_tanpa_biaya = 0 AND o.periode >= '20260101'
  GROUP BY o.dist_code, o.periode
), j AS (
  SELECT dist_code, MAX(do_date) AS j073_sampai FROM sementrack.sellout_j073 GROUP BY dist_code
)
SELECT t.dist_code, d.kode, d.nama, t.periode, t.trip, t.ton, t.ton_berbiaya, t.biaya, t.trip_gudang, t.ton_gudang, t.biaya_gudang,
       t.ton_biaya_rekap, t.ton_rekap, t.ton_tanpa_ordb, j.j073_sampai,
       l.real_lengkap, l.ton_lengkap, l.tagih_lengkap, l.ton_tagih
FROM t
JOIN sementrack.v_ongkos_dist d ON d.dist_code = t.dist_code
LEFT JOIN l ON l.dist_code = t.dist_code AND l.periode = t.periode
LEFT JOIN j ON j.dist_code = t.dist_code;
GO
