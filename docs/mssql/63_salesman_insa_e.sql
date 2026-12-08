/* ============================================================================
   63_salesman_insa_e.sql · Kode salesman INSA-E di transaksi diganti ke kode barunya (ISAE...).
   Salesman INSA yang pindah ke INSA-E dapat kode baru di ERP, tapi DO-nya di J073 (kode 4094) masih memakai kode lama ISA...
   Pasangan di bawah dibaca dari ERP Master Salesman (Reference Setup > Sales Setup), distributor 4094 dan 4094E,
   8 Des 2026: nama yang sama di kedua distributor (akhiran " - CR" di INSA-E diabaikan).
   Hanya berlaku untuk baris yang masuk INSA-E (toko milik INSA-E); DO yang sama di toko INSA tetap memakai kode lama.
   Jalankan di SSMS, database MARKETING_ANALIS, setelah 61. Aman dijalankan ulang.
============================================================================ */
SET NOCOUNT ON;
GO

MERGE sementrack.salesman_kode_ganti AS t
USING (VALUES
  (N'ISA040', N'ISAE003', N'BAMBANG UTOYO'),
  (N'ISA062', N'ISAE004', N'M. YUSUF HABIBIE'),
  (N'ISA076', N'ISAE005', N'KEVIN'),
  (N'ISA093', N'ISAE006', N'SIGIT PRAYOGA'),
  (N'ISA094', N'ISAE007', N'SHALI ZIYADATAN ASIAN TAMBUNAN'),
  (N'ISA138', N'ISAE021', N'RIZKY ANANDA YUDHA'),
  (N'ISA137', N'ISAE022', N'RIDHO YOTA YUNANDA SILALAHI'),
  (N'ISA001', N'ISAE001', N'SALES COUNTER RETAIL')
) AS s (kode_lama, kode_baru, nama)
ON t.kode_lama = s.kode_lama AND t.dist_code = N'INSA-E'
WHEN MATCHED THEN UPDATE SET kode_baru = s.kode_baru, nama = s.nama
WHEN NOT MATCHED THEN INSERT (kode_lama, dist_code, kode_baru, nama) VALUES (s.kode_lama, N'INSA-E', s.kode_baru, s.nama);
GO

-- tulis ulang transaksi 2026 dari J073 dengan kode baru
DECLARE @hari date = CAST(GETDATE() AS date);
EXEC sementrack.transaksi_dari_j073 '20260101', @hari, NULL, 0;
GO

-- cek 1: kode salesman di transaksi INSA-E per bulan (seharusnya ISAE..., bukan ISA...)
SELECT MONTH(t.do_date) AS bulan, t.salesman_code, COUNT(*) AS baris, COUNT(DISTINCT t.customer_code) AS toko
FROM dbo.transaksi t WHERE t.dist_code = N'INSA-E' AND t.do_date >= '20260101'
GROUP BY MONTH(t.do_date), t.salesman_code ORDER BY bulan, t.salesman_code;

-- cek 2: kode lama ISA... yang masih tersisa di INSA-E (belum ada pasangan kode baru)
SELECT t.salesman_code, COUNT(*) AS baris, COUNT(DISTINCT t.customer_code) AS toko, MIN(t.do_date) AS dari, MAX(t.do_date) AS sampai
FROM dbo.transaksi t
WHERE t.dist_code = N'INSA-E' AND t.do_date >= '20260101' AND t.salesman_code NOT LIKE N'ISAE%'
GROUP BY t.salesman_code ORDER BY baris DESC;
