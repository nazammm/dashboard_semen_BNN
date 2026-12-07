/* 58_cek_zona_toko.sql — CEK SAJA (tidak mengubah data). Perlu 51_ongkosan_test.sql versi 7 Des 2026.
   Dugaan (dicek di ERP 7 Des 2026, DO 6981 2619554): harga DO memakai tarif ZONA TOKO (Wilayah/Zone pelanggan, mis. MUARA ENIM (ZONA 4)),
   bukan Zone Pengiriman di J073 (LAHAT (ZONA 2)). Di sini, untuk DO franco RETAIL, ongkir di DO dibandingkan dengan tarif di zona kirim
   dan tarif di zona toko (dbo.toko.zona).
     ongkir di DO: ada rincian -> Delivery Price - Discount + Add + Handling; tanpa rincian -> Product Price - harga Loco
   "Cocok" = selisih <= Rp1 per zak. Tanpa nama toko. */
SET NOCOUNT ON;
IF OBJECT_ID('tempdb..#z') IS NOT NULL DROP TABLE #z;
SELECT d.dist_code, d.do_no, d.do_date, d.product_code, d.zona AS zona_kirim, UPPER(TRIM(tk.zona)) AS zona_toko, d.tipe, d.tipe_harga, d.warehouse,
       d.zak, CASE WHEN d.zak_order_rinci > 0 THEN 1 ELSE 0 END AS rinci,
       CASE WHEN d.zak_order_rinci > 0 THEN (d.ongkir + d.handling) / d.zak_order_rinci
            WHEN d.order_nr_harga = d.order_nr AND d.harga_loco IS NOT NULL THEN d.harga_nr_x / d.order_nr - d.harga_loco END AS ongkir_do,
       d.t_ongkir AS tarif_zona_kirim, tz.ongkir AS tarif_zona_toko
INTO #z
FROM sementrack.v_ongkosan_do d
CROSS APPLY (SELECT TOP (1) j.customer_code FROM sementrack.sellout_j073 j WHERE j.dist_code = d.dist_code AND j.do_no = d.do_no AND j.product_code = d.product_code) c
LEFT JOIN dbo.toko tk ON tk.cust_code = c.customer_code
OUTER APPLY (SELECT TOP (1) hk.ongkir FROM sementrack.harga_kirim hk
             WHERE hk.dist_code = d.dist_code AND hk.product_code = d.product_code AND hk.delivery_type = d.tipe_harga
               AND hk.zone = UPPER(TRIM(tk.zona))
               AND d.do_date >= hk.berlaku_dari AND (hk.berlaku_sampai IS NULL OR d.do_date <= hk.berlaku_sampai)
               AND (hk.warehouse = d.warehouse OR (hk.warehouse <> N'' AND d.warehouse LIKE N'%' + hk.warehouse + N'%')
                    OR (d.warehouse <> N'' AND hk.warehouse LIKE N'%' + d.warehouse + N'%'))
             ORDER BY CASE WHEN hk.warehouse = d.warehouse THEN 0 ELSE 1 END, hk.berlaku_dari DESC) tz
WHERE d.loco = 0 AND d.segmen = N'RETAIL' AND d.do_date >= '2026-01-01';

/* 1. Ringkasan: DO yang ongkirnya cocok dengan tarif zona kirim / zona toko */
SELECT CASE WHEN rinci = 1 THEN N'ada rincian' ELSE N'tanpa rincian (harga - loco)' END AS jenis,
       CASE WHEN ongkir_do IS NULL THEN N'ongkir DO tidak terbaca'
            WHEN zona_toko IS NULL THEN N'zona toko kosong'
            WHEN zona_toko = zona_kirim THEN CASE WHEN ABS(ongkir_do - tarif_zona_kirim) <= 1 THEN N'1 zona sama, cocok' ELSE N'2 zona sama, tidak cocok' END
            WHEN ABS(ongkir_do - tarif_zona_kirim) <= 1 AND ABS(ongkir_do - tarif_zona_toko) <= 1 THEN N'3 zona beda, cocok dua-duanya'
            WHEN ABS(ongkir_do - tarif_zona_kirim) <= 1 THEN N'4 zona beda, cocok zona KIRIM'
            WHEN ABS(ongkir_do - tarif_zona_toko) <= 1 THEN N'5 zona beda, cocok zona TOKO'
            ELSE N'6 zona beda, tidak cocok keduanya' END AS hasil,
       COUNT(*) AS do_produk, CAST(SUM(zak) AS decimal(20,0)) AS zak
FROM #z
GROUP BY CASE WHEN rinci = 1 THEN N'ada rincian' ELSE N'tanpa rincian (harga - loco)' END,
         CASE WHEN ongkir_do IS NULL THEN N'ongkir DO tidak terbaca'
              WHEN zona_toko IS NULL THEN N'zona toko kosong'
              WHEN zona_toko = zona_kirim THEN CASE WHEN ABS(ongkir_do - tarif_zona_kirim) <= 1 THEN N'1 zona sama, cocok' ELSE N'2 zona sama, tidak cocok' END
              WHEN ABS(ongkir_do - tarif_zona_kirim) <= 1 AND ABS(ongkir_do - tarif_zona_toko) <= 1 THEN N'3 zona beda, cocok dua-duanya'
              WHEN ABS(ongkir_do - tarif_zona_kirim) <= 1 THEN N'4 zona beda, cocok zona KIRIM'
              WHEN ABS(ongkir_do - tarif_zona_toko) <= 1 THEN N'5 zona beda, cocok zona TOKO'
              ELSE N'6 zona beda, tidak cocok keduanya' END
ORDER BY 1, 2;

/* 2. Contoh 15 DO yang zonanya beda dan tidak cocok dengan zona kirim, zak terbanyak */
SELECT TOP (15) dist_code, do_no, do_date, product_code, tipe, warehouse, zona_kirim, zona_toko, CAST(zak AS decimal(12,0)) AS zak, rinci,
       CAST(ongkir_do AS decimal(12,0)) AS ongkir_do, CAST(tarif_zona_kirim AS decimal(12,0)) AS tarif_zona_kirim, CAST(tarif_zona_toko AS decimal(12,0)) AS tarif_zona_toko
FROM #z WHERE zona_toko <> zona_kirim AND ongkir_do IS NOT NULL AND NOT (tarif_zona_kirim IS NOT NULL AND ABS(ongkir_do - tarif_zona_kirim) <= 1)
ORDER BY zak DESC;
DROP TABLE #z;
