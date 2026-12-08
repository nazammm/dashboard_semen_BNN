/* ============================================================================
   61_insa_per_toko.sql · INSA dan INSA-E dipisah per TOKO, kode salesman lama diganti kode baru
   - INSA-E tidak punya J073 sendiri: barisnya ada di J073 INSA (4094). Salesman yang pindah ke INSA-E punya kode baru,
     tapi J073 masih mencatat kode lamanya (berawalan ISA), jadi pola salesman ISAE% tidak bisa dipakai.
     Sekarang: toko yang di master toko milik INSA-E -> INSA-E, sisanya INSA (berlaku untuk semua tanggal 2026,
     jadi Jan-Jun juga terpecah dan tren per distributor sebanding).
   - sementrack.salesman_kode_ganti: kode salesman lama di J073 -> kode baru di distributor tujuan. Diisi otomatis dari
     nama yang sama persis (nama salesman di J073 pada toko INSA-E = nama di target salesman INSA-E). Periksa hasil cek di
     bawah; yang belum cocok bisa diisi sendiri di Kelola Data -> Tabel -> Kode salesman lama ke baru, lalu jalankan
     bagian 4 lagi (EXEC sementrack.transaksi_dari_j073).
   - Toko yang belum ada di master toko (pertama kali muncul di J073) tercatat sebagai toko INSA. Pindahkan pemiliknya di
     Kelola Data -> Tabel -> Toko kalau toko itu sebenarnya INSA-E, lalu jalankan bagian 4.
   Jalankan di SSMS, database MARKETING_ANALIS, setelah 43. Aman dijalankan ulang.
============================================================================ */
SET NOCOUNT ON;
GO

-- 1. INSA-E: pecah per toko saja (pola salesman tidak dipakai)
UPDATE sementrack.transaksi_sumber SET pola_salesman = NULL WHERE dist_code = N'INSA-E';
GO

-- 2. peta kode salesman lama -> baru
IF OBJECT_ID(N'sementrack.salesman_kode_ganti', N'U') IS NULL
CREATE TABLE sementrack.salesman_kode_ganti (
  kode_lama nvarchar(50) NOT NULL,     -- kode di J073 (mis. ISA...)
  dist_code nvarchar(50) NOT NULL,     -- distributor tujuan (INSA-E)
  kode_baru nvarchar(50) NOT NULL,     -- kode salesman di distributor itu (sama dengan kode di target salesman)
  nama nvarchar(200) NULL,
  CONSTRAINT PK_salesman_kode_ganti PRIMARY KEY (kode_lama, dist_code)
);
GO
WITH lama AS (
  SELECT j.salesman_code AS kode, MAX(j.salesman_name) AS nama
  FROM sementrack.sellout_j073 j
  JOIN dbo.toko t ON t.cust_code = j.customer_code AND t.dist_code = N'INSA-E'
  WHERE j.dist_code = N'4094' AND NULLIF(TRIM(j.salesman_code), N'') IS NOT NULL AND NULLIF(TRIM(j.salesman_name), N'') IS NOT NULL
  GROUP BY j.salesman_code
), baru0 AS (
  SELECT kode, nama FROM sementrack.target WHERE jenis = N'salesman' AND area = N'INSA-E' AND NULLIF(TRIM(nama), N'') IS NOT NULL
  UNION
  SELECT salesman_code, salesman_name FROM dbo.salesman_status_target WHERE dist_code = N'INSA-E' AND NULLIF(TRIM(salesman_name), N'') IS NOT NULL
), baru AS (
  -- hanya nama yang kode barunya satu (nama kembar tidak dipetakan otomatis)
  SELECT UPPER(TRIM(nama)) AS nama, MIN(kode) AS kode FROM baru0 GROUP BY UPPER(TRIM(nama)) HAVING COUNT(DISTINCT kode) = 1
)
INSERT INTO sementrack.salesman_kode_ganti (kode_lama, dist_code, kode_baru, nama)
SELECT l.kode, N'INSA-E', b.kode, l.nama
FROM lama l JOIN baru b ON b.nama = UPPER(TRIM(l.nama))
WHERE l.kode <> b.kode
  AND NOT EXISTS (SELECT 1 FROM sementrack.salesman_kode_ganti g WHERE g.kode_lama = l.kode AND g.dist_code = N'INSA-E');
GO

MERGE sementrack.tabel_edit AS t
USING (SELECT N'salesman_kode_ganti' AS id, 81 AS urutan, N'Master' AS grup, N'Kode salesman lama ke baru' AS label,
              N'Salesman yang pindah distributor (mis. INSA ke INSA-E) tapi di J073 masih tercatat dengan kode lama. Setelah diubah, jalankan EXEC sementrack.transaksi_dari_j073 di SSMS.' AS keterangan,
              N'sementrack.salesman_kode_ganti' AS objek, N'["kode_lama","dist_code"]' AS pk,
              N'[{"name":"kode_lama","label":"Kode lama (J073)","tipe":"text","wajib":true},{"name":"dist_code","label":"Distributor","tipe":"text","wajib":true},{"name":"kode_baru","label":"Kode baru","tipe":"text","wajib":true},{"name":"nama","label":"Nama","tipe":"text","wajib":false}]' AS kolom,
              N'[]' AS filter, N'dist_code' AS urut) AS s
ON t.id = s.id
WHEN MATCHED THEN UPDATE SET urutan = s.urutan, grup = s.grup, label = s.label, keterangan = s.keterangan, objek = s.objek,
  pk = s.pk, kolom = s.kolom, filter = s.filter, urut = s.urut
WHEN NOT MATCHED THEN INSERT (id, urutan, grup, label, keterangan, objek, pk, kolom, filter, urut)
  VALUES (s.id, s.urutan, s.grup, s.label, s.keterangan, s.objek, s.pk, s.kolom, s.filter, s.urut);
GO

-- 3. prosedur: sama dengan 43, kode salesman diganti lewat salesman_kode_ganti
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
         j.order_qty, ISNULL(j.bonus_qty, 0), j.order_qty, j.net_amount, LEFT(COALESCE(g.kode_baru, j.salesman_code), 50), LEFT(j.sales_tim, 200), j.pelunasan_hari
  FROM #j j
  JOIN #r r ON r.dist_code = j.tujuan AND r.kode = j.dist_code AND j.do_date BETWEEN r.a AND r.b
  JOIN dbo.distributor dd ON dd.dist_code = j.tujuan
  LEFT JOIN sementrack.salesman_kode_ganti g ON g.kode_lama = j.salesman_code AND g.dist_code = j.tujuan   -- kode salesman lama -> kode baru (61)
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

-- 4. tulis ulang transaksi 2026 semua distributor dari J073
DECLARE @hari date = CAST(GETDATE() AS date);
EXEC sementrack.transaksi_dari_j073 '20260101', @hari, NULL, 0;
GO

-- cek A: peta kode salesman yang terisi
SELECT g.kode_lama, g.kode_baru, g.nama FROM sementrack.salesman_kode_ganti g WHERE g.dist_code = N'INSA-E' ORDER BY g.nama;

-- cek B: salesman di toko INSA-E yang BELUM punya kode baru (isi manual di Kelola Data kalau memang pindah ke INSA-E)
SELECT j.salesman_code, MAX(j.salesman_name) AS nama, COUNT(DISTINCT j.customer_code) AS toko, MIN(j.do_date) AS dari, MAX(j.do_date) AS sampai
FROM sementrack.sellout_j073 j
JOIN dbo.toko t ON t.cust_code = j.customer_code AND t.dist_code = N'INSA-E'
WHERE j.dist_code = N'4094' AND NOT EXISTS (SELECT 1 FROM sementrack.salesman_kode_ganti g WHERE g.kode_lama = j.salesman_code AND g.dist_code = N'INSA-E')
GROUP BY j.salesman_code ORDER BY toko DESC;

-- cek C: ton per bulan INSA vs INSA-E 2026 sesudah dipecah per toko
SELECT t.dist_code, MONTH(t.do_date) AS bulan, CAST(SUM(CASE WHEN t.product_code IN (N'RJW003', N'CMT002') THEN t.order_qty / 20.0 WHEN t.product_code IN (N'RJW004', N'CMT001', N'CWC001') THEN t.order_qty / 25.0 ELSE 0 END) AS decimal(20,1)) AS ton,
       COUNT(DISTINCT t.customer_code) AS toko, COUNT(DISTINCT t.salesman_code) AS salesman
FROM dbo.transaksi t WHERE t.dist_code IN (N'INSA', N'INSA-E') AND t.do_date >= '20260101'
GROUP BY t.dist_code, MONTH(t.do_date) ORDER BY bulan, t.dist_code;
