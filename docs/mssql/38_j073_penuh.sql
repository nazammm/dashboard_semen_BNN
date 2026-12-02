/* 38_j073_penuh.sql — transaksi semua daerah dari J073 (pengganti J028), jalankan setelah 06, 20, dan 37. Aman dijalankan ulang.
   Kenapa: J073 punya semua isi J028 ditambah Product Qty, Bonus Qty, promo (Bonus / Discount / Cash Back / Promo Amount, Promo ID),
   salesman, status DO, No. Order TIRO / MSS. Semua halaman yang membaca dbo.transaksi (Toko, Tim Sales, Rekap Harian, Sell Out,
   toko aktif) otomatis memakai J073 untuk distributor yang dipindah.

   - sellout_j073: kolom tambahan dari J073 lengkap (web versi 2 Des 2026 mengirimnya; file lama tetap bisa, kolomnya kosong).
   - transaksi_sumber: per distributor, sumber transaksi J028 atau J073 dan tanggal mulai. Bawaan: semua distributor yang punya kode ERP
     pindah ke J073 mulai 1 Jan 2026, kecuali INSA, INSA-E, PKB (sell out-nya sudah dibagi per gudang lewat J073; transaksi tetap J028
     sampai pembagian gudangnya dicek). Ubah di Kelola Data → Tabel → Sumber transaksi.
   - transaksi_dari_j073: menulis ulang dbo.transaksi dari J073 untuk distributor & rentang tanggal itu, hanya kalau J073-nya ada
     (tidak pernah mengosongkan bulan yang J073-nya belum diunggah). Dipanggil otomatis setiap upload J073.
     Order Qty J073 = Product Qty + Bonus Qty (zak yang keluar gudang) -> order_qty dan total_qty; bonus_qty = Bonus Qty.
   - transaksi_commit (upload J028): baris J028 untuk distributor + tanggal yang sudah dari J073 dilewati.
   Setelah menjalankan file ini, transaksi 2026 distributor J073 langsung ditulis ulang dari J073 yang sudah tersimpan. */
SET NOCOUNT ON;
GO

/* ---------- 1. kolom J073 lengkap ---------- */
DECLARE @k TABLE (nama sysname, tipe nvarchar(50));
INSERT INTO @k VALUES (N'product_qty', N'decimal(20,6)'), (N'bonus_qty', N'decimal(20,6)'), (N'salesman_code', N'nvarchar(100)'),
  (N'salesman_name', N'nvarchar(200)'), (N'do_status', N'nvarchar(50)'), (N'payment', N'nvarchar(100)'), (N'mss_no_order', N'nvarchar(100)'),
  (N'tiro_no_order', N'nvarchar(100)'), (N'customer_tiro_code', N'nvarchar(100)'), (N'parent_code', N'nvarchar(100)'), (N'parent_name', N'nvarchar(200)'),
  (N'promo_id', N'nvarchar(200)'), (N'bonus_amount', N'decimal(20,6)'), (N'discount_amount', N'decimal(20,6)'), (N'cash_back_amount', N'decimal(20,6)'),
  (N'promo_amount', N'decimal(20,6)'), (N'sales_tim', N'nvarchar(100)'), (N'pelunasan_hari', N'decimal(20,6)'), (N'destination', N'nvarchar(400)'),
  (N'dist_name', N'nvarchar(200)');
DECLARE @sql nvarchar(max) = N'';
SELECT @sql = @sql + N'ALTER TABLE sementrack.sellout_j073 ADD ' + QUOTENAME(nama) + N' ' + tipe + N' NULL; '
FROM @k WHERE COL_LENGTH(N'sementrack.sellout_j073', nama) IS NULL;
IF @sql <> N'' EXEC sp_executesql @sql;
GO

/* ---------- 2. sumber transaksi per distributor ---------- */
IF OBJECT_ID(N'sementrack.transaksi_sumber', N'U') IS NULL
CREATE TABLE sementrack.transaksi_sumber (
  dist_code nvarchar(50) NOT NULL CONSTRAINT PK_transaksi_sumber PRIMARY KEY,   -- kode distributor dashboard (CBS, BMM, ...)
  sumber nvarchar(10) NOT NULL CONSTRAINT CK_transaksi_sumber CHECK (sumber IN (N'J028', N'J073')),
  mulai date NOT NULL                                                         -- transaksi sejak tanggal ini dari sumber tsb.
);
GO
INSERT INTO sementrack.transaksi_sumber (dist_code, sumber, mulai)
SELECT d.dist_code, CASE WHEN d.dist_code IN (N'INSA', N'INSA-E', N'PKB') THEN N'J028' ELSE N'J073' END, '20260101'
FROM dbo.distributor d
WHERE d.kode_erp IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sementrack.transaksi_sumber s WHERE s.dist_code = d.dist_code);
GO
MERGE sementrack.tabel_edit AS t
USING (SELECT N'transaksi_sumber' AS id, 80 AS urutan, N'Master' AS grup, N'Sumber transaksi (J028 / J073)' AS label,
              N'Per distributor: transaksi dari J028 atau J073 sejak tanggal mulai. J073 = dengan bonus, promo, salesman, status DO. Setelah diubah, upload ulang J073 rentang itu (atau jalankan EXEC sementrack.transaksi_dari_j073 di SSMS).' AS keterangan,
              N'sementrack.transaksi_sumber' AS objek, N'["dist_code"]' AS pk,
              N'[{"name":"dist_code","label":"Distributor","tipe":"text","wajib":true},{"name":"sumber","label":"Sumber","tipe":"text","wajib":true,"pilihan":["J028","J073"]},{"name":"mulai","label":"Mulai (YYYY-MM-DD)","tipe":"text","wajib":true}]' AS kolom,
              N'[]' AS filter, N'dist_code' AS urut) AS s
ON t.id = s.id
WHEN MATCHED THEN UPDATE SET urutan = s.urutan, grup = s.grup, label = s.label, keterangan = s.keterangan, objek = s.objek,
  pk = s.pk, kolom = s.kolom, filter = s.filter, urut = s.urut
WHEN NOT MATCHED THEN INSERT (id, urutan, grup, label, keterangan, objek, pk, kolom, filter, urut)
  VALUES (s.id, s.urutan, s.grup, s.label, s.keterangan, s.objek, s.pk, s.kolom, s.filter, s.urut);
GO

/* ---------- 3. tulis ulang transaksi dari J073 ---------- */
CREATE OR ALTER PROCEDURE sementrack.transaksi_dari_j073 @p_dari date, @p_sampai date, @p_erp nvarchar(max) = NULL, @p_dalam bit = 0
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  DECLARE @hapus int = 0, @tulis int = 0, @lewat int = 0;
  IF @p_dalam = 0 BEGIN TRAN;
  EXEC sp_getapplock @Resource = N'sementrack.transaksi', @LockMode = N'Exclusive', @LockOwner = N'Transaction';

  -- per distributor J073 per bulan: [awal bulan (min. dari / mulai) .. DO terakhir J073 bulan itu]; bulan tanpa J073 tidak disentuh
  SELECT s.dist_code, d.kode_erp,
         MAX(CASE WHEN DATEFROMPARTS(YEAR(j.do_date), MONTH(j.do_date), 1) > x.m THEN DATEFROMPARTS(YEAR(j.do_date), MONTH(j.do_date), 1) ELSE x.m END) AS a,
         MAX(j.do_date) AS b
  INTO #r
  FROM sementrack.transaksi_sumber s
  JOIN dbo.distributor d ON d.dist_code = s.dist_code
  CROSS APPLY (SELECT CASE WHEN @p_dari > s.mulai THEN @p_dari ELSE s.mulai END AS m) x
  JOIN sementrack.sellout_j073 j ON j.dist_code = d.kode_erp AND j.do_date BETWEEN x.m AND @p_sampai
  WHERE s.sumber = N'J073' AND d.kode_erp IS NOT NULL
    AND (@p_erp IS NULL OR d.kode_erp IN (SELECT v FROM OPENJSON(@p_erp) WITH (v nvarchar(200) '$')))
  GROUP BY s.dist_code, d.kode_erp, YEAR(j.do_date), MONTH(j.do_date);

  DELETE t FROM dbo.transaksi t JOIN #r r ON t.dist_code = r.dist_code AND t.do_date BETWEEN r.a AND r.b;
  SET @hapus = @@ROWCOUNT;

  -- toko baru masuk master toko (seperti upload J028)
  INSERT INTO dbo.toko (cust_code, cust_name, dist_code, dist_name, latitude, longitude, zona)
  SELECT LEFT(j.customer_code, 50), MAX(j.customer_name), MAX(r.dist_code), MAX(dd.dist_name), 0, 0, N'0'
  FROM sementrack.sellout_j073 j
  JOIN #r r ON j.dist_code = r.kode_erp AND j.do_date BETWEEN r.a AND r.b
  JOIN dbo.distributor dd ON dd.dist_code = r.dist_code
  WHERE NOT EXISTS (SELECT 1 FROM dbo.toko t WHERE t.cust_code = j.customer_code)
  GROUP BY LEFT(j.customer_code, 50);

  INSERT INTO dbo.transaksi (dist_code, distributor_name, do_date, do_no, mss_no_order, payment, customer_code, customer_name,
    parent_customer_code, parent_customer_name, cust_group, delivery_type, product_code, product_name, destination,
    order_qty, bonus_qty, total_qty, net_amount, salesman_code, sales_tim, pelunasan_hari)
  SELECT r.dist_code, LEFT(ISNULL(j.dist_name, dd.dist_name), 200), j.do_date, j.do_no, LEFT(j.mss_no_order, 200), LEFT(j.payment, 200),
         LEFT(j.customer_code, 50), j.customer_name, LEFT(j.parent_code, 50), j.parent_name, ISNULL(j.cust_group, N'RETAIL'),
         LEFT(j.delivery_type, 200), LEFT(j.product_code, 50), j.product_name, LEFT(j.destination, 200),
         j.order_qty, ISNULL(j.bonus_qty, 0), j.order_qty, j.net_amount, LEFT(j.salesman_code, 50), LEFT(j.sales_tim, 200), j.pelunasan_hari
  FROM sementrack.sellout_j073 j
  JOIN #r r ON j.dist_code = r.kode_erp AND j.do_date BETWEEN r.a AND r.b
  JOIN dbo.distributor dd ON dd.dist_code = r.dist_code
  WHERE EXISTS (SELECT 1 FROM dbo.produk p WHERE p.kode = j.product_code);
  SET @tulis = @@ROWCOUNT;
  SELECT @lewat = COUNT(*) FROM sementrack.sellout_j073 j JOIN #r r ON j.dist_code = r.kode_erp AND j.do_date BETWEEN r.a AND r.b
  WHERE NOT EXISTS (SELECT 1 FROM dbo.produk p WHERE p.kode = j.product_code);

  IF @p_dalam = 0
  BEGIN
    UPDATE dbo.status_sync SET keterangan = N'Transaksi dari J073' WHERE id = 1;
    COMMIT;
    SELECT @tulis AS ditulis, @hapus AS dihapus, @lewat AS produk_belum_di_master;
  END
END
GO

/* ---------- 4. upload J073: simpan kolom lengkap lalu tulis ulang transaksi (menggantikan versi 20_ongkos_insight.sql) ---------- */
CREATE OR ALTER PROCEDURE sementrack.sellout_j073_simpan @p_rows nvarchar(max), @p_user nvarchar(200), @p_file nvarchar(4000) = NULL
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  DECLARE @old int, @new int, @ton decimal(24,8), @from date, @to date, @dists nvarchar(max), @b int, @msg nvarchar(2048);
  IF ISJSON(@p_rows) = 0 OR LEFT(LTRIM(@p_rows), 1) <> N'[' OR NOT EXISTS (SELECT 1 FROM OPENJSON(@p_rows))
    THROW 52023, N'Tidak ada baris J073', 1;

  SELECT CAST(r.[key] AS int) + 1 AS baris,
         TRIM(JSON_VALUE(r.[value], '$[0]')) AS dist_code, JSON_VALUE(r.[value], '$[1]') AS do_date_txt,
         TRIM(JSON_VALUE(r.[value], '$[2]')) AS do_no, TRIM(JSON_VALUE(r.[value], '$[3]')) AS customer_code,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[4]')), N'') AS customer_name, UPPER(TRIM(JSON_VALUE(r.[value], '$[5]'))) AS product_code,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[6]')), N'') AS product_name, JSON_VALUE(r.[value], '$[7]') AS qty_txt,
         JSON_VALUE(r.[value], '$[8]') AS net_txt, NULLIF(UPPER(TRIM(JSON_VALUE(r.[value], '$[9]'))), N'') AS warehouse,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[10]')), N'') AS delivery_type, NULLIF(UPPER(TRIM(JSON_VALUE(r.[value], '$[11]'))), N'') AS zona_kirim,
         JSON_VALUE(r.[value], '$[12]') AS harga_txt, JSON_VALUE(r.[value], '$[13]') AS diskon_txt, JSON_VALUE(r.[value], '$[14]') AS tambah_txt,
         JSON_VALUE(r.[value], '$[15]') AS handling_txt, JSON_VALUE(r.[value], '$[16]') AS qtykirim_txt,
         NULLIF(UPPER(TRIM(JSON_VALUE(r.[value], '$[17]'))), N'') AS kecamatan, NULLIF(UPPER(TRIM(JSON_VALUE(r.[value], '$[18]'))), N'') AS kabupaten,
         NULLIF(UPPER(TRIM(JSON_VALUE(r.[value], '$[19]'))), N'') AS cust_group, JSON_VALUE(r.[value], '$[20]') AS hargaproduk_txt,
         JSON_VALUE(r.[value], '$[21]') AS sisa_txt,
         JSON_VALUE(r.[value], '$[22]') AS pqty_txt, JSON_VALUE(r.[value], '$[23]') AS bonus_txt,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[24]')), N'') AS salesman_code, NULLIF(TRIM(JSON_VALUE(r.[value], '$[25]')), N'') AS salesman_name,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[26]')), N'') AS do_status, NULLIF(TRIM(JSON_VALUE(r.[value], '$[27]')), N'') AS payment,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[28]')), N'') AS mss_no_order, NULLIF(TRIM(JSON_VALUE(r.[value], '$[29]')), N'') AS tiro_no_order,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[30]')), N'') AS customer_tiro_code, NULLIF(TRIM(JSON_VALUE(r.[value], '$[31]')), N'') AS parent_code,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[32]')), N'') AS parent_name, NULLIF(TRIM(JSON_VALUE(r.[value], '$[33]')), N'') AS promo_id,
         JSON_VALUE(r.[value], '$[34]') AS bonusamt_txt, JSON_VALUE(r.[value], '$[35]') AS diskonamt_txt,
         JSON_VALUE(r.[value], '$[36]') AS cashback_txt, JSON_VALUE(r.[value], '$[37]') AS promoamt_txt,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[38]')), N'') AS sales_tim, JSON_VALUE(r.[value], '$[39]') AS pelunasan_txt,
         NULLIF(TRIM(JSON_VALUE(r.[value], '$[40]')), N'') AS destination, NULLIF(TRIM(JSON_VALUE(r.[value], '$[41]')), N'') AS dist_name
  INTO #raw FROM OPENJSON(@p_rows) r;

  SELECT @b = MIN(baris) FROM #raw
  WHERE (do_date_txt IS NOT NULL AND TRY_CONVERT(date, do_date_txt, 23) IS NULL)
     OR (qty_txt IS NOT NULL AND sementrack.angka(qty_txt) IS NULL) OR (net_txt IS NOT NULL AND sementrack.angka(net_txt) IS NULL);
  IF @b IS NOT NULL BEGIN SET @msg = CONCAT(N'Tanggal atau angka tidak terbaca (baris ', @b, N')'); THROW 52023, @msg, 1; END

  SELECT baris, dist_code, TRY_CONVERT(date, do_date_txt, 23) AS do_date, do_no, customer_code, customer_name, product_code, product_name,
         sementrack.angka(qty_txt) AS order_qty, ISNULL(sementrack.angka(net_txt), 0) AS net_amount, warehouse,
         delivery_type, zona_kirim, sementrack.angka(harga_txt) AS harga_kirim, sementrack.angka(diskon_txt) AS diskon_kirim,
         sementrack.angka(tambah_txt) AS tambah_kirim, sementrack.angka(handling_txt) AS handling, sementrack.angka(qtykirim_txt) AS qty_kirim,
         kecamatan, kabupaten, cust_group, sementrack.angka(hargaproduk_txt) AS harga_produk, sementrack.angka(sisa_txt) AS qty_sisa,
         sementrack.angka(pqty_txt) AS product_qty, sementrack.angka(bonus_txt) AS bonus_qty, LEFT(salesman_code, 100) AS salesman_code,
         LEFT(salesman_name, 200) AS salesman_name, LEFT(do_status, 50) AS do_status, LEFT(payment, 100) AS payment,
         LEFT(mss_no_order, 100) AS mss_no_order, LEFT(tiro_no_order, 100) AS tiro_no_order, LEFT(customer_tiro_code, 100) AS customer_tiro_code,
         LEFT(parent_code, 100) AS parent_code, LEFT(parent_name, 200) AS parent_name, LEFT(promo_id, 200) AS promo_id,
         sementrack.angka(bonusamt_txt) AS bonus_amount, sementrack.angka(diskonamt_txt) AS discount_amount,
         sementrack.angka(cashback_txt) AS cash_back_amount, sementrack.angka(promoamt_txt) AS promo_amount,
         LEFT(sales_tim, 100) AS sales_tim, sementrack.angka(pelunasan_txt) AS pelunasan_hari, LEFT(destination, 400) AS destination,
         LEFT(dist_name, 200) AS dist_name
  INTO #j FROM #raw;

  SELECT @b = MIN(baris) FROM #j
  WHERE ISNULL(dist_code, N'') = N'' OR do_date IS NULL OR ISNULL(do_no, N'') = N''
     OR ISNULL(customer_code, N'') = N'' OR ISNULL(product_code, N'') = N'' OR order_qty IS NULL;
  IF @b IS NOT NULL BEGIN SET @msg = CONCAT(N'Baris J073 tidak lengkap (baris ', @b, N')'); THROW 52023, @msg, 1; END
  SELECT @b = MIN(baris) FROM #j
  WHERE LEN(dist_code) > 50 OR LEN(do_no) > 200 OR LEN(customer_code) > 200 OR LEN(customer_name) > 200
     OR LEN(product_code) > 200 OR LEN(product_name) > 200 OR LEN(warehouse) > 200
     OR LEN(delivery_type) > 100 OR LEN(zona_kirim) > 100 OR LEN(kecamatan) > 200 OR LEN(kabupaten) > 200 OR LEN(cust_group) > 100;
  IF @b IS NOT NULL BEGIN SET @msg = CONCAT(N'Teks terlalu panjang (baris ', @b, N')'); THROW 52023, @msg, 1; END

  BEGIN TRAN;
  EXEC sp_getapplock @Resource = N'sellout_j073', @LockMode = N'Exclusive', @LockOwner = N'Transaction';
  -- distributor baru: didaftarkan tanpa aturan Sell Out (nama dari master distributor kalau kode ERP-nya terdaftar)
  INSERT INTO sementrack.sellout_j073_dist (dist_code, nama, j028_dist)
  SELECT x.dist_code, ISNULL((SELECT TOP (1) d.dist_code FROM dbo.distributor d WHERE d.kode_erp = x.dist_code), x.dist_code), NULL
  FROM (SELECT DISTINCT dist_code FROM #j) x
  WHERE NOT EXISTS (SELECT 1 FROM sementrack.sellout_j073_dist d WHERE d.dist_code = x.dist_code);

  DELETE j FROM sementrack.sellout_j073 j
  JOIN (SELECT dist_code, MIN(do_date) AS a, MAX(do_date) AS b FROM #j GROUP BY dist_code) r
    ON j.dist_code = r.dist_code AND j.do_date BETWEEN r.a AND r.b;
  SET @old = @@ROWCOUNT;

  INSERT INTO sementrack.sellout_j073 (dist_code, do_date, do_no, customer_code, customer_name, product_code, product_name, order_qty, net_amount, warehouse,
                                       delivery_type, zona_kirim, harga_kirim, diskon_kirim, tambah_kirim, handling, qty_kirim, kecamatan, kabupaten, cust_group, harga_produk,
                                       qty_sisa, data_per, product_qty, bonus_qty, salesman_code, salesman_name, do_status, payment, mss_no_order,
                                       tiro_no_order, customer_tiro_code, parent_code, parent_name, promo_id, bonus_amount, discount_amount,
                                       cash_back_amount, promo_amount, sales_tim, pelunasan_hari, destination, dist_name)
  SELECT dist_code, do_date, do_no, customer_code, customer_name, product_code, product_name, order_qty, net_amount, warehouse,
         delivery_type, zona_kirim, harga_kirim, diskon_kirim, tambah_kirim, handling, qty_kirim, kecamatan, kabupaten,
         CASE WHEN cust_group = N'RETAIL' THEN NULL ELSE cust_group END, harga_produk, qty_sisa, CAST(SYSDATETIMEOFFSET() AS date),
         product_qty, bonus_qty, salesman_code, salesman_name, do_status, payment, mss_no_order, tiro_no_order, customer_tiro_code,
         parent_code, parent_name, promo_id, bonus_amount, discount_amount, cash_back_amount, promo_amount, sales_tim, pelunasan_hari,
         destination, dist_name FROM #j;

  SELECT @new = COUNT(*), @ton = ISNULL(SUM(sementrack.j073_ton(product_code, product_name, order_qty)), 0),
         @from = MIN(do_date), @to = MAX(do_date)
  FROM #j;
  SELECT @dists = N'[' + STRING_AGG(N'"' + STRING_ESCAPE(dist_code, 'json') + N'"', N',') WITHIN GROUP (ORDER BY dist_code) + N']'
  FROM (SELECT DISTINCT dist_code FROM #j) x;

  -- transaksi (pengganti J028) untuk distributor yang sumbernya J073, rentang tanggal file ini
  EXEC sementrack.transaksi_dari_j073 @from, @to, @dists, 1;

  INSERT INTO sementrack.kelola_log (dataset, aksi, created_by, source, file_name, date_from, date_to, dist_codes, rows_read, rows_saved, rows_deleted, status, finished_at)
  VALUES (N'j073', N'upload', @p_user, N'file', LEFT(@p_file, 200), @from, @to, @dists, @new, @new, @old, N'selesai', SYSDATETIMEOFFSET());
  COMMIT;
  SELECT @new AS rows_saved, @old AS rows_deleted, @ton AS ton, @from AS date_from, @to AS date_to, @dists AS dist_codes;
END
GO

/* ---------- 5. upload J028: lewati distributor + tanggal yang sudah dari J073 (menggantikan versi 06_upload_transaksi.sql) ---------- */
CREATE OR ALTER PROCEDURE sementrack.transaksi_commit @p_log bigint
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  DECLARE @from date, @to date, @dists nvarchar(max), @user nvarchar(200), @saved int, @deleted int,
          @dup nvarchar(max), @dup_n int, @msg nvarchar(2048), @wib datetimeoffset(3) = SWITCHOFFSET(SYSDATETIMEOFFSET(), '+07:00');

  BEGIN TRAN;
  SELECT @from = l.date_from, @to = l.date_to, @dists = l.dist_codes, @user = l.created_by
  FROM sementrack.kelola_log l WITH (UPDLOCK, HOLDLOCK)
  WHERE l.id = @p_log AND l.dataset = N'transaksi' AND l.aksi = N'upload' AND l.status = N'proses';
  IF @@ROWCOUNT = 0
  BEGIN
    SET @msg = CONCAT(N'upload ', @p_log, N' tidak ditemukan atau sudah selesai');
    THROW 52023, @msg, 1;
  END
  IF NOT EXISTS (SELECT 1 FROM sementrack.transaksi_staging s WHERE s.log_id = @p_log)
    THROW 52023, N'tidak ada baris untuk disimpan', 1;

  -- Nomor DO unik per distributor. DO distributor yang sama yang sudah ada di LUAR rentang tanggal file
  -- = kemungkinan data dobel / tanggal salah: tolak.
  SELECT @dup_n = COUNT(*),
         @dup = STRING_AGG(CASE WHEN rn <= 5 THEN dist_code + N' ' + do_no END, N', ') WITHIN GROUP (ORDER BY rn)
  FROM (SELECT s.dist_code, s.do_no, ROW_NUMBER() OVER (ORDER BY s.dist_code, s.do_no) AS rn
        FROM (SELECT DISTINCT dist_code, do_no FROM sementrack.transaksi_staging WHERE log_id = @p_log) s
        WHERE EXISTS (SELECT 1 FROM dbo.transaksi t WHERE t.dist_code = s.dist_code AND t.do_no = s.do_no
                      AND NOT (t.do_date BETWEEN @from AND @to))) x;
  IF @dup_n > 0
  BEGIN
    SET @msg = CONCAT(@dup_n, N' nomor DO di file sudah ada di tanggal lain untuk distributor yang sama, mis. ', @dup, N'. Periksa file agar tidak dobel.');
    THROW 52023, @msg, 1;
  END

  -- Kode produk / distributor harus sudah ada di master.
  SELECT @dup = STRING_AGG(x, N', ') WITHIN GROUP (ORDER BY x)
  FROM (SELECT TOP (10) x FROM (SELECT DISTINCT s.product_code AS x FROM sementrack.transaksi_staging s
        WHERE s.log_id = @p_log AND NOT EXISTS (SELECT 1 FROM dbo.produk p WHERE p.kode = s.product_code)) d ORDER BY x) z;
  IF @dup IS NOT NULL
  BEGIN
    SET @msg = CONCAT(N'Kode produk belum terdaftar di master produk: ', @dup, N'. Tambahkan dulu ke tabel produk.');
    THROW 52023, @msg, 1;
  END
  SELECT @dup = STRING_AGG(x, N', ') WITHIN GROUP (ORDER BY x)
  FROM (SELECT TOP (10) x FROM (SELECT DISTINCT s.dist_code AS x FROM sementrack.transaksi_staging s
        WHERE s.log_id = @p_log AND NOT EXISTS (SELECT 1 FROM dbo.distributor d WHERE d.dist_code = s.dist_code)) d ORDER BY x) z;
  IF @dup IS NOT NULL
  BEGIN
    SET @msg = CONCAT(N'Kode distributor belum terdaftar di master distributor: ', @dup, N'.');
    THROW 52023, @msg, 1;
  END

  -- satu simpan transaksi dalam satu waktu (PostgreSQL: LOCK TABLE ... SHARE ROW EXCLUSIVE)
  EXEC sp_getapplock @Resource = N'sementrack.transaksi', @LockMode = N'Exclusive', @LockOwner = N'Transaction';

  -- distributor yang transaksinya dari J073 (38_j073_penuh.sql): baris J028-nya sejak tanggal mulai tidak dipakai
  DELETE s FROM sementrack.transaksi_staging s
  WHERE s.log_id = @p_log
    AND EXISTS (SELECT 1 FROM sementrack.transaksi_sumber x WHERE x.dist_code = s.dist_code AND x.sumber = N'J073' AND s.do_date >= x.mulai);

  DELETE t FROM dbo.transaksi t
  WHERE t.do_date BETWEEN @from AND @to
    AND t.dist_code IN (SELECT v FROM OPENJSON(@dists) WITH (v nvarchar(200) '$'))
    AND NOT EXISTS (SELECT 1 FROM sementrack.transaksi_sumber x WHERE x.dist_code = t.dist_code AND x.sumber = N'J073' AND t.do_date >= x.mulai);
  SET @deleted = @@ROWCOUNT;

  -- toko baru otomatis masuk master toko (PostgreSQL: trigger ensure_transaksi_customer)
  INSERT INTO dbo.toko (cust_code, cust_name, dist_code, dist_name, latitude, longitude, zona)
  SELECT s.customer_code, MAX(NULLIF(TRIM(s.customer_name), N'')), MAX(NULLIF(TRIM(s.dist_code), N'')),
         MAX(NULLIF(TRIM(s.distributor_name), N'')), 0, 0, N'0'
  FROM sementrack.transaksi_staging s
  WHERE s.log_id = @p_log AND s.customer_code IS NOT NULL AND TRIM(s.customer_code) <> N''
    AND NOT EXISTS (SELECT 1 FROM dbo.toko t WHERE t.cust_code = s.customer_code)
  GROUP BY s.customer_code;

  INSERT INTO dbo.transaksi (dist_code, distributor_name, do_date, do_no, mss_no_order, payment, customer_code, customer_name,
    parent_customer_code, parent_customer_name, cust_group, delivery_type, product_code, product_name, destination,
    order_qty, bonus_qty, total_qty, net_amount, salesman_code, sales_tim, pelunasan_hari)
  SELECT dist_code, distributor_name, do_date, do_no, mss_no_order, payment, customer_code, customer_name,
    parent_customer_code, parent_customer_name, cust_group, delivery_type, product_code, product_name, destination,
    order_qty, bonus_qty, total_qty, net_amount, salesman_code, sales_tim, pelunasan_hari
  FROM sementrack.transaksi_staging WHERE log_id = @p_log;
  SET @saved = @@ROWCOUNT;

  DELETE FROM sementrack.transaksi_staging WHERE log_id = @p_log;
  UPDATE sementrack.kelola_log SET status = N'selesai', finished_at = SYSDATETIMEOFFSET(), rows_saved = @saved, rows_deleted = @deleted
  WHERE id = @p_log;

  -- status sinkronisasi (info "diperbarui" di web), jam WIB dibulatkan ke menit
  UPDATE dbo.status_sync
  SET tanggal_update = CAST(@wib AS date),
      jam_update = TIMEFROMPARTS(DATEPART(hour, @wib), DATEPART(minute, @wib), 0, 0, 0),
      keterangan = LEFT(N'Upload transaksi lewat web oleh ' + @user, 200)
  WHERE id = 1;
  COMMIT;

  SELECT @saved AS rows_saved, @deleted AS rows_deleted, @from AS date_from, @to AS date_to, @dists AS dist_codes;
END
GO

/* ---------- 6. tulis ulang transaksi 2026 dari J073 yang sudah tersimpan ---------- */
DECLARE @hari date = CAST(GETDATE() AS date);
EXEC sementrack.transaksi_dari_j073 '20260101', @hari, NULL, 0;
GO
SELECT s.dist_code, s.sumber, s.mulai,
       (SELECT COUNT(*) FROM dbo.transaksi t WHERE t.dist_code = s.dist_code AND t.do_date >= s.mulai) AS baris_transaksi
FROM sementrack.transaksi_sumber s ORDER BY s.dist_code;
