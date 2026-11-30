/* 28_sellout_tiro.sql — sell out subdist langsung dari TIRO (jalankan setelah 27).
   Subdist yang membeli langsung ke pabrik tercatat di TIRO sebagai distributor sendiri
   (7392 CAHAYA BARU + 7393 KENCANA = Belitung, 7395 JAYA ABADI PERKASA = JAN).
   Tonase per bulan tanggal order sama dengan DO FAS korin, tetapi masuk harian lewat Sell In BNN,
   jadi Belitung dan JAN tidak perlu ditempel dari korin lagi.
   Aman dijalankan ulang. */
SET NOCOUNT ON;
GO
IF COL_LENGTH(N'sementrack.sellout_bnn_peta', N'tiro_kode') IS NULL
  ALTER TABLE sementrack.sellout_bnn_peta ADD tiro_kode nvarchar(max) NULL
    CONSTRAINT CK_sellout_bnn_peta_tiro_kode_json CHECK (tiro_kode IS NULL OR ISJSON(tiro_kode) = 1);
GO

CREATE OR ALTER VIEW sementrack.v_sellout_bnn_peta AS
SELECT p.id, p.urutan, p.region, p.nama, p.target_region, p.target_key, p.dofas_kode, p.dofas_tipe, p.erp_kode, p.j073,
       CONCAT_WS(N' + ',
         CASE p.j028_mode
           WHEN N'penuh' THEN N'J028 ' + p.j028_dist
           WHEN N'tanpa' THEN N'J028 ' + p.j028_dist + N' tanpa ' + jc.daftar
           WHEN N'hanya' THEN N'J028 ' + p.j028_dist + N' cust ' + jc.daftar END,
         CASE WHEN p.dofas_kode IS NOT NULL THEN N'DO FAS ' + ISNULL(dk.daftar, N'') + ISNULL(N' (' + p.dofas_tipe + N')', N'') END,
         CASE WHEN p.tiro_kode IS NOT NULL THEN N'TIRO ' + ISNULL(tk.daftar, N'') + N' (tgl order)' END,
         CASE WHEN p.erp_kode IS NOT NULL THEN N'Sub ERP ' + p.erp_kode END,
         CASE WHEN p.j073 = 1 THEN ISNULL(ja.daftar, N'J073') END
       ) AS sumber,
       CASE WHEN EXISTS (SELECT 1 FROM sementrack.subdist_customer s WHERE s.subdist = p.nama) THEN N'subdist'
            WHEN p.j073 = 1 OR p.j028_mode IN (N'penuh', N'tanpa') THEN N'dist'
            ELSE N'subdist' END AS jenis
FROM sementrack.sellout_bnn_peta p
OUTER APPLY (SELECT STRING_AGG(CAST(j.[value] AS nvarchar(200)), N', ') WITHIN GROUP (ORDER BY CAST(j.[key] AS int)) AS daftar
             FROM OPENJSON(p.j028_customers) j) jc
OUTER APPLY (SELECT STRING_AGG(CAST(j.[value] AS nvarchar(200)), N', ') WITHIN GROUP (ORDER BY CAST(j.[key] AS int)) AS daftar
             FROM OPENJSON(p.dofas_kode) j) dk
OUTER APPLY (SELECT STRING_AGG(CAST(j.[value] AS nvarchar(200)), N', ') WITHIN GROUP (ORDER BY CAST(j.[key] AS int)) AS daftar
             FROM OPENJSON(p.tiro_kode) j) tk
OUTER APPLY (SELECT N'J073 ' + STRING_AGG(
                      a.dist_code + ISNULL(N' gudang ' + a.gudang, N'') + ISNULL(N' cust ' + a.customer_code, N'')
                      + ISNULL(N' DO di J028 ' + a.do_j028, N'')
                      + CASE WHEN a.gudang IS NULL AND a.customer_code IS NULL AND a.do_j028 IS NULL THEN N' sisanya' ELSE N'' END,
                      N', ') WITHIN GROUP (ORDER BY a.urutan) AS daftar
             FROM sementrack.sellout_j073_aturan a WHERE a.peta_id = p.id) ja;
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
GROUP BY p.id, YEAR(o.tgl), MONTH(o.tgl), o.tipe;
GO

UPDATE sementrack.sellout_bnn_peta SET tiro_kode = N'["7392","7393"]', dofas_kode = NULL WHERE region = N'Babel' AND nama = N'Belitung';
UPDATE sementrack.sellout_bnn_peta SET tiro_kode = N'["7395"]', dofas_kode = NULL WHERE region = N'Babel' AND nama = N'JAN';
GO
