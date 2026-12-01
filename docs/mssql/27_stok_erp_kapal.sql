/* ============================================================================
   27_stok_erp_kapal.sql · Stok gudang langsung dari ERP + barang di kapal
   1. Stok ERP (menggantikan file "Stock Semen <bulan>.xlsx" di folder bersama)
      Nazam Auto Task membaca ERP Antrian Gudang → Inquiry Stock by Distributor Warehouse
      (per distributor x gudang x produk, saldo akhir per tanggal) dan mengunggahnya ke Kelola Data → Stock → Stok ERP.
      - sementrack.stock_erp        : salinan mentah ERP (bagus dan rusak) per tanggal x distributor x gudang x produk
      - sementrack.stock_gudang     : gudang ERP → daerah stok (bisa diedit di Kelola Data → Tabel). Gudang tanpa daerah
                                      (transit, virtual, gudang tutup, satelit) tidak dihitung ke stok web.
      - sementrack.stock_produk_erp : kode produk ERP → kolom produk stok (PCC 50, PCC 40, WC 40, RAJAWALI 50/40)
      - stock_erp_simpan            : simpan mentah, lalu isi sementrack.stock_semen untuk tanggal dan daerah yang dipetakan
                                      (stok = saldo akhir barang BAGUS; barang rusak disimpan terpisah, tidak dihitung)
   2. Barang di kapal
      Nazam Auto Task membaca ERP Logistic → Inquiry Voyage Current, Shipping Schedule, dan (opsional) PO For Logistic.
      - sementrack.kapal_voyage     : pelayaran (sandar, berangkat, tiba, selesai bongkar) per kode voyage
      - sementrack.kapal_po         : PO ke prinsipal per produk + kode jadwal kapal: qty PO, sudah diterima gudang (GRR), sisa
      - sementrack.kapal_jadwal     : jadwal kapal (Inquiry Shipping Schedule): perkiraan muat, berangkat, tiba
      - kapal_simpan                : simpan ketiganya (voyage dan jadwal: per kode; PO: ganti per distributor x rentang tanggal PO)
      - v_kapal                     : per jadwal kapal: tahap (terjadwal / muat / berlayar / bongkar / selesai),
                                      tanggal, perkiraan tiba, ton PO, ton diterima, ton belum diterima (kalau PO ikut ditarik)
      - v_kapal_waktu               : per distributor x bulan berangkat: lama muat, berlayar, bongkar (hari)
   Jalankan di SSMS, database MARKETING_ANALIS, setelah 26_status_data.sql. Aman dijalankan ulang.
============================================================================ */

/* ---------- 1. stok ERP ---------- */
IF OBJECT_ID(N'sementrack.stock_erp', N'U') IS NULL
CREATE TABLE sementrack.stock_erp (
  tanggal date NOT NULL,
  dist_code nvarchar(20) NOT NULL,
  gudang_kode nvarchar(30) NOT NULL,
  gudang nvarchar(200) NULL,
  product_code nvarchar(30) NOT NULL,
  awal decimal(20,3) NULL,
  masuk decimal(20,3) NULL,
  keluar decimal(20,3) NULL,
  bagus decimal(20,3) NOT NULL,          -- saldo akhir barang bagus (zak)
  rusak decimal(20,3) NULL,              -- saldo akhir barang rusak (zak)
  diambil datetime2(0) NOT NULL CONSTRAINT DF_stock_erp_diambil DEFAULT (SYSDATETIME()),
  CONSTRAINT PK_stock_erp PRIMARY KEY (tanggal, dist_code, gudang_kode, product_code)
);
GO

IF OBJECT_ID(N'sementrack.stock_gudang', N'U') IS NULL
CREATE TABLE sementrack.stock_gudang (
  dist_code nvarchar(20) NOT NULL,
  gudang_kode nvarchar(30) NOT NULL,
  gudang nvarchar(200) NULL,
  daerah nvarchar(200) NULL,             -- kosong = tidak dihitung ke stok web
  CONSTRAINT PK_stock_gudang PRIMARY KEY (dist_code, gudang_kode)
);
GO
MERGE sementrack.stock_gudang AS t
USING (VALUES
  (N'1001K', N'33', N'KETAPANG', N'KETAPANG'),
  (N'1001P', N'31', N'WAJOK', N'PTK WAJOK'), (N'1001P', N'47', N'BUMIRAYA', N'PTK BUMI RAYA'),
  (N'4094', N'134', N'KIM II MABAR', N'MEDAN KIM 2'), (N'4094', N'38', N'KIM 3', N'MEDAN KIM 3'), (N'4094', N'135', N'KOTA BANGUN', N'MEDAN KOTA BANGUN'),
  (N'4094E', N'144', N'KIM II MABAR (E)', N'MEDAN KIM 2'), (N'4094E', N'145', N'KIM 3 (E)', N'MEDAN KIM 3'), (N'4094E', N'149', N'KOTA BANGUN (E)', N'MEDAN KOTA BANGUN'),
  (N'4403', N'100', N'GUDANG PELINDO', N'NC SELAT PANJANG'),
  (N'4403B', N'102', N'GUDANG NC TJ BALAI', N'NC TJ BALAI KARIMUN 01'), (N'4403B', N'136', N'GUDANG NC TJ BALAI 2', N'NC TJ BALAI KARIMUN 02'),
  (N'4708', N'10', N'PINANG MAS', N'PADANG'),
  (N'6980', N'1', N'GUDANG BKP', N'BENGKULU'),
  (N'6981', N'35', N'BATURAJA', N'PM BATURAJA'), (N'6981', N'5', N'SUKAJAYA', N'PM SUKAJAYA'), (N'6981', N'57', N'PERINTIS', N'PM GD. PERINTIS'),
  (N'6983', N'9', N'BANGKA', N'BANGKA'),
  (N'6984', N'15', N'CILEGON', N'BMM CILEGON'), (N'6984', N'17', N'WAYLUNIK', N'BMM WAYLUNIK'), (N'6984', N'56', N'TARAHAN', N'BMM TARAHAN'),
  (N'6987', N'13', N'BATAM', N'BATAM'),
  (N'9575', N'18', N'GUDANG PKB', N'PEKANBARU'), (N'9575', N'139', N'DUMAI', N'PEKANBARU - DUMAI'),
  (N'9575B', N'105', N'GUDANG BENGKALIS', N'PEKANBARU - BENGKALIS'),
  (N'9757', N'44', N'JMB', N'JAMBI'), (N'9757', N'108', N'MUARA BUNGO', N'JAMBI - BUNGO'), (N'9757', N'109', N'MUARA SABAK', N'JAMBI - MUARA SABAK')
) AS s (dist_code, gudang_kode, gudang, daerah) ON t.dist_code = s.dist_code AND t.gudang_kode = s.gudang_kode
WHEN NOT MATCHED THEN INSERT (dist_code, gudang_kode, gudang, daerah) VALUES (s.dist_code, s.gudang_kode, s.gudang, s.daerah);
GO

IF OBJECT_ID(N'sementrack.stock_produk_erp', N'U') IS NULL
CREATE TABLE sementrack.stock_produk_erp (
  product_code nvarchar(30) NOT NULL CONSTRAINT PK_stock_produk_erp PRIMARY KEY,
  produk nvarchar(100) NOT NULL,         -- nama kolom produk di stok web
  jenis nvarchar(10) NOT NULL CONSTRAINT CK_stock_produk_erp_jenis CHECK (jenis IN (N'STR', N'RJW', N'CWC')),
  kg decimal(10,3) NOT NULL CONSTRAINT CK_stock_produk_erp_kg CHECK (kg > 0)
);
GO
MERGE sementrack.stock_produk_erp AS t
USING (VALUES
  (N'CMT002', N'PCC 50', N'STR', 50), (N'CMT001', N'PCC 40', N'STR', 40), (N'CWC001', N'WC 40', N'CWC', 40),
  (N'RJW003', N'RAJAWALI 50', N'RJW', 50), (N'RJW002', N'RAJAWALI 50', N'RJW', 50),
  (N'RJW004', N'RAJAWALI 40', N'RJW', 40), (N'RJW001', N'RAJAWALI 40', N'RJW', 40)
) AS s (product_code, produk, jenis, kg) ON t.product_code = s.product_code
WHEN NOT MATCHED THEN INSERT (product_code, produk, jenis, kg) VALUES (s.product_code, s.produk, s.jenis, s.kg);
GO

ALTER TABLE sementrack.kelola_log DROP CONSTRAINT IF EXISTS CK_kelola_log_dataset_check;
ALTER TABLE sementrack.kelola_log ADD CONSTRAINT CK_kelola_log_dataset_check
  CHECK (dataset IN (N'transaksi', N'sellin', N'dofas', N'erp', N'j073', N'target', N'outstanding', N'tabel', N'stock', N'ongkos', N'harga', N'logistik', N'promo', N'kapal'));
GO

/* Kelola Data → Tabel: gudang ERP → daerah stok */
MERGE sementrack.tabel_edit AS t
USING (SELECT N'stock_gudang' AS id, 76 AS urutan, N'Master' AS grup, N'Gudang ERP stok' AS label,
              N'Gudang ERP (per distributor) yang dihitung ke daerah stok (Stok ERP). Gudang baru dari ERP masuk otomatis tanpa daerah; isi daerahnya kalau ingin dihitung. Kosongkan untuk gudang transit / virtual / tutup.' AS keterangan,
              N'sementrack.stock_gudang' AS objek, N'["dist_code","gudang_kode"]' AS pk,
              N'[{"name":"dist_code","label":"Distributor","tipe":"text","wajib":true},{"name":"gudang_kode","label":"Kode gudang","tipe":"text","wajib":true},{"name":"gudang","label":"Nama gudang ERP","tipe":"text"},{"name":"daerah","label":"Daerah stok","tipe":"text"}]' AS kolom,
              N'["dist_code"]' AS filter, N'dist_code, daerah, gudang_kode' AS urut) AS s
ON t.id = s.id
WHEN MATCHED THEN UPDATE SET urutan = s.urutan, grup = s.grup, label = s.label, keterangan = s.keterangan, objek = s.objek,
  pk = s.pk, kolom = s.kolom, filter = s.filter, urut = s.urut
WHEN NOT MATCHED THEN INSERT (id, urutan, grup, label, keterangan, objek, pk, kolom, filter, urut)
  VALUES (s.id, s.urutan, s.grup, s.label, s.keterangan, s.objek, s.pk, s.kolom, s.filter, s.urut);
GO

/* Baris: [tanggal, dist_code, gudang_kode, gudang, product_code, awal, masuk, keluar, bagus, rusak].
   Isi stock_erp untuk tanggal x distributor di file diganti. Lalu stock_semen untuk tanggal itu diisi ulang
   per daerah yang dipetakan dari distributor di file (daerah lain di tanggal itu tidak disentuh). */
CREATE OR ALTER PROCEDURE sementrack.stock_erp_simpan @p_rows nvarchar(max), @p_user nvarchar(200), @p_file nvarchar(4000) = NULL
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  DECLARE @old int, @new int, @baru int, @dari date, @sampai date, @ton decimal(20,3), @msg nvarchar(2048);
  DECLARE @hari_ini date = CAST(SWITCHOFFSET(SYSDATETIMEOFFSET(), '+07:00') AS date);
  IF ISJSON(@p_rows) = 0 OR LEFT(LTRIM(@p_rows), 1) <> N'[' OR NOT EXISTS (SELECT 1 FROM OPENJSON(@p_rows))
    THROW 52027, N'Tidak ada baris stok ERP', 1;

  SELECT TRY_CONVERT(date, JSON_VALUE(r.[value], '$[0]'), 23) AS tanggal,
         UPPER(TRIM(JSON_VALUE(r.[value], '$[1]'))) AS dist_code, TRIM(JSON_VALUE(r.[value], '$[2]')) AS gudang_kode,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[3]')), N'') AS gudang, UPPER(TRIM(JSON_VALUE(r.[value], '$[4]'))) AS product_code,
         sementrack.angka(JSON_VALUE(r.[value], '$[5]')) AS awal, sementrack.angka(JSON_VALUE(r.[value], '$[6]')) AS masuk,
         sementrack.angka(JSON_VALUE(r.[value], '$[7]')) AS keluar, ISNULL(sementrack.angka(JSON_VALUE(r.[value], '$[8]')), 0) AS bagus,
         sementrack.angka(JSON_VALUE(r.[value], '$[9]')) AS rusak
  INTO #e FROM OPENJSON(@p_rows) r;
  IF EXISTS (SELECT 1 FROM #e WHERE tanggal IS NULL OR ISNULL(dist_code, N'') = N'' OR ISNULL(gudang_kode, N'') = N'' OR ISNULL(product_code, N'') = N'')
    THROW 52027, N'Tanggal, distributor, kode gudang, dan kode produk wajib diisi', 1;
  IF EXISTS (SELECT 1 FROM #e WHERE tanggal > @hari_ini) THROW 52027, N'Ada tanggal stok setelah hari ini', 1;
  IF EXISTS (SELECT 1 FROM #e WHERE LEN(dist_code) > 20 OR LEN(gudang_kode) > 30 OR LEN(gudang) > 200 OR LEN(product_code) > 30)
    THROW 52027, N'Teks terlalu panjang', 1;
  IF EXISTS (SELECT 1 FROM #e GROUP BY tanggal, dist_code, gudang_kode, product_code HAVING COUNT(*) > 1)
    THROW 52027, N'Baris ganda: tanggal x distributor x gudang x produk muncul lebih dari sekali', 1;

  BEGIN TRAN;
  EXEC sp_getapplock @Resource = N'stock_semen', @LockMode = N'Exclusive', @LockOwner = N'Transaction';
  -- gudang baru masuk ke tabel pemetaan tanpa daerah (tidak dihitung sampai diisi)
  INSERT INTO sementrack.stock_gudang (dist_code, gudang_kode, gudang, daerah)
  SELECT DISTINCT e.dist_code, e.gudang_kode, e.gudang, NULL FROM #e e
  WHERE NOT EXISTS (SELECT 1 FROM sementrack.stock_gudang g WHERE g.dist_code = e.dist_code AND g.gudang_kode = e.gudang_kode);
  SET @baru = @@ROWCOUNT;

  DELETE s FROM sementrack.stock_erp s JOIN (SELECT DISTINCT tanggal, dist_code FROM #e) k ON k.tanggal = s.tanggal AND k.dist_code = s.dist_code;
  INSERT INTO sementrack.stock_erp (tanggal, dist_code, gudang_kode, gudang, product_code, awal, masuk, keluar, bagus, rusak)
  SELECT tanggal, dist_code, gudang_kode, gudang, product_code, awal, masuk, keluar, bagus, rusak FROM #e;

  -- stok web: saldo akhir barang bagus per daerah x produk (stok minus di ERP dihitung 0)
  SELECT e.tanggal, g.daerah, p.produk, MAX(p.jenis) AS jenis, MAX(p.kg) AS kg, SUM(CASE WHEN e.bagus > 0 THEN e.bagus ELSE 0 END) AS zak
  INTO #s
  FROM sementrack.stock_erp e
  JOIN (SELECT DISTINCT tanggal, dist_code FROM #e) k ON k.tanggal = e.tanggal AND k.dist_code = e.dist_code
  JOIN sementrack.stock_gudang g ON g.dist_code = e.dist_code AND g.gudang_kode = e.gudang_kode AND NULLIF(TRIM(g.daerah), N'') IS NOT NULL
  JOIN sementrack.stock_produk_erp p ON p.product_code = e.product_code
  GROUP BY e.tanggal, g.daerah, p.produk;
  -- daerah yang dipetakan dari distributor di file juga diganti kalau semua stoknya kosong
  INSERT INTO #s (tanggal, daerah, produk, jenis, kg, zak)
  SELECT k.tanggal, g.daerah, p.produk, MAX(p.jenis), MAX(p.kg), 0
  FROM (SELECT DISTINCT tanggal, dist_code FROM #e) k
  JOIN sementrack.stock_gudang g ON g.dist_code = k.dist_code AND NULLIF(TRIM(g.daerah), N'') IS NOT NULL
  CROSS JOIN (SELECT DISTINCT produk FROM sementrack.stock_produk_erp) pp
  JOIN sementrack.stock_produk_erp p ON p.produk = pp.produk
  WHERE NOT EXISTS (SELECT 1 FROM #s s WHERE s.tanggal = k.tanggal AND s.daerah = g.daerah AND s.produk = pp.produk)
    AND EXISTS (SELECT 1 FROM sementrack.stock_semen x WHERE x.tanggal = k.tanggal AND x.daerah = g.daerah AND x.produk = pp.produk)
  GROUP BY k.tanggal, g.daerah, p.produk;

  DELETE x FROM sementrack.stock_semen x JOIN (SELECT DISTINCT tanggal, daerah FROM #s) d ON d.tanggal = x.tanggal AND d.daerah = x.daerah;
  SET @old = @@ROWCOUNT;
  INSERT INTO sementrack.stock_semen (tanggal, daerah, produk, jenis, kg, zak, ton)
  SELECT tanggal, daerah, produk, jenis, kg, zak, ROUND(zak * kg / 1000.0, 3) FROM #s;
  SET @new = @@ROWCOUNT;
  SELECT @dari = MIN(tanggal), @sampai = MAX(tanggal) FROM #e;
  SELECT @ton = ISNULL(SUM(ROUND(zak * kg / 1000.0, 3)), 0) FROM #s WHERE tanggal = @sampai;
  INSERT INTO sementrack.kelola_log (dataset, aksi, created_by, source, file_name, date_from, date_to, dist_codes, rows_read, rows_saved, rows_deleted, status, finished_at)
  VALUES (N'stock', N'upload', @p_user, N'erp', LEFT(@p_file, 200), @dari, @sampai,
          (SELECT N'[' + STRING_AGG(N'"' + STRING_ESCAPE(dist_code, 'json') + N'"', N',') WITHIN GROUP (ORDER BY dist_code) + N']' FROM (SELECT DISTINCT dist_code FROM #e) d),
          (SELECT COUNT(*) FROM #e), @new, @old, N'selesai', SYSDATETIMEOFFSET());
  COMMIT;

  SELECT @new AS rows_saved, @old AS rows_deleted, @dari AS tanggal_dari, @sampai AS tanggal_sampai,
         (SELECT COUNT(DISTINCT tanggal) FROM #e) AS jumlah_tanggal, @ton AS ton_terakhir, @baru AS gudang_baru,
         -- gudang berstok yang tidak dihitung (belum dipetakan / sengaja dikosongkan), untuk dicek
         (SELECT STRING_AGG(CONCAT(x.dist_code, N' ', x.gudang, N' (', x.gudang_kode, N') ', FORMAT(x.zak, N'N0'), N' zak'), N'; ')
          FROM (SELECT e.dist_code, MAX(e.gudang) AS gudang, e.gudang_kode, SUM(e.bagus) AS zak
                FROM #e e JOIN sementrack.stock_produk_erp p ON p.product_code = e.product_code
                WHERE e.tanggal = @sampai AND NOT EXISTS (SELECT 1 FROM sementrack.stock_gudang g WHERE g.dist_code = e.dist_code AND g.gudang_kode = e.gudang_kode AND NULLIF(TRIM(g.daerah), N'') IS NOT NULL)
                GROUP BY e.dist_code, e.gudang_kode HAVING SUM(e.bagus) > 0) x) AS gudang_tidak_dihitung;
END
GO

/* Gudang ERP + stok bagus terakhir (Kelola Data → Stock: gudang yang dihitung dan yang belum) */
CREATE OR ALTER VIEW sementrack.v_stock_gudang AS
SELECT g.dist_code, g.gudang_kode, COALESCE(s.gudang, g.gudang) AS gudang, NULLIF(TRIM(g.daerah), N'') AS daerah, s.tanggal, s.zak
FROM sementrack.stock_gudang g
OUTER APPLY (SELECT TOP (1) e.tanggal, MAX(e.gudang) AS gudang, SUM(e.bagus) AS zak
             FROM sementrack.stock_erp e JOIN sementrack.stock_produk_erp p ON p.product_code = e.product_code
             WHERE e.dist_code = g.dist_code AND e.gudang_kode = g.gudang_kode
             GROUP BY e.tanggal ORDER BY e.tanggal DESC) s;
GO

/* ---------- 2. kapal ---------- */
IF OBJECT_ID(N'sementrack.kapal_voyage', N'U') IS NULL
CREATE TABLE sementrack.kapal_voyage (
  voyage_code nvarchar(30) NOT NULL CONSTRAINT PK_kapal_voyage PRIMARY KEY,
  dist_code nvarchar(20) NOT NULL,
  no_voyage nvarchar(30) NULL,
  kapal nvarchar(200) NULL,
  muatan nvarchar(50) NULL,              -- CONTAINER / NON-CONTAINER
  port_asal nvarchar(200) NULL,
  port_tujuan nvarchar(200) NULL,
  schedule_code nvarchar(30) NULL,
  schedule_date date NULL,
  sandar date NULL,
  berangkat date NULL,
  tiba date NULL,
  selesai_bongkar date NULL,             -- Closing Bongkaran
  ba date NULL,
  selesai date NULL,                     -- Voyage End
  diambil datetime2(0) NOT NULL CONSTRAINT DF_kapal_voyage_diambil DEFAULT (SYSDATETIME())
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'kapal_voyage_schedule_idx' AND object_id = OBJECT_ID(N'sementrack.kapal_voyage'))
  CREATE INDEX kapal_voyage_schedule_idx ON sementrack.kapal_voyage (schedule_code);
GO
/* muatan per voyage dari halaman Voyage Detail (Nazam Auto Task): semen = 1 kalau ada produk semen (PCC / Rajawali / WC),
   0 kalau bukan semen (mis. GRC board). Voyage bukan semen tidak dihitung di kapal, riwayat, maupun alur barang. */
IF OBJECT_ID(N'sementrack.kapal_voyage_produk', N'U') IS NULL
CREATE TABLE sementrack.kapal_voyage_produk (
  voyage_code nvarchar(30) NOT NULL CONSTRAINT PK_kapal_voyage_produk PRIMARY KEY,
  produk nvarchar(1000) NULL,
  semen bit NULL,
  ton decimal(18,3) NULL,                -- muatan semen (zak x kg per zak), dipakai kalau PO ke prinsipal tidak tertarik
  diambil datetime2(0) NOT NULL CONSTRAINT DF_kapal_voyage_produk_diambil DEFAULT (SYSDATETIME())
);
GO
IF COL_LENGTH(N'sementrack.kapal_voyage_produk', N'ton') IS NULL
  ALTER TABLE sementrack.kapal_voyage_produk ADD ton decimal(18,3) NULL;
GO

IF OBJECT_ID(N'sementrack.kapal_jadwal', N'U') IS NULL
CREATE TABLE sementrack.kapal_jadwal (
  schedule_code nvarchar(30) NOT NULL CONSTRAINT PK_kapal_jadwal PRIMARY KEY,
  dist_code nvarchar(20) NOT NULL,
  kapal nvarchar(200) NULL,
  no_voyage nvarchar(30) NULL,
  port_asal nvarchar(200) NULL,
  port_tujuan nvarchar(200) NULL,
  est_muat date NULL,
  est_berangkat date NULL,
  est_tiba date NULL,
  status nvarchar(50) NULL,              -- Scheduled / Confirmed / Mulai Loading / Departed / Selesai Bongkaran
  diambil datetime2(0) NOT NULL CONSTRAINT DF_kapal_jadwal_diambil DEFAULT (SYSDATETIME())
);
GO

IF OBJECT_ID(N'sementrack.kapal_po', N'U') IS NULL
CREATE TABLE sementrack.kapal_po (
  id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_kapal_po PRIMARY KEY,
  dist_code nvarchar(20) NOT NULL,
  po_code nvarchar(30) NOT NULL,
  po_date date NOT NULL,
  status nvarchar(30) NULL,
  principal nvarchar(200) NULL,
  product_code nvarchar(30) NULL,
  product_name nvarchar(200) NULL,
  schedule_code nvarchar(30) NULL,       -- S... = kapal, T... = truk, kosong = belum dijadwalkan
  kapal nvarchar(200) NULL,
  etd date NULL,
  qty decimal(20,3) NOT NULL,
  qty_grr decimal(20,3) NOT NULL,        -- sudah diterima gudang
  qty_os decimal(20,3) NOT NULL,         -- belum diterima
  ton decimal(20,6) NOT NULL,
  ton_grr decimal(20,6) NOT NULL,
  ton_os decimal(20,6) NOT NULL,
  diambil datetime2(0) NOT NULL CONSTRAINT DF_kapal_po_diambil DEFAULT (SYSDATETIME())
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'kapal_po_dist_tgl_idx' AND object_id = OBJECT_ID(N'sementrack.kapal_po'))
  CREATE INDEX kapal_po_dist_tgl_idx ON sementrack.kapal_po (dist_code, po_date) INCLUDE (schedule_code, ton, ton_grr, ton_os);
GO

/* @p_voyage: [[voyage_code, dist_code, no_voyage, kapal, muatan, port_asal, port_tujuan, schedule_code, schedule_date,
                sandar, berangkat, tiba, selesai_bongkar, ba, selesai], ...]   (tanggal yyyy-mm-dd, kosong = belum)
   @p_jadwal: [[schedule_code, dist_code, kapal, no_voyage, port_asal, port_tujuan, est_muat, est_berangkat, est_tiba, status], ...]
   @p_po:     [[dist_code, po_code, po_date, status, principal, product_code, product_name, schedule_code, kapal, etd,
                qty, qty_grr, qty_os], ...]
   @p_po_dari / @p_po_sampai: rentang tanggal PO yang dibaca; PO distributor di file dalam rentang itu diganti seluruhnya. */
CREATE OR ALTER PROCEDURE sementrack.kapal_simpan @p_voyage nvarchar(max), @p_jadwal nvarchar(max) = NULL, @p_po nvarchar(max) = NULL,
                                                  @p_po_dari date = NULL, @p_po_sampai date = NULL,
                                                  @p_user nvarchar(200), @p_file nvarchar(4000) = NULL
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  DECLARE @v int = 0, @j int = 0, @p int = 0, @old int = 0;
  IF ISJSON(ISNULL(@p_voyage, N'[]')) = 0 OR ISJSON(ISNULL(@p_jadwal, N'[]')) = 0 OR ISJSON(ISNULL(@p_po, N'[]')) = 0
    THROW 52028, N'Data kapal tidak terbaca', 1;
  IF NOT EXISTS (SELECT 1 FROM OPENJSON(ISNULL(@p_voyage, N'[]'))) AND NOT EXISTS (SELECT 1 FROM OPENJSON(ISNULL(@p_jadwal, N'[]')))
     AND NOT EXISTS (SELECT 1 FROM OPENJSON(ISNULL(@p_po, N'[]')))
    THROW 52028, N'Tidak ada baris voyage, jadwal, maupun PO', 1;

  SELECT UPPER(TRIM(JSON_VALUE(r.[value], '$[0]'))) AS schedule_code, UPPER(TRIM(JSON_VALUE(r.[value], '$[1]'))) AS dist_code,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[2]')), N'') AS kapal, NULLIF(TRIM(JSON_VALUE(r.[value], '$[3]')), N'') AS no_voyage,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[4]')), N'') AS port_asal, NULLIF(TRIM(JSON_VALUE(r.[value], '$[5]')), N'') AS port_tujuan,
         TRY_CONVERT(date, NULLIF(JSON_VALUE(r.[value], '$[6]'), N''), 23) AS est_muat,
         TRY_CONVERT(date, NULLIF(JSON_VALUE(r.[value], '$[7]'), N''), 23) AS est_berangkat,
         TRY_CONVERT(date, NULLIF(JSON_VALUE(r.[value], '$[8]'), N''), 23) AS est_tiba,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[9]')), N'') AS status
  INTO #j FROM OPENJSON(ISNULL(@p_jadwal, N'[]')) r;
  DELETE FROM #j WHERE ISNULL(schedule_code, N'') = N'' OR ISNULL(dist_code, N'') = N'';
  ;WITH d AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY schedule_code ORDER BY est_muat DESC) AS n FROM #j) DELETE FROM d WHERE n > 1;

  SELECT UPPER(TRIM(JSON_VALUE(r.[value], '$[0]'))) AS voyage_code, UPPER(TRIM(JSON_VALUE(r.[value], '$[1]'))) AS dist_code,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[2]')), N'') AS no_voyage, NULLIF(TRIM(JSON_VALUE(r.[value], '$[3]')), N'') AS kapal,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[4]')), N'') AS muatan, NULLIF(TRIM(JSON_VALUE(r.[value], '$[5]')), N'') AS port_asal,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[6]')), N'') AS port_tujuan, NULLIF(UPPER(TRIM(JSON_VALUE(r.[value], '$[7]'))), N'') AS schedule_code,
         TRY_CONVERT(date, NULLIF(JSON_VALUE(r.[value], '$[8]'), N''), 23) AS schedule_date,
         TRY_CONVERT(date, NULLIF(JSON_VALUE(r.[value], '$[9]'), N''), 23) AS sandar,
         TRY_CONVERT(date, NULLIF(JSON_VALUE(r.[value], '$[10]'), N''), 23) AS berangkat,
         TRY_CONVERT(date, NULLIF(JSON_VALUE(r.[value], '$[11]'), N''), 23) AS tiba,
         TRY_CONVERT(date, NULLIF(JSON_VALUE(r.[value], '$[12]'), N''), 23) AS selesai_bongkar,
         TRY_CONVERT(date, NULLIF(JSON_VALUE(r.[value], '$[13]'), N''), 23) AS ba,
         TRY_CONVERT(date, NULLIF(JSON_VALUE(r.[value], '$[14]'), N''), 23) AS selesai,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[15]')), N'') AS produk,
         TRY_CONVERT(bit, NULLIF(JSON_VALUE(r.[value], '$[16]'), N'')) AS semen,
         TRY_CONVERT(decimal(18,3), NULLIF(JSON_VALUE(r.[value], '$[17]'), N'')) AS ton
  INTO #v FROM OPENJSON(ISNULL(@p_voyage, N'[]')) r;
  DELETE FROM #v WHERE ISNULL(voyage_code, N'') = N'' OR ISNULL(dist_code, N'') = N'';
  ;WITH d AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY voyage_code ORDER BY ISNULL(selesai, '9999-12-31') DESC, berangkat DESC) AS n FROM #v) DELETE FROM d WHERE n > 1;

  SELECT UPPER(TRIM(JSON_VALUE(r.[value], '$[0]'))) AS dist_code, TRIM(JSON_VALUE(r.[value], '$[1]')) AS po_code,
         TRY_CONVERT(date, JSON_VALUE(r.[value], '$[2]'), 23) AS po_date, NULLIF(TRIM(JSON_VALUE(r.[value], '$[3]')), N'') AS status,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[4]')), N'') AS principal, NULLIF(UPPER(TRIM(JSON_VALUE(r.[value], '$[5]'))), N'') AS product_code,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[6]')), N'') AS product_name, NULLIF(UPPER(TRIM(JSON_VALUE(r.[value], '$[7]'))), N'') AS schedule_code,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[8]')), N'') AS kapal, TRY_CONVERT(date, NULLIF(JSON_VALUE(r.[value], '$[9]'), N''), 23) AS etd,
         ISNULL(sementrack.angka(JSON_VALUE(r.[value], '$[10]')), 0) AS qty, ISNULL(sementrack.angka(JSON_VALUE(r.[value], '$[11]')), 0) AS qty_grr,
         ISNULL(sementrack.angka(JSON_VALUE(r.[value], '$[12]')), 0) AS qty_os
  INTO #r FROM OPENJSON(ISNULL(@p_po, N'[]')) r;
  IF EXISTS (SELECT 1 FROM #r WHERE ISNULL(dist_code, N'') = N'' OR ISNULL(po_code, N'') = N'' OR po_date IS NULL)
    THROW 52028, N'Baris PO tanpa distributor, nomor PO, atau tanggal PO', 1;
  SELECT r.*, ISNULL(sementrack.j073_ton(r.product_code, r.product_name, r.qty), 0) AS ton,
         ISNULL(sementrack.j073_ton(r.product_code, r.product_name, r.qty_grr), 0) AS ton_grr,
         ISNULL(sementrack.j073_ton(r.product_code, r.product_name, r.qty_os), 0) AS ton_os
  INTO #p FROM #r r;

  BEGIN TRAN;
  EXEC sp_getapplock @Resource = N'kapal', @LockMode = N'Exclusive', @LockOwner = N'Transaction';
  MERGE sementrack.kapal_voyage AS t
  USING #v AS s ON t.voyage_code = s.voyage_code
  WHEN MATCHED THEN UPDATE SET dist_code = s.dist_code, no_voyage = s.no_voyage, kapal = s.kapal, muatan = s.muatan, port_asal = s.port_asal,
       port_tujuan = s.port_tujuan, schedule_code = s.schedule_code, schedule_date = s.schedule_date, sandar = s.sandar, berangkat = s.berangkat,
       tiba = s.tiba, selesai_bongkar = s.selesai_bongkar, ba = s.ba, selesai = s.selesai, diambil = SYSDATETIME()
  WHEN NOT MATCHED THEN INSERT (voyage_code, dist_code, no_voyage, kapal, muatan, port_asal, port_tujuan, schedule_code, schedule_date,
       sandar, berangkat, tiba, selesai_bongkar, ba, selesai)
       VALUES (s.voyage_code, s.dist_code, s.no_voyage, s.kapal, s.muatan, s.port_asal, s.port_tujuan, s.schedule_code, s.schedule_date,
       s.sandar, s.berangkat, s.tiba, s.selesai_bongkar, s.ba, s.selesai);
  SET @v = @@ROWCOUNT;
  MERGE sementrack.kapal_voyage_produk AS t
  USING (SELECT voyage_code, produk, semen, ton FROM #v WHERE produk IS NOT NULL) AS s ON t.voyage_code = s.voyage_code
  WHEN MATCHED THEN UPDATE SET produk = s.produk, semen = s.semen, ton = s.ton, diambil = SYSDATETIME()
  WHEN NOT MATCHED THEN INSERT (voyage_code, produk, semen, ton) VALUES (s.voyage_code, s.produk, s.semen, s.ton);
  MERGE sementrack.kapal_jadwal AS t
  USING #j AS s ON t.schedule_code = s.schedule_code
  WHEN MATCHED THEN UPDATE SET dist_code = s.dist_code, kapal = s.kapal, no_voyage = s.no_voyage, port_asal = s.port_asal, port_tujuan = s.port_tujuan,
       est_muat = s.est_muat, est_berangkat = s.est_berangkat, est_tiba = s.est_tiba, status = s.status, diambil = SYSDATETIME()
  WHEN NOT MATCHED THEN INSERT (schedule_code, dist_code, kapal, no_voyage, port_asal, port_tujuan, est_muat, est_berangkat, est_tiba, status)
       VALUES (s.schedule_code, s.dist_code, s.kapal, s.no_voyage, s.port_asal, s.port_tujuan, s.est_muat, s.est_berangkat, s.est_tiba, s.status);
  SET @j = @@ROWCOUNT;

  IF EXISTS (SELECT 1 FROM #p)
  BEGIN
    DELETE k FROM sementrack.kapal_po k
    JOIN (SELECT dist_code, ISNULL(@p_po_dari, MIN(po_date)) AS a, ISNULL(@p_po_sampai, MAX(po_date)) AS b FROM #p GROUP BY dist_code) d
      ON d.dist_code = k.dist_code AND k.po_date BETWEEN d.a AND d.b;
    SET @old = @@ROWCOUNT;
    INSERT INTO sementrack.kapal_po (dist_code, po_code, po_date, status, principal, product_code, product_name, schedule_code, kapal, etd,
                                     qty, qty_grr, qty_os, ton, ton_grr, ton_os)
    SELECT dist_code, po_code, po_date, status, principal, product_code, product_name, schedule_code, kapal, etd, qty, qty_grr, qty_os, ton, ton_grr, ton_os FROM #p;
    SET @p = @@ROWCOUNT;
  END
  INSERT INTO sementrack.kelola_log (dataset, aksi, created_by, source, file_name, date_from, date_to, dist_codes, rows_read, rows_saved, rows_deleted, status, finished_at)
  VALUES (N'kapal', N'upload', @p_user, N'erp', LEFT(@p_file, 200), (SELECT MIN(po_date) FROM #p), (SELECT MAX(po_date) FROM #p),
          (SELECT N'[' + STRING_AGG(N'"' + STRING_ESCAPE(dist_code, 'json') + N'"', N',') WITHIN GROUP (ORDER BY dist_code) + N']'
           FROM (SELECT dist_code FROM #p UNION SELECT dist_code FROM #v UNION SELECT dist_code FROM #j) d),
          (SELECT COUNT(*) FROM #v) + (SELECT COUNT(*) FROM #j) + (SELECT COUNT(*) FROM #p), @v + @j + @p, @old, N'selesai', SYSDATETIMEOFFSET());
  COMMIT;
  SELECT @v AS voyage_saved, @j AS jadwal_saved, @p AS po_saved, @old AS po_deleted,
         (SELECT SUM(ton_os) FROM #p WHERE schedule_code LIKE N'S%') AS ton_os_kapal,
         (SELECT COUNT(*) FROM #v WHERE berangkat IS NOT NULL AND tiba IS NULL) AS kapal_berlayar;
END
GO

/* Per jadwal kapal (yang belum selesai bongkar, atau PO-nya masih ada sisa): tahap, tanggal, perkiraan tiba, ton PO.
   Sumber: jadwal (Shipping Schedule) + progres pelayaran (Voyage Current) + PO ke prinsipal (PO For Logistic). */
CREATE OR ALTER VIEW sementrack.v_kapal AS
WITH po AS (
  SELECT p.dist_code, p.schedule_code, MAX(p.kapal) AS kapal_po, MAX(p.etd) AS etd,
         SUM(p.ton) AS ton, SUM(p.ton_grr) AS ton_grr, SUM(p.ton_os) AS ton_os, COUNT(DISTINCT p.po_code) AS jumlah_po
  FROM sementrack.kapal_po p
  WHERE p.ton > 0 AND p.schedule_code LIKE N'S%' AND ISNULL(p.status, N'') NOT LIKE N'%Cancel%' AND ISNULL(p.status, N'') NOT LIKE N'%Reject%'
  GROUP BY p.dist_code, p.schedule_code
), vy AS (
  SELECT v.*, ROW_NUMBER() OVER (PARTITION BY v.schedule_code ORDER BY v.sandar DESC, v.voyage_code DESC) AS n
  FROM sementrack.kapal_voyage v WHERE v.schedule_code IS NOT NULL
), kode AS (
  SELECT schedule_code FROM sementrack.kapal_jadwal UNION SELECT schedule_code FROM vy WHERE n = 1 UNION SELECT schedule_code FROM po
), layar AS (   -- rata-rata lama berlayar per distributor (untuk perkiraan tiba kapal yang sedang berlayar)
  SELECT dist_code, AVG(CAST(DATEDIFF(day, berangkat, tiba) AS decimal(10,2))) AS hari
  FROM sementrack.kapal_voyage WHERE berangkat IS NOT NULL AND tiba IS NOT NULL AND tiba >= berangkat GROUP BY dist_code
), x AS (
  SELECT k.schedule_code, COALESCE(vy.dist_code, j.dist_code, po.dist_code) AS dist_code,
         vy.voyage_code, COALESCE(vy.kapal, j.kapal, po.kapal_po) AS kapal, vy.muatan,
         COALESCE(vy.port_asal, j.port_asal) AS port_asal, COALESCE(vy.port_tujuan, j.port_tujuan) AS port_tujuan,
         j.est_muat, COALESCE(j.est_berangkat, po.etd) AS est_berangkat, j.est_tiba, j.status AS status_jadwal,
         vy.sandar, vy.berangkat, vy.tiba, vy.selesai_bongkar,
         -- ton: PO ke prinsipal; kalau PO tidak tertarik, muatan dari Voyage Detail (belum diterima = sampai selesai bongkar)
         COALESCE(po.ton, vp.ton) AS ton, po.ton_grr,
         COALESCE(po.ton_os, CASE WHEN vy.selesai_bongkar IS NULL THEN vp.ton ELSE 0 END) AS ton_os, po.jumlah_po, vp.semen
  FROM kode k
  LEFT JOIN sementrack.kapal_jadwal j ON j.schedule_code = k.schedule_code
  LEFT JOIN vy ON vy.schedule_code = k.schedule_code AND vy.n = 1
  LEFT JOIN po ON po.schedule_code = k.schedule_code
  LEFT JOIN sementrack.kapal_voyage_produk vp ON vp.voyage_code = vy.voyage_code
)
SELECT x.dist_code, ISNULL(dn.dist_code, x.dist_code) AS kode, ISNULL(dn.dist_name, x.dist_code) AS nama, ISNULL(rg.region, N'Tanpa region') AS region,
       x.schedule_code, x.voyage_code, x.kapal, x.muatan, x.port_asal, x.port_tujuan,
       x.est_muat, x.est_berangkat, x.est_tiba, x.status_jadwal, x.sandar, x.berangkat, x.tiba, x.selesai_bongkar,
       CASE WHEN x.tiba IS NOT NULL THEN x.tiba
            WHEN x.berangkat IS NOT NULL THEN COALESCE(CASE WHEN x.est_tiba >= x.berangkat THEN x.est_tiba END,
                                                        DATEADD(day, CAST(ROUND(ISNULL(l.hari, 5), 0) AS int), x.berangkat))
            ELSE x.est_tiba END AS perkiraan_tiba,
       CASE WHEN x.selesai_bongkar IS NOT NULL OR x.status_jadwal LIKE N'%Selesai%' THEN N'f_selesai'
            WHEN x.tiba IS NOT NULL THEN N'e_bongkar'
            WHEN x.berangkat IS NOT NULL OR x.status_jadwal LIKE N'%Depart%' THEN N'd_berlayar'
            WHEN x.sandar IS NOT NULL OR x.status_jadwal LIKE N'%Loading%' THEN N'c_muat'
            ELSE N'b_terjadwal' END AS tahap,
       x.ton, x.ton_grr, x.ton_os, ISNULL(x.jumlah_po, 0) AS jumlah_po
FROM x
LEFT JOIN layar l ON l.dist_code = x.dist_code
OUTER APPLY (SELECT TOP (1) d.dist_code, d.dist_name FROM dbo.distributor d WHERE d.kode_erp = x.dist_code ORDER BY d.dist_code) dn
OUTER APPLY (SELECT TOP (1) sd.region FROM sementrack.stock_gudang g JOIN sementrack.stock_daerah sd ON sd.daerah = g.daerah
             WHERE g.dist_code = x.dist_code ORDER BY sd.urutan) rg
WHERE x.dist_code IS NOT NULL
  -- semen saja: muatan voyage semen, atau belum diketahui tapi ada PO semen di jadwal itu
  AND (x.semen = 1 OR (x.semen IS NULL AND ISNULL(x.jumlah_po, 0) > 0))
  AND (ISNULL(x.ton_os, 0) > 0 OR (x.selesai_bongkar IS NULL AND ISNULL(x.status_jadwal, N'') NOT LIKE N'%Selesai%'
       AND ISNULL(x.tiba, x.est_tiba) >= DATEADD(day, -45, CAST(SWITCHOFFSET(SYSDATETIMEOFFSET(), '+07:00') AS date))));
GO

CREATE OR ALTER VIEW sementrack.v_kapal_waktu AS
SELECT v.dist_code, MAX(ISNULL(dn.dist_code, v.dist_code)) AS kode, MAX(ISNULL(rg.region, N'Tanpa region')) AS region, DATEFROMPARTS(YEAR(ISNULL(v.berangkat, v.sandar)), MONTH(ISNULL(v.berangkat, v.sandar)), 1) AS periode,
       COUNT(*) AS voyage,
       AVG(CASE WHEN v.berangkat >= v.sandar THEN CAST(DATEDIFF(day, v.sandar, v.berangkat) AS decimal(10,2)) END) AS hari_muat,
       AVG(CASE WHEN v.tiba >= v.berangkat THEN CAST(DATEDIFF(day, v.berangkat, v.tiba) AS decimal(10,2)) END) AS hari_layar,
       AVG(CASE WHEN v.selesai_bongkar >= v.tiba THEN CAST(DATEDIFF(day, v.tiba, v.selesai_bongkar) AS decimal(10,2)) END) AS hari_bongkar,
       MAX(CASE WHEN v.berangkat >= v.sandar THEN DATEDIFF(day, v.sandar, v.berangkat) END) AS maks_muat,
       MAX(CASE WHEN v.selesai_bongkar >= v.tiba THEN DATEDIFF(day, v.tiba, v.selesai_bongkar) END) AS maks_bongkar
FROM sementrack.kapal_voyage v
OUTER APPLY (SELECT TOP (1) d.dist_code FROM dbo.distributor d WHERE d.kode_erp = v.dist_code ORDER BY d.dist_code) dn
OUTER APPLY (SELECT TOP (1) sd.region FROM sementrack.stock_gudang g JOIN sementrack.stock_daerah sd ON sd.daerah = g.daerah
             WHERE g.dist_code = v.dist_code ORDER BY sd.urutan) rg
WHERE (v.sandar IS NOT NULL OR v.berangkat IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM sementrack.kapal_voyage_produk vp WHERE vp.voyage_code = v.voyage_code AND vp.semen = 0)
GROUP BY v.dist_code, DATEFROMPARTS(YEAR(ISNULL(v.berangkat, v.sandar)), MONTH(ISNULL(v.berangkat, v.sandar)), 1);
GO

/* ---------- 3. status data: + baris kapal (salinan 26_status_data.sql) ---------- */
CREATE OR ALTER VIEW sementrack.v_data_status AS
WITH sync AS (
  SELECT DATEADD(second, DATEDIFF(second, CAST('00:00:00' AS time(0)), ISNULL(s.jam_update, CAST('00:00:00' AS time(0)))),
                 CAST(s.tanggal_update AS datetime2(0))) AS ts,
         s.keterangan
  FROM dbo.status_sync s WHERE s.id = 1
), sellin_up AS (
  SELECT TOP (1) created_at, created_by FROM sementrack.sellin_bnn_upload WHERE status = N'selesai' ORDER BY id DESC
), dofas_up AS (
  SELECT TOP (1) created_at, created_by, date_from FROM sementrack.kelola_log WHERE dataset = N'dofas' AND status = N'selesai' ORDER BY id DESC
), erp_up AS (
  SELECT TOP (1) created_at, created_by, date_from FROM sementrack.kelola_log WHERE dataset = N'erp' AND status = N'selesai' ORDER BY id DESC
), j073_up AS (
  SELECT TOP (1) created_at, created_by FROM sementrack.kelola_log WHERE dataset = N'j073' AND status = N'selesai' ORDER BY id DESC
), po_up AS (
  SELECT TOP (1) created_at, created_by, posisi FROM sementrack.sellin_po_upload WHERE status = N'selesai' ORDER BY id DESC
), stock_up AS (
  SELECT TOP (1) created_at, created_by FROM sementrack.kelola_log WHERE dataset = N'stock' AND status = N'selesai' ORDER BY id DESC
), harga_up AS (
  SELECT TOP (1) created_at, created_by FROM sementrack.kelola_log WHERE dataset = N'harga' AND status = N'selesai' ORDER BY id DESC
), logistik_up AS (
  SELECT TOP (1) created_at, created_by FROM sementrack.kelola_log WHERE dataset = N'logistik' AND status = N'selesai' ORDER BY id DESC
), promo_up AS (
  SELECT TOP (1) created_at, created_by FROM sementrack.kelola_log WHERE dataset = N'promo' AND status = N'selesai' ORDER BY id DESC
), kapal_up AS (
  SELECT TOP (1) created_at, created_by FROM sementrack.kelola_log WHERE dataset = N'kapal' AND status = N'selesai' ORDER BY id DESC
), stock_erp_up AS (
  SELECT TOP (1) created_at FROM sementrack.kelola_log WHERE dataset = N'stock' AND source = N'erp' AND status = N'selesai' ORDER BY id DESC
), ongkos_up AS (
  SELECT TOP (1) created_at, created_by FROM sementrack.kelola_log WHERE dataset = N'ongkos' AND status = N'selesai' ORDER BY id DESC
)
SELECT N'transaksi' AS sumber, N'Transaksi distributor' AS nama, N'harian' AS frekuensi,
       (SELECT MAX(do_date) FROM dbo.transaksi) AS data_sampai,
       (SELECT CONVERT(nvarchar(16), ts, 126) FROM sync) AS diperbarui,
       (SELECT keterangan FROM sync) AS keterangan
UNION ALL
SELECT N'sellin', N'Sell In BNN', N'harian',
       (SELECT MAX(tanggal) FROM sementrack.sellin_bnn WHERE mortar = 0),
       (SELECT CONVERT(nvarchar(16), SWITCHOFFSET(created_at, '+07:00'), 126) FROM sellin_up),
       (SELECT N'Upload oleh ' + created_by FROM sellin_up)
UNION ALL
SELECT N'dofas', N'DO FAS', N'harian',
       (SELECT CAST(SWITCHOFFSET(created_at, '+07:00') AS date) FROM dofas_up),
       (SELECT CONVERT(nvarchar(16), SWITCHOFFSET(created_at, '+07:00'), 126) FROM dofas_up),
       (SELECT N'Tempel data ' + CAST(YEAR(date_from) AS nvarchar(4)) + N' oleh ' + created_by FROM dofas_up)
UNION ALL
SELECT N'erp', N'Sub ERP', N'harian',
       (SELECT CAST(SWITCHOFFSET(created_at, '+07:00') AS date) FROM erp_up),
       (SELECT CONVERT(nvarchar(16), SWITCHOFFSET(created_at, '+07:00'), 126) FROM erp_up),
       (SELECT N'Tempel data ' + CAST(YEAR(date_from) AS nvarchar(4)) + N' oleh ' + created_by FROM erp_up)
UNION ALL
SELECT N'j073', N'J073', N'harian',
       (SELECT MAX(do_date) FROM sementrack.sellout_j073),
       (SELECT CONVERT(nvarchar(16), SWITCHOFFSET(created_at, '+07:00'), 126) FROM j073_up),
       (SELECT N'Upload oleh ' + created_by FROM j073_up)
UNION ALL
SELECT N'outstanding', N'Outstanding DO', N'harian',
       (SELECT posisi FROM po_up),
       (SELECT CONVERT(nvarchar(16), SWITCHOFFSET(created_at, '+07:00'), 126) FROM po_up),
       (SELECT N'Upload oleh ' + created_by FROM po_up)
UNION ALL
SELECT N'stock', N'Stock semen', N'harian',
       (SELECT MAX(tanggal) FROM sementrack.stock_semen),
       (SELECT CONVERT(nvarchar(16), SWITCHOFFSET(created_at, '+07:00'), 126) FROM stock_up),
       (SELECT N'Upload oleh ' + created_by FROM stock_up)
UNION ALL
SELECT N'ongkos', N'Ongkos kirim (ORDB019)', N'mingguan',
       (SELECT MAX(kirim_date) FROM sementrack.ongkos_kirim),
       (SELECT CONVERT(nvarchar(16), SWITCHOFFSET(created_at, '+07:00'), 126) FROM ongkos_up),
       (SELECT N'Upload oleh ' + created_by FROM ongkos_up)
UNION ALL
SELECT N'harga', N'Harga produk ERP (ORDB050/088)', N'mingguan',
       (SELECT MAX(d) FROM (SELECT MAX(diambil) AS d FROM sementrack.harga_loco UNION ALL SELECT MAX(diambil) FROM sementrack.harga_kirim) x),
       (SELECT CONVERT(nvarchar(16), SWITCHOFFSET(created_at, '+07:00'), 126) FROM harga_up),
       (SELECT N'Upload oleh ' + created_by FROM harga_up)
UNION ALL
SELECT N'logistik', N'Pengiriman & truk (J082 / rekap logistik)', N'mingguan',
       (SELECT MAX(kirim_date) FROM sementrack.logistik_kirim),
       (SELECT CONVERT(nvarchar(16), SWITCHOFFSET(created_at, '+07:00'), 126) FROM logistik_up),
       (SELECT N'Upload oleh ' + created_by FROM logistik_up)
UNION ALL
SELECT N'promo', N'Promo DO (J078)', N'mingguan',
       (SELECT MAX(do_date) FROM sementrack.promo_do),
       (SELECT CONVERT(nvarchar(16), SWITCHOFFSET(created_at, '+07:00'), 126) FROM promo_up),
       (SELECT N'Upload oleh ' + created_by FROM promo_up)
UNION ALL
SELECT N'kapal', N'Kapal & PO prinsipal (ERP Logistic)', N'harian',
       (SELECT CAST(SWITCHOFFSET(created_at, '+07:00') AS date) FROM kapal_up),
       (SELECT CONVERT(nvarchar(16), SWITCHOFFSET(created_at, '+07:00'), 126) FROM kapal_up),
       (SELECT N'Dibaca dari ERP oleh ' + created_by FROM kapal_up);

GO
