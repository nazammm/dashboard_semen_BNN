/* 41_sellout_tiro_os.sql — Belitung (7392 CB + 7393 KB) dan JAN dari TIRO = ton ORDER per bulan tanggal order,
   sama dengan Rekap DO Harian admin BNN. Sebelumnya hanya ton yang sudah dikirim (Sell In TIRO), jadi order akhir bulan
   yang belum / baru sebagian dikirim belum terhitung (Okt 2026: STR 1.248 vs Rekap 1.448, RJW 1.336 vs 1.432).
   Sekarang order yang masih ada di OS DO TIRO terakhir dihitung penuh (ton order); sisanya dari Sell In. Jalankan setelah 28 (dan 35). Aman diulang.
   Kalau 28_sellout_tiro.sql dijalankan ulang, jalankan file ini lagi. */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW sementrack.v_sellout_bnn_monthly_dasar AS
WITH subc AS (   -- semua customer yang disebut di peta (mode tanpa / hanya)
  SELECT DISTINCT j.v AS cc
  FROM sementrack.sellout_bnn_peta p
  CROSS APPLY OPENJSON(p.j028_customers) WITH (v nvarchar(200) '$') j
), trx AS (
  SELECT YEAR(t.do_date) AS tahun, MONTH(t.do_date) AS bulan, t.dist_code, s.cc, k.tipe,
         SUM(dbo.calc_tonase(t.product_code, t.order_qty)) AS ton
  FROM dbo.transaksi t
  LEFT JOIN subc s ON s.cc = t.customer_code
  CROSS APPLY (SELECT CASE WHEN t.product_code LIKE N'RJW%' THEN N'RJW' WHEN t.product_code LIKE N'CWC%' THEN N'CWC' ELSE N'STR' END AS tipe) k
  WHERE t.do_date >= DATEFROMPARTS(YEAR(GETDATE()) - 1, 1, 1)
    AND t.dist_code IN (SELECT j028_dist FROM sementrack.sellout_bnn_peta WHERE j028_dist IS NOT NULL)
  GROUP BY YEAR(t.do_date), MONTH(t.do_date), t.dist_code, s.cc, k.tipe
)
SELECT p.id AS peta_id, x.tahun, x.bulan, x.tipe, SUM(x.ton) AS ton, N'J028' AS sumber
FROM sementrack.sellout_bnn_peta p
JOIN trx x ON x.dist_code = p.j028_dist
 AND (p.j028_mode = N'penuh'
   OR (p.j028_mode = N'tanpa' AND (x.cc IS NULL OR NOT EXISTS (SELECT 1 FROM OPENJSON(p.j028_customers) WITH (v nvarchar(200) '$') j WHERE j.v = x.cc)))
   OR (p.j028_mode = N'hanya' AND EXISTS (SELECT 1 FROM OPENJSON(p.j028_customers) WITH (v nvarchar(200) '$') j WHERE j.v = x.cc)))
GROUP BY p.id, x.tahun, x.bulan, x.tipe
UNION ALL
SELECT p.id, d.tahun, d.bulan, d.tipe, SUM(d.ton), N'DO FAS'
FROM sementrack.sellout_bnn_peta p
JOIN sementrack.sellout_dofas d
  ON EXISTS (SELECT 1 FROM OPENJSON(p.dofas_kode) WITH (v nvarchar(200) '$') j WHERE j.v = UPPER(TRIM(d.distributor)))
 AND (p.dofas_tipe IS NULL OR d.tipe = p.dofas_tipe)
GROUP BY p.id, d.tahun, d.bulan, d.tipe
UNION ALL
SELECT p.id, e.tahun, e.bulan, e.tipe, SUM(e.ton), N'Sub ERP'
FROM sementrack.sellout_bnn_peta p
JOIN sementrack.sellout_erp e ON e.kode = p.erp_kode
GROUP BY p.id, e.tahun, e.bulan, e.tipe
UNION ALL
SELECT b.peta_id, b.tahun, b.bulan, b.tipe, SUM(b.ton), N'J073'
FROM sementrack.v_sellout_j073_baris b
WHERE b.asal = N'J073' AND b.peta_id IS NOT NULL
GROUP BY b.peta_id, b.tahun, b.bulan, b.tipe
UNION ALL
SELECT p.id, YEAR(o.tgl), MONTH(o.tgl), o.tipe, SUM(o.ton), N'TIRO'
FROM sementrack.sellout_bnn_peta p
CROSS APPLY OPENJSON(p.tiro_kode) WITH (v nvarchar(20) '$') k
JOIN sementrack.sellin_bnn s ON s.distributor LIKE k.v + N' - %'
CROSS APPLY (SELECT ISNULL(s.tanggal_order, s.tanggal) AS tgl, s.ton,
                    CASE WHEN s.tipe_produk LIKE N'%RAJAWALI%' THEN N'RJW' WHEN s.tipe_produk LIKE N'%WHITE%' THEN N'CWC' ELSE N'STR' END AS tipe) o
WHERE p.tiro_kode IS NOT NULL AND o.tgl >= DATEFROMPARTS(YEAR(GETDATE()) - 1, 1, 1)
  -- order yang masih ada di OS DO dihitung penuh dari OS (bawah), supaya tidak dobel apa pun tanggal datanya
  AND NOT EXISTS (SELECT 1 FROM sementrack.v_outstanding_do x WHERE x.order_no = s.order_no AND x.distributor = s.distributor)
GROUP BY p.id, YEAR(o.tgl), MONTH(o.tgl), o.tipe
UNION ALL
-- order TIRO subdist yang belum (selesai) dikirim: ton order penuh dari OS DO terakhir, di bulan tanggal order (sama dengan Rekap DO Harian)
SELECT p.id, YEAR(o.tanggal_order), MONTH(o.tanggal_order), o.semen, SUM(o.order_ton), N'TIRO OS'
FROM sementrack.sellout_bnn_peta p
CROSS APPLY OPENJSON(p.tiro_kode) WITH (v nvarchar(20) '$') k
JOIN sementrack.v_outstanding_do o ON o.distributor LIKE k.v + N' - %'
WHERE p.tiro_kode IS NOT NULL AND o.tanggal_order >= DATEFROMPARTS(YEAR(GETDATE()) - 1, 1, 1) AND o.sisa_ton > 0
GROUP BY p.id, YEAR(o.tanggal_order), MONTH(o.tanggal_order), o.semen;
GO
