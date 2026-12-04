/* 53_cek_handling_truk.sql — CEK SAJA (tidak mengubah data). Perlu 51_ongkosan_test.sql versi terbaru.
   Pertanyaan: handling yang dibayar toko (Handling Cost di DO) itu ikut dibayar ke truk (ORDB019) atau tidak?
   Hanya DO + produk franco yang punya ongkir di DO dan ongkos truk per baris ORDB019 (bukan dibagi berat), sejak Jan 2026.
   Kirim hasil 4 tabel ke Claude. Tidak ada nama toko. */
SET NOCOUNT ON;
IF OBJECT_ID('tempdb..#b') IS NOT NULL DROP TABLE #b;
SELECT d.dist_code, d.zona, d.tipe, d.do_no, d.product_code, d.zak_both AS zak,
       d.tagih / d.zak_tagih AS ongkir, d.handling_toko / d.zak_tagih AS handling, d.truk / d.zak_truk AS truk
INTO #b
FROM sementrack.v_ongkosan_do d
JOIN sementrack.v_ongkos_truk_do t ON t.dist_code = d.dist_code AND t.do_no = d.do_no AND t.product_code = d.product_code
WHERE d.loco = 0 AND d.zak_both > 0 AND d.zak_tagih > 0 AND d.zak_truk > 0 AND t.zak_per_baris = t.zak_truk AND d.do_date >= '2026-01-01';

/* 1. Per distributor: rata-rata per zak (ditimbang zak), dan bayar truk lebih dekat ke mana (hanya DO yang ada handling-nya).
      dekat = selisih <= 3% */
SELECT dist_code, COUNT(*) AS do_produk, CAST(SUM(zak) AS decimal(20,0)) AS zak,
       CAST(SUM(ongkir * zak) / SUM(zak) AS decimal(12,0)) AS ongkir_per_zak, CAST(SUM(handling * zak) / SUM(zak) AS decimal(12,0)) AS handling_per_zak,
       CAST(SUM(truk * zak) / SUM(zak) AS decimal(12,0)) AS truk_per_zak,
       SUM(CASE WHEN handling > 0 THEN 1 ELSE 0 END) AS do_ada_handling,
       CAST(100.0 * SUM(CASE WHEN handling > 0 AND ABS(truk - ongkir) <= 0.03 * ongkir THEN 1 ELSE 0 END) / NULLIF(SUM(CASE WHEN handling > 0 THEN 1 ELSE 0 END), 0) AS decimal(5,1)) AS pct_truk_dekat_ongkir,
       CAST(100.0 * SUM(CASE WHEN handling > 0 AND ABS(truk - (ongkir + handling)) <= 0.03 * (ongkir + handling) THEN 1 ELSE 0 END) / NULLIF(SUM(CASE WHEN handling > 0 THEN 1 ELSE 0 END), 0) AS decimal(5,1)) AS pct_truk_dekat_ongkir_handling,
       CAST(100.0 * SUM(CASE WHEN handling > 0 AND ABS(truk - ongkir) < ABS(truk - (ongkir + handling)) THEN 1 ELSE 0 END) / NULLIF(SUM(CASE WHEN handling > 0 THEN 1 ELSE 0 END), 0) AS decimal(5,1)) AS pct_lebih_dekat_ke_ongkir
FROM #b GROUP BY dist_code ORDER BY dist_code;

/* 2. Zona yang sama, DO dengan handling vs tanpa handling: kalau truk ikut dibayar bongkar, bayar truk per zak DO ber-handling lebih tinggi
      kira-kira sebesar handling-nya. Hanya zona yang punya keduanya. */
WITH z AS (
  SELECT dist_code, zona, tipe,
         SUM(CASE WHEN handling > 0 THEN zak END) AS zak_h, SUM(CASE WHEN handling > 0 THEN truk * zak END) / SUM(CASE WHEN handling > 0 THEN zak END) AS truk_h,
         SUM(CASE WHEN handling > 0 THEN handling * zak END) / SUM(CASE WHEN handling > 0 THEN zak END) AS hand_h,
         SUM(CASE WHEN handling > 0 THEN ongkir * zak END) / SUM(CASE WHEN handling > 0 THEN zak END) AS ongkir_h,
         SUM(CASE WHEN handling = 0 THEN zak END) AS zak_0, SUM(CASE WHEN handling = 0 THEN truk * zak END) / SUM(CASE WHEN handling = 0 THEN zak END) AS truk_0,
         SUM(CASE WHEN handling = 0 THEN ongkir * zak END) / SUM(CASE WHEN handling = 0 THEN zak END) AS ongkir_0
  FROM #b GROUP BY dist_code, zona, tipe
  HAVING SUM(CASE WHEN handling > 0 THEN zak END) > 0 AND SUM(CASE WHEN handling = 0 THEN zak END) > 0
)
SELECT dist_code, COUNT(*) AS zona_dibandingkan,
       CAST(SUM(zak_h) AS decimal(20,0)) AS zak_ber_handling, CAST(SUM(zak_0) AS decimal(20,0)) AS zak_tanpa_handling,
       CAST(SUM(hand_h * zak_h) / SUM(zak_h) AS decimal(12,0)) AS handling_per_zak,
       CAST(SUM((ongkir_h - ongkir_0) * zak_h) / SUM(zak_h) AS decimal(12,0)) AS beda_ongkir_per_zak,
       CAST(SUM((truk_h - truk_0) * zak_h) / SUM(zak_h) AS decimal(12,0)) AS beda_truk_per_zak
FROM z GROUP BY dist_code ORDER BY dist_code;

/* 3. Apakah ORDB019 punya baris biaya bongkar / kuli / handling sendiri */
SELECT dist_code, ISNULL(product_code, N'') AS product_code, MAX(product_name) AS product_name, COUNT(*) AS baris,
       CAST(SUM(qty) AS decimal(20,0)) AS qty, CAST(SUM(total) AS decimal(20,0)) AS total
FROM sementrack.ongkos_kirim
WHERE ton = 0 AND (product_name LIKE N'%BONGKAR%' OR product_name LIKE N'%KULI%' OR product_name LIKE N'%BURUH%' OR product_name LIKE N'%HANDLING%'
                   OR product_name LIKE N'%MUAT%' OR kategori LIKE N'%BONGKAR%' OR kategori LIKE N'%HANDLING%')
GROUP BY dist_code, ISNULL(product_code, N'') ORDER BY dist_code, total DESC;

/* 4. Kategori baris di ORDB019 (untuk melihat apa saja yang ikut dibayar ke truk) */
SELECT ISNULL(kategori, N'(kosong)') AS kategori, COUNT(*) AS baris, SUM(CASE WHEN ton > 0 THEN 1 ELSE 0 END) AS baris_semen,
       CAST(SUM(total) AS decimal(20,0)) AS total
FROM sementrack.ongkos_kirim WHERE periode >= '2026-01-01'
GROUP BY ISNULL(kategori, N'(kosong)') ORDER BY total DESC;
DROP TABLE #b;
