/* 45_kapal_isi.sql — isi lengkap tiap kapal dari PO ERP (semen + barang lain). Jalankan setelah 27 dan 44. Aman diulang.
   - kapal_po_lain: PO ke prinsipal untuk barang selain semen CMT/RJW/CWC (mortar, bigbag, OPC, GRC board, dll.), dari
     Nazam Auto Task bagian Kapal. Tidak dipakai di angka semen (di kapal, stok, alur barang); hanya untuk menampilkan isi kapal.
   - kapal_po_lain_simpan: PO distributor yang dibaca dalam rentang tanggal PO diganti seluruhnya.
   - v_kapal_isi: per distributor x jadwal kapal x barang: qty, ton, ton belum diterima. Semen dikelompokkan (Tiga Roda,
     Rajawali, Semen putih); ton barang lain diperkirakan dari kg di nama barang atau berat per unit dari J082 (v_berat_produk),
     kalau tidak ada hanya qty. */
SET NOCOUNT ON;
GO
IF OBJECT_ID(N'sementrack.kapal_po_lain', N'U') IS NULL
CREATE TABLE sementrack.kapal_po_lain (
  id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_kapal_po_lain PRIMARY KEY,
  dist_code nvarchar(20) NOT NULL, po_code nvarchar(30) NOT NULL, po_date date NOT NULL, status nvarchar(30) NULL, principal nvarchar(200) NULL,
  product_code nvarchar(30) NULL, product_name nvarchar(200) NULL, schedule_code nvarchar(30) NULL, kapal nvarchar(200) NULL, etd date NULL,
  qty decimal(20,3) NOT NULL, qty_grr decimal(20,3) NOT NULL, qty_os decimal(20,3) NOT NULL,
  diambil datetime2(0) NOT NULL CONSTRAINT DF_kapal_po_lain_diambil DEFAULT (SYSDATETIME())
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'kapal_po_lain_jadwal_idx' AND object_id = OBJECT_ID(N'sementrack.kapal_po_lain'))
  CREATE INDEX kapal_po_lain_jadwal_idx ON sementrack.kapal_po_lain (schedule_code);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'kapal_po_lain_dist_tgl_idx' AND object_id = OBJECT_ID(N'sementrack.kapal_po_lain'))
  CREATE INDEX kapal_po_lain_dist_tgl_idx ON sementrack.kapal_po_lain (dist_code, po_date);
GO
/* @p_po: format sama dengan @p_po di kapal_simpan; @p_dists: ["4401", ...] distributor yang dibaca */
CREATE OR ALTER PROCEDURE sementrack.kapal_po_lain_simpan @p_po nvarchar(max), @p_dists nvarchar(max) = NULL, @p_dari date = NULL, @p_sampai date = NULL
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  IF ISJSON(ISNULL(@p_po, N'[]')) = 0 OR ISJSON(ISNULL(@p_dists, N'[]')) = 0 THROW 52028, N'Data PO barang lain tidak terbaca', 1;
  SELECT UPPER(TRIM(JSON_VALUE(r.[value], '$[0]'))) AS dist_code, TRIM(JSON_VALUE(r.[value], '$[1]')) AS po_code,
         TRY_CONVERT(date, JSON_VALUE(r.[value], '$[2]'), 23) AS po_date, NULLIF(TRIM(JSON_VALUE(r.[value], '$[3]')), N'') AS status,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[4]')), N'') AS principal, NULLIF(UPPER(TRIM(JSON_VALUE(r.[value], '$[5]'))), N'') AS product_code,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[6]')), N'') AS product_name, NULLIF(UPPER(TRIM(JSON_VALUE(r.[value], '$[7]'))), N'') AS schedule_code,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[8]')), N'') AS kapal, TRY_CONVERT(date, NULLIF(JSON_VALUE(r.[value], '$[9]'), N''), 23) AS etd,
         ISNULL(sementrack.angka(JSON_VALUE(r.[value], '$[10]')), 0) AS qty, ISNULL(sementrack.angka(JSON_VALUE(r.[value], '$[11]')), 0) AS qty_grr,
         ISNULL(sementrack.angka(JSON_VALUE(r.[value], '$[12]')), 0) AS qty_os
  INTO #r FROM OPENJSON(ISNULL(@p_po, N'[]')) r;
  DELETE FROM #r WHERE ISNULL(dist_code, N'') = N'' OR ISNULL(po_code, N'') = N'' OR po_date IS NULL;
  SELECT DISTINCT d AS dist_code INTO #d FROM (
    SELECT UPPER(TRIM(x.[value])) AS d FROM OPENJSON(ISNULL(@p_dists, N'[]')) x
    UNION SELECT dist_code FROM #r) y WHERE ISNULL(d, N'') <> N'';
  DECLARE @old int = 0, @new int = 0;
  BEGIN TRAN;
  IF @p_dari IS NOT NULL AND @p_sampai IS NOT NULL
  BEGIN
    DELETE k FROM sementrack.kapal_po_lain k
    WHERE k.po_date BETWEEN @p_dari AND @p_sampai AND EXISTS (SELECT 1 FROM #d d WHERE d.dist_code = k.dist_code);
    SET @old = @@ROWCOUNT;
  END
  INSERT INTO sementrack.kapal_po_lain (dist_code, po_code, po_date, status, principal, product_code, product_name, schedule_code, kapal, etd, qty, qty_grr, qty_os)
  SELECT dist_code, po_code, po_date, status, principal, product_code, product_name, schedule_code, kapal, etd, qty, qty_grr, qty_os FROM #r;
  SET @new = @@ROWCOUNT;
  COMMIT;
  SELECT @new AS po_lain_saved, @old AS po_lain_deleted;
END
GO
CREATE OR ALTER VIEW sementrack.v_kapal_isi AS
WITH b AS (
  SELECT p.dist_code, p.schedule_code, 1 AS semen,
         CASE WHEN p.product_code LIKE N'RJW%' THEN N'Rajawali' WHEN p.product_code LIKE N'CWC%' THEN N'Semen putih' ELSE N'Tiga Roda' END AS label,
         CAST(p.qty AS decimal(20,3)) AS qty, CAST(p.ton AS decimal(20,3)) AS ton, CAST(p.ton_os AS decimal(20,3)) AS ton_os
  FROM sementrack.kapal_po p WHERE p.schedule_code IS NOT NULL
  UNION ALL
  SELECT k.dist_code, k.schedule_code, 0, LEFT(COALESCE(k.product_name, k.product_code, N'Lainnya'), 200), k.qty,
         CAST(CASE WHEN ISNULL(dbo.calc_tonase(k.product_code, k.qty), 0) > 0 THEN dbo.calc_tonase(k.product_code, k.qty)
                   WHEN k.product_name LIKE N'%[0-9]KG%' OR k.product_name LIKE N'%[0-9] KG%' THEN k.qty * sementrack.sellin_kg(k.product_name) / 1000
                   WHEN w.kg_per_unit > 0 THEN k.qty * w.kg_per_unit / 1000 END AS decimal(20,3)),
         CAST(CASE WHEN ISNULL(dbo.calc_tonase(k.product_code, k.qty_os), 0) > 0 THEN dbo.calc_tonase(k.product_code, k.qty_os)
                   WHEN k.product_name LIKE N'%[0-9]KG%' OR k.product_name LIKE N'%[0-9] KG%' THEN k.qty_os * sementrack.sellin_kg(k.product_name) / 1000
                   WHEN w.kg_per_unit > 0 THEN k.qty_os * w.kg_per_unit / 1000 END AS decimal(20,3))
  FROM sementrack.kapal_po_lain k
  LEFT JOIN sementrack.v_berat_produk w ON w.product_name = k.product_name
  WHERE k.schedule_code IS NOT NULL
)
SELECT dist_code, schedule_code, semen, label, SUM(qty) AS qty,
       CASE WHEN COUNT(ton) = COUNT(*) THEN SUM(ton) END AS ton, CASE WHEN COUNT(ton_os) = COUNT(*) THEN SUM(ton_os) END AS ton_os
FROM b GROUP BY dist_code, schedule_code, semen, label;
GO
SELECT COUNT(*) AS baris_isi_kapal FROM sementrack.v_kapal_isi;
