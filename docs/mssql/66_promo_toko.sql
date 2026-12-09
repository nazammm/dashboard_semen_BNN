/* 66_promo_toko.sql — promo per toko dari J078 (sementrack.promo_do, 25_efektivitas.sql), untuk halaman Promo:
   - promo ITP  : nama promo memuat kode program ITP (TRPL-NSUM-a, RJLOY-RISL, TRPLLK-MUBA, ...) = promo dari ITP yang diklaim ke ITP
   - promo lain : potongan / voucher tanpa kode program (biaya distributor sendiri)
   v_promo_toko: bulan x distributor x jenis x promo x toko x produk: DO, zak, ton, biaya; kabupaten toko dari J073.
   Pembagian ITP / lain dilakukan di web dari nama promo. Jalankan setelah 25 dan 48. Aman diulang. */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW sementrack.v_promo_toko AS
WITH kb AS (   -- kabupaten toko (J073 2026)
  SELECT j.dist_code, j.customer_code, MAX(NULLIF(TRIM(j.kabupaten), N'')) AS kabupaten
  FROM sementrack.sellout_j073 j
  WHERE j.do_date >= '20260101'
  GROUP BY j.dist_code, j.customer_code
)
SELECT p.dist_code, DATEFROMPARTS(YEAR(p.do_date), MONTH(p.do_date), 1) AS periode, ISNULL(p.segmen, N'RETAIL') AS segmen, p.jenis,
       ISNULL(p.promo, N'(tanpa nama)') AS promo, ISNULL(p.cust_code, N'') AS cust_code, MAX(p.cust_name) AS cust_name, MAX(p.cust_tiro) AS cust_tiro,
       MAX(kb.kabupaten) AS kabupaten, ISNULL(p.product_code, N'') AS product_code, MAX(p.product_name) AS product_name, k.kg,
       COUNT(DISTINCT p.do_no) AS do_n, CAST(SUM(ISNULL(p.qty, 0)) AS decimal(20,3)) AS zak, CAST(SUM(p.ton) AS decimal(20,3)) AS ton,
       CAST(SUM(ISNULL(p.nilai, 0)) AS decimal(20,2)) AS biaya
FROM sementrack.promo_do p
CROSS APPLY (SELECT CASE WHEN p.product_name LIKE N'%40%KG%' THEN 40 WHEN p.product_name LIKE N'%50%KG%' THEN 50 END AS kg) k
LEFT JOIN kb ON kb.dist_code = p.dist_code AND kb.customer_code = p.cust_code
WHERE p.jenis IN (N'potongan', N'voucher') AND p.ton > 0
GROUP BY p.dist_code, DATEFROMPARTS(YEAR(p.do_date), MONTH(p.do_date), 1), ISNULL(p.segmen, N'RETAIL'), p.jenis, ISNULL(p.promo, N'(tanpa nama)'),
         ISNULL(p.cust_code, N''), ISNULL(p.product_code, N''), k.kg;
GO
-- cek: Okt 2026 per distributor, promo berkode (ITP) vs lain
SELECT dist_code, CASE WHEN promo LIKE N'%TR%-%' OR promo LIKE N'%RJ%-%' THEN N'kode program' ELSE N'lain' END AS kelompok,
       COUNT(DISTINCT cust_code) AS toko, CAST(SUM(ton) AS decimal(20,1)) AS ton, CAST(SUM(biaya) AS decimal(20,0)) AS biaya
FROM sementrack.v_promo_toko WHERE periode = '20261001'
GROUP BY dist_code, CASE WHEN promo LIKE N'%TR%-%' OR promo LIKE N'%RJ%-%' THEN N'kode program' ELSE N'lain' END
ORDER BY dist_code, kelompok;
