/* 51_ongkosan_test.sql — halaman uji "Ongkosan test": cara hitung Dashboard_Current_Price.pbix (Power BI lama) di SEMENTRACK.
   Jalankan setelah 03, 18 (harga_kirim, harga_tipe_map), 38. Aman diulang.

   Cara Power BI (Sheet1 = daftar harga ERP per distributor x zona x produk x tipe kirim x gudang):
     Qty      = zak J073 dengan distributor, produk, tipe kirim, gudang, dan zona sama (Loco Gudang: semua zona), DO setelah Effective Date
     % Share  = Qty baris itu / Qty semua baris distributor x produk
     Rasio Ongkir / Subsidi / Handling / Handling Disc = jumlah (komponen tarif x % Share)
       = rata-rata tarif per zak, ditimbang zak yang benar-benar terjual di tiap zona / tipe kirim.
   Di sini sama, dengan dua perbaikan:
     1. tiap DO dipasangkan ke tarif yang BERLAKU di tanggal DO (berlaku_dari..berlaku_sampai), bukan semua tarif yang tanggalnya
        sebelum DO (di Power BI, kalau tarif berganti, zak sesudahnya ikut terhitung juga di tarif lama -> dobel);
     2. periode tidak dikunci Jan-Mar 2026; pilih bulan di halaman.
   Loco (ambil sendiri) ikut dengan tarif kirim 0, seperti Sheet1 baris LOCO GUDANG; di halaman bisa dipilih franco saja.
   Handling Disc = kolom Subsidi kedua (setelah Handling) di harga ERP = subsidi2. */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW sementrack.v_ongkosan_test AS
WITH s AS (
  SELECT j.dist_code, DATEFROMPARTS(YEAR(j.do_date), MONTH(j.do_date), 1) AS periode, j.do_date, j.product_code, j.product_name,
         UPPER(TRIM(ISNULL(j.zona_kirim, N''))) AS zona, ISNULL(j.warehouse, N'') AS warehouse, j.delivery_type,
         ISNULL(j.product_qty, j.order_qty) AS zak, x.ton
  FROM sementrack.sellout_j073 j
  CROSS APPLY (SELECT sementrack.j073_ton(j.product_code, j.product_name, ISNULL(j.product_qty, j.order_qty)) AS ton) x
  WHERE x.ton > 0 AND ISNULL(j.product_qty, j.order_qty) > 0
)
SELECT s.dist_code, s.periode, s.product_code, MAX(s.product_name) AS product_name,
       CAST(ROUND(SUM(s.ton) * 1000 / NULLIF(SUM(s.zak), 0), 0) AS int) AS kg,
       ISNULL(tm.delivery_type, UPPER(LEFT(LTRIM(ISNULL(s.delivery_type, N'?')), CHARINDEX(N' ', LTRIM(ISNULL(s.delivery_type, N'?')) + N' ') - 1))) AS tipe,
       CAST(CASE WHEN tm.delivery_type LIKE N'LOCO%' THEN 1 ELSE 0 END AS bit) AS loco,
       s.zona, s.warehouse,
       CAST(SUM(s.zak) AS decimal(20,2)) AS zak,
       CAST(SUM(CASE WHEN tm.delivery_type LIKE N'LOCO%' OR tk.ongkir IS NOT NULL THEN s.zak ELSE 0 END) AS decimal(20,2)) AS zak_bertarif,
       CAST(SUM(s.zak * CASE WHEN tm.delivery_type LIKE N'LOCO%' THEN 0 ELSE tk.transport END) AS decimal(20,2)) AS transport_x,
       CAST(SUM(s.zak * CASE WHEN tm.delivery_type LIKE N'LOCO%' THEN 0 ELSE tk.subsidi END) AS decimal(20,2)) AS subsidi_x,
       CAST(SUM(s.zak * CASE WHEN tm.delivery_type LIKE N'LOCO%' THEN 0 ELSE tk.handling END) AS decimal(20,2)) AS handling_x,
       CAST(SUM(s.zak * CASE WHEN tm.delivery_type LIKE N'LOCO%' THEN 0 ELSE tk.subsidi2 END) AS decimal(20,2)) AS handling_disc_x,
       CAST(SUM(s.zak * CASE WHEN tm.delivery_type LIKE N'LOCO%' THEN 0 ELSE tk.ongkir END) AS decimal(20,2)) AS ongkir_x,
       MIN(tk.berlaku_dari) AS tarif_dari, MAX(tk.berlaku_dari) AS tarif_sampai
FROM s
OUTER APPLY (SELECT TOP (1) m.delivery_type FROM sementrack.harga_tipe_map m
             WHERE m.kode = UPPER(LEFT(LTRIM(s.delivery_type), CHARINDEX(N' ', LTRIM(s.delivery_type) + N' ') - 1))) tm
OUTER APPLY (SELECT TOP (1) ISNULL(hk.transport, 0) AS transport, ISNULL(hk.subsidi, 0) AS subsidi, ISNULL(hk.handling, 0) AS handling,
                    ISNULL(hk.subsidi2, 0) AS subsidi2, hk.ongkir, hk.berlaku_dari
             FROM sementrack.harga_kirim hk
             WHERE ISNULL(tm.delivery_type, N'') NOT LIKE N'LOCO%' AND hk.dist_code = s.dist_code AND hk.product_code = s.product_code
               AND hk.delivery_type = tm.delivery_type AND hk.zone = s.zona
               AND s.do_date >= hk.berlaku_dari AND (hk.berlaku_sampai IS NULL OR s.do_date <= hk.berlaku_sampai)
               AND (hk.warehouse = s.warehouse OR (hk.warehouse <> N'' AND s.warehouse LIKE N'%' + hk.warehouse + N'%')
                    OR (s.warehouse <> N'' AND hk.warehouse LIKE N'%' + s.warehouse + N'%')
                    OR NOT EXISTS (SELECT 1 FROM sementrack.harga_kirim k2
                                   WHERE k2.dist_code = hk.dist_code AND k2.product_code = hk.product_code AND k2.delivery_type = hk.delivery_type
                                     AND k2.zone = hk.zone AND k2.warehouse <> hk.warehouse
                                     AND s.do_date >= k2.berlaku_dari AND (k2.berlaku_sampai IS NULL OR s.do_date <= k2.berlaku_sampai)))
             ORDER BY CASE WHEN hk.warehouse = s.warehouse THEN 0 ELSE 1 END, hk.berlaku_dari DESC) tk
GROUP BY s.dist_code, s.periode, s.product_code,
         ISNULL(tm.delivery_type, UPPER(LEFT(LTRIM(ISNULL(s.delivery_type, N'?')), CHARINDEX(N' ', LTRIM(ISNULL(s.delivery_type, N'?')) + N' ') - 1))),
         CASE WHEN tm.delivery_type LIKE N'LOCO%' THEN 1 ELSE 0 END, s.zona, s.warehouse;
GO
GRANT SELECT ON sementrack.v_ongkosan_test TO PUBLIC;
GO
/* Cek: Rasio Ongkir per distributor x produk, Jan-Mar 2026 (bandingkan dengan Power BI lama) */
SELECT dist_code, product_code, SUM(zak) AS zak, SUM(zak_bertarif) AS zak_bertarif,
       CAST(SUM(transport_x) / NULLIF(SUM(zak_bertarif), 0) AS decimal(20,2)) AS rasio_ongkir,
       CAST(SUM(subsidi_x) / NULLIF(SUM(zak_bertarif), 0) AS decimal(20,2)) AS rasio_subsidi,
       CAST(SUM(handling_x) / NULLIF(SUM(zak_bertarif), 0) AS decimal(20,2)) AS rasio_handling,
       CAST(SUM(handling_disc_x) / NULLIF(SUM(zak_bertarif), 0) AS decimal(20,2)) AS rasio_handling_disc
FROM sementrack.v_ongkosan_test WHERE periode BETWEEN '2026-01-01' AND '2026-03-01'
GROUP BY dist_code, product_code ORDER BY dist_code, product_code;
