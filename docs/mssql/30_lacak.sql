/* 30_lacak.sql — Lacak Pesanan: alur barang dari pesanan ke pabrik sampai terkirim ke toko (jalankan setelah 29).
   Aman dijalankan ulang.

   1. v_alur_ringkas   : posisi barang sekarang per tahap (satu baris per tahap x rincian), untuk diagram alur.
   2. lacak_cari(q)    : cari satu dokumen (order TIRO, SDO, plat truk, PO distributor, jadwal/kapal/voyage, DO toko,
                         surat jalan, kode toko) dan kembalikan semua kejadian yang tersambung, urut per tahap.
   3. indeks pada kolom nomor dokumen supaya pencarian cepat.

   Sambungan antar data:
     TIRO order_no (sellin_po)  ─ order_no ─>  pengiriman pabrik (sellin_bnn: SDO, plat truk, tujuan)
     PO distributor (kapal_po)  ─ schedule_code ─>  jadwal kapal (kapal_jadwal) + voyage (kapal_voyage: muat, berangkat, tiba, bongkar)
                                ─ qty_grr ─>  masuk pelabuhan muat (GRR pelabuhan)
     DO toko (sellout_j073)     ─ do_no ─>  surat jalan & kirim (logistik_kirim: SJ, plat, transporter, terima toko)
                                ─ do_no ─>  ongkos angkut (ongkos_kirim)
   Order TIRO dan PO distributor tidak punya nomor bersama di data yang tersedia; keduanya dicari terpisah. */
SET NOCOUNT ON;
GO

/* ---------- indeks nomor dokumen ---------- */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'sellin_bnn_order_idx' AND object_id = OBJECT_ID(N'sementrack.sellin_bnn'))
  CREATE INDEX sellin_bnn_order_idx ON sementrack.sellin_bnn (order_no);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'sellin_bnn_sdo_idx' AND object_id = OBJECT_ID(N'sementrack.sellin_bnn'))
  CREATE INDEX sellin_bnn_sdo_idx ON sementrack.sellin_bnn (sdo);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'sellin_bnn_truk_idx' AND object_id = OBJECT_ID(N'sementrack.sellin_bnn'))
  CREATE INDEX sellin_bnn_truk_idx ON sementrack.sellin_bnn (nomor_truk);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'sellin_po_order_idx' AND object_id = OBJECT_ID(N'sementrack.sellin_po'))
  CREATE INDEX sellin_po_order_idx ON sementrack.sellin_po (order_no);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'kapal_po_po_idx' AND object_id = OBJECT_ID(N'sementrack.kapal_po'))
  CREATE INDEX kapal_po_po_idx ON sementrack.kapal_po (po_code);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'kapal_po_sch_idx' AND object_id = OBJECT_ID(N'sementrack.kapal_po'))
  CREATE INDEX kapal_po_sch_idx ON sementrack.kapal_po (schedule_code);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'sellout_j073_do_idx' AND object_id = OBJECT_ID(N'sementrack.sellout_j073'))
  CREATE INDEX sellout_j073_do_idx ON sementrack.sellout_j073 (do_no);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'sellout_j073_cust_idx' AND object_id = OBJECT_ID(N'sementrack.sellout_j073'))
  CREATE INDEX sellout_j073_cust_idx ON sementrack.sellout_j073 (customer_code, do_date);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'logistik_kirim_do_idx' AND object_id = OBJECT_ID(N'sementrack.logistik_kirim'))
  CREATE INDEX logistik_kirim_do_idx ON sementrack.logistik_kirim (do_no);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'logistik_kirim_sj_idx' AND object_id = OBJECT_ID(N'sementrack.logistik_kirim'))
  CREATE INDEX logistik_kirim_sj_idx ON sementrack.logistik_kirim (sj_no);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'logistik_kirim_plat_idx' AND object_id = OBJECT_ID(N'sementrack.logistik_kirim'))
  CREATE INDEX logistik_kirim_plat_idx ON sementrack.logistik_kirim (plat, kirim_date);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ongkos_kirim_do_idx' AND object_id = OBJECT_ID(N'sementrack.ongkos_kirim'))
  CREATE INDEX ongkos_kirim_do_idx ON sementrack.ongkos_kirim (do_no);
GO

/* ---------- 1. posisi barang sekarang per tahap ---------- */
CREATE OR ALTER VIEW sementrack.v_alur_ringkas AS
-- pesanan ke pabrik yang belum terkirim (OS DO TIRO), per jalur; lewat = estimasi kirim sudah lewat
SELECT 1 AS urut, N'pesan' AS tahap, o.jalur AS rincian, SUM(o.ton) AS ton, SUM(o.orders) AS jumlah,
       SUM(CASE WHEN o.estimasi_kirim < o.posisi THEN o.ton ELSE 0 END) AS ton_lewat, MAX(o.posisi) AS tanggal
FROM sementrack.v_outstanding_do_ringkas o
GROUP BY o.jalur
UNION ALL
-- dikirim pabrik pada bulan data TIRO terakhir (awal bulan sebelum TIRO baru masuk tetap tampil bulan lalu, bukan 0)
SELECT 2, N'kirim_pabrik', d.tipe_pesanan, SUM(d.ton), SUM(d.pengiriman), 0, MAX(d.tanggal)
FROM sementrack.v_sellin_bnn_daily d
WHERE d.tanggal >= (SELECT DATEFROMPARTS(YEAR(MAX(x.tanggal)), MONTH(MAX(x.tanggal)), 1) FROM sementrack.v_sellin_bnn_daily x)
GROUP BY d.tipe_pesanan
UNION ALL
-- kapal: terjadwal / sedang muat / berlayar / bongkar (ton semen di kapal yang belum dibongkar ke gudang, 65_kapal_bongkar.sql)
SELECT 3, N'kapal', k.tahap, SUM(k.ton_os), COUNT(*),
       SUM(CASE WHEN k.tahap = N'd_berlayar' AND k.perkiraan_tiba < CAST(GETDATE() AS date) THEN k.ton_os ELSE 0 END),
       MAX(COALESCE(k.tiba, k.berangkat, k.sandar, k.est_muat))
FROM sementrack.v_kapal k
WHERE k.tahap IN (N'b_terjadwal', N'c_muat', N'd_berlayar', N'e_bongkar')
GROUP BY k.tahap
UNION ALL
-- stok gudang terakhir, per jenis
SELECT 4, N'stok', s.jenis, SUM(s.ton), COUNT(DISTINCT s.region), 0, MAX(s.tanggal)
FROM sementrack.v_stock_harian s
WHERE s.tanggal = (SELECT MAX(tanggal) FROM sementrack.v_stock_harian)
GROUP BY s.jenis
UNION ALL
-- DO ke toko yang belum terkirim (J073 qty remains)
SELECT 5, N'do_toko', N'', SUM(t.ton_sisa), COUNT(DISTINCT t.dist_code + N'|' + t.do_no),
       SUM(CASE WHEN t.umur_hari > 7 THEN t.ton_sisa ELSE 0 END), MAX(t.data_per)
FROM sementrack.v_os_do_toko t
UNION ALL
-- terkirim ke toko bulan berjalan (sell out semua sumber)
SELECT 6, N'jual_toko', m.sumber, SUM(m.ton), COUNT(DISTINCT m.peta_id), 0,
       MAX(DATEFROMPARTS(m.tahun, m.bulan, 1))
FROM sementrack.v_sellout_bnn_monthly m
WHERE m.tahun * 100 + m.bulan = (SELECT MAX(x.tahun * 100 + x.bulan) FROM sementrack.v_sellout_bnn_monthly x WHERE x.ton > 0)
GROUP BY m.sumber;
GO

/* ---------- 2. lacak satu dokumen ---------- */
CREATE OR ALTER FUNCTION sementrack.lacak_cari (@p_q nvarchar(100), @p_dist_code nvarchar(max) = NULL)
RETURNS @h TABLE (
  urut int, tahap nvarchar(20), tanggal date, dokumen nvarchar(80), induk nvarchar(80), dist_code nvarchar(20),
  pihak nvarchar(200), dari nvarchar(200), ke nvarchar(200), ton decimal(18,3), status nvarchar(100), ket nvarchar(300),
  ton2 decimal(18,3), tgl2 date)
AS
BEGIN
  DECLARE @q nvarchar(100) = UPPER(TRIM(ISNULL(@p_q, N'')));
  DECLARE @plat nvarchar(100) = REPLACE(@q, N' ', N'');
  IF LEN(@q) < 4 RETURN;
  DECLARE @dist TABLE (d nvarchar(20) PRIMARY KEY);
  IF ISJSON(ISNULL(@p_dist_code, N'')) = 1
    INSERT INTO @dist SELECT DISTINCT UPPER(TRIM(value)) FROM OPENJSON(@p_dist_code) WHERE TRIM(value) <> N'';
  DECLARE @semua bit = CASE WHEN EXISTS (SELECT 1 FROM @dist) THEN 0 ELSE 1 END;

  /* order TIRO yang cocok: nomor order (awalan), SDO, plat truk, atau kode customer */
  DECLARE @order TABLE (o nvarchar(80) PRIMARY KEY);
  INSERT INTO @order
  SELECT DISTINCT TOP (50) LEFT(b.order_no, CHARINDEX(N' - ', b.order_no + N' - ') - 1)
  FROM sementrack.sellin_bnn b
  WHERE b.order_no LIKE @q + N'%' OR b.sdo = @q OR REPLACE(b.nomor_truk, N' ', N'') = @plat;
  INSERT INTO @order
  SELECT DISTINCT TOP (50) LEFT(p.order_no, CHARINDEX(N' - ', p.order_no + N' - ') - 1)
  FROM sementrack.sellin_po p
  WHERE (p.order_no LIKE @q + N'%')
    AND NOT EXISTS (SELECT 1 FROM @order x WHERE x.o = LEFT(p.order_no, CHARINDEX(N' - ', p.order_no + N' - ') - 1));

  INSERT INTO @h
  SELECT TOP (200) 1, N'pesan', o.tanggal_order, o.order_no, NULL, LEFT(o.distributor, CHARINDEX(N' - ', o.distributor + N' - ') - 1),
         o.nama_tujuan, o.asal_pengiriman, o.nama_tujuan, o.order_ton, o.status,
         N'estimasi kirim ' + ISNULL(CONVERT(nvarchar(10), o.estimasi_kirim, 23), N'-') + N' · belum terkirim ' + FORMAT(o.sisa_ton, N'N1') + N' ton · ' + ISNULL(o.jalur, N''),
         o.sisa_ton, o.estimasi_kirim
  FROM sementrack.v_outstanding_do o
  WHERE EXISTS (SELECT 1 FROM @order x WHERE o.order_no LIKE x.o + N'%')
  ORDER BY o.tanggal_order;

  INSERT INTO @h
  SELECT TOP (300) 2, N'kirim_pabrik', b.tanggal, b.sdo, b.order_no, LEFT(b.distributor, CHARINDEX(N' - ', b.distributor + N' - ') - 1),
         b.nomor_truk, b.asal_pengiriman, CONCAT(b.nama_tujuan, CASE WHEN b.kota_tujuan IS NULL THEN N'' ELSE N', ' + b.kota_tujuan END),
         b.ton, b.status_order, CONCAT(N'order ', CONVERT(nvarchar(10), b.tanggal_order, 23), N' · ', b.tipe_pesanan, N' · ', b.tipe_produk),
         NULL, NULL
  FROM sementrack.sellin_bnn b
  WHERE EXISTS (SELECT 1 FROM @order x WHERE b.order_no LIKE x.o + N'%')
  ORDER BY b.tanggal;

  /* PO distributor dan kapal: nomor PO, kode jadwal, kode voyage, atau nama kapal (awalan) */
  DECLARE @jadwal TABLE (s nvarchar(30) PRIMARY KEY);
  INSERT INTO @jadwal SELECT DISTINCT TOP (30) p.schedule_code FROM sementrack.kapal_po p
    WHERE p.schedule_code IS NOT NULL AND (p.po_code = @q OR p.schedule_code = @q OR UPPER(p.kapal) LIKE @q + N'%');
  INSERT INTO @jadwal SELECT DISTINCT TOP (30) v.schedule_code FROM sementrack.kapal_voyage v
    WHERE v.schedule_code IS NOT NULL AND (v.voyage_code = @q OR v.schedule_code = @q OR UPPER(v.kapal) LIKE @q + N'%')
      AND NOT EXISTS (SELECT 1 FROM @jadwal j WHERE j.s = v.schedule_code);
  INSERT INTO @jadwal SELECT DISTINCT TOP (30) j.schedule_code FROM sementrack.kapal_jadwal j
    WHERE (j.schedule_code = @q OR UPPER(j.kapal) LIKE @q + N'%')
      AND NOT EXISTS (SELECT 1 FROM @jadwal x WHERE x.s = j.schedule_code);

  INSERT INTO @h
  SELECT TOP (200) 3, N'po', p.po_date, p.po_code, p.schedule_code, p.dist_code, p.kapal, p.principal, NULL, p.ton, p.status,
         CONCAT(p.product_name, N' · sudah masuk pelabuhan muat ', FORMAT(p.ton_grr, N'N1'), N' ton · belum ', FORMAT(p.ton_os, N'N1'), N' ton'),
         p.ton_grr, NULL
  FROM sementrack.kapal_po p
  WHERE p.po_code = @q OR EXISTS (SELECT 1 FROM @jadwal j WHERE j.s = p.schedule_code)
  ORDER BY p.po_date;

  INSERT INTO @h
  SELECT 4, N'jadwal', j.est_muat, j.schedule_code, NULL, j.dist_code, j.kapal, j.port_asal, j.port_tujuan, NULL, j.status,
         CONCAT(N'rencana muat ', CONVERT(nvarchar(10), j.est_muat, 23), N' · berangkat ', ISNULL(CONVERT(nvarchar(10), j.est_berangkat, 23), N'-'),
                N' · tiba ', ISNULL(CONVERT(nvarchar(10), j.est_tiba, 23), N'-')),
         NULL, j.est_tiba
  FROM sementrack.kapal_jadwal j
  WHERE EXISTS (SELECT 1 FROM @jadwal x WHERE x.s = j.schedule_code);

  INSERT INTO @h
  SELECT 5, e.tahap, e.tgl, v.voyage_code, v.schedule_code, v.dist_code, v.kapal, v.port_asal, v.port_tujuan, NULL, e.nama, v.muatan,
         NULL, NULL
  FROM sementrack.kapal_voyage v
  CROSS APPLY (VALUES (N'muat', v.sandar, N'Sandar / mulai muat'), (N'berlayar', v.berangkat, N'Berangkat'),
                      (N'tiba', v.tiba, N'Tiba di pelabuhan tujuan'), (N'bongkar', v.selesai_bongkar, N'Selesai bongkar'),
                      (N'selesai', v.selesai, N'Voyage selesai')) e (tahap, tgl, nama)
  WHERE e.tgl IS NOT NULL AND (v.voyage_code = @q OR EXISTS (SELECT 1 FROM @jadwal x WHERE x.s = v.schedule_code));

  /* DO ke toko: nomor DO, surat jalan, plat truk, atau kode toko (90 hari terakhir) */
  DECLARE @do TABLE (d nvarchar(20), n nvarchar(60), PRIMARY KEY (d, n));
  INSERT INTO @do SELECT DISTINCT TOP (100) j.dist_code, j.do_no FROM sementrack.sellout_j073 j
    WHERE j.do_no = @q OR (j.customer_code = @q AND j.do_date >= DATEADD(day, -90, CAST(GETDATE() AS date)));
  INSERT INTO @do SELECT DISTINCT TOP (100) l.dist_code, l.do_no FROM sementrack.logistik_kirim l
    WHERE l.do_no IS NOT NULL AND (l.do_no = @q OR l.sj_no = @q OR (REPLACE(l.plat, N' ', N'') = @plat AND l.kirim_date >= DATEADD(day, -60, CAST(GETDATE() AS date))))
      AND NOT EXISTS (SELECT 1 FROM @do x WHERE x.d = l.dist_code AND x.n = l.do_no);

  INSERT INTO @h
  SELECT TOP (300) 6, N'do_toko', j.do_date, j.do_no, NULL, j.dist_code, j.customer_name, j.warehouse,
         CONCAT(j.kecamatan, CASE WHEN j.kabupaten IS NULL THEN N'' ELSE N', ' + j.kabupaten END),
         ISNULL(sementrack.j073_ton(j.product_code, j.product_name, j.order_qty), 0),
         CASE WHEN ISNULL(j.qty_sisa, 0) > 0 THEN N'Belum terkirim semua' ELSE N'Terkirim' END,
         CONCAT(j.product_name, N' · ', j.order_qty, N' zak', CASE WHEN ISNULL(j.qty_sisa, 0) > 0 THEN CONCAT(N' · sisa ', j.qty_sisa) ELSE N'' END,
                N' · ', j.delivery_type),
         ISNULL(sementrack.j073_ton(j.product_code, j.product_name, j.qty_sisa), 0), NULL
  FROM sementrack.sellout_j073 j
  WHERE EXISTS (SELECT 1 FROM @do x WHERE x.d = j.dist_code AND x.n = j.do_no)
  ORDER BY j.do_date;

  INSERT INTO @h
  SELECT TOP (300) 7, N'kirim_toko', COALESCE(l.kirim_date, l.do_date), l.sj_no, l.do_no, l.dist_code,
         CONCAT(l.plat, CASE WHEN l.transporter IS NULL THEN N'' ELSE N' · ' + l.transporter END), l.gudang_asal, l.cust_name,
         COALESCE(NULLIF(l.ton, 0), l.berat_ton), l.status_sj,
         CONCAT(l.product_name, CASE WHEN l.terima_toko IS NULL THEN N'' ELSE N' · diterima toko ' + CONVERT(nvarchar(10), l.terima_toko, 23) END,
                CASE WHEN l.tipe_truk IS NULL THEN N'' ELSE N' · ' + l.tipe_truk END),
         NULL, l.terima_toko
  FROM sementrack.logistik_kirim l
  WHERE EXISTS (SELECT 1 FROM @do x WHERE x.d = l.dist_code AND x.n = l.do_no)
  ORDER BY l.kirim_date;

  INSERT INTO @h
  SELECT TOP (100) 8, N'ongkos', o.kirim_date, o.do_no, NULL, o.dist_code, CONCAT(o.truk, N' · ', o.transporter), o.asal, o.tujuan, o.ton, o.kategori,
         CONCAT(N'ongkos Rp', FORMAT(o.total, N'N0'), N' · ', o.zona),
         o.total, NULL
  FROM sementrack.ongkos_kirim o
  WHERE EXISTS (SELECT 1 FROM @do x WHERE x.d = o.dist_code AND x.n = o.do_no);

  IF @semua = 0
    DELETE FROM @h WHERE dist_code IS NULL OR dist_code NOT IN (SELECT d FROM @dist);
  RETURN;
END;
GO
