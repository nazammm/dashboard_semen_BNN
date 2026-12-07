/* 56_cek_ongkir_dalam_harga.sql — CEK SAJA (tidak mengubah data). Perlu 51_ongkosan_test.sql versi terbaru.
   Pertanyaan: DO franco yang kolom ongkirnya KOSONG (Delivery Price/Discount/Add = 0) apakah ongkirnya digabung ke harga semen?
   Dibandingkan: Product Price J073 - harga Loco (daftar harga, tanggal DO) vs tarif ongkir ERP (Transport + Subsidi + Handling).
     ~ tarif   : ongkir kemungkinan masuk ke harga (Product Price = Loco + tarif)
     ~ 0       : ongkir tidak ditagih sama sekali (harga = Loco)
     lain      : selisih lain (proyek / harga khusus / harga Loco tidak cocok)
   "Cocok" = selisih <= Rp1 per zak. Tanpa nama toko. */
SET NOCOUNT ON;
IF OBJECT_ID('tempdb..#k') IS NOT NULL DROP TABLE #k;
SELECT d.dist_code, d.do_no, d.do_date, d.product_code, d.zona, d.tipe, d.segmen, d.zak - d.zak_rinci AS zak,
       d.t_ongkir AS tarif, pp.harga_produk, hl.loco
INTO #k
FROM sementrack.v_ongkosan_do d
CROSS APPLY (SELECT SUM(j.harga_produk * j.order_qty) / NULLIF(SUM(CASE WHEN j.harga_produk IS NOT NULL THEN j.order_qty END), 0) AS harga_produk
             FROM sementrack.sellout_j073 j
             WHERE j.dist_code = d.dist_code AND j.do_no = d.do_no AND j.product_code = d.product_code
               AND ISNULL(j.harga_kirim, 0) = 0 AND ISNULL(j.diskon_kirim, 0) = 0 AND ISNULL(j.tambah_kirim, 0) = 0) pp
OUTER APPLY (SELECT TOP (1) ISNULL(h.price, h.net_price) AS loco FROM sementrack.harga_loco h
             WHERE h.dist_code = d.dist_code AND h.product_code = d.product_code
               AND d.do_date >= h.berlaku_dari AND (h.berlaku_sampai IS NULL OR d.do_date <= h.berlaku_sampai)
               AND (h.warehouse = d.warehouse OR (h.warehouse <> N'' AND d.warehouse LIKE N'%' + h.warehouse + N'%')
                    OR (d.warehouse <> N'' AND h.warehouse LIKE N'%' + d.warehouse + N'%')
                    OR NOT EXISTS (SELECT 1 FROM sementrack.harga_loco h2 WHERE h2.dist_code = h.dist_code AND h2.product_code = h.product_code
                                     AND h2.warehouse <> h.warehouse AND d.do_date >= h2.berlaku_dari AND (h2.berlaku_sampai IS NULL OR d.do_date <= h2.berlaku_sampai)))
             ORDER BY CASE WHEN h.warehouse = d.warehouse THEN 0 ELSE 1 END, h.berlaku_dari DESC) hl
WHERE d.loco = 0 AND d.zak > d.zak_rinci AND d.do_date >= '2026-01-01';

/* 1. Ringkasan per segmen */
SELECT segmen,
       CASE WHEN harga_produk IS NULL OR loco IS NULL THEN N'harga/loco kosong'
            WHEN tarif IS NOT NULL AND ABS((harga_produk - loco) - tarif) <= 1 THEN N'~ tarif (ongkir masuk ke harga)'
            WHEN ABS(harga_produk - loco) <= 1 THEN N'~ 0 (ongkir tidak ditagih)'
            WHEN tarif IS NULL THEN N'tarif tidak ketemu'
            ELSE N'lain' END AS product_price_minus_loco,
       COUNT(*) AS do_produk, CAST(SUM(zak) AS decimal(20,0)) AS zak,
       CAST(AVG(harga_produk - loco) AS decimal(12,0)) AS rata_harga_minus_loco, CAST(AVG(tarif) AS decimal(12,0)) AS rata_tarif
FROM #k
GROUP BY segmen,
         CASE WHEN harga_produk IS NULL OR loco IS NULL THEN N'harga/loco kosong'
              WHEN tarif IS NOT NULL AND ABS((harga_produk - loco) - tarif) <= 1 THEN N'~ tarif (ongkir masuk ke harga)'
              WHEN ABS(harga_produk - loco) <= 1 THEN N'~ 0 (ongkir tidak ditagih)'
              WHEN tarif IS NULL THEN N'tarif tidak ketemu'
              ELSE N'lain' END
ORDER BY 1, 2;

/* 2. Per distributor (retail) */
SELECT dist_code, COUNT(*) AS do_tanpa_rincian, CAST(SUM(zak) AS decimal(20,0)) AS zak,
       SUM(CASE WHEN harga_produk IS NOT NULL AND loco IS NOT NULL AND tarif IS NOT NULL AND ABS((harga_produk - loco) - tarif) <= 1 THEN 1 ELSE 0 END) AS ongkir_masuk_harga,
       SUM(CASE WHEN harga_produk IS NOT NULL AND loco IS NOT NULL AND ABS(harga_produk - loco) <= 1 THEN 1 ELSE 0 END) AS ongkir_tidak_ditagih,
       SUM(CASE WHEN harga_produk IS NULL OR loco IS NULL THEN 1 ELSE 0 END) AS harga_loco_kosong
FROM #k WHERE segmen = N'RETAIL' GROUP BY dist_code ORDER BY dist_code;

/* 3. Contoh 20 DO retail tanpa rincian, zak terbanyak */
SELECT TOP (20) dist_code, do_no, do_date, product_code, zona, tipe, CAST(zak AS decimal(12,0)) AS zak,
       CAST(harga_produk AS decimal(12,0)) AS product_price, CAST(loco AS decimal(12,0)) AS harga_loco,
       CAST(harga_produk - loco AS decimal(12,0)) AS harga_minus_loco, CAST(tarif AS decimal(12,0)) AS tarif_ongkir
FROM #k WHERE segmen = N'RETAIL' ORDER BY zak DESC;
DROP TABLE #k;
