/* 44_muatan.sql — muatan truk semen + NON-SEMEN dan biaya angkut yang benar-benar ditanggung semen. Jalankan setelah 22 (dan 34). Aman diulang.
   Rekap logistik (ORDB019 / rekap tim logistik) mencatat semua barang di satu perjalanan (FOAD): semen (ton terisi) dan
   non-semen (GRC board, kawat, pompa, tangki, ... ton 0). Sebelumnya biaya perjalanan dibagi ton semen saja, jadi truk campuran
   membuat biaya per ton semen kelihatan lebih mahal.
   - v_berat_produk: berat per unit barang non-semen, dipelajari dari perjalanan J082 (Total Berat) yang non-semennya satu jenis.
   - v_muatan_trip: per perjalanan: ton semen, ton non-semen (J082 kalau ada; kalau tidak perkiraan dari v_berat_produk atau
     "@40KG" di nama barang), barang non-semen, biaya, biaya bagian semen (dibagi menurut berat).
   - v_muatan_bulanan: per distributor x bulan x jalur x transporter. */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW sementrack.v_berat_produk AS
WITH trip AS (
  SELECT dist_code, foad, SUM(ton) AS ton_semen, SUM(berat_ton) AS berat,
         COUNT(DISTINCT CASE WHEN ISNULL(ton, 0) = 0 THEN product_name END) AS n_non,
         SUM(CASE WHEN ISNULL(ton, 0) = 0 THEN qty ELSE 0 END) AS qty_non, MAX(CASE WHEN ISNULL(ton, 0) = 0 THEN product_name END) AS produk
  FROM sementrack.logistik_kirim WHERE foad IS NOT NULL GROUP BY dist_code, foad
)
SELECT produk AS product_name, CAST(AVG((berat - ton_semen) * 1000 / qty_non) AS decimal(20,3)) AS kg_per_unit, COUNT(*) AS trip_contoh
FROM trip WHERE n_non = 1 AND qty_non > 0 AND berat > ton_semen + 0.01
GROUP BY produk;
GO
CREATE OR ALTER VIEW sementrack.v_muatan_trip AS
WITH baris AS (
  SELECT k.dist_code, k.foad, k.periode, k.product_name, k.qty, ISNULL(k.ton, 0) AS ton, k.berat_ton,
         CASE WHEN ISNULL(k.ton, 0) > 0 THEN NULL
              WHEN b.kg_per_unit > 0 THEN k.qty * b.kg_per_unit / 1000
              WHEN k.product_name LIKE N'%@%[0-9]%KG%' THEN k.qty * sementrack.sellin_kg(SUBSTRING(k.product_name, CHARINDEX(N'@', k.product_name), 4000)) / 1000 END AS ton_non_est,
         CASE WHEN ISNULL(k.ton, 0) = 0 AND ISNULL(b.kg_per_unit, 0) <= 0 AND k.product_name NOT LIKE N'%@%[0-9]%KG%' THEN 1 ELSE 0 END AS non_tanpa_berat
  FROM sementrack.logistik_kirim k
  LEFT JOIN sementrack.v_berat_produk b ON b.product_name = k.product_name
  WHERE k.foad IS NOT NULL
), t AS (
  SELECT dist_code, foad, MAX(periode) AS periode, SUM(ton) AS ton_semen, SUM(berat_ton) AS berat, SUM(ton_non_est) AS ton_non_est,
         MAX(non_tanpa_berat) AS ada_tanpa_berat, SUM(CASE WHEN ton = 0 THEN 1 ELSE 0 END) AS baris_non
  FROM baris GROUP BY dist_code, foad
), n AS (
  SELECT t.*, CASE WHEN t.berat > t.ton_semen + 0.01 THEN t.berat - t.ton_semen WHEN t.berat IS NOT NULL THEN 0 ELSE ISNULL(t.ton_non_est, 0) END AS ton_non_semen
  FROM t
)
SELECT n.dist_code, n.periode, n.foad, o.transporter, o.tipe_truk, o.truk_max_ton, o.jalur, n.ton_semen, n.ton_non_semen,
       CASE WHEN n.berat IS NOT NULL THEN N'J082' WHEN n.baris_non = 0 THEN N'semen saja'
            WHEN n.ada_tanpa_berat = 1 THEN N'perkiraan (sebagian tanpa berat)' ELSE N'perkiraan' END AS sumber_berat,
       CASE WHEN n.baris_non > 0 THEN 1 ELSE 0 END AS campur,
       (SELECT STRING_AGG(x.product_name, N', ') FROM (SELECT DISTINCT b.product_name FROM baris b WHERE b.dist_code = n.dist_code AND b.foad = n.foad AND b.ton = 0) x) AS produk_non,
       o.biaya,
       CASE WHEN o.biaya > 0 THEN o.biaya * n.ton_semen / NULLIF(n.ton_semen + n.ton_non_semen, 0) END AS biaya_semen
FROM n JOIN sementrack.v_ongkos_trip o ON o.dist_code = n.dist_code AND o.foad = n.foad;
GO
CREATE OR ALTER VIEW sementrack.v_muatan_bulanan AS
SELECT dist_code, periode, ISNULL(jalur, N'') AS jalur, ISNULL(transporter, N'(tanpa nama)') AS transporter,
       COUNT(*) AS trip, SUM(campur) AS trip_campur, SUM(ton_semen) AS ton_semen, SUM(ton_non_semen) AS ton_non_semen,
       SUM(CASE WHEN sumber_berat LIKE N'perkiraan%' THEN ton_non_semen ELSE 0 END) AS ton_non_perkiraan,
       SUM(CASE WHEN biaya > 0 THEN biaya ELSE 0 END) AS biaya, SUM(CASE WHEN biaya > 0 THEN biaya_semen ELSE 0 END) AS biaya_semen,
       SUM(CASE WHEN biaya > 0 THEN ton_semen ELSE 0 END) AS ton_semen_berbiaya,
       SUM(CASE WHEN truk_max_ton > 0 THEN ton_semen + ton_non_semen ELSE 0 END) AS muatan_isi,
       SUM(CASE WHEN truk_max_ton > 0 THEN truk_max_ton ELSE 0 END) AS kapasitas
FROM sementrack.v_muatan_trip
GROUP BY dist_code, periode, ISNULL(jalur, N''), ISNULL(transporter, N'(tanpa nama)');
GO
/* ---------- barang non-semen di J073 (dikirim web bersama upload J073) ---------- */
IF OBJECT_ID(N'sementrack.sellout_j073_non', N'U') IS NULL
CREATE TABLE sementrack.sellout_j073_non (
  dist_code nvarchar(50) NOT NULL, do_date date NOT NULL, do_no nvarchar(200) NOT NULL, customer_code nvarchar(200) NULL, customer_name nvarchar(200) NULL,
  product_code nvarchar(200) NOT NULL, product_name nvarchar(200) NULL, category nvarchar(100) NULL, order_qty decimal(20,6) NULL, qty_sisa decimal(20,6) NULL,
  warehouse nvarchar(200) NULL, zona_kirim nvarchar(100) NULL, delivery_type nvarchar(100) NULL, cust_group nvarchar(100) NULL,
  data_per date NOT NULL CONSTRAINT DF_sellout_j073_non_data_per DEFAULT (CAST(GETDATE() AS date))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'sellout_j073_non_idx' AND object_id = OBJECT_ID(N'sementrack.sellout_j073_non'))
  CREATE INDEX sellout_j073_non_idx ON sementrack.sellout_j073_non (dist_code, do_date);
GO
CREATE OR ALTER PROCEDURE sementrack.j073_non_simpan @p_rows nvarchar(max), @p_user nvarchar(100)
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  IF ISJSON(@p_rows) = 0 THROW 52023, N'Baris non-semen tidak valid', 1;
  SELECT JSON_VALUE(r.[value], '$[0]') AS dist_code, TRY_CONVERT(date, JSON_VALUE(r.[value], '$[1]'), 23) AS do_date, JSON_VALUE(r.[value], '$[2]') AS do_no,
         JSON_VALUE(r.[value], '$[3]') AS customer_code, JSON_VALUE(r.[value], '$[4]') AS customer_name, JSON_VALUE(r.[value], '$[5]') AS product_code,
         JSON_VALUE(r.[value], '$[6]') AS product_name, JSON_VALUE(r.[value], '$[7]') AS category, TRY_CONVERT(decimal(20,6), JSON_VALUE(r.[value], '$[8]')) AS order_qty,
         TRY_CONVERT(decimal(20,6), JSON_VALUE(r.[value], '$[9]')) AS qty_sisa, JSON_VALUE(r.[value], '$[10]') AS warehouse, JSON_VALUE(r.[value], '$[11]') AS zona_kirim,
         JSON_VALUE(r.[value], '$[12]') AS delivery_type, NULLIF(JSON_VALUE(r.[value], '$[13]'), N'RETAIL') AS cust_group
  INTO #n FROM OPENJSON(@p_rows) r;
  DELETE FROM #n WHERE dist_code IS NULL OR do_date IS NULL OR do_no IS NULL OR product_code IS NULL;
  DECLARE @old int, @new int;
  BEGIN TRAN;
  DELETE j FROM sementrack.sellout_j073_non j
  JOIN (SELECT dist_code, MIN(do_date) AS a, MAX(do_date) AS b FROM #n GROUP BY dist_code) r ON r.dist_code = j.dist_code AND j.do_date BETWEEN r.a AND r.b;
  SET @old = @@ROWCOUNT;
  INSERT INTO sementrack.sellout_j073_non (dist_code, do_date, do_no, customer_code, customer_name, product_code, product_name, category, order_qty, qty_sisa,
    warehouse, zona_kirim, delivery_type, cust_group)
  SELECT dist_code, do_date, do_no, customer_code, customer_name, product_code, product_name, category, order_qty, qty_sisa, warehouse, zona_kirim, delivery_type, cust_group FROM #n;
  SET @new = @@ROWCOUNT;
  COMMIT;
  SELECT @new AS rows_saved, @old AS rows_deleted;
END
GO
/* DO non-semen yang belum dikirim + perkiraan ton (berat di nama barang "20 KG", atau berat per unit dari J082) */
CREATE OR ALTER VIEW sementrack.v_os_do_toko_non AS
SELECT n.dist_code, n.do_date, n.do_no, n.customer_code, n.customer_name, n.product_code, n.product_name, n.category, n.qty_sisa,
       n.warehouse, n.zona_kirim, n.delivery_type, n.data_per, DATEDIFF(day, n.do_date, n.data_per) AS umur_hari,
       CASE WHEN n.product_name LIKE N'%[0-9]KG%' OR n.product_name LIKE N'%[0-9] KG%' THEN n.qty_sisa * sementrack.sellin_kg(n.product_name) / 1000
            WHEN b.kg_per_unit > 0 THEN n.qty_sisa * b.kg_per_unit / 1000 END AS ton_sisa
FROM sementrack.sellout_j073_non n
LEFT JOIN sementrack.v_berat_produk b ON b.product_name = n.product_name
WHERE n.qty_sisa > 0
  AND n.data_per = (SELECT MAX(x.data_per) FROM sementrack.sellout_j073_non x WHERE x.dist_code = n.dist_code);
GO
SELECT dist_code, SUM(trip) AS trip, SUM(trip_campur) AS trip_campur, SUM(ton_semen) AS ton_semen, SUM(ton_non_semen) AS ton_non_semen,
       SUM(biaya) / NULLIF(SUM(ton_semen_berbiaya), 0) AS rp_per_ton_lama, SUM(biaya_semen) / NULLIF(SUM(ton_semen_berbiaya), 0) AS rp_per_ton_semen
FROM sementrack.v_muatan_bulanan GROUP BY dist_code;
