/* 55_cek_ongkir_do.sql — CEK SAJA (tidak mengubah data). Perlu 51_ongkosan_test.sql versi terbaru.
   Pertanyaan: DO yang ongkirnya beda dari tarif ERP itu salah baca / salah rumus, atau memang ditagih beda?
   Pembanding ketiga: Product Price di baris J073 (harga per zak yang ditagih ke toko, sudah termasuk ongkir) - harga Loco (Price) di tanggal DO.
     cocok DO    : Product Price - Loco = ongkir di kolom Delivery DO (DP - DDP + DAP + Handling)  -> toko memang ditagih segitu
     cocok tarif : Product Price - Loco = ongkir tarif, kolom Delivery-nya yang beda              -> rincian Delivery di DO tidak sesuai harganya
     cocok dua   : tarif = DO (tidak ada selisih)
     tidak cocok : harga Loco / Product Price tidak pas dengan keduanya
   Juga dicek: kolom Delivery ternyata TOTAL (x zak), bukan per zak. "Cocok" = selisih <= Rp1 per zak. Tanpa nama toko. */
SET NOCOUNT ON;
IF OBJECT_ID('tempdb..#p') IS NOT NULL DROP TABLE #p;
SELECT d.dist_code, d.do_no, d.do_date, d.product_code, d.zona, d.tipe, d.zak_order_rinci AS zak,
       (d.ongkir + d.handling) / d.zak_order_rinci AS do_ongkir, d.dp_x / d.zak_order_rinci AS dp, d.transport,
       d.t_ongkir AS tarif, d.selisih / d.zak_order_rinci AS selisih,
       pp.harga_produk, pp.net_zak, hl.loco
INTO #p
FROM sementrack.v_ongkosan_do d
CROSS APPLY (SELECT SUM(j.harga_produk * j.order_qty) / NULLIF(SUM(CASE WHEN j.harga_produk IS NOT NULL THEN j.order_qty END), 0) AS harga_produk,
                    SUM(j.net_amount) / NULLIF(SUM(j.order_qty), 0) AS net_zak
             FROM sementrack.sellout_j073 j WHERE j.dist_code = d.dist_code AND j.do_no = d.do_no AND j.product_code = d.product_code) pp
OUTER APPLY (SELECT TOP (1) ISNULL(h.price, h.net_price) AS loco FROM sementrack.harga_loco h
             WHERE h.dist_code = d.dist_code AND h.product_code = d.product_code
               AND d.do_date >= h.berlaku_dari AND (h.berlaku_sampai IS NULL OR d.do_date <= h.berlaku_sampai)
               AND (h.warehouse = d.warehouse OR (h.warehouse <> N'' AND d.warehouse LIKE N'%' + h.warehouse + N'%')
                    OR (d.warehouse <> N'' AND h.warehouse LIKE N'%' + d.warehouse + N'%')
                    OR NOT EXISTS (SELECT 1 FROM sementrack.harga_loco h2 WHERE h2.dist_code = h.dist_code AND h2.product_code = h.product_code
                                     AND h2.warehouse <> h.warehouse AND d.do_date >= h2.berlaku_dari AND (h2.berlaku_sampai IS NULL OR d.do_date <= h2.berlaku_sampai)))
             ORDER BY CASE WHEN h.warehouse = d.warehouse THEN 0 ELSE 1 END, h.berlaku_dari DESC) hl
WHERE d.dicek = 1 AND d.do_date >= '2026-01-01';

/* 1. Ringkasan: DO yang sesuai tarif vs yang beda, dibagi menurut apa yang cocok dengan Product Price - Loco */
SELECT CASE WHEN ABS(selisih) <= 1 THEN N'1 DO = tarif' ELSE N'2 DO beda dari tarif' END AS kelompok,
       CASE WHEN harga_produk IS NULL OR loco IS NULL THEN N'harga/loco kosong'
            WHEN ABS((harga_produk - loco) - do_ongkir) <= 1 AND ABS((harga_produk - loco) - tarif) <= 1 THEN N'cocok dua-duanya'
            WHEN ABS((harga_produk - loco) - do_ongkir) <= 1 THEN N'cocok DO (memang ditagih segitu)'
            WHEN ABS((harga_produk - loco) - tarif) <= 1 THEN N'cocok tarif (rincian Delivery DO salah)'
            ELSE N'tidak cocok keduanya' END AS product_price_minus_loco,
       COUNT(*) AS do_produk, CAST(SUM(zak) AS decimal(20,0)) AS zak,
       CAST(AVG(selisih) AS decimal(12,0)) AS rata_selisih_per_zak
FROM #p
GROUP BY CASE WHEN ABS(selisih) <= 1 THEN N'1 DO = tarif' ELSE N'2 DO beda dari tarif' END,
         CASE WHEN harga_produk IS NULL OR loco IS NULL THEN N'harga/loco kosong'
              WHEN ABS((harga_produk - loco) - do_ongkir) <= 1 AND ABS((harga_produk - loco) - tarif) <= 1 THEN N'cocok dua-duanya'
              WHEN ABS((harga_produk - loco) - do_ongkir) <= 1 THEN N'cocok DO (memang ditagih segitu)'
              WHEN ABS((harga_produk - loco) - tarif) <= 1 THEN N'cocok tarif (rincian Delivery DO salah)'
              ELSE N'tidak cocok keduanya' END
ORDER BY 1, 2;

/* 2. Apakah kolom Delivery Price kadang berisi TOTAL (x zak) atau per ton, bukan per zak */
SELECT COUNT(*) AS do_beda,
       SUM(CASE WHEN transport > 0 AND ABS(dp / zak - transport) <= 1 THEN 1 ELSE 0 END) AS dp_ternyata_total,
       SUM(CASE WHEN transport > 0 AND (ABS(dp - transport * 20) <= 20 OR ABS(dp - transport * 25) <= 25) THEN 1 ELSE 0 END) AS dp_ternyata_per_ton
FROM #p WHERE ABS(selisih) > 1;

/* 3. Per distributor: DO beda dari tarif, menurut kelompok di atas */
SELECT dist_code, COUNT(*) AS do_beda, CAST(SUM(zak) AS decimal(20,0)) AS zak_beda,
       SUM(CASE WHEN harga_produk IS NOT NULL AND loco IS NOT NULL AND ABS((harga_produk - loco) - do_ongkir) <= 1 THEN 1 ELSE 0 END) AS cocok_do,
       SUM(CASE WHEN harga_produk IS NOT NULL AND loco IS NOT NULL AND ABS((harga_produk - loco) - do_ongkir) > 1 AND ABS((harga_produk - loco) - tarif) <= 1 THEN 1 ELSE 0 END) AS cocok_tarif,
       SUM(CASE WHEN harga_produk IS NULL OR loco IS NULL THEN 1 ELSE 0 END) AS harga_loco_kosong
FROM #p WHERE ABS(selisih) > 1 GROUP BY dist_code ORDER BY dist_code;

/* 4. Contoh 25 DO beda dari tarif (selisih rupiah terbesar) dengan Product Price dan Loco */
SELECT TOP (25) dist_code, do_no, do_date, product_code, zona, tipe, CAST(zak AS decimal(12,0)) AS zak,
       CAST(do_ongkir AS decimal(12,0)) AS ongkir_di_do, CAST(tarif AS decimal(12,0)) AS ongkir_tarif,
       CAST(harga_produk AS decimal(12,0)) AS product_price, CAST(loco AS decimal(12,0)) AS harga_loco,
       CAST(harga_produk - loco AS decimal(12,0)) AS product_price_minus_loco, CAST(net_zak AS decimal(12,0)) AS net_per_zak,
       CAST(selisih AS decimal(12,0)) AS selisih_per_zak
FROM #p WHERE ABS(selisih) > 1 ORDER BY ABS(selisih) * zak DESC;
DROP TABLE #p;
