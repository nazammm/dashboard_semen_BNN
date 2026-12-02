/* 35_nbb.sql — Naga Berlian (NBB) dipisah dari PTK sebagai subdist (jalankan setelah 03). Aman dijalankan ulang.
   - NBB = customer 4505 di transaksi PTK (sekitar 20-47 ribu zak sebulan) dan punya baris sendiri di Rekap DO (kapal).
   - Sell out PTK: transaksi PTK tanpa customer 4505 (toko aktif PTK juga tanpa NBB).
   - Sell out NBB (baris baru, region West Kal): pembelian NBB dari PTK (J028 customer 4505) + kiriman langsung NBB di Rekap DO.
   Kalau kode customer NBB berubah / bertambah, ubah di Kelola Data → Tabel → Peta sell out dan Subdist customer. */
SET NOCOUNT ON;
GO
IF NOT EXISTS (SELECT 1 FROM sementrack.subdist_customer WHERE dist_code = N'PTK' AND customer_code = N'4505')
  INSERT INTO sementrack.subdist_customer (dist_code, customer_code, subdist) VALUES (N'PTK', N'4505', N'NBB');
GO
-- PTK: semua transaksi kecuali NBB
UPDATE sementrack.sellout_bnn_peta SET j028_mode = N'tanpa', j028_customers = N'["4505"]'
WHERE nama = N'PTK' AND j028_dist = N'PTK' AND j028_mode = N'penuh';
GO
-- NBB: baris subdist di bawah PTK
IF NOT EXISTS (SELECT 1 FROM sementrack.sellout_bnn_peta WHERE nama = N'NBB')
BEGIN
  DECLARE @ptk int = (SELECT TOP (1) urutan FROM sementrack.sellout_bnn_peta WHERE nama = N'PTK');
  DECLARE @region nvarchar(50) = ISNULL((SELECT TOP (1) region FROM sementrack.sellout_bnn_peta WHERE nama = N'PTK'), N'West Kal');
  UPDATE sementrack.sellout_bnn_peta SET urutan = urutan + 1 WHERE urutan > ISNULL(@ptk, 0);
  INSERT INTO sementrack.sellout_bnn_peta (id, urutan, region, nama, j028_dist, j028_mode, j028_customers, dofas_kode, j073)
  VALUES ((SELECT ISNULL(MAX(id), 0) + 1 FROM sementrack.sellout_bnn_peta), ISNULL(@ptk, 0) + 1, @region, N'NBB',
          N'PTK', N'hanya', N'["4505"]', N'["NBB"]', 0);
END
GO
SELECT id, urutan, region, nama, j028_dist, j028_mode, j028_customers, dofas_kode FROM sementrack.sellout_bnn_peta WHERE nama IN (N'PTK', N'NBB');
