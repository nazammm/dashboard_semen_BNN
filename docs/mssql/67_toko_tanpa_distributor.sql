/* 67_toko_tanpa_distributor.sql — toko dari J073 yang masuk master toko (dbo.toko) tapi belum punya baris di
   sementrack.toko_distributor tidak muncul di v_toko_multi, sehingga klik toko teratas di halaman Toko memberi
   "Kode toko ... tidak ditemukan". View dibuat ulang: toko tanpa pasangan distributor ikut, memakai distributor di dbo.toko.
   Lalu pasangan toko-distributor yang hilang diisi dari transaksi. Aman diulang. */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW sementrack.v_toko_multi AS
SELECT tk.cust_code, tk.cust_name, td.dist_code, d.dist_name, tk.zona, tk.latitude, tk.longitude
FROM sementrack.toko_distributor td
JOIN dbo.toko tk ON tk.cust_code = td.cust_code
JOIN dbo.distributor d ON d.dist_code = td.dist_code
UNION ALL
SELECT tk.cust_code, tk.cust_name, tk.dist_code, tk.dist_name, tk.zona, tk.latitude, tk.longitude
FROM dbo.toko tk
WHERE NOT EXISTS (SELECT 1 FROM sementrack.toko_distributor td WHERE td.cust_code = tk.cust_code);
GO
-- pasangan toko-distributor dari transaksi yang belum tercatat
INSERT INTO sementrack.toko_distributor (cust_code, dist_code)
SELECT DISTINCT t.customer_code, t.dist_code
FROM dbo.transaksi t
WHERE t.customer_code IS NOT NULL AND TRIM(t.customer_code) <> N''
  AND EXISTS (SELECT 1 FROM dbo.toko tk WHERE tk.cust_code = t.customer_code)
  AND EXISTS (SELECT 1 FROM dbo.distributor d WHERE d.dist_code = t.dist_code)
  AND NOT EXISTS (SELECT 1 FROM sementrack.toko_distributor td WHERE td.cust_code = t.customer_code AND td.dist_code = t.dist_code);
SELECT @@ROWCOUNT AS pasangan_toko_baru;
SELECT COUNT(*) AS toko_tanpa_distributor FROM dbo.toko tk
WHERE NOT EXISTS (SELECT 1 FROM sementrack.toko_distributor td WHERE td.cust_code = tk.cust_code);
