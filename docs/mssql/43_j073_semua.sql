/* 43_j073_semua.sql (prosedur transaksi_dari_j073 diperbarui di 61_insa_per_toko.sql: jalankan 61 lagi kalau 43 dijalankan ulang) — transaksi SEMUA distributor dari J073, J028 tidak dipakai lagi. Jalankan setelah 38. Aman diulang.
   - INSA, INSA-E, PKB ikut pindah ke J073 (sebelumnya masih J028).
   - INSA-E di ERP tidak punya J073 sendiri (4094E kosong): barisnya ada di J073 INSA (4094). Dipisah per baris:
     salesman berawalan ISAE, atau toko yang di master toko milik INSA-E -> INSA-E; sisanya INSA.
     Aturannya di Kelola Data -> Tabel -> Sumber transaksi (kolom "Ambil dari J073" dan "Pola salesman").
   - Hanya Cust Group RETAIL (sama dengan J028 dulu); proyek / relasi tetap tersimpan di J073 untuk Ongkos Kirim.
   - Setelah dijalankan, transaksi 2026 semua distributor langsung ditulis ulang dari J073 yang sudah tersimpan.
     Supaya salesman / bonus / promo J073 terisi (dan INSA-E terpisah benar), jalankan sekali Nazam Auto Task --unggah-ulang-j073. */
SET NOCOUNT ON;
GO
IF COL_LENGTH(N'sementrack.transaksi_sumber', N'j073_kode') IS NULL
  ALTER TABLE sementrack.transaksi_sumber ADD j073_kode nvarchar(20) NULL, pola_salesman nvarchar(50) NULL;
GO
UPDATE sementrack.transaksi_sumber SET sumber = N'J073', mulai = '20260101' WHERE sumber = N'J028';
INSERT INTO sementrack.transaksi_sumber (dist_code, sumber, mulai)
SELECT d.dist_code, N'J073', '20260101' FROM dbo.distributor d
WHERE d.kode_erp IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sementrack.transaksi_sumber s WHERE s.dist_code = d.dist_code);
UPDATE sementrack.transaksi_sumber SET j073_kode = N'4094', pola_salesman = N'ISAE%' WHERE dist_code = N'INSA-E' AND j073_kode IS NULL;
GO
UPDATE sementrack.tabel_edit
SET kolom = N'[{"name":"dist_code","label":"Distributor","tipe":"text","wajib":true},{"name":"sumber","label":"Sumber","tipe":"text","wajib":true,"pilihan":["J028","J073"]},{"name":"mulai","label":"Mulai (YYYY-MM-DD)","tipe":"text","wajib":true},{"name":"j073_kode","label":"Ambil dari J073 (kode ERP, kalau J073 sendiri kosong)","tipe":"text","wajib":false},{"name":"pola_salesman","label":"Pola salesman (mis. ISAE%)","tipe":"text","wajib":false}]',
    keterangan = N'Per distributor: transaksi dari J073 sejak tanggal mulai. Distributor tanpa J073 sendiri (INSA-E) diambil dari J073 kode lain (4094) lewat pola salesman / toko miliknya.'
WHERE id = N'transaksi_sumber';
GO

CREATE OR ALTER PROCEDURE sementrack.transaksi_dari_j073 @p_dari date, @p_sampai date, @p_erp nvarchar(max) = NULL, @p_dalam bit = 0
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  DECLARE @hapus int = 0, @tulis int = 0, @lewat int = 0;
  IF @p_dalam = 0 BEGIN TRAN;
  EXEC sp_getapplock @Resource = N'sementrack.transaksi', @LockMode = N'Exclusive', @LockOwner = N'Transaction';

  -- baris J073 rentang ini + distributor tujuan (pecahan seperti INSA-E: pola salesman / toko miliknya)
  SELECT j.*, ISNULL(sp.dist_code, b.dist_code) AS tujuan
  INTO #j
  FROM sementrack.sellout_j073 j
  JOIN dbo.distributor b ON b.kode_erp = j.dist_code
  OUTER APPLY (SELECT TOP (1) s2.dist_code FROM sementrack.transaksi_sumber s2
               WHERE s2.j073_kode = j.dist_code AND s2.sumber = N'J073'
                 AND ((s2.pola_salesman IS NOT NULL AND j.salesman_code LIKE s2.pola_salesman)
                      OR EXISTS (SELECT 1 FROM dbo.toko t WHERE t.cust_code = j.customer_code AND t.dist_code = s2.dist_code))
               ORDER BY s2.dist_code) sp
  WHERE j.do_date BETWEEN @p_dari AND @p_sampai
    AND j.cust_group IS NULL               -- RETAIL saja (sama dengan J028 dulu); proyek / relasi tetap di J073 untuk Ongkos Kirim
    AND (@p_erp IS NULL OR j.dist_code IN (SELECT v FROM OPENJSON(@p_erp) WITH (v nvarchar(200) '$')));

  -- rentang yang diganti: per kode J073 per bulan [awal bulan .. DO terakhir], untuk distributor utama DAN pecahannya
  SELECT k.kode, k.a0, k.b INTO #k
  FROM (SELECT j.dist_code AS kode, DATEFROMPARTS(YEAR(j.do_date), MONTH(j.do_date), 1) AS a0, MAX(j.do_date) AS b
        FROM #j j GROUP BY j.dist_code, DATEFROMPARTS(YEAR(j.do_date), MONTH(j.do_date), 1)) k;
  SELECT s.dist_code, k.kode,
         CASE WHEN k.a0 >= @p_dari AND k.a0 >= s.mulai THEN k.a0 WHEN @p_dari >= s.mulai THEN @p_dari ELSE s.mulai END AS a, k.b
  INTO #r
  FROM #k k
  JOIN sementrack.transaksi_sumber s ON s.sumber = N'J073'
   AND (s.j073_kode = k.kode OR (s.j073_kode IS NULL AND EXISTS (SELECT 1 FROM dbo.distributor d WHERE d.dist_code = s.dist_code AND d.kode_erp = k.kode)));
  DELETE FROM #r WHERE a > b;

  DELETE t FROM dbo.transaksi t JOIN #r r ON t.dist_code = r.dist_code AND t.do_date BETWEEN r.a AND r.b;
  SET @hapus = @@ROWCOUNT;

  INSERT INTO dbo.toko (cust_code, cust_name, dist_code, dist_name, latitude, longitude, zona)
  SELECT LEFT(j.customer_code, 50), MAX(j.customer_name), MAX(j.tujuan), MAX(dd.dist_name), 0, 0, N'0'
  FROM #j j
  JOIN #r r ON r.dist_code = j.tujuan AND r.kode = j.dist_code AND j.do_date BETWEEN r.a AND r.b
  JOIN dbo.distributor dd ON dd.dist_code = j.tujuan
  WHERE NOT EXISTS (SELECT 1 FROM dbo.toko t WHERE t.cust_code = j.customer_code)
  GROUP BY LEFT(j.customer_code, 50);

  INSERT INTO dbo.transaksi (dist_code, distributor_name, do_date, do_no, mss_no_order, payment, customer_code, customer_name,
    parent_customer_code, parent_customer_name, cust_group, delivery_type, product_code, product_name, destination,
    order_qty, bonus_qty, total_qty, net_amount, salesman_code, sales_tim, pelunasan_hari)
  SELECT j.tujuan, LEFT(dd.dist_name, 200), j.do_date, j.do_no, LEFT(j.mss_no_order, 200), LEFT(j.payment, 200),
         LEFT(j.customer_code, 50), j.customer_name, LEFT(j.parent_code, 50), j.parent_name, ISNULL(j.cust_group, N'RETAIL'),
         LEFT(j.delivery_type, 200), LEFT(j.product_code, 50), j.product_name, LEFT(j.destination, 200),
         j.order_qty, ISNULL(j.bonus_qty, 0), j.order_qty, j.net_amount, LEFT(j.salesman_code, 50), LEFT(j.sales_tim, 200), j.pelunasan_hari
  FROM #j j
  JOIN #r r ON r.dist_code = j.tujuan AND r.kode = j.dist_code AND j.do_date BETWEEN r.a AND r.b
  JOIN dbo.distributor dd ON dd.dist_code = j.tujuan
  WHERE EXISTS (SELECT 1 FROM dbo.produk p WHERE p.kode = j.product_code);
  SET @tulis = @@ROWCOUNT;
  SELECT @lewat = COUNT(*) FROM #j j JOIN #r r ON r.dist_code = j.tujuan AND r.kode = j.dist_code AND j.do_date BETWEEN r.a AND r.b
  WHERE NOT EXISTS (SELECT 1 FROM dbo.produk p WHERE p.kode = j.product_code);

  IF @p_dalam = 0
  BEGIN
    UPDATE dbo.status_sync SET keterangan = N'Transaksi dari J073' WHERE id = 1;
    COMMIT;
    SELECT @tulis AS ditulis, @hapus AS dihapus, @lewat AS baris_non_semen_tidak_dihitung;
  END
END
GO
DECLARE @hari date = CAST(GETDATE() AS date);
EXEC sementrack.transaksi_dari_j073 '20260101', @hari, NULL, 0;
GO
SELECT s.dist_code, s.sumber, s.mulai, s.j073_kode, s.pola_salesman,
       (SELECT COUNT(*) FROM dbo.transaksi t WHERE t.dist_code = s.dist_code AND t.do_date >= s.mulai) AS baris_transaksi
FROM sementrack.transaksi_sumber s ORDER BY s.dist_code;
