/* 51_ongkosan_test.sql — halaman "Ongkosan test": bentuk Dashboard_Current_Price.pbix (Power BI lama) dengan data SUNGGUHAN.
   Jalankan setelah 03, 18 (harga_kirim, harga_tipe_map), 22, 38, 44. Aman diulang (versi ini menambah v_ongkosan_do dan v_ongkir_selisih_do).

   Power BI lama: Rasio Ongkir / Subsidi / Handling / Handling Disc = jumlah (tarif ERP x % share zak J073) = tarif rata-rata
   ditimbang zak terjual. Di sini tarif itu tetap ada sebagai PEMBANDING, dipasangkan ke tarif yang berlaku di tanggal DO (di Power BI
   zak sesudah tarif berganti ikut terhitung juga di tarif lama), periode bebas.
   Angka sungguhan, per DO + produk:
     ongkir toko  = yang tertulis di baris DO J073: Delivery Price - Delivery Discount + Delivery Add (TANPA handling; handling kolom sendiri)
     bayar truk   = ORDB019 / rekap per baris produk (v_ongkos_truk_do); perjalanan tanpa harga per baris dibagi menurut berat
     *_both       = hanya DO + produk yang punya KEDUANYA (ongkir di DO dan ongkos truk), untuk margin yang sebanding;
     margin       = ongkir angkut (Delivery Price - Discount + Add) - bayar truk, TANPA handling; franco floor tidak dibandingkan
                    (sampai barang turun = ada handling, ORDB019 tidak punya kolom handling).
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

/* Dasar per DO + produk: ongkir di baris DO J073 (rincian kolom pengiriman), tarif ERP yang berlaku di tanggal DO, bayar truk.
   Padanan kolom DO J073 vs tarif ERP sudah dicek (52_cek_ongkir_tarif.sql, 20.786 baris franco Jan-Nov 2026):
     Delivery Price = Transport (93,7%) · Delivery Discount = Subsidi dibalik tanda (97,3%) · Handling Cost = Handling + Handling Disc (100%)
     Delivery Price - Discount + Add + Handling Cost = ongkir tarif (Net Price - (Price - Discount)) (94,6%) */
CREATE OR ALTER VIEW sementrack.v_ongkosan_do AS
WITH s0 AS (   -- baris J073 semen
  SELECT j.dist_code, j.do_no, j.product_code, j.product_name, j.do_date, UPPER(TRIM(ISNULL(j.zona_kirim, N''))) AS zona, ISNULL(j.warehouse, N'') AS warehouse,
         j.delivery_type, ISNULL(j.product_qty, j.order_qty) AS zak, j.order_qty, x.ton, ISNULL(j.cust_group, N'RETAIL') AS segmen,
         CASE WHEN ISNULL(j.harga_kirim, 0) <> 0 OR ISNULL(j.diskon_kirim, 0) <> 0 OR ISNULL(j.tambah_kirim, 0) <> 0 THEN 1 ELSE 0 END AS rinci,
         ISNULL(j.harga_kirim, 0) AS dp, ISNULL(j.diskon_kirim, 0) AS dd, ISNULL(j.tambah_kirim, 0) AS da, ISNULL(j.handling, 0) AS hc, j.harga_produk
  FROM sementrack.sellout_j073 j
  CROSS APPLY (SELECT sementrack.j073_ton(j.product_code, j.product_name, ISNULL(j.product_qty, j.order_qty)) AS ton) x
  WHERE x.ton > 0 AND ISNULL(j.product_qty, j.order_qty) > 0
), s AS (      -- per DO + produk
  SELECT dist_code, do_no, product_code, MAX(product_name) AS product_name, MIN(do_date) AS do_date, MAX(zona) AS zona, MAX(warehouse) AS warehouse,
         MAX(delivery_type) AS delivery_type, SUM(zak) AS zak, SUM(ton) AS ton, MAX(segmen) AS segmen,
         SUM(CASE WHEN rinci = 1 THEN zak ELSE 0 END) AS zak_rinci, SUM(CASE WHEN rinci = 1 THEN order_qty ELSE 0 END) AS zak_order_rinci,
         SUM(CASE WHEN rinci = 1 THEN dp * order_qty ELSE 0 END) AS dp_x, SUM(CASE WHEN rinci = 1 THEN dd * order_qty ELSE 0 END) AS dd_x,
         SUM(CASE WHEN rinci = 1 THEN da * order_qty ELSE 0 END) AS da_x, SUM(CASE WHEN rinci = 1 THEN hc * order_qty ELSE 0 END) AS handling,
         -- baris tanpa rincian ongkir: Product Price per zak (ongkir bisa masuk ke harga, cek 56)
         SUM(CASE WHEN rinci = 0 THEN zak ELSE 0 END) AS zak_nr, SUM(CASE WHEN rinci = 0 THEN order_qty ELSE 0 END) AS order_nr,
         SUM(CASE WHEN rinci = 0 AND harga_produk IS NOT NULL THEN order_qty ELSE 0 END) AS order_nr_harga,
         SUM(CASE WHEN rinci = 0 AND harga_produk IS NOT NULL THEN harga_produk * order_qty ELSE 0 END) AS harga_nr_x
  FROM s0 GROUP BY dist_code, do_no, product_code
), d0 AS (
  SELECT s.*, s.dp_x - s.dd_x + s.da_x AS ongkir, tm.delivery_type AS tipe_harga, CASE WHEN tm.delivery_type LIKE N'LOCO%' THEN 1 ELSE 0 END AS loco,
         ISNULL(tm.delivery_type, UPPER(LEFT(LTRIM(ISNULL(s.delivery_type, N'?')), CHARINDEX(N' ', LTRIM(ISNULL(s.delivery_type, N'?')) + N' ') - 1))) AS tipe,
         tk.transport AS c_transport, tk.subsidi AS c_subsidi, tk.handling AS c_handling, tk.subsidi2 AS c_subsidi2, tk.ongkir AS c_ongkir, tk.berlaku_dari AS c_dari,
         tp.transport AS p_transport, tp.subsidi AS p_subsidi, tp.handling AS p_handling, tp.subsidi2 AS p_subsidi2, tp.ongkir AS p_ongkir, tp.berlaku_dari AS p_dari,
         t.zak_truk, t.truk, hl.loco AS harga_loco, hlp.loco AS loco_prev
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
                 AND (hk.warehouse = s.warehouse
                      OR NOT EXISTS (SELECT 1 FROM sementrack.harga_kirim k2
                                     WHERE s.warehouse <> N'' OR k2.dist_code = hk.dist_code AND k2.product_code = hk.product_code AND k2.delivery_type = hk.delivery_type
                                       AND k2.zone = hk.zone AND k2.warehouse <> hk.warehouse
                                       AND s.do_date >= k2.berlaku_dari AND (k2.berlaku_sampai IS NULL OR s.do_date <= k2.berlaku_sampai)))
               ORDER BY CASE WHEN hk.warehouse = s.warehouse THEN 0 ELSE 1 END, hk.berlaku_dari DESC) tk
  /* tarif versi SEBELUMNYA (berakhir sebelum tanggal DO): ERP memakai tarif di tanggal ORDER, bukan tanggal DO
     (dicek 7 Des 2026: 6987 DO 2622045/2622036 tgl DO 24 Sep, order 22 Sep, tarif FTK1 NSA berganti 23 Sep -> DO memakai tarif lama) */
  OUTER APPLY (SELECT TOP (1) ISNULL(hk.transport, 0) AS transport, ISNULL(hk.subsidi, 0) AS subsidi, ISNULL(hk.handling, 0) AS handling,
                      ISNULL(hk.subsidi2, 0) AS subsidi2, hk.ongkir, hk.berlaku_dari
               FROM sementrack.harga_kirim hk
               WHERE ISNULL(tm.delivery_type, N'') NOT LIKE N'LOCO%' AND hk.dist_code = s.dist_code AND hk.product_code = s.product_code
                 AND hk.delivery_type = tm.delivery_type AND hk.zone = s.zona AND hk.berlaku_sampai < s.do_date
                 AND (hk.warehouse = s.warehouse
                      OR NOT EXISTS (SELECT 1 FROM sementrack.harga_kirim k2
                                     WHERE s.warehouse <> N'' OR k2.dist_code = hk.dist_code AND k2.product_code = hk.product_code AND k2.delivery_type = hk.delivery_type
                                       AND k2.zone = hk.zone AND k2.warehouse <> hk.warehouse AND k2.berlaku_sampai = hk.berlaku_sampai))
               ORDER BY CASE WHEN hk.warehouse = s.warehouse THEN 0 ELSE 1 END, hk.berlaku_sampai DESC) tp
  OUTER APPLY (SELECT TOP (1) ISNULL(h.price, h.net_price) AS loco FROM sementrack.harga_loco h
               WHERE s.zak_nr > 0 AND h.dist_code = s.dist_code AND h.product_code = s.product_code
                 AND s.do_date >= h.berlaku_dari AND (h.berlaku_sampai IS NULL OR s.do_date <= h.berlaku_sampai)
                 AND (h.warehouse = s.warehouse
                      OR NOT EXISTS (SELECT 1 FROM sementrack.harga_loco h2 WHERE s.warehouse <> N'' OR h2.dist_code = h.dist_code AND h2.product_code = h.product_code
                                       AND h2.warehouse <> h.warehouse AND s.do_date >= h2.berlaku_dari AND (h2.berlaku_sampai IS NULL OR s.do_date <= h2.berlaku_sampai)))
               ORDER BY CASE WHEN h.warehouse = s.warehouse THEN 0 ELSE 1 END, h.berlaku_dari DESC) hl
  OUTER APPLY (SELECT TOP (1) ISNULL(h.price, h.net_price) AS loco FROM sementrack.harga_loco h
               WHERE s.zak_nr > 0 AND h.dist_code = s.dist_code AND h.product_code = s.product_code AND h.berlaku_sampai < s.do_date
                 AND (h.warehouse = s.warehouse
                      OR NOT EXISTS (SELECT 1 FROM sementrack.harga_loco h2 WHERE s.warehouse <> N'' OR h2.dist_code = h.dist_code AND h2.product_code = h.product_code
                                       AND h2.warehouse <> h.warehouse AND h2.berlaku_sampai = h.berlaku_sampai))
               ORDER BY CASE WHEN h.warehouse = s.warehouse THEN 0 ELSE 1 END, h.berlaku_sampai DESC) hlp
), dv AS (
  /* pilih versi tarif: tarif di tanggal DO; kalau ongkir DO tidak sama dengannya tapi sama dengan versi sebelumnya -> versi sebelumnya */
  SELECT d0.*,
         CASE WHEN loco = 0 AND zak_order_rinci > 0 AND p_ongkir IS NOT NULL
                   AND NOT (c_ongkir IS NOT NULL AND ABS((ongkir + handling) / zak_order_rinci - c_ongkir) <= 1)
                   AND ABS((ongkir + handling) / zak_order_rinci - p_ongkir) <= 1 THEN 1 ELSE 0 END AS tarif_lama,
         CASE WHEN loco = 0 AND zak_nr > 0 AND order_nr_harga = order_nr THEN harga_nr_x / order_nr END AS hz
  FROM d0
), d1 AS (
  /* DO franco tanpa rincian ongkir (cek 56, Des 2026: 8.556 DO retail Product Price - Loco = tarif; 604 DO = 0):
       Product Price - Loco = ongkir tarif (+-Rp1) -> ongkir masuk ke harga; ongkir angkut = tarif Transport + Subsidi
       Product Price - Loco = 0 (+-Rp1)            -> ongkir tidak ditagih; 0
       selain itu (harga khusus / proyek / Loco tidak cocok) -> tetap belum bisa dihitung */
  SELECT dv.*,
         CASE WHEN tarif_lama = 1 THEN p_transport ELSE c_transport END AS transport,
         CASE WHEN tarif_lama = 1 THEN p_subsidi ELSE c_subsidi END AS subsidi,
         CASE WHEN tarif_lama = 1 THEN p_handling ELSE c_handling END AS t_handling,
         CASE WHEN tarif_lama = 1 THEN p_subsidi2 ELSE c_subsidi2 END AS subsidi2,
         CASE WHEN tarif_lama = 1 THEN p_ongkir ELSE c_ongkir END AS t_ongkir,
         CASE WHEN tarif_lama = 1 THEN p_dari ELSE c_dari END AS berlaku_dari,
         -- tanpa rincian: Product Price - Loco = tarif (versi tanggal DO atau versi sebelumnya; Loco juga) -> Transport + Subsidi; = 0 -> 0
         CASE WHEN hz IS NULL THEN NULL
              WHEN harga_loco IS NOT NULL AND c_ongkir IS NOT NULL AND ABS(hz - harga_loco - c_ongkir) <= 1 THEN c_transport + c_subsidi
              WHEN loco_prev IS NOT NULL AND c_ongkir IS NOT NULL AND ABS(hz - loco_prev - c_ongkir) <= 1 THEN c_transport + c_subsidi
              WHEN harga_loco IS NOT NULL AND p_ongkir IS NOT NULL AND ABS(hz - harga_loco - p_ongkir) <= 1 THEN p_transport + p_subsidi
              WHEN loco_prev IS NOT NULL AND p_ongkir IS NOT NULL AND ABS(hz - loco_prev - p_ongkir) <= 1 THEN p_transport + p_subsidi
              WHEN harga_loco IS NOT NULL AND ABS(hz - harga_loco) <= 1 THEN 0
              WHEN loco_prev IS NOT NULL AND ABS(hz - loco_prev) <= 1 THEN 0 END AS ongkir_harga
  FROM dv
), d AS (
  SELECT d1.*, CASE WHEN ongkir_harga IS NOT NULL THEN zak_nr ELSE 0 END AS zak_dh, CASE WHEN ongkir_harga IS NOT NULL THEN order_nr ELSE 0 END AS order_dh
  FROM d1
)
SELECT d.*,
       -- ongkir toko per DO: loco = 0 (zak dihitung); franco = rincian di DO + baris yang ongkirnya terbukti masuk harga / tidak ditagih
       CASE WHEN loco = 1 THEN zak ELSE zak_rinci + zak_dh END AS zak_tagih,
       CASE WHEN loco = 1 THEN 0 ELSE ongkir + ISNULL(ongkir_harga, 0) * order_dh END AS tagih,
       CASE WHEN loco = 1 THEN 0 ELSE handling END AS handling_toko,
       -- zak yang punya keduanya (ongkir di DO dan ongkos truk)
       CASE WHEN ISNULL(zak_truk, 0) > 0 AND (loco = 1 OR zak_rinci + zak_dh > 0) AND tipe NOT LIKE N'%FLOOR%'   -- franco floor belum: ORDB019 tanpa handling
            THEN CASE WHEN zak_truk < (CASE WHEN loco = 1 THEN zak ELSE zak_rinci + zak_dh END) THEN zak_truk ELSE (CASE WHEN loco = 1 THEN zak ELSE zak_rinci + zak_dh END) END
            ELSE 0 END AS zak_both,
       -- cek DO vs tarif (franco RETAIL, ada rincian di DO, tarif ketemu); selisih = (ongkir DO + handling DO) - ongkir tarif, rupiah.
       -- DO proyek tidak dicek: harganya hasil nego (Harga LG proyek + Biaya Transport sendiri), tarif daftar harga tidak berlaku
       -- (dicek di layar DO ERP 7 Des 2026: 9575 DO 2608091, 4708 DO 2607032, 6983 DO 2616242, semuanya 02 - PROYEK).
       -- franco floor tidak dicek (keputusan 7 Des 2026: FF belum dihitung di mana pun sampai ORDB019 punya kolom handling)
       CASE WHEN loco = 0 AND segmen = N'RETAIL' AND tipe NOT LIKE N'%FLOOR%' AND zak_order_rinci > 0 AND t_ongkir IS NOT NULL THEN 1 ELSE 0 END AS dicek,
       CASE WHEN loco = 0 AND segmen = N'RETAIL' AND tipe NOT LIKE N'%FLOOR%' AND zak_order_rinci > 0 AND t_ongkir IS NOT NULL THEN ongkir + handling - t_ongkir * zak_order_rinci END AS selisih
FROM d;
GO
GRANT SELECT ON sementrack.v_ongkosan_do TO PUBLIC;
GO

CREATE OR ALTER VIEW sementrack.v_ongkosan_test AS
SELECT d.dist_code, DATEFROMPARTS(YEAR(d.do_date), MONTH(d.do_date), 1) AS periode, d.product_code, MAX(d.product_name) AS product_name,
       CAST(ROUND(SUM(d.ton) * 1000 / NULLIF(SUM(d.zak), 0), 0) AS int) AS kg,
       d.tipe, CAST(d.loco AS bit) AS loco, d.zona, d.warehouse, d.segmen,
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
       CAST(SUM(CASE WHEN d.zak_both > 0 THEN d.truk / NULLIF(d.zak_truk, 0) * d.zak_both ELSE 0 END) AS decimal(20,2)) AS truk_both_x,
       CAST(SUM(CASE WHEN d.zak_both > 0 THEN d.handling_toko / NULLIF(d.zak_tagih, 0) * d.zak_both ELSE 0 END) AS decimal(20,2)) AS handling_both_x,
       -- ongkir DO vs tarif (franco): zak per kelompok, selisih rupiah total dan per komponen (jumlah 4 komponen = selisih)
       CAST(SUM(CASE WHEN d.dicek = 1 THEN d.zak_rinci ELSE 0 END) AS decimal(20,2)) AS zak_cek,
       CAST(SUM(CASE WHEN d.dicek = 1 AND ABS(d.selisih) <= d.zak_order_rinci THEN d.zak_rinci ELSE 0 END) AS decimal(20,2)) AS zak_sesuai,
       CAST(SUM(CASE WHEN d.dicek = 1 AND d.tarif_lama = 1 THEN d.zak_rinci ELSE 0 END) AS decimal(20,2)) AS zak_tarif_lama,
       CAST(SUM(CASE WHEN d.dicek = 1 AND d.selisih > d.zak_order_rinci THEN d.zak_rinci ELSE 0 END) AS decimal(20,2)) AS zak_mahal,
       CAST(SUM(CASE WHEN d.dicek = 1 AND d.selisih < -d.zak_order_rinci THEN d.zak_rinci ELSE 0 END) AS decimal(20,2)) AS zak_murah,
       CAST(SUM(CASE WHEN d.dicek = 1 THEN d.selisih ELSE 0 END) AS decimal(20,2)) AS selisih_x,
       CAST(SUM(CASE WHEN d.dicek = 1 AND d.selisih > d.zak_order_rinci THEN d.selisih ELSE 0 END) AS decimal(20,2)) AS sel_mahal_x,
       CAST(SUM(CASE WHEN d.dicek = 1 AND d.selisih < -d.zak_order_rinci THEN d.selisih ELSE 0 END) AS decimal(20,2)) AS sel_murah_x,
       CAST(SUM(CASE WHEN d.dicek = 1 THEN d.dp_x - d.transport * d.zak_order_rinci ELSE 0 END) AS decimal(20,2)) AS sel_transport_x,
       CAST(SUM(CASE WHEN d.dicek = 1 THEN -d.dd_x - d.subsidi * d.zak_order_rinci ELSE 0 END) AS decimal(20,2)) AS sel_subsidi_x,
       CAST(SUM(CASE WHEN d.dicek = 1 THEN d.handling - (d.t_handling + d.subsidi2) * d.zak_order_rinci ELSE 0 END) AS decimal(20,2)) AS sel_handling_x,
       CAST(SUM(CASE WHEN d.dicek = 1 THEN d.da_x ELSE 0 END) AS decimal(20,2)) AS sel_tambah_x,
       CAST(SUM(CASE WHEN d.loco = 0 AND d.segmen = N'RETAIL' AND d.tipe NOT LIKE N'%FLOOR%' AND d.zak_rinci > 0 AND d.t_ongkir IS NULL THEN d.zak_rinci ELSE 0 END) AS decimal(20,2)) AS zak_tanpa_tarif,
       CAST(SUM(CASE WHEN d.loco = 0 AND d.segmen = N'RETAIL' AND d.tipe NOT LIKE N'%FLOOR%' THEN d.zak - d.zak_rinci - d.zak_dh ELSE 0 END) AS decimal(20,2)) AS zak_tanpa_rinci,
       -- tanpa rincian tapi terbukti dari harga: ongkir masuk harga / tidak ditagih
       CAST(SUM(CASE WHEN d.loco = 0 AND d.ongkir_harga > 0 THEN d.zak_dh ELSE 0 END) AS decimal(20,2)) AS zak_dalam_harga,
       CAST(SUM(CASE WHEN d.loco = 0 AND d.ongkir_harga = 0 THEN d.zak_dh ELSE 0 END) AS decimal(20,2)) AS zak_tidak_ditagih
FROM sementrack.v_ongkosan_do d
WHERE d.segmen = N'RETAIL'   -- halaman Margin ongkir: retail saja (keputusan 7 Des 2026)
GROUP BY d.dist_code, DATEFROMPARTS(YEAR(d.do_date), MONTH(d.do_date), 1), d.product_code, d.tipe, d.loco, d.zona, d.warehouse, d.segmen;
GO
GRANT SELECT ON sementrack.v_ongkosan_test TO PUBLIC;
GO

/* DO + produk franco yang ongkirnya (termasuk handling) beda dengan tarif ERP lebih dari Rp1 per zak. Tanpa nama toko. */
CREATE OR ALTER VIEW sementrack.v_ongkir_selisih_do AS
SELECT d.dist_code, DATEFROMPARTS(YEAR(d.do_date), MONTH(d.do_date), 1) AS periode, d.do_no, d.do_date, d.product_code, d.product_name, d.tipe, d.zona, d.warehouse,
       CAST(d.zak_rinci AS decimal(20,2)) AS zak,
       CAST(d.dp_x / d.zak_order_rinci AS decimal(20,2)) AS do_transport, CAST(d.dd_x / d.zak_order_rinci AS decimal(20,2)) AS do_diskon,
       CAST(d.da_x / d.zak_order_rinci AS decimal(20,2)) AS do_tambah, CAST(d.handling / d.zak_order_rinci AS decimal(20,2)) AS do_handling,
       CAST((d.ongkir + d.handling) / d.zak_order_rinci AS decimal(20,2)) AS do_ongkir,
       CAST(d.transport AS decimal(20,2)) AS t_transport, CAST(d.subsidi AS decimal(20,2)) AS t_subsidi, CAST(d.t_handling AS decimal(20,2)) AS t_handling,
       CAST(d.subsidi2 AS decimal(20,2)) AS t_subsidi2, CAST(d.t_ongkir AS decimal(20,2)) AS t_ongkir, d.berlaku_dari AS tarif_berlaku_dari,
       CAST(d.selisih / d.zak_order_rinci AS decimal(20,2)) AS selisih_per_zak, CAST(d.selisih AS decimal(20,2)) AS selisih_x
FROM sementrack.v_ongkosan_do d
WHERE d.dicek = 1 AND ABS(d.selisih) > d.zak_order_rinci;
GO
GRANT SELECT ON sementrack.v_ongkir_selisih_do TO PUBLIC;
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

/* Cek: ongkir DO vs tarif per distributor (franco, sejak Jan 2026) */
SELECT dist_code, SUM(zak_cek) AS zak_dicek,
       CAST(100 * SUM(zak_sesuai) / NULLIF(SUM(zak_cek), 0) AS decimal(5,1)) AS pct_sesuai,
       CAST(100 * SUM(zak_mahal) / NULLIF(SUM(zak_cek), 0) AS decimal(5,1)) AS pct_lebih_mahal,
       CAST(100 * SUM(zak_murah) / NULLIF(SUM(zak_cek), 0) AS decimal(5,1)) AS pct_lebih_murah,
       CAST(SUM(selisih_x) AS decimal(20,0)) AS selisih_rupiah, SUM(zak_tanpa_tarif) AS zak_tanpa_tarif, SUM(zak_tanpa_rinci) AS zak_tanpa_rinci
FROM sementrack.v_ongkosan_test WHERE periode >= '2026-01-01' AND loco = 0
GROUP BY dist_code ORDER BY dist_code;
