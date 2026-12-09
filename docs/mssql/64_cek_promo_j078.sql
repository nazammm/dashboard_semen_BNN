/* ============================================================================
   64_cek_promo_j078.sql · CEK SAJA (tidak mengubah data). Semua distributor, semua bulan yang sudah di-upload.
   Apakah baris promo J078 (sementrack.promo_do) bisa dipastikan milik produk yang mana, dan cocok dengan J073.
   Jalankan di SSMS, database MARKETING_ANALIS, lalu kirim hasil A sampai E.
============================================================================ */
SET NOCOUNT ON;

-- A. per distributor: jumlah DO semen, DO dengan >1 baris produk semen, DO semen + non-semen, baris promo tanpa produk
WITH d AS (
  SELECT dist_code, do_no,
         SUM(CASE WHEN jenis = N'produk' AND (product_code LIKE N'CMT[0-9]%' OR product_code LIKE N'RJW[0-9]%' OR product_code LIKE N'CWC[0-9]%') THEN 1 ELSE 0 END) AS produk_semen,
         SUM(CASE WHEN jenis = N'produk' AND NOT (product_code LIKE N'CMT[0-9]%' OR product_code LIKE N'RJW[0-9]%' OR product_code LIKE N'CWC[0-9]%') THEN 1 ELSE 0 END) AS produk_lain,
         SUM(CASE WHEN jenis <> N'produk' AND product_code IS NULL THEN 1 ELSE 0 END) AS promo_tanpa_produk
  FROM sementrack.promo_do GROUP BY dist_code, do_no
)
SELECT dist_code,
       SUM(CASE WHEN produk_semen > 0 THEN 1 ELSE 0 END) AS do_semen,
       SUM(CASE WHEN produk_semen > 1 THEN 1 ELSE 0 END) AS do_semen_lebih_1_produk,
       SUM(CASE WHEN produk_semen > 0 AND produk_lain > 0 THEN 1 ELSE 0 END) AS do_semen_campur_non_semen,
       SUM(promo_tanpa_produk) AS baris_promo_tanpa_produk
FROM d GROUP BY dist_code ORDER BY dist_code;

-- B. contoh DO semen yang berisi >1 produk atau campur non-semen (maks 30)
WITH d AS (
  SELECT dist_code, do_no, MIN(do_date) AS do_date,
         STRING_AGG(CASE WHEN jenis = N'produk' THEN product_code END, N', ') AS produk,
         SUM(CASE WHEN jenis = N'produk' AND (product_code LIKE N'CMT[0-9]%' OR product_code LIKE N'RJW[0-9]%' OR product_code LIKE N'CWC[0-9]%') THEN 1 ELSE 0 END) AS produk_semen,
         SUM(CASE WHEN jenis = N'produk' THEN 1 ELSE 0 END) AS produk_semua,
         SUM(CASE WHEN jenis <> N'produk' THEN 1 ELSE 0 END) AS baris_promo
  FROM sementrack.promo_do GROUP BY dist_code, do_no
)
SELECT TOP (30) dist_code, do_no, do_date, produk, baris_promo FROM d
WHERE produk_semen > 0 AND produk_semua > 1 ORDER BY do_date DESC;

-- C. J073 vs J078 per DO semen: potongan langsung J078 (Total Diskon) vs Discount Amount J073, per distributor x bulan
WITH p AS (
  SELECT dist_code, do_no, SUM(CASE WHEN jenis = N'potongan' THEN ISNULL(nilai, 0) ELSE 0 END) AS potongan_j078,
         SUM(CASE WHEN jenis = N'voucher' THEN ISNULL(nilai, 0) ELSE 0 END) AS voucher_j078
  FROM sementrack.promo_do GROUP BY dist_code, do_no
), j AS (
  SELECT x.dist_code AS kode_erp, x.do_no, MIN(x.do_date) AS do_date, SUM(ABS(ISNULL(x.discount_amount, 0))) AS diskon_j073,
         SUM(ABS(ISNULL(x.cash_back_amount, 0))) AS cashback_j073
  FROM sementrack.sellout_j073 x
  WHERE x.product_code LIKE N'CMT[0-9]%' OR x.product_code LIKE N'RJW[0-9]%' OR x.product_code LIKE N'CWC[0-9]%'
  GROUP BY x.dist_code, x.do_no
)
SELECT j.kode_erp AS dist, FORMAT(j.do_date, 'yyyy-MM') AS bulan, COUNT(*) AS do_j073,
       SUM(CASE WHEN p.do_no IS NULL THEN 1 ELSE 0 END) AS tidak_ada_di_j078,
       SUM(CASE WHEN p.do_no IS NOT NULL AND ABS(j.diskon_j073 - p.potongan_j078) >= 1 THEN 1 ELSE 0 END) AS potongan_beda,
       CAST(SUM(j.diskon_j073) AS decimal(20,0)) AS diskon_j073, CAST(SUM(ISNULL(p.potongan_j078, 0)) AS decimal(20,0)) AS potongan_j078,
       CAST(SUM(j.cashback_j073) AS decimal(20,0)) AS cashback_j073, CAST(SUM(ISNULL(p.voucher_j078, 0)) AS decimal(20,0)) AS voucher_j078
FROM j LEFT JOIN p ON p.dist_code = j.kode_erp AND p.do_no = j.do_no
WHERE j.do_date >= '20260101'
GROUP BY j.kode_erp, FORMAT(j.do_date, 'yyyy-MM') ORDER BY j.kode_erp, bulan;

-- D. contoh DO dengan potongan J073 ≠ J078 (maks 30)
WITH p AS (
  SELECT dist_code, do_no, SUM(CASE WHEN jenis = N'potongan' THEN ISNULL(nilai, 0) ELSE 0 END) AS potongan_j078, COUNT(*) AS baris_j078
  FROM sementrack.promo_do GROUP BY dist_code, do_no
), j AS (
  SELECT x.dist_code, x.do_no, MIN(x.do_date) AS do_date, STRING_AGG(x.product_code, N', ') AS produk, SUM(ABS(ISNULL(x.discount_amount, 0))) AS diskon_j073
  FROM sementrack.sellout_j073 x
  WHERE x.product_code LIKE N'CMT[0-9]%' OR x.product_code LIKE N'RJW[0-9]%' OR x.product_code LIKE N'CWC[0-9]%'
  GROUP BY x.dist_code, x.do_no
)
SELECT TOP (30) j.dist_code, j.do_no, j.do_date, j.produk, CAST(j.diskon_j073 AS decimal(20,0)) AS diskon_j073, CAST(p.potongan_j078 AS decimal(20,0)) AS potongan_j078, p.baris_j078
FROM j JOIN p ON p.dist_code = j.dist_code AND p.do_no = j.do_no
WHERE j.do_date >= '20260101' AND ABS(j.diskon_j073 - p.potongan_j078) >= 1
ORDER BY j.do_date DESC;

-- E. segmen: DO semen J078 proyek vs retail, dan apakah sama dengan cust group J073
WITH p AS (SELECT dist_code, do_no, MAX(ISNULL(segmen, N'RETAIL')) AS seg78 FROM sementrack.promo_do GROUP BY dist_code, do_no),
     j AS (SELECT dist_code, do_no, MAX(CASE WHEN cust_group IS NULL THEN N'RETAIL' ELSE N'PROYEK' END) AS seg73 FROM sementrack.sellout_j073
           WHERE product_code LIKE N'CMT[0-9]%' OR product_code LIKE N'RJW[0-9]%' OR product_code LIKE N'CWC[0-9]%' GROUP BY dist_code, do_no)
SELECT p.seg78, j.seg73, COUNT(*) AS do_n FROM p JOIN j ON j.dist_code = p.dist_code AND j.do_no = p.do_no GROUP BY p.seg78, j.seg73;
