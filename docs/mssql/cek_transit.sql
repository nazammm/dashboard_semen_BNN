/* cek_transit.sql — HANYA MEMBACA, tidak mengubah apa pun. Jalankan di SSMS, kirim hasil keempat tabel (klik kanan hasil -> Copy with Headers).
   Simulasi: apakah stok ERP harian per gudang (termasuk gudang TRANSIT / VIRTUAL) bisa dipakai untuk melacak
   barang yang sudah GRR / selesai bongkar tapi belum sampai gudang nyata. */
SET NOCOUNT ON;

/* stok per hari per gudang, dalam ton; nyata = gudang yang punya daerah di stock_gudang (dihitung ke stok web) */
IF OBJECT_ID('tempdb..#s') IS NOT NULL DROP TABLE #s;
SELECT e.tanggal, e.dist_code, e.gudang_kode, COALESCE(MAX(e.gudang), MAX(g.gudang)) AS gudang,
       CASE WHEN NULLIF(TRIM(MAX(g.daerah)), N'') IS NULL THEN N'transit/virtual' ELSE N'nyata' END AS jenis,
       CAST(SUM(ISNULL(e.awal, 0) * p.kg) / 1000.0 AS decimal(18,1)) AS awal,
       CAST(SUM(ISNULL(e.masuk, 0) * p.kg) / 1000.0 AS decimal(18,1)) AS masuk,
       CAST(SUM(ISNULL(e.keluar, 0) * p.kg) / 1000.0 AS decimal(18,1)) AS keluar,
       CAST(SUM(e.bagus * p.kg) / 1000.0 AS decimal(18,1)) AS akhir
INTO #s
FROM sementrack.stock_erp e
JOIN sementrack.stock_produk_erp p ON p.product_code = e.product_code
LEFT JOIN sementrack.stock_gudang g ON g.dist_code = e.dist_code AND g.gudang_kode = e.gudang_kode
WHERE e.tanggal >= DATEADD(day, -60, CAST(GETDATE() AS date))
GROUP BY e.tanggal, e.dist_code, e.gudang_kode;

/* 1. Berapa hari data stok ERP yang tersimpan */
SELECT MIN(tanggal) AS dari, MAX(tanggal) AS sampai, COUNT(DISTINCT tanggal) AS jumlah_hari, COUNT(DISTINCT dist_code) AS distributor FROM #s;

/* 2. Gudang transit / virtual yang pernah berisi semen, dan saldo terakhirnya */
SELECT s.dist_code, s.gudang_kode, s.gudang, COUNT(*) AS hari_ada_data,
       SUM(CASE WHEN s.akhir > 0.5 THEN 1 ELSE 0 END) AS hari_berisi, MAX(s.akhir) AS saldo_maks,
       SUM(s.masuk) AS total_masuk, SUM(s.keluar) AS total_keluar,
       (SELECT TOP (1) x.akhir FROM #s x WHERE x.dist_code = s.dist_code AND x.gudang_kode = s.gudang_kode ORDER BY x.tanggal DESC) AS saldo_terakhir
FROM #s s WHERE s.jenis = N'transit/virtual'
GROUP BY s.dist_code, s.gudang_kode, s.gudang
HAVING MAX(s.akhir) > 0.5 OR SUM(s.masuk) > 0.5
ORDER BY s.dist_code, saldo_maks DESC;

/* 3. Per hari per distributor: keluar dari transit vs masuk ke gudang nyata (kalau polanya sama, transit -> gudang bisa dilacak) */
SELECT s.tanggal, s.dist_code,
       SUM(CASE WHEN s.jenis = N'transit/virtual' THEN s.masuk END) AS transit_masuk,
       SUM(CASE WHEN s.jenis = N'transit/virtual' THEN s.keluar END) AS transit_keluar,
       SUM(CASE WHEN s.jenis = N'transit/virtual' THEN s.akhir END) AS transit_saldo,
       SUM(CASE WHEN s.jenis = N'nyata' THEN s.masuk END) AS nyata_masuk,
       SUM(CASE WHEN s.jenis = N'nyata' THEN s.keluar END) AS nyata_keluar,
       SUM(CASE WHEN s.jenis = N'nyata' THEN s.akhir END) AS nyata_saldo
FROM #s s
GROUP BY s.tanggal, s.dist_code
HAVING SUM(CASE WHEN s.jenis = N'transit/virtual' THEN s.masuk + s.keluar + s.akhir ELSE 0 END) > 0.5
ORDER BY s.dist_code, s.tanggal;

/* 4. Kapal yang sudah tiba / selesai bongkar: ton PO, sudah GRR, dan semen yang masuk ke gudang nyata vs transit
      sejak tiba sampai 10 hari sesudah selesai bongkar */
SELECT v.dist_code, v.kapal, v.schedule_code, v.tiba, v.selesai_bongkar,
       po.ton AS ton_po, po.ton_grr, po.ton_os,
       (SELECT SUM(s.masuk) FROM #s s WHERE s.dist_code = v.dist_code AND s.jenis = N'nyata'
          AND s.tanggal BETWEEN v.tiba AND DATEADD(day, 10, ISNULL(v.selesai_bongkar, v.tiba))) AS masuk_gudang_nyata,
       (SELECT SUM(s.masuk) FROM #s s WHERE s.dist_code = v.dist_code AND s.jenis = N'transit/virtual'
          AND s.tanggal BETWEEN v.tiba AND DATEADD(day, 10, ISNULL(v.selesai_bongkar, v.tiba))) AS masuk_transit,
       (SELECT COUNT(DISTINCT s.tanggal) FROM #s s WHERE s.dist_code = v.dist_code
          AND s.tanggal BETWEEN v.tiba AND DATEADD(day, 10, ISNULL(v.selesai_bongkar, v.tiba))) AS hari_data_stok
FROM sementrack.kapal_voyage v
OUTER APPLY (SELECT SUM(p.ton) AS ton, SUM(p.ton_grr) AS ton_grr, SUM(p.ton_os) AS ton_os FROM sementrack.kapal_po p
             WHERE p.schedule_code = v.schedule_code AND ISNULL(p.status, N'') NOT LIKE N'%Cancel%') po
WHERE v.tiba >= DATEADD(day, -45, CAST(GETDATE() AS date))
ORDER BY v.dist_code, v.tiba;
