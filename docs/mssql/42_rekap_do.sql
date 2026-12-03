/* 42_rekap_do.sql — Rekap DO Harian admin BNN (file korin: sheet KAPAL, DARAT, DO TERMINAL DAERAH) dibaca otomatis
   oleh Nazam Auto Task (bagian DO FAS, file yang sama), lalu dicocokkan per no. order ke TIRO (Order Monitoring / OS DO)
   dan ke PO ERP (kapal). Jalankan setelah 02 dan 27. Aman diulang.
   - rekap_do: isi detail per tahun (diganti utuh tiap kirim), termasuk warna baris & arti warnanya (legenda di atas sheet KAPAL).
   - rekapdo_wilayah: wilayah Rekap -> kode distributor TIRO (opsional; tanpa isian dipakai tebakan otomatis dari order
     yang nomor & tanggalnya sama). Kelola Data -> Tabel -> Wilayah Rekap DO.
   - v_tiro_order: satu baris per order TIRO (ton order tanpa yang ditolak, ton terkirim, status, alasan tolak).
   - v_rekap_do: baris Rekap + status TIRO + selisih ton + kapal / SDO di PO ERP. */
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

CREATE OR ALTER VIEW sementrack.v_tiro_order AS
SELECT x.kode, x.o AS order_no, MIN(p.tanggal_order) AS tanggal_order, MAX(p.estimasi_kirim) AS estimasi_kirim, MAX(p.kirim_terakhir) AS kirim_terakhir,
       CAST(SUM(CASE WHEN p.status_order <> N'Reject' THEN p.order_qty * p.kg / 1000.0 ELSE 0 END) AS decimal(20,3)) AS ton_order,
       CAST(SUM(ISNULL(p.delivery_qty, 0) * p.kg / 1000.0) AS decimal(20,3)) AS ton_kirim,
       CAST(SUM(CASE WHEN p.status_order = N'Reject' THEN p.order_qty * p.kg / 1000.0 ELSE 0 END) AS decimal(20,3)) AS ton_tolak,
       MAX(CASE WHEN p.status_order = N'Not Verified' THEN 1 ELSE 0 END) AS ada_belum_verifikasi,
       MAX(p.alasan_reject) AS alasan_tolak, MAX(p.asal_pengiriman) AS asal, MAX(p.tipe_pesanan) AS tipe_pesanan, MAX(p.loco_franco) AS loco_franco,
       MAX(p.semen) AS semen, COUNT(*) AS baris, MAX(u.posisi) AS posisi
FROM sementrack.sellin_po p
JOIN sementrack.sellin_po_upload u ON u.id = p.upload_id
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
  -- tebakan wilayah -> kode TIRO: kode yang paling sering punya order dengan nomor & tanggal sama
  DELETE FROM sementrack.rekapdo_wilayah_auto;
  INSERT INTO sementrack.rekapdo_wilayah_auto (wilayah, tiro_kode, cocok)
  SELECT wilayah, kode, n FROM (
    SELECT r.wilayah, t.kode, COUNT(*) AS n, ROW_NUMBER() OVER (PARTITION BY r.wilayah ORDER BY COUNT(*) DESC, t.kode) AS rn
    FROM sementrack.rekap_do r JOIN sementrack.v_tiro_order t ON t.order_no = r.no_order AND t.tanggal_order = r.tgl_do
    WHERE r.wilayah IS NOT NULL GROUP BY r.wilayah, t.kode) x
  WHERE rn = 1;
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
CREATE OR ALTER PROCEDURE sementrack.rekapdo_hitung
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  IF OBJECT_ID(N'sementrack.rekap_do', N'U') IS NULL RETURN;
  DECLARE @posisi date = (SELECT MAX(u.posisi) FROM sementrack.sellin_po_upload u);
  -- order TIRO yang dipakai Rekap saja (satu kali rangkum)
  SELECT t.* INTO #t FROM sementrack.v_tiro_order t
  WHERE EXISTS (SELECT 1 FROM sementrack.rekap_do r WHERE r.no_order = t.order_no);
  -- SDO yang sudah keluar (Sell In TIRO) per order
  SELECT x.kode, x.o, MIN(b.sdo) AS sdo_awal, MAX(b.sdo) AS sdo_akhir, COUNT(DISTINCT b.sdo) AS sdo_jumlah, COUNT(DISTINCT b.nomor_truk) AS truk_jumlah,
         MIN(b.tanggal) AS kirim_pertama, SUM(b.ton) AS kirim_ton
  INTO #s
  FROM sementrack.sellin_bnn b
  CROSS APPLY (SELECT LEFT(b.distributor, CHARINDEX(N' - ', b.distributor + N' - ') - 1) AS kode,
                      LEFT(b.order_no, CHARINDEX(N' - ', b.order_no + N' - ') - 1) AS o) x
  WHERE b.sdo IS NOT NULL AND EXISTS (SELECT 1 FROM sementrack.rekap_do r WHERE r.no_order = x.o)
  GROUP BY x.kode, x.o;
  SELECT r.tahun, r.jenis, r.baris, r.no_order, r.status, r.ton, r.tgl_do, r.kapal, r.po, ISNULL(w.tiro_kode, wa.tiro_kode) AS kode
  INTO #r FROM sementrack.rekap_do r
  LEFT JOIN sementrack.rekapdo_wilayah w ON w.wilayah = r.wilayah
  LEFT JOIN sementrack.rekapdo_wilayah_auto wa ON wa.wilayah = r.wilayah;
  BEGIN TRAN;
  DELETE FROM sementrack.rekap_do_tiro;
  INSERT INTO sementrack.rekap_do_tiro (tahun, jenis, baris, tiro_kode, tiro_tanggal, estimasi_kirim, kirim_terakhir, tiro_ton, tiro_kirim, tiro_tolak,
    alasan_tolak, tiro_asal, tiro_posisi, status_tiro, ton_order_rekap, selisih_ton, erp_kapal, erp_sdo, erp_ton, erp_ton_grr, kapal_beda,
    sdo_awal, sdo_akhir, sdo_jumlah, truk_jumlah, kirim_pertama, kirim_ton)
  SELECT r.tahun, r.jenis, r.baris, r.kode, t.tanggal_order, t.estimasi_kirim, t.kirim_terakhir, t.ton_order, t.ton_kirim, t.ton_tolak,
         LEFT(t.alasan_tolak, 400), LEFT(t.asal, 200), @posisi,
         CASE WHEN r.status = N'CANCEL' THEN N'Batal'
              WHEN r.no_order IS NULL OR r.no_order LIKE N'%[^0-9]%' THEN N'Tanpa no. order'
              WHEN t.order_no IS NULL AND r.tgl_do > @posisi THEN N'Menunggu data TIRO'
              WHEN t.order_no IS NULL THEN N'Belum ada di TIRO'
              WHEN t.ton_order = 0 AND t.ton_tolak > 0 THEN N'Ditolak ITP'
              WHEN t.ada_belum_verifikasi = 1 THEN N'Belum verifikasi ITP'
              WHEN t.ton_kirim >= t.ton_order - 0.01 THEN N'Terkirim'
              WHEN t.ton_kirim > 0 THEN N'Terkirim sebagian'
              ELSE N'Belum dikirim' END,
         -- satu order TIRO bisa beberapa baris Rekap (mis. STR + RJW, atau dipecah per kapal): bandingkan total per order
         SUM(CASE WHEN ISNULL(r.status, N'') <> N'CANCEL' THEN r.ton END) OVER (PARTITION BY r.kode, r.no_order, r.tahun),
         CASE WHEN t.order_no IS NOT NULL AND ISNULL(r.status, N'') <> N'CANCEL'
              THEN SUM(CASE WHEN ISNULL(r.status, N'') <> N'CANCEL' THEN r.ton END) OVER (PARTITION BY r.kode, r.no_order, r.tahun) - t.ton_order END,
         po.kapal, po.schedule_code, po.ton, po.ton_grr,
         CASE WHEN po.kapal IS NOT NULL AND r.kapal IS NOT NULL
               AND UPPER(REPLACE(REPLACE(po.kapal, N',KM', N''), N' ', N'')) <> UPPER(REPLACE(REPLACE(r.kapal, N',KM', N''), N' ', N'')) THEN 1 ELSE 0 END,
         sd.sdo_awal, sd.sdo_akhir, sd.sdo_jumlah, sd.truk_jumlah, sd.kirim_pertama, sd.kirim_ton
  FROM #r r
  LEFT JOIN #t t ON t.kode = r.kode AND t.order_no = r.no_order
  LEFT JOIN #s sd ON sd.kode = r.kode AND sd.o = r.no_order
  OUTER APPLY (SELECT TOP (1) p.kapal, p.schedule_code, SUM(p.ton) OVER () AS ton, SUM(p.ton_grr) OVER () AS ton_grr
               FROM sementrack.kapal_po p WHERE r.po IS NOT NULL AND p.po_code = r.po) po;
  COMMIT;
END
GO
CREATE OR ALTER VIEW sementrack.v_rekap_do AS
SELECT r.tahun, r.jenis, r.baris, r.tgl_do, r.daerah, r.wilayah, r.nama_do, r.ket_do, r.kapal, r.pel, r.tipe, r.semen, r.zak, r.ton, r.harga, r.total, r.cif,
       r.sj, r.kelipatan, r.no_order, r.ket, r.bnn, r.pr, r.po, r.sdo, r.mdo, r.bulan, r.status, r.warna, r.status_admin, r.diunggah,
       x.tiro_kode, x.tiro_tanggal, x.estimasi_kirim, x.kirim_terakhir, x.tiro_ton, x.tiro_kirim, x.tiro_tolak, x.alasan_tolak, x.tiro_asal, x.tiro_posisi,
       ISNULL(x.status_tiro, N'Belum dicocokkan') AS status_tiro, x.ton_order_rekap, x.selisih_ton,
       x.erp_kapal, x.erp_sdo, x.erp_ton, x.erp_ton_grr, CAST(ISNULL(x.kapal_beda, 0) AS int) AS kapal_beda,
       x.sdo_awal, x.sdo_akhir, x.sdo_jumlah, x.truk_jumlah, x.kirim_pertama, x.kirim_ton
FROM sementrack.rekap_do r
LEFT JOIN sementrack.rekap_do_tiro x ON x.tahun = r.tahun AND x.jenis = r.jenis AND x.baris = r.baris;
GO
EXEC sementrack.rekapdo_hitung;
GO
SELECT status_tiro, COUNT(*) AS baris, SUM(ton) AS ton FROM sementrack.v_rekap_do GROUP BY status_tiro ORDER BY baris DESC;
