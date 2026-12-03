/* 42_rekap_do.sql — Rekap DO Harian admin BNN (file korin: sheet KAPAL, DARAT, DO TERMINAL DAERAH) dibaca otomatis
   oleh Nazam Auto Task (bagian DO FAS, file yang sama), lalu dicocokkan per no. order ke TIRO (Order Monitoring / OS DO)
   dan ke PO ERP (kapal). Jalankan setelah 02 dan 27. Aman diulang.
   - rekap_do: isi detail per tahun (diganti utuh tiap kirim), termasuk warna baris & arti warnanya (legenda di atas sheet KAPAL).
   - rekapdo_wilayah: wilayah Rekap -> kode distributor TIRO (opsional; tanpa isian dipakai tebakan otomatis dari order
     yang nomor & tanggalnya sama). Kelola Data -> Tabel -> Wilayah Rekap DO.
   - v_tiro_order: satu baris per order TIRO (ton order tanpa yang ditolak, ton terkirim, status, alasan tolak).
   - v_rekap_do: baris Rekap + status TIRO + selisih ton + kapal / SDO di PO ERP.
   - sellin_po_mortar: order mortar / thinbed (TR-30, TR-15) dari file OS DO TIRO. Tidak masuk angka OS DO semen, hanya untuk
     mencocokkan baris TR30 / TR15 di Rekap (sebelumnya terbaca "Belum ada di TIRO" karena mortar dibuang saat impor).
   - Pencocokan: akun TIRO wilayahnya dulu; akun lain hanya kalau nomor, tanggal DAN ton sama; lalu Sell In TIRO.
     Baris kembar ditandai dobel hanya kalau tanpa baris itu total Rekap sama dengan TIRO. */
SET NOCOUNT ON;
GO
ALTER TABLE sementrack.kelola_log DROP CONSTRAINT IF EXISTS CK_kelola_log_dataset_check;
ALTER TABLE sementrack.kelola_log ADD CONSTRAINT CK_kelola_log_dataset_check
  CHECK (dataset IN (N'transaksi', N'sellin', N'dofas', N'erp', N'j073', N'target', N'outstanding', N'tabel', N'stock', N'ongkos', N'harga', N'logistik', N'promo', N'kapal', N'rekapdo'));
GO
IF OBJECT_ID(N'sementrack.rekap_do', N'U') IS NULL
CREATE TABLE sementrack.rekap_do (
  tahun int NOT NULL, jenis nvarchar(10) NOT NULL, baris int NOT NULL,
  tgl_do date NULL, daerah nvarchar(100) NULL, wilayah nvarchar(200) NULL, nama_do nvarchar(200) NULL, ket_do nvarchar(100) NULL,
  kapal nvarchar(200) NULL, pel nvarchar(50) NULL, tipe nvarchar(100) NULL, semen nvarchar(20) NULL,
  zak decimal(20,3) NULL, ton decimal(20,3) NULL, harga decimal(20,2) NULL, total decimal(20,2) NULL, cif nvarchar(20) NULL,
  sj decimal(20,3) NULL, kelipatan decimal(20,3) NULL, no_order nvarchar(100) NULL, ket nvarchar(400) NULL,
  bnn nvarchar(200) NULL, pr nvarchar(100) NULL, po nvarchar(100) NULL, sdo nvarchar(100) NULL, mdo nvarchar(100) NULL, bulan int NULL,
  status nvarchar(30) NULL, warna nvarchar(30) NULL, status_admin nvarchar(200) NULL,
  diunggah datetime2(0) NOT NULL CONSTRAINT DF_rekap_do_diunggah DEFAULT (SYSDATETIME()),
  CONSTRAINT PK_rekap_do PRIMARY KEY (tahun, jenis, baris)
);
GO
IF OBJECT_ID(N'sementrack.rekapdo_wilayah', N'U') IS NULL
CREATE TABLE sementrack.rekapdo_wilayah (
  wilayah nvarchar(200) NOT NULL CONSTRAINT PK_rekapdo_wilayah PRIMARY KEY,
  tiro_kode nvarchar(20) NOT NULL
);
GO
IF OBJECT_ID(N'sementrack.rekapdo_wilayah_auto', N'U') IS NULL
CREATE TABLE sementrack.rekapdo_wilayah_auto (
  wilayah nvarchar(200) NOT NULL CONSTRAINT PK_rekapdo_wilayah_auto PRIMARY KEY,
  tiro_kode nvarchar(20) NOT NULL, cocok int NOT NULL
);
GO
MERGE sementrack.tabel_edit AS t
USING (SELECT N'rekapdo_wilayah' AS id, 81 AS urutan, N'Master' AS grup, N'Wilayah Rekap DO -> kode TIRO' AS label,
              N'Kolom WILAYAH / NAMA DO di Rekap DO Harian dan kode distributor TIRO-nya (mis. KB = 7393, CB = 7392, subdist Riau = 4401). Kosong = ditebak otomatis dari order yang nomor & tanggalnya sama.' AS keterangan,
              N'sementrack.rekapdo_wilayah' AS objek, N'["wilayah"]' AS pk,
              N'[{"name":"wilayah","label":"Wilayah / nama DO","tipe":"text","wajib":true},{"name":"tiro_kode","label":"Kode TIRO","tipe":"text","wajib":true}]' AS kolom,
              N'[]' AS filter, N'wilayah' AS urut) AS s
ON t.id = s.id
WHEN MATCHED THEN UPDATE SET urutan = s.urutan, grup = s.grup, label = s.label, keterangan = s.keterangan, objek = s.objek, pk = s.pk, kolom = s.kolom, filter = s.filter, urut = s.urut
WHEN NOT MATCHED THEN INSERT (id, urutan, grup, label, keterangan, objek, pk, kolom, filter, urut)
  VALUES (s.id, s.urutan, s.grup, s.label, s.keterangan, s.objek, s.pk, s.kolom, s.filter, s.urut);
GO

IF OBJECT_ID(N'sementrack.sellin_po_mortar', N'U') IS NULL
CREATE TABLE sementrack.sellin_po_mortar (
  distributor nvarchar(200) NOT NULL, order_no nvarchar(100) NOT NULL, tipe_produk nvarchar(200) NOT NULL, tanggal_order date NOT NULL,
  estimasi_kirim date NULL, kirim_terakhir date NULL, status_order nvarchar(50) NOT NULL, alasan_reject nvarchar(400) NULL,
  asal_pengiriman nvarchar(200) NULL, tipe_pesanan nvarchar(50) NULL, loco_franco nvarchar(50) NULL,
  order_qty decimal(20,3) NOT NULL CONSTRAINT DF_sellin_po_mortar_order_qty DEFAULT (0),
  delivery_qty decimal(20,3) NOT NULL CONSTRAINT DF_sellin_po_mortar_delivery_qty DEFAULT (0),
  kg decimal(10,3) NOT NULL CONSTRAINT DF_sellin_po_mortar_kg DEFAULT (40),
  sdo_awal nvarchar(50) NULL, sdo_akhir nvarchar(50) NULL, sdo_jumlah int NOT NULL CONSTRAINT DF_sellin_po_mortar_sdo DEFAULT (0),
  truk_jumlah int NOT NULL CONSTRAINT DF_sellin_po_mortar_truk DEFAULT (0), kirim_pertama date NULL,
  diunggah datetime2(0) NOT NULL CONSTRAINT DF_sellin_po_mortar_diunggah DEFAULT (SYSDATETIME()),
  CONSTRAINT PK_sellin_po_mortar PRIMARY KEY (distributor, order_no, tipe_produk)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'sellin_po_mortar_tgl_idx' AND object_id = OBJECT_ID(N'sementrack.sellin_po_mortar'))
  CREATE INDEX sellin_po_mortar_tgl_idx ON sementrack.sellin_po_mortar (tanggal_order);
GO

CREATE OR ALTER VIEW sementrack.v_tiro_order AS
SELECT x.kode, x.o AS order_no, MIN(p.tanggal_order) AS tanggal_order, MAX(p.estimasi_kirim) AS estimasi_kirim, MAX(p.kirim_terakhir) AS kirim_terakhir,
       CAST(SUM(CASE WHEN p.status_order <> N'Reject' THEN p.order_qty * p.kg / 1000.0 ELSE 0 END) AS decimal(20,3)) AS ton_order,
       CAST(SUM(ISNULL(p.delivery_qty, 0) * p.kg / 1000.0) AS decimal(20,3)) AS ton_kirim,
       CAST(SUM(CASE WHEN p.status_order = N'Reject' THEN p.order_qty * p.kg / 1000.0 ELSE 0 END) AS decimal(20,3)) AS ton_tolak,
       MAX(CASE WHEN p.status_order = N'Not Verified' THEN 1 ELSE 0 END) AS ada_belum_verifikasi,
       MAX(p.alasan_reject) AS alasan_tolak, MAX(p.asal_pengiriman) AS asal, MAX(p.tipe_pesanan) AS tipe_pesanan, MAX(p.loco_franco) AS loco_franco,
       MAX(p.semen) AS semen, COUNT(*) AS baris, MAX(p.posisi) AS posisi, MAX(p.mortar) AS mortar
FROM (
  SELECT p.distributor, p.order_no, p.tanggal_order, p.estimasi_kirim, p.kirim_terakhir, p.status_order, p.alasan_reject, p.asal_pengiriman,
         p.tipe_pesanan, p.loco_franco, p.order_qty, p.delivery_qty, p.kg, p.semen, u.posisi, 0 AS mortar
  FROM sementrack.sellin_po p JOIN sementrack.sellin_po_upload u ON u.id = p.upload_id
  UNION ALL
  SELECT m.distributor, m.order_no, m.tanggal_order, m.estimasi_kirim, m.kirim_terakhir, m.status_order, m.alasan_reject, m.asal_pengiriman,
         m.tipe_pesanan, m.loco_franco, m.order_qty, m.delivery_qty, m.kg, N'MORTAR', NULL, 1
  FROM sementrack.sellin_po_mortar m
) p
CROSS APPLY (SELECT LEFT(p.distributor, CHARINDEX(N' - ', p.distributor + N' - ') - 1) AS kode,
                    LEFT(p.order_no, CHARINDEX(N' - ', p.order_no + N' - ') - 1) AS o) x
GROUP BY x.kode, x.o;
GO

CREATE OR ALTER PROCEDURE sementrack.rekapdo_simpan @p_tahun int, @p_rows nvarchar(max), @p_user nvarchar(100), @p_file nvarchar(400) = NULL
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  IF @p_tahun IS NULL OR @p_tahun < 2020 OR @p_tahun > 2100 THROW 52023, N'Tahun Rekap DO tidak valid', 1;
  IF ISJSON(@p_rows) = 0 THROW 52023, N'Baris Rekap DO tidak valid', 1;
  SELECT * INTO #r FROM OPENJSON(@p_rows) WITH (
    jenis nvarchar(10) '$.jenis', baris int '$.baris', tgl_do nvarchar(20) '$.tgl_do', daerah nvarchar(100) '$.daerah', wilayah nvarchar(200) '$.wilayah',
    nama_do nvarchar(200) '$.nama_do', ket_do nvarchar(100) '$.ket_do', kapal nvarchar(200) '$.kapal', pel nvarchar(50) '$.pel', tipe nvarchar(100) '$.tipe',
    semen nvarchar(20) '$.semen', zak nvarchar(40) '$.zak', ton nvarchar(40) '$.ton', harga nvarchar(40) '$.harga', total nvarchar(40) '$.total',
    cif nvarchar(20) '$.cif', sj nvarchar(40) '$.sj', kelipatan nvarchar(40) '$.kelipatan', no_order nvarchar(100) '$.no_order', ket nvarchar(400) '$.ket',
    bnn nvarchar(200) '$.bnn', pr nvarchar(100) '$.pr', po nvarchar(100) '$.po', sdo nvarchar(100) '$.sdo', mdo nvarchar(100) '$.mdo', bulan nvarchar(10) '$.bulan',
    status nvarchar(30) '$.status', warna nvarchar(30) '$.warna', status_admin nvarchar(200) '$.status_admin');
  IF NOT EXISTS (SELECT 1 FROM #r) THROW 52023, N'Tidak ada baris Rekap DO', 1;
  IF EXISTS (SELECT 1 FROM #r WHERE jenis NOT IN (N'kapal', N'darat', N'terminal') OR baris IS NULL) THROW 52023, N'Jenis / nomor baris Rekap DO tidak valid', 1;
  DECLARE @old int, @new int;
  BEGIN TRAN;
  DELETE FROM sementrack.rekap_do WHERE tahun = @p_tahun; SET @old = @@ROWCOUNT;
  INSERT INTO sementrack.rekap_do (tahun, jenis, baris, tgl_do, daerah, wilayah, nama_do, ket_do, kapal, pel, tipe, semen, zak, ton, harga, total, cif,
    sj, kelipatan, no_order, ket, bnn, pr, po, sdo, mdo, bulan, status, warna, status_admin)
  SELECT @p_tahun, jenis, baris, TRY_CONVERT(date, tgl_do, 23), NULLIF(TRIM(daerah), N''), NULLIF(TRIM(wilayah), N''), NULLIF(TRIM(nama_do), N''), NULLIF(TRIM(ket_do), N''),
    NULLIF(TRIM(kapal), N''), NULLIF(TRIM(pel), N''), NULLIF(TRIM(tipe), N''), NULLIF(NULLIF(TRIM(semen), N''), N'-'),
    TRY_CONVERT(decimal(20,3), zak), TRY_CONVERT(decimal(20,3), ton), TRY_CONVERT(decimal(20,2), harga), TRY_CONVERT(decimal(20,2), total), NULLIF(TRIM(cif), N''),
    TRY_CONVERT(decimal(20,3), sj), TRY_CONVERT(decimal(20,3), kelipatan), NULLIF(TRIM(no_order), N''), NULLIF(NULLIF(TRIM(ket), N''), N'-'),
    NULLIF(NULLIF(TRIM(bnn), N''), N'-'), NULLIF(NULLIF(TRIM(pr), N''), N'-'), NULLIF(NULLIF(TRIM(po), N''), N'-'), NULLIF(NULLIF(TRIM(sdo), N''), N'-'),
    NULLIF(NULLIF(TRIM(mdo), N''), N'-'), TRY_CONVERT(int, bulan), NULLIF(TRIM(status), N''), NULLIF(warna, N''), NULLIF(TRIM(status_admin), N'')
  FROM #r;
  SET @new = @@ROWCOUNT;
  INSERT INTO sementrack.kelola_log (dataset, aksi, created_by, source, file_name, date_from, date_to, dist_codes, rows_read, rows_saved, rows_deleted, status, finished_at)
  VALUES (N'rekapdo', N'upload', @p_user, N'file', LEFT(@p_file, 200), (SELECT MIN(tgl_do) FROM sementrack.rekap_do WHERE tahun = @p_tahun),
          (SELECT MAX(tgl_do) FROM sementrack.rekap_do WHERE tahun = @p_tahun), NULL, @new, @new, @old, N'selesai', SYSDATETIMEOFFSET());
  COMMIT;
  EXEC sementrack.rekapdo_hitung;
  SELECT @new AS rows_saved, @old AS rows_deleted,
         (SELECT SUM(ton) FROM sementrack.rekap_do WHERE tahun = @p_tahun AND ISNULL(status, N'') <> N'CANCEL') AS ton,
         (SELECT MAX(tgl_do) FROM sementrack.rekap_do WHERE tahun = @p_tahun) AS tgl_terakhir;
END
GO


/* Hasil pencocokan disimpan (rekap_do_tiro), dihitung ulang tiap Rekap DO / OS DO TIRO / kapal diunggah:
   halaman Rekap DO cukup membaca tabel, tidak merangkum seluruh TIRO tiap kali dibuka. */
IF OBJECT_ID(N'sementrack.rekap_do_tiro', N'U') IS NULL
CREATE TABLE sementrack.rekap_do_tiro (
  tahun int NOT NULL, jenis nvarchar(10) NOT NULL, baris int NOT NULL,
  tiro_kode nvarchar(20) NULL, tiro_tanggal date NULL, estimasi_kirim date NULL, kirim_terakhir date NULL,
  tiro_ton decimal(20,3) NULL, tiro_kirim decimal(20,3) NULL, tiro_tolak decimal(20,3) NULL, alasan_tolak nvarchar(400) NULL, tiro_asal nvarchar(200) NULL,
  tiro_posisi date NULL, status_tiro nvarchar(40) NOT NULL, ton_order_rekap decimal(20,3) NULL, selisih_ton decimal(20,3) NULL,
  erp_kapal nvarchar(200) NULL, erp_sdo nvarchar(100) NULL, erp_ton decimal(20,3) NULL, erp_ton_grr decimal(20,3) NULL, kapal_beda bit NOT NULL,
  dihitung datetime2(0) NOT NULL CONSTRAINT DF_rekap_do_tiro_dihitung DEFAULT (SYSDATETIME()),
  CONSTRAINT PK_rekap_do_tiro PRIMARY KEY (tahun, jenis, baris)
);
GO
-- SDO dari Sell In TIRO (kolom SDO di file Rekap tidak dipakai: sering tidak diisi admin)
IF COL_LENGTH(N'sementrack.rekap_do_tiro', N'sdo_jumlah') IS NULL
  ALTER TABLE sementrack.rekap_do_tiro ADD sdo_awal nvarchar(50) NULL, sdo_akhir nvarchar(50) NULL, sdo_jumlah int NULL, truk_jumlah int NULL,
    kirim_pertama date NULL, kirim_ton decimal(20,3) NULL;
GO
-- pencocokan lebih teliti: akun TIRO lain, saran no. order (salah ketik), baris dobel, sumber Sell In, order mortar
IF COL_LENGTH(N'sementrack.rekap_do_tiro', N'akun_lain') IS NULL
  ALTER TABLE sementrack.rekap_do_tiro ADD kode_wilayah nvarchar(20) NULL, akun_lain bit NULL, dobel bit NULL, saran_order nvarchar(100) NULL,
    mortar bit NULL, sumber nvarchar(20) NULL;
GO
CREATE OR ALTER PROCEDURE sementrack.rekapdo_hitung
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  IF OBJECT_ID(N'sementrack.rekap_do', N'U') IS NULL RETURN;
  DECLARE @posisi date = (SELECT MAX(u.posisi) FROM sementrack.sellin_po_upload u);
  -- order bertanggal sesudah akhir rentang file OS DO TIRO terakhir belum mungkin ada di TIRO
  DECLARE @batas date = (SELECT MAX(u.date_to) FROM sementrack.sellin_po_upload u WHERE u.status = N'selesai');

  -- order TIRO bernomor / bertanggal sama dengan Rekap (satu kali rangkum)
  SELECT t.* INTO #t FROM sementrack.v_tiro_order t
  WHERE EXISTS (SELECT 1 FROM sementrack.rekap_do r WHERE r.no_order = t.order_no)
     OR EXISTS (SELECT 1 FROM sementrack.rekap_do r WHERE r.tgl_do = t.tanggal_order);
  CREATE INDEX ix_t_o ON #t (order_no);
  CREATE INDEX ix_t_tgl ON #t (tanggal_order);

  -- tebakan wilayah -> kode TIRO: minimal 3 order cocok (nomor & tanggal sama) dan mayoritas
  DELETE FROM sementrack.rekapdo_wilayah_auto;
  INSERT INTO sementrack.rekapdo_wilayah_auto (wilayah, tiro_kode, cocok)
  SELECT wilayah, kode, n FROM (
    SELECT r.wilayah, t.kode, COUNT(*) AS n, SUM(COUNT(*)) OVER (PARTITION BY r.wilayah) AS tot,
           ROW_NUMBER() OVER (PARTITION BY r.wilayah ORDER BY COUNT(*) DESC, t.kode) AS rn
    FROM sementrack.rekap_do r JOIN #t t ON t.order_no = r.no_order AND t.tanggal_order = r.tgl_do
    WHERE r.wilayah IS NOT NULL GROUP BY r.wilayah, t.kode) x
  WHERE rn = 1 AND n >= 3 AND n * 2 > tot;

  -- SDO yang sudah keluar per order: Sell In TIRO + order mortar
  SELECT y.kode, y.o, MIN(y.sdo_awal) AS sdo_awal, MAX(y.sdo_akhir) AS sdo_akhir, SUM(y.sdo_jumlah) AS sdo_jumlah, SUM(y.truk_jumlah) AS truk_jumlah,
         MIN(y.kirim_pertama) AS kirim_pertama, SUM(y.kirim_ton) AS kirim_ton, MIN(y.tgl_order) AS tgl_order
  INTO #s
  FROM (
    SELECT x.kode, x.o, MIN(b.sdo) AS sdo_awal, MAX(b.sdo) AS sdo_akhir, COUNT(DISTINCT b.sdo) AS sdo_jumlah, COUNT(DISTINCT b.nomor_truk) AS truk_jumlah,
           MIN(b.tanggal) AS kirim_pertama, CAST(SUM(b.ton) AS decimal(20,3)) AS kirim_ton, MIN(b.tanggal_order) AS tgl_order
    FROM sementrack.sellin_bnn b
    CROSS APPLY (SELECT LEFT(b.distributor, CHARINDEX(N' - ', b.distributor + N' - ') - 1) AS kode,
                        LEFT(b.order_no, CHARINDEX(N' - ', b.order_no + N' - ') - 1) AS o) x
    WHERE b.sdo IS NOT NULL AND EXISTS (SELECT 1 FROM sementrack.rekap_do r WHERE r.no_order = x.o)
    GROUP BY x.kode, x.o
    UNION ALL
    SELECT x.kode, x.o, m.sdo_awal, m.sdo_akhir, m.sdo_jumlah, m.truk_jumlah, m.kirim_pertama, CAST(m.delivery_qty * m.kg / 1000.0 AS decimal(20,3)), m.tanggal_order
    FROM sementrack.sellin_po_mortar m
    CROSS APPLY (SELECT LEFT(m.distributor, CHARINDEX(N' - ', m.distributor + N' - ') - 1) AS kode,
                        LEFT(m.order_no, CHARINDEX(N' - ', m.order_no + N' - ') - 1) AS o) x
    WHERE m.sdo_jumlah > 0 AND EXISTS (SELECT 1 FROM sementrack.rekap_do r WHERE r.no_order = x.o)
  ) y
  GROUP BY y.kode, y.o;
  CREATE INDEX ix_s_o ON #s (o);

  -- baris Rekap + kode wilayah + penanda baris kembar + total per nomor & tanggal
  SELECT r.tahun, r.jenis, r.baris, r.no_order, r.status, r.ton, r.tgl_do, r.kapal, r.po, ISNULL(w.tiro_kode, wa.tiro_kode) AS kode,
         CASE WHEN ISNULL(r.status, N'') <> N'CANCEL' AND r.no_order IS NOT NULL
              THEN ROW_NUMBER() OVER (PARTITION BY r.tahun, r.jenis, r.no_order, r.tgl_do, r.ton, ISNULL(r.semen, N''), ISNULL(r.kapal, N''), ISNULL(r.wilayah, N'')
                                      ORDER BY r.baris) ELSE 1 END AS rn,
         SUM(CASE WHEN ISNULL(r.status, N'') <> N'CANCEL' THEN r.ton END) OVER (PARTITION BY r.tahun, r.no_order, r.tgl_do) AS s_tgl
  INTO #r0 FROM sementrack.rekap_do r
  LEFT JOIN sementrack.rekapdo_wilayah w ON w.wilayah = r.wilayah
  LEFT JOIN sementrack.rekapdo_wilayah_auto wa ON wa.wilayah = r.wilayah;

  -- order TIRO: utamakan akun wilayahnya; akun lain hanya kalau nomor, tanggal DAN ton sama
  -- (nomor order TIRO berurut per akun, jadi nomor yang sama di akun lain sering ada di awal bulan)
  SELECT r0.*, t.kode AS t_kode, t.order_no AS t_order, t.tanggal_order, t.estimasi_kirim, t.kirim_terakhir, t.ton_order, t.ton_kirim, t.ton_tolak,
         t.alasan_tolak, t.asal, t.ada_belum_verifikasi, t.mortar, t.ton_order + t.ton_tolak AS t_tot
  INTO #r1 FROM #r0 r0
  OUTER APPLY (
    SELECT TOP (1) t.* FROM #t t
    WHERE t.order_no = r0.no_order
      AND (t.kode = r0.kode
           OR (ABS(DATEDIFF(day, r0.tgl_do, t.tanggal_order)) <= CASE WHEN r0.kode IS NULL THEN 7 ELSE 0 END
               AND (ABS(t.ton_order + t.ton_tolak - ISNULL(r0.ton, 0)) <= GREATEST(1, 0.05 * ISNULL(r0.ton, 0))
                    OR ABS(t.ton_order + t.ton_tolak - ISNULL(r0.s_tgl, 0)) <= GREATEST(1, 0.05 * ISNULL(r0.s_tgl, 0))
                    OR ABS(t.ton_order - ISNULL(r0.s_tgl, 0)) <= GREATEST(1, 0.05 * ISNULL(r0.s_tgl, 0)))))
    ORDER BY CASE WHEN t.kode = r0.kode THEN 0 ELSE 1 END, ABS(DATEDIFF(day, r0.tgl_do, t.tanggal_order)), ABS(t.ton_order - ISNULL(r0.ton, 0))) t;

  -- total Rekap per order: semua baris, dan tanpa baris kembar
  SELECT r1.*,
         SUM(CASE WHEN ISNULL(r1.status, N'') <> N'CANCEL' THEN r1.ton END) OVER (PARTITION BY ISNULL(r1.t_kode, r1.kode), r1.no_order, r1.tahun) AS s_all,
         SUM(CASE WHEN ISNULL(r1.status, N'') <> N'CANCEL' AND r1.rn = 1 THEN r1.ton END) OVER (PARTITION BY ISNULL(r1.t_kode, r1.kode), r1.no_order, r1.tahun) AS s_unik
  INTO #r2 FROM #r1 r1;
  -- Rekap dianggap sama dengan TIRO kalau sama dengan ton yang diterima ITP, atau dengan ton order termasuk yang ditolak (selisih <= 5%);
  -- baris kembar dianggap dobel hanya kalau tanpa baris itu total Rekap jadi sama dengan TIRO
  SELECT r2.*, u.pakai_unik, CAST(CASE WHEN u.pakai_unik = 1 THEN r2.s_unik ELSE r2.s_all END AS decimal(20,3)) AS s_pakai
  INTO #r FROM #r2 r2
  CROSS APPLY (SELECT CASE WHEN r2.t_order IS NOT NULL
      AND NOT (ABS(r2.s_all - r2.ton_order) <= GREATEST(1, 0.05 * r2.ton_order) OR ABS(r2.s_all - r2.t_tot) <= GREATEST(1, 0.05 * r2.t_tot))
      AND (ABS(r2.s_unik - r2.ton_order) <= GREATEST(1, 0.05 * r2.ton_order) OR ABS(r2.s_unik - r2.t_tot) <= GREATEST(1, 0.05 * r2.t_tot))
      THEN 1 ELSE 0 END AS pakai_unik) u;

  BEGIN TRAN;
  DELETE FROM sementrack.rekap_do_tiro;
  INSERT INTO sementrack.rekap_do_tiro (tahun, jenis, baris, tiro_kode, tiro_tanggal, estimasi_kirim, kirim_terakhir, tiro_ton, tiro_kirim, tiro_tolak,
    alasan_tolak, tiro_asal, tiro_posisi, status_tiro, ton_order_rekap, selisih_ton, erp_kapal, erp_sdo, erp_ton, erp_ton_grr, kapal_beda,
    sdo_awal, sdo_akhir, sdo_jumlah, truk_jumlah, kirim_pertama, kirim_ton, kode_wilayah, akun_lain, dobel, saran_order, mortar, sumber)
  SELECT r.tahun, r.jenis, r.baris, COALESCE(r.t_kode, sx.kode, r.kode), r.tanggal_order, r.estimasi_kirim, r.kirim_terakhir, r.ton_order, r.ton_kirim, r.ton_tolak,
         LEFT(r.alasan_tolak, 400), LEFT(r.asal, 200), @posisi,
         CASE WHEN r.status = N'CANCEL' THEN N'Batal'
              WHEN r.no_order IS NULL OR r.no_order LIKE N'%[^0-9]%' THEN N'Tanpa no. order'
              WHEN r.t_order IS NULL AND sx.o IS NOT NULL THEN N'Terkirim'
              WHEN r.t_order IS NULL AND r.tgl_do > ISNULL(@batas, @posisi) THEN N'Menunggu data TIRO'
              WHEN r.t_order IS NULL THEN N'Belum ada di TIRO'
              WHEN r.ton_order = 0 AND r.ton_tolak > 0 THEN N'Ditolak ITP'
              WHEN r.ada_belum_verifikasi = 1 THEN N'Belum verifikasi ITP'
              WHEN r.ton_kirim >= r.ton_order - 0.01 THEN N'Terkirim'
              WHEN r.ton_kirim > 0 THEN N'Terkirim sebagian'
              ELSE N'Belum dikirim' END,
         r.s_pakai,
         -- selisih terhadap ton diterima ITP; kalau Rekap = order termasuk yang ditolak, selisihnya terhadap angka itu
         CASE WHEN r.t_order IS NULL OR ISNULL(r.status, N'') = N'CANCEL' THEN NULL
              WHEN ABS(r.s_pakai - r.ton_order) <= GREATEST(1, 0.05 * r.ton_order) THEN r.s_pakai - r.ton_order
              WHEN ABS(r.s_pakai - r.t_tot) <= GREATEST(1, 0.05 * r.t_tot) THEN r.s_pakai - r.t_tot
              ELSE r.s_pakai - r.ton_order END,
         po.kapal, po.schedule_code, po.ton, po.ton_grr,
         CASE WHEN po.kapal IS NOT NULL AND r.kapal IS NOT NULL
               AND UPPER(REPLACE(REPLACE(po.kapal, N',KM', N''), N' ', N'')) <> UPPER(REPLACE(REPLACE(r.kapal, N',KM', N''), N' ', N'')) THEN 1 ELSE 0 END,
         sx.sdo_awal, sx.sdo_akhir, sx.sdo_jumlah, sx.truk_jumlah, sx.kirim_pertama, sx.kirim_ton,
         r.kode,
         CASE WHEN r.kode IS NOT NULL AND COALESCE(r.t_kode, sx.kode) IS NOT NULL AND COALESCE(r.t_kode, sx.kode) <> r.kode THEN 1 ELSE 0 END,
         CASE WHEN r.pakai_unik = 1 AND r.rn > 1 THEN 1 ELSE 0 END,
         sg.order_no, ISNULL(r.mortar, 0),
         CASE WHEN r.t_order IS NOT NULL THEN N'OS DO' WHEN sx.o IS NOT NULL THEN N'Sell In' END
  FROM #r r
  OUTER APPLY (SELECT TOP (1) sd.* FROM #s sd
               WHERE sd.o = r.no_order
                 AND (sd.kode = r.t_kode
                      OR (r.t_kode IS NULL AND (sd.kode = r.kode
                          OR (sd.tgl_order = r.tgl_do AND ABS(sd.kirim_ton - ISNULL(r.ton, 0)) <= GREATEST(1, 0.05 * ISNULL(r.ton, 0))))))
               ORDER BY CASE WHEN sd.kode = r.kode THEN 0 ELSE 1 END) sx
  -- saran no. order: nomor beda tipis (±30), tanggal & ton sama, di akun yang sama, belum dipakai baris Rekap lain
  OUTER APPLY (SELECT TOP (1) t.order_no FROM #t t
               WHERE r.t_order IS NULL AND sx.o IS NULL AND ISNULL(r.status, N'') <> N'CANCEL'
                 AND r.no_order NOT LIKE N'%[^0-9]%' AND LEN(r.no_order) BETWEEN 6 AND 12
                 AND t.tanggal_order = r.tgl_do AND (r.kode IS NULL OR t.kode = r.kode)
                 AND t.order_no NOT LIKE N'%[^0-9]%' AND LEN(t.order_no) BETWEEN 6 AND 12
                 AND ABS(CAST(t.order_no AS bigint) - CAST(r.no_order AS bigint)) BETWEEN 1 AND 30
                 AND ABS(t.ton_order - ISNULL(r.ton, 0)) <= GREATEST(1, 0.05 * ISNULL(r.ton, 0))
                 AND NOT EXISTS (SELECT 1 FROM sementrack.rekap_do q WHERE q.no_order = t.order_no)
               ORDER BY ABS(CAST(t.order_no AS bigint) - CAST(r.no_order AS bigint))) sg
  OUTER APPLY (SELECT TOP (1) p.kapal, p.schedule_code, SUM(p.ton) OVER () AS ton, SUM(p.ton_grr) OVER () AS ton_grr
               FROM sementrack.kapal_po p WHERE r.po IS NOT NULL AND p.po_code = r.po) po;
  COMMIT;
END
GO
CREATE OR ALTER PROCEDURE sementrack.sellin_po_mortar_simpan @p_from date, @p_to date, @p_rows nvarchar(max)
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  IF ISJSON(@p_rows) = 0 THROW 52023, N'Baris mortar tidak valid', 1;
  SELECT * INTO #m FROM OPENJSON(@p_rows) WITH (
    distributor nvarchar(200) '$.distributor', order_no nvarchar(100) '$.order_no', tipe_produk nvarchar(200) '$.tipe_produk',
    tanggal_order nvarchar(20) '$.tanggal_order', estimasi_kirim nvarchar(20) '$.estimasi_kirim', kirim_terakhir nvarchar(20) '$.kirim_terakhir',
    status_order nvarchar(50) '$.status_order', alasan_reject nvarchar(400) '$.alasan_reject', asal_pengiriman nvarchar(200) '$.asal_pengiriman',
    tipe_pesanan nvarchar(50) '$.tipe_pesanan', loco_franco nvarchar(50) '$.loco_franco', order_qty decimal(20,3) '$.order_qty',
    delivery_qty decimal(20,3) '$.delivery_qty', kg decimal(10,3) '$.kg', sdo_awal nvarchar(50) '$.sdo_awal', sdo_akhir nvarchar(50) '$.sdo_akhir',
    sdo_jumlah int '$.sdo_jumlah', truk_jumlah int '$.truk_jumlah', kirim_pertama nvarchar(20) '$.kirim_pertama');
  DECLARE @old int = 0, @new int = 0;
  BEGIN TRAN;
  IF @p_from IS NOT NULL AND @p_to IS NOT NULL
  BEGIN
    DELETE FROM sementrack.sellin_po_mortar WHERE tanggal_order BETWEEN @p_from AND @p_to;
    SET @old = @@ROWCOUNT;
  END
  -- order yang tanggalnya di luar rentang: diganti dengan isi file
  DELETE m FROM sementrack.sellin_po_mortar m
  WHERE EXISTS (SELECT 1 FROM #m x WHERE x.distributor = m.distributor AND x.order_no = m.order_no AND x.tipe_produk = m.tipe_produk);
  INSERT INTO sementrack.sellin_po_mortar (distributor, order_no, tipe_produk, tanggal_order, estimasi_kirim, kirim_terakhir, status_order, alasan_reject,
    asal_pengiriman, tipe_pesanan, loco_franco, order_qty, delivery_qty, kg, sdo_awal, sdo_akhir, sdo_jumlah, truk_jumlah, kirim_pertama)
  SELECT distributor, order_no, ISNULL(tipe_produk, N''), TRY_CONVERT(date, tanggal_order, 23), TRY_CONVERT(date, estimasi_kirim, 23),
         TRY_CONVERT(date, kirim_terakhir, 23), ISNULL(status_order, N''), alasan_reject, asal_pengiriman, tipe_pesanan, loco_franco,
         ISNULL(order_qty, 0), ISNULL(delivery_qty, 0), ISNULL(kg, 40), sdo_awal, sdo_akhir, ISNULL(sdo_jumlah, 0), ISNULL(truk_jumlah, 0),
         TRY_CONVERT(date, kirim_pertama, 23)
  FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY distributor, order_no, tipe_produk ORDER BY (SELECT 0)) AS rn FROM #m) x
  WHERE rn = 1 AND distributor IS NOT NULL AND order_no IS NOT NULL AND TRY_CONVERT(date, tanggal_order, 23) IS NOT NULL;
  SET @new = @@ROWCOUNT;
  COMMIT;
  EXEC sementrack.rekapdo_hitung;
  SELECT @new AS rows_saved, @old AS rows_deleted;
END
GO
CREATE OR ALTER VIEW sementrack.v_rekap_do AS
SELECT r.tahun, r.jenis, r.baris, r.tgl_do, r.daerah, r.wilayah, r.nama_do, r.ket_do, r.kapal, r.pel, r.tipe, r.semen, r.zak, r.ton, r.harga, r.total, r.cif,
       r.sj, r.kelipatan, r.no_order, r.ket, r.bnn, r.pr, r.po, r.sdo, r.mdo, r.bulan, r.status, r.warna, r.status_admin, r.diunggah,
       x.tiro_kode, x.tiro_tanggal, x.estimasi_kirim, x.kirim_terakhir, x.tiro_ton, x.tiro_kirim, x.tiro_tolak, x.alasan_tolak, x.tiro_asal, x.tiro_posisi,
       ISNULL(x.status_tiro, N'Belum dicocokkan') AS status_tiro, x.ton_order_rekap, x.selisih_ton,
       x.erp_kapal, x.erp_sdo, x.erp_ton, x.erp_ton_grr, CAST(ISNULL(x.kapal_beda, 0) AS int) AS kapal_beda,
       x.sdo_awal, x.sdo_akhir, x.sdo_jumlah, x.truk_jumlah, x.kirim_pertama, x.kirim_ton,
       x.kode_wilayah, CAST(ISNULL(x.akun_lain, 0) AS int) AS akun_lain, CAST(ISNULL(x.dobel, 0) AS int) AS dobel, x.saran_order,
       CAST(ISNULL(x.mortar, 0) AS int) AS mortar, x.sumber
FROM sementrack.rekap_do r
LEFT JOIN sementrack.rekap_do_tiro x ON x.tahun = r.tahun AND x.jenis = r.jenis AND x.baris = r.baris;
GO
EXEC sementrack.rekapdo_hitung;
GO
SELECT status_tiro, COUNT(*) AS baris, SUM(ton) AS ton FROM sementrack.v_rekap_do GROUP BY status_tiro ORDER BY baris DESC;
