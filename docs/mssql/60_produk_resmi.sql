/* ============================================================================
   60_produk_resmi.sql · Dashboard hanya memakai 5 produk: CMT001 (Tiga Roda 40 kg), CMT002 (Tiga Roda 50 kg),
   RJW003 (Rajawali 50 kg), RJW004 (Rajawali 40 kg), CWC001 (semen putih 40 kg).
   Produk lain di J073 (OPC big bag, Type V, PCC jumbo, ...) tidak ikut Sell Out, begitu juga DO proyek / relasi (retail saja).
   Halaman lain disaring di web (baris dengan product_code di luar 5 produk ini, atau segmen / cust group selain RETAIL, tidak dipakai).
   Jalankan di SSMS, database MARKETING_ANALIS. Aman dijalankan ulang.
============================================================================ */

CREATE OR ALTER VIEW sementrack.v_sellout_j073_baris AS
WITH thn AS (SELECT YEAR(CAST(GETDATE() AS date)) AS y),
ada AS (SELECT DISTINCT j.dist_code, DATETRUNC(month, j.do_date) AS bln FROM sementrack.sellout_j073 j),
src AS (
  SELECT N'J073' AS asal, j.dist_code, j.do_date, j.do_no, j.customer_code, j.product_code, j.product_name, j.order_qty,
         j.net_amount, UPPER(TRIM(j.warehouse)) AS gudang
  FROM sementrack.sellout_j073 j
  WHERE j.product_code IN (N'CMT001', N'CMT002', N'RJW003', N'RJW004', N'CWC001')   -- produk resmi saja (60_produk_resmi.sql)
    AND j.cust_group IS NULL                                                         -- retail saja (cust group kosong = RETAIL)
  UNION ALL
  SELECT N'J028', d.dist_code, t.do_date, t.do_no, t.customer_code, t.product_code, NULL, t.order_qty,
         ISNULL(t.net_amount, 0), NULL
  FROM sementrack.sellout_j073_dist d
  JOIN dbo.transaksi t ON t.dist_code = d.j028_dist
  CROSS JOIN thn
  WHERE t.do_date >= DATEFROMPARTS(thn.y - 1, 1, 1) AND t.do_date < DATEFROMPARTS(thn.y, 1, 1)
    AND t.customer_code IS NOT NULL AND TRIM(t.customer_code) <> N''
    AND NOT EXISTS (SELECT 1 FROM ada WHERE ada.dist_code = d.dist_code AND ada.bln = DATETRUNC(month, t.do_date))
)
SELECT s.asal, s.dist_code, s.do_date, YEAR(s.do_date) AS tahun, MONTH(s.do_date) AS bulan, s.do_no, s.customer_code, s.gudang,
       CASE WHEN s.product_code LIKE N'RJW%' THEN N'RJW' WHEN s.product_code LIKE N'CWC%' THEN N'CWC' ELSE N'STR' END AS tipe,
       sementrack.j073_ton(s.product_code, s.product_name, s.order_qty) AS ton,
       s.net_amount AS net,
       (SELECT TOP (1) a.peta_id
        FROM sementrack.sellout_j073_aturan a
        WHERE a.dist_code = s.dist_code
          AND (a.gudang IS NULL OR UPPER(a.gudang) = s.gudang)
          AND (a.customer_code IS NULL OR a.customer_code = s.customer_code)
          AND (a.do_j028 IS NULL OR EXISTS (SELECT 1 FROM dbo.transaksi t2 CROSS JOIN thn
                                            WHERE t2.do_no = s.do_no AND t2.dist_code = a.do_j028
                                              AND t2.do_date >= DATEFROMPARTS(thn.y - 1, 1, 1)))
        ORDER BY a.urutan) AS peta_id
FROM src s;
GO

-- cek: ton sell out J073 per tipe semen bulan ini (sesudah hanya 5 produk)
SELECT tipe, CAST(SUM(ton) AS decimal(20,1)) AS ton
FROM sementrack.v_sellout_j073_baris WHERE do_date >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)
GROUP BY tipe ORDER BY tipe;
