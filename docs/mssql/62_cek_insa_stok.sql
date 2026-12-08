/* ============================================================================
   62_cek_insa_stok.sql · CEK SAJA (tidak mengubah data). Jalankan di SSMS, database MARKETING_ANALIS,
   lalu kirim hasil tiap bagian (A s.d. F).
   - A-E: kenapa INSA / INSA-E terhitung 0 (transaksi, sumber, J073 4094, kode salesman vs target)
   - F  : distributor ERP di stok / kapal yang regionnya "Tanpa region" (mis. S006) dan namanya
============================================================================ */
SET NOCOUNT ON;

-- A. kode ERP dan sumber transaksi INSA / INSA-E
SELECT d.dist_code, d.dist_name, d.kode_erp, s.sumber, s.mulai, s.j073_kode, s.pola_salesman
FROM dbo.distributor d LEFT JOIN sementrack.transaksi_sumber s ON s.dist_code = d.dist_code
WHERE d.dist_code IN (N'INSA', N'INSA-E');

-- B. transaksi INSA / INSA-E 2026 per bulan (setelah 61)
SELECT t.dist_code, MONTH(t.do_date) AS bulan, COUNT(*) AS baris, CAST(SUM(CASE WHEN t.product_code IN (N'RJW003', N'CMT002') THEN t.order_qty / 20.0 WHEN t.product_code IN (N'RJW004', N'CMT001', N'CWC001') THEN t.order_qty / 25.0 ELSE 0 END) AS decimal(20,1)) AS ton,
       COUNT(DISTINCT t.customer_code) AS toko, COUNT(DISTINCT t.salesman_code) AS salesman
FROM dbo.transaksi t WHERE t.dist_code IN (N'INSA', N'INSA-E') AND t.do_date >= '20260101'
GROUP BY t.dist_code, MONTH(t.do_date) ORDER BY bulan, t.dist_code;

-- C. J073 kode 4094 / 4094E per bulan (retail, 5 produk): ada datanya atau tidak
SELECT j.dist_code, MONTH(j.do_date) AS bulan, COUNT(*) AS baris,
       SUM(CASE WHEN e.cust_code IS NOT NULL THEN 1 ELSE 0 END) AS baris_toko_insa_e,
       COUNT(DISTINCT j.salesman_code) AS salesman
FROM sementrack.sellout_j073 j
LEFT JOIN (SELECT DISTINCT cust_code FROM dbo.toko WHERE dist_code = N'INSA-E') e ON e.cust_code = j.customer_code
WHERE j.dist_code IN (N'4094', N'4094E') AND j.do_date >= '20260101' AND j.cust_group IS NULL
GROUP BY j.dist_code, MONTH(j.do_date) ORDER BY bulan, j.dist_code;

-- D. toko di master per pemilik (INSA / INSA-E)
SELECT t.dist_code, COUNT(*) AS toko FROM dbo.toko t WHERE t.dist_code IN (N'INSA', N'INSA-E') GROUP BY t.dist_code;

-- E. Tim Sales: kode salesman di target (bulan terakhir) vs kode di transaksi bulan itu
WITH tg AS (
  SELECT area AS dist_code, kode, MAX(nama) AS nama FROM sementrack.target
  WHERE jenis = N'salesman' AND area IN (N'INSA', N'INSA-E')
    AND tahun * 100 + bulan = (SELECT MAX(tahun * 100 + bulan) FROM sementrack.target WHERE jenis = N'salesman' AND area IN (N'INSA', N'INSA-E'))
  GROUP BY area, kode
), tr AS (
  SELECT t.dist_code, t.salesman_code, CAST(SUM(CASE WHEN t.product_code IN (N'RJW003', N'CMT002') THEN t.order_qty / 20.0 WHEN t.product_code IN (N'RJW004', N'CMT001', N'CWC001') THEN t.order_qty / 25.0 ELSE 0 END) AS decimal(20,1)) AS ton
  FROM dbo.transaksi t
  WHERE t.dist_code IN (N'INSA', N'INSA-E')
    AND YEAR(t.do_date) * 100 + MONTH(t.do_date) = (SELECT MAX(tahun * 100 + bulan) FROM sementrack.target WHERE jenis = N'salesman' AND area IN (N'INSA', N'INSA-E'))
  GROUP BY t.dist_code, t.salesman_code
)
SELECT COALESCE(tg.dist_code, tr.dist_code) AS dist_code, tg.kode AS kode_target, tg.nama, tr.salesman_code AS kode_transaksi, tr.ton
FROM tg FULL JOIN tr ON tr.salesman_code = tg.kode
ORDER BY COALESCE(tg.dist_code, tr.dist_code), tg.nama;

-- F. stok / kapal dengan kode distributor ERP yang tidak punya gudang terdaftar (region kosong) + nama dari peta Sell Out
SELECT x.sumber, x.dist_code, p.nama AS nama_peta_sell_out, p.region AS region_peta_sell_out, x.baris
FROM (
  SELECT N'kapal' AS sumber, dist_code, COUNT(*) AS baris FROM sementrack.v_kapal WHERE region = N'Tanpa region' GROUP BY dist_code
  UNION ALL
  SELECT N'riwayat kapal', dist_code, COUNT(*) FROM sementrack.v_kapal_riwayat WHERE region = N'Tanpa region' GROUP BY dist_code
  UNION ALL
  SELECT N'stok gudang', g.dist_code, COUNT(*) FROM sementrack.stock_gudang g
  WHERE NOT EXISTS (SELECT 1 FROM sementrack.stock_daerah d WHERE d.daerah = g.daerah) GROUP BY g.dist_code
) x
OUTER APPLY (SELECT TOP (1) pp.nama, pp.region FROM sementrack.sellout_bnn_peta pp
             WHERE UPPER(LTRIM(RTRIM(LEFT(pp.erp_kode, CHARINDEX(N' - ', pp.erp_kode + N' - ') - 1)))) = UPPER(x.dist_code)) p
ORDER BY x.dist_code, x.sumber;
