/* 51_ongkosan_test.sql — halaman "Ongkosan test": bentuk Dashboard_Current_Price.pbix (Power BI lama) dengan data SUNGGUHAN.
   Jalankan setelah 03, 18 (harga_kirim, harga_tipe_map), 22, 38, 44. Aman diulang.

   Power BI lama: Rasio Ongkir / Subsidi / Handling / Handling Disc = jumlah (tarif ERP x % share zak J073) = tarif rata-rata
   ditimbang zak terjual. Di sini tarif itu tetap ada sebagai PEMBANDING, dipasangkan ke tarif yang berlaku di tanggal DO (di Power BI
   zak sesudah tarif berganti ikut terhitung juga di tarif lama), periode bebas.
   Angka sungguhan, per DO + produk:
     ongkir toko  = yang tertulis di baris DO J073: Delivery Price - Delivery Discount + Delivery Add (TANPA handling; handling kolom sendiri)
     bayar truk   = ORDB019 / rekap per baris produk (v_ongkos_truk_do); perjalanan tanpa harga per baris dibagi menurut berat
     *_both       = hanya DO + produk yang punya KEDUANYA (ongkir di DO dan ongkos truk), untuk margin yang sebanding;
                    zak = yang lebih kecil dari zak DO dan zak terkirim, nilai = per zak masing-masing x zak itu.
   Kunci baris hasil: distributor x bulan DO x produk x tipe kirim x zona J073 x gudang. Loco: tarif kirim 0. */
SET NOCOUNT ON;
GO
/* Bayar truk per DO + produk (ke toko, bukan truk milik toko). per_baris = Total baris produk di ORDB019 / Jml Harga rekap (baris
   semen bertotal 0 di perjalanan yang ongkosnya per baris = tidak diketahui, tidak dihitung); bagi_berat = perjalanan yang ongkosnya
   hanya satu angka, dibagi ke baris menurut berat (semen + non-semen 44_muatan.sql). */
CREATE OR ALTER VIEW sementrack.v_ongkos_truk_do AS
WITH r AS (
  SELECT k.dist_code, k.periode, k.foad, k.do_no, k.product_code, k.qty, k.total, k.ton
  FROM sementrack.ongkos_kirim k
  WHERE k.ton > 0 AND k.qty > 0 AND ISNULL(TRIM(k.do_no), N'') NOT IN (N'-', N'')
  UNION ALL
  SELECT l.dist_code, l.periode, l.foad, l.do_no, l.product_code, l.qty, ISNULL(l.jml_harga, 0), l.ton
  FROM sementrack.logistik_kirim l
  WHERE l.ton > 0 AND l.qty > 0 AND ISNULL(TRIM(l.do_no), N'') NOT IN (N'-', N'') AND ISNULL(l.jalur, N'') NOT IN (N'gudang_gudang', N'pabrik_gudang')
    AND NOT EXISTS (SELECT 1 FROM sementrack.ongkos_kirim k WHERE k.dist_code = l.dist_code AND k.foad = l.foad)
), tb AS (SELECT b.dist_code, b.foad, SUM(b.total) AS total_baris FROM sementrack.v_ongkos_baris b GROUP BY b.dist_code, b.foad
), ts AS (SELECT dist_code, foad, SUM(ton) AS ton_semen FROM r GROUP BY dist_code, foad
), x AS (
  SELECT r.dist_code, r.periode, r.do_no, r.product_code, r.qty,
         CASE WHEN tb.total_baris > 0 THEN CASE WHEN r.total > 0 THEN r.total END
              WHEN t.biaya > 0 THEN t.biaya * r.ton / NULLIF(ts.ton_semen + ISNULL(m.ton_non_semen, 0), 0) END AS biaya,
         CASE WHEN tb.total_baris > 0 THEN CASE WHEN r.total > 0 THEN N'per_baris' END WHEN t.biaya > 0 THEN N'bagi_berat' END AS sumber
  FROM r
  JOIN sementrack.v_ongkos_trip t ON t.dist_code = r.dist_code AND t.periode = r.periode AND t.foad = r.foad
  JOIN ts ON ts.dist_code = r.dist_code AND ts.foad = r.foad
  LEFT JOIN tb ON tb.dist_code = r.dist_code AND tb.foad = r.foad
  LEFT JOIN sementrack.v_muatan_trip m ON m.dist_code = r.dist_code AND m.foad = r.foad
  WHERE t.ke_gudang = 0 AND t.status_transporter <> N'truk_toko'
)
SELECT dist_code, do_no, ISNULL(product_code, N'') AS product_code, MIN(periode) AS periode_kirim,
       SUM(qty) AS zak_kirim, SUM(CASE WHEN sumber IS NOT NULL THEN qty ELSE 0 END) AS zak_truk,
       SUM(CASE WHEN sumber = N'per_baris' THEN qty ELSE 0 END) AS zak_per_baris, SUM(ISNULL(biaya, 0)) AS truk
FROM x GROUP BY dist_code, do_no, ISNULL(product_code, N'');
GO
GRANT SELECT ON sementrack.v_ongkos_truk_do TO PUBLIC;
GO

CREATE OR ALTER VIEW sementrack.v_ongkosan_test AS
WITH s0 AS (   -- baris J073 semen
  SELECT j.dist_code, j.do_no, j.product_code, j.product_name, j.do_date, UPPER(TRIM(ISNULL(j.zona_kirim, N''))) AS zona, ISNULL(j.warehouse, N'') AS warehouse,
         j.delivery_type, ISNULL(j.product_qty, j.order_qty) AS zak, x.ton,
         CASE WHEN ISNULL(j.harga_kirim, 0) <> 0 OR ISNULL(j.diskon_kirim, 0) <> 0 OR ISNULL(j.tambah_kirim, 0) <> 0 THEN 1 ELSE 0 END AS rinci,
         (ISNULL(j.harga_kirim, 0) - ISNULL(j.diskon_kirim, 0) + ISNULL(j.tambah_kirim, 0)) * j.order_qty AS ongkir_baris,
         ISNULL(j.handling, 0) * j.order_qty AS handling_baris
  FROM sementrack.sellout_j073 j
  CROSS APPLY (SELECT sementrack.j073_ton(j.product_code, j.product_name, ISNULL(j.product_qty, j.order_qty)) AS ton) x
  WHERE x.ton > 0 AND ISNULL(j.product_qty, j.order_qty) > 0
), s AS (      -- per DO + produk
  SELECT dist_code, do_no, product_code, MAX(product_name) AS product_name, MIN(do_date) AS do_date, MAX(zona) AS zona, MAX(warehouse) AS warehouse,
         MAX(delivery_type) AS delivery_type, SUM(zak) AS zak, SUM(ton) AS ton,
         SUM(CASE WHEN rinci = 1 THEN zak ELSE 0 END) AS zak_rinci, SUM(CASE WHEN rinci = 1 THEN ongkir_baris ELSE 0 END) AS ongkir,
         SUM(CASE WHEN rinci = 1 THEN handling_baris ELSE 0 END) AS handling
  FROM s0 GROUP BY dist_code, do_no, product_code
), d AS (
  SELECT s.*, tm.delivery_type AS tipe_harga, CASE WHEN tm.delivery_type LIKE N'LOCO%' THEN 1 ELSE 0 END AS loco,
         tk.transport, tk.subsidi, tk.handling AS t_handling, tk.subsidi2, tk.ongkir AS t_ongkir, tk.berlaku_dari,
         t.zak_truk, t.truk,
         -- ongkir toko per DO: loco = 0 (zak dihitung); franco hanya kalau ada rincian di DO
         CASE WHEN tm.delivery_type LIKE N'LOCO%' THEN s.zak ELSE s.zak_rinci END AS zak_tagih,
         CASE WHEN tm.delivery_type LIKE N'LOCO%' THEN 0 ELSE s.ongkir END AS tagih,
         CASE WHEN tm.delivery_type LIKE N'LOCO%' THEN 0 ELSE s.handling END AS handling_toko,
         -- zak yang punya keduanya
         CASE WHEN t.zak_truk > 0 AND (tm.delivery_type LIKE N'LOCO%' OR s.zak_rinci > 0)
              THEN CASE WHEN t.zak_truk < (CASE WHEN tm.delivery_type LIKE N'LOCO%' THEN s.zak ELSE s.zak_rinci END) THEN t.zak_truk
                        ELSE (CASE WHEN tm.delivery_type LIKE N'LOCO%' THEN s.zak ELSE s.zak_rinci END) END ELSE 0 END AS zak_both
  FROM s
  LEFT JOIN sementrack.v_ongkos_truk_do t ON t.dist_code = s.dist_code AND t.do_no = s.do_no AND t.product_code = s.product_code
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
)
SELECT d.dist_code, DATEFROMPARTS(YEAR(d.do_date), MONTH(d.do_date), 1) AS periode, d.product_code, MAX(d.product_name) AS product_name,
       CAST(ROUND(SUM(d.ton) * 1000 / NULLIF(SUM(d.zak), 0), 0) AS int) AS kg,
       ISNULL(d.tipe_harga, UPPER(LEFT(LTRIM(ISNULL(d.delivery_type, N'?')), CHARINDEX(N' ', LTRIM(ISNULL(d.delivery_type, N'?')) + N' ') - 1))) AS tipe,
       CAST(d.loco AS bit) AS loco, d.zona, d.warehouse,
       CAST(SUM(d.zak) AS decimal(20,2)) AS zak,
       -- tarif ERP (pembanding, rumus Power BI)
       CAST(SUM(CASE WHEN d.loco = 1 OR d.t_ongkir IS NOT NULL THEN d.zak ELSE 0 END) AS decimal(20,2)) AS zak_bertarif,
       CAST(SUM(d.zak * CASE WHEN d.loco = 1 THEN 0 ELSE d.transport END) AS decimal(20,2)) AS transport_x,
       CAST(SUM(d.zak * CASE WHEN d.loco = 1 THEN 0 ELSE d.subsidi END) AS decimal(20,2)) AS subsidi_x,
       CAST(SUM(d.zak * CASE WHEN d.loco = 1 THEN 0 ELSE d.t_handling END) AS decimal(20,2)) AS handling_x,
       CAST(SUM(d.zak * CASE WHEN d.loco = 1 THEN 0 ELSE d.subsidi2 END) AS decimal(20,2)) AS handling_disc_x,
       CAST(SUM(d.zak * CASE WHEN d.loco = 1 THEN 0 ELSE d.t_ongkir END) AS decimal(20,2)) AS ongkir_x,
       -- sungguhan
       CAST(SUM(d.zak_tagih) AS decimal(20,2)) AS zak_tagih, CAST(SUM(d.tagih) AS decimal(20,2)) AS tagih_x, CAST(SUM(d.handling_toko) AS decimal(20,2)) AS handling_toko_x,
       CAST(SUM(ISNULL(d.zak_truk, 0)) AS decimal(20,2)) AS zak_truk, CAST(SUM(ISNULL(d.truk, 0)) AS decimal(20,2)) AS truk_x,
       CAST(SUM(d.zak_both) AS decimal(20,2)) AS zak_both,
       CAST(SUM(CASE WHEN d.zak_both > 0 THEN d.tagih / NULLIF(d.zak_tagih, 0) * d.zak_both ELSE 0 END) AS decimal(20,2)) AS tagih_both_x,
       CAST(SUM(CASE WHEN d.zak_both > 0 THEN d.truk / NULLIF(d.zak_truk, 0) * d.zak_both ELSE 0 END) AS decimal(20,2)) AS truk_both_x
FROM d
GROUP BY d.dist_code, DATEFROMPARTS(YEAR(d.do_date), MONTH(d.do_date), 1), d.product_code,
         ISNULL(d.tipe_harga, UPPER(LEFT(LTRIM(ISNULL(d.delivery_type, N'?')), CHARINDEX(N' ', LTRIM(ISNULL(d.delivery_type, N'?')) + N' ') - 1))),
         d.loco, d.zona, d.warehouse;
GO
GRANT SELECT ON sementrack.v_ongkosan_test TO PUBLIC;
GO
DROP VIEW IF EXISTS sementrack.v_ongkosan_truk;   -- versi sebelumnya; sekarang digabung di v_ongkosan_test
GO
/* Cek: per distributor x produk Jan-Mar 2026 */
SELECT dist_code, product_code, SUM(zak) AS zak,
       CAST(SUM(transport_x) / NULLIF(SUM(zak_bertarif), 0) AS decimal(20,0)) AS tarif_transport,
       CAST(SUM(tagih_both_x) / NULLIF(SUM(zak_both), 0) AS decimal(20,0)) AS ongkir_toko_per_zak,
       CAST(SUM(truk_both_x) / NULLIF(SUM(zak_both), 0) AS decimal(20,0)) AS bayar_truk_per_zak, SUM(zak_both) AS zak_dibandingkan
FROM sementrack.v_ongkosan_test WHERE periode BETWEEN '2026-01-01' AND '2026-03-01'
GROUP BY dist_code, product_code ORDER BY dist_code, product_code;
