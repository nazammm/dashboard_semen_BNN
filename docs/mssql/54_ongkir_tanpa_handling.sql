/* 54_ongkir_tanpa_handling.sql — aturan baru ongkir yang dibandingkan dengan bayar truk (ORDB019):
     ongkir toko = Delivery Price - Delivery Discount + Delivery Add  (= tarif Transport + Subsidi), TANPA handling
     DO tanpa rincian ongkir yang Product Price = harga Loco di semua baris: ongkir 0 (tidak ditagih), bukan tarif (cek 56).
     franco floor (dikirim sampai barang turun, ada handling) BELUM dibandingkan: ORDB019 tidak punya kolom handling;
       tagih = NULL, tagih_sumber = 'floor'
   Mengganti v_ongkos_do (dari 22_logistik.sql) dan v_ongkos_kemasan (dari 36_ongkos_kemasan.sql); 22 dan 36 sudah ikut diperbarui.
   Halaman yang ikut berubah: Ongkos kirim, Efektivitas (ongkir per zona), Rencana kirim, Ongkos per perjalanan.
   Setelah ini jalankan juga 51_ongkosan_test.sql versi terbaru. Aman diulang. */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW sementrack.v_ongkos_do AS
SELECT k.dist_code, k.periode, k.do_no, k.biaya, k.biaya_logistik, k.ton_kirim, k.trip, k.trip_tanpa_biaya, k.trip_luar_erp, k.trip_truk_toko, k.truk, k.transporter, k.zona, k.segmen, k.tujuan,
       k.jalur,
       j.do_date, j.customer_code, j.customer_name, j.delivery_type,
       LEFT(j.delivery_type, CHARINDEX(N' ', j.delivery_type + N' ') - 1) AS tipe_kirim,
       j.zona_kirim, j.kecamatan, j.kabupaten, j.ton_do,
       CASE WHEN j.ton_do > 0 THEN j.net * k.ton_kirim / j.ton_do END AS omzet,
       CASE WHEN j.ton_do > 0 AND j.delivery_type IS NOT NULL THEN
         (CASE WHEN j.tipe_floor = 1 THEN NULL WHEN j.ada_rincian = 1 THEN j.tagih_rincian WHEN j.delivery_type LIKE N'LG%' OR j.tipe_loco = 1 THEN 0
               WHEN j.baris_bukan_harga_loco = 0 THEN 0   -- Product Price = harga Loco di semua baris: ongkir tidak ditagih (56_cek_ongkir_dalam_harga.sql)
               WHEN j.baris_tanpa_tarif = 0 THEN j.tagih_tarif
               WHEN j.tagih_harga IS NOT NULL THEN j.tagih_harga END) * k.ton_kirim / j.ton_do END AS tagih,   -- kosong = belum bisa dihitung (NULL), bukan 0
       CASE WHEN j.delivery_type IS NULL THEN NULL WHEN j.tipe_floor = 1 THEN N'floor' WHEN j.ada_rincian = 1 THEN N'rincian' WHEN j.delivery_type LIKE N'LG%' OR j.tipe_loco = 1 THEN N'lg'
            WHEN j.baris_bukan_harga_loco = 0 THEN N'tidak_ditagih'
            WHEN j.baris_tanpa_tarif = 0 THEN N'tarif' WHEN j.tagih_harga IS NOT NULL THEN N'harga' ELSE N'kosong' END AS tagih_sumber,
       CASE WHEN j.ton_do > 0 AND j.delivery_type IS NOT NULL THEN j.handling * k.ton_kirim / j.ton_do END AS handling,
       CASE WHEN j.ton_do > 0 AND j.delivery_type IS NOT NULL THEN j.tagih_harga * k.ton_kirim / j.ton_do END AS tagih_dari_harga,
       CASE WHEN j.ton_do > 0 AND j.delivery_type IS NOT NULL AND j.baris_tanpa_tarif = 0 THEN j.tagih_tarif * k.ton_kirim / j.ton_do END AS tagih_dari_tarif,
       CASE WHEN j.ton_do > 0 AND j.delivery_type IS NOT NULL AND j.baris_tanpa_tarif = 0 THEN j.subsidi_tarif * k.ton_kirim / j.ton_do END AS subsidi,   -- subsidi ongkir di tarif (Subsidi + Subsidi 2)
       CASE WHEN j.ton_loco > 0 THEN j.nilai_loco / j.ton_loco END AS loco_per_ton,
       CASE WHEN j.ton_harga > 0 THEN j.nilai_harga / j.ton_harga END AS harga_per_ton
FROM (
  SELECT o.dist_code, o.periode, o.do_no,
         SUM(CASE WHEN f.sumber_biaya = N'logistik' THEN CASE WHEN f.ton > 0 THEN f.biaya * o.ton / f.ton ELSE 0 END ELSE o.total END) AS biaya,
         SUM(CASE WHEN f.sumber_biaya = N'logistik' AND f.ton > 0 THEN f.biaya * o.ton / f.ton END) AS biaya_logistik,
         SUM(o.ton) AS ton_kirim, COUNT(DISTINCT o.foad) AS trip,
         COUNT(DISTINCT CASE WHEN f.biaya = 0 AND f.status_transporter <> N'truk_toko' THEN o.foad END) AS trip_tanpa_biaya,
         COUNT(DISTINCT CASE WHEN f.biaya = 0 AND f.status_transporter = N'armada_sendiri' THEN o.foad END) AS trip_luar_erp,
         COUNT(DISTINCT CASE WHEN f.status_transporter = N'truk_toko' THEN o.foad END) AS trip_truk_toko,
         MAX(o.truk) AS truk, MAX(o.transporter) AS transporter, MAX(o.zona) AS zona, MAX(o.segmen) AS segmen, MAX(o.tujuan) AS tujuan, MAX(f.jalur) AS jalur
  FROM sementrack.v_ongkos_baris o
  JOIN sementrack.v_ongkos_trip f ON f.dist_code = o.dist_code AND f.periode = o.periode AND f.foad = o.foad
  WHERE o.ton > 0 AND ISNULL(TRIM(o.do_no), N'') NOT IN (N'-', N'')
  GROUP BY o.dist_code, o.periode, o.do_no
) k
OUTER APPLY (
  SELECT MIN(s.do_date) AS do_date, MAX(s.customer_code) AS customer_code, MAX(s.customer_name) AS customer_name,
         MAX(s.delivery_type) AS delivery_type, MAX(s.zona_kirim) AS zona_kirim, MAX(s.kecamatan) AS kecamatan, MAX(s.kabupaten) AS kabupaten,
         SUM(x.ton) AS ton_do, SUM(s.net_amount) AS net,
         MAX(CASE WHEN ISNULL(s.harga_kirim, 0) <> 0 OR ISNULL(s.diskon_kirim, 0) <> 0 OR ISNULL(s.tambah_kirim, 0) <> 0 THEN 1 ELSE 0 END) AS ada_rincian,
         SUM((ISNULL(s.harga_kirim, 0) - ISNULL(s.diskon_kirim, 0) + ISNULL(s.tambah_kirim, 0)) * s.order_qty) AS tagih_rincian,   -- ongkir angkut saja, tanpa handling
         SUM(CASE WHEN s.harga_produk IS NOT NULL AND hl.loco IS NOT NULL
                  THEN (CASE WHEN s.harga_produk - ISNULL(s.handling, 0) > hl.loco THEN s.harga_produk - ISNULL(s.handling, 0) - hl.loco ELSE 0 END) * s.order_qty END) AS tagih_harga,
         SUM(ISNULL(s.handling, 0) * s.order_qty) AS handling,
         SUM(tk.ongkir * s.order_qty) AS tagih_tarif,
         SUM(tk.subsidi * s.order_qty) AS subsidi_tarif,
         SUM(CASE WHEN tk.ongkir IS NULL THEN 1 ELSE 0 END) AS baris_tanpa_tarif,
         SUM(CASE WHEN s.harga_produk IS NOT NULL AND hl.loco IS NOT NULL AND ABS(s.harga_produk - ISNULL(s.handling, 0) - hl.loco) <= 1 THEN 0 ELSE 1 END) AS baris_bukan_harga_loco,
         MAX(CASE WHEN tm.delivery_type LIKE N'LOCO%' THEN 1 ELSE 0 END) AS tipe_loco,
         MAX(CASE WHEN tm.delivery_type LIKE N'%FLOOR%' THEN 1 ELSE 0 END) AS tipe_floor,   -- franco floor: belum dibandingkan (ORDB019 tanpa handling)
         SUM(CASE WHEN hl.loco IS NOT NULL THEN hl.loco * s.order_qty END) AS nilai_loco,
         SUM(CASE WHEN hl.loco IS NOT NULL THEN x.ton END) AS ton_loco,
         SUM(CASE WHEN s.harga_produk IS NOT NULL THEN s.harga_produk * s.order_qty END) AS nilai_harga,
         SUM(CASE WHEN s.harga_produk IS NOT NULL THEN x.ton END) AS ton_harga
  FROM sementrack.sellout_j073 s
  CROSS APPLY (SELECT sementrack.j073_ton(s.product_code, s.product_name, s.order_qty) AS ton) x
  -- Harga Loco pembanding: kolom Price (sebelum promo), karena Product Price J073 juga sebelum diskon.
  -- Gudang harus sama (nama gudang J073 mengandung / dikandung gudang harga); gudang lain hanya boleh kalau distributor itu
  -- cuma punya satu gudang harga untuk produk dan tanggal tsb. Tanpa pembanding yang cocok: ongkir belum bisa dihitung.
  OUTER APPLY (SELECT TOP (1) ISNULL(h.price, h.net_price) AS loco FROM sementrack.harga_loco h
               WHERE h.dist_code = s.dist_code AND h.product_code = s.product_code
                 AND s.do_date >= h.berlaku_dari AND (h.berlaku_sampai IS NULL OR s.do_date <= h.berlaku_sampai)
                 AND (h.warehouse = ISNULL(s.warehouse, N'')
                      OR (h.warehouse <> N'' AND ISNULL(s.warehouse, N'') LIKE N'%' + h.warehouse + N'%')
                      OR (ISNULL(s.warehouse, N'') <> N'' AND h.warehouse LIKE N'%' + s.warehouse + N'%')
                      OR NOT EXISTS (SELECT 1 FROM sementrack.harga_loco h2
                                     WHERE h2.dist_code = h.dist_code AND h2.product_code = h.product_code AND h2.warehouse <> h.warehouse
                                       AND s.do_date >= h2.berlaku_dari AND (h2.berlaku_sampai IS NULL OR s.do_date <= h2.berlaku_sampai)))
               ORDER BY CASE WHEN h.warehouse = ISNULL(s.warehouse, N'') THEN 0 ELSE 1 END, h.berlaku_dari DESC) hl
  -- tarif resmi: kode tipe J073 (kata pertama Delivery Type) -> tipe di tabel harga, zona J073 = Zone harga, gudang seperti harga Loco
  OUTER APPLY (SELECT TOP (1) m.delivery_type FROM sementrack.harga_tipe_map m
               WHERE m.kode = UPPER(LEFT(LTRIM(s.delivery_type), CHARINDEX(N' ', LTRIM(s.delivery_type) + N' ') - 1))) tm
  -- ongkir angkut tarif = Transport + Subsidi (tanpa Handling dan Handling Disc); padanan kolom dicek di 52_cek_ongkir_tarif.sql
  OUTER APPLY (SELECT TOP (1) hk.ongkir - ISNULL(hk.handling, 0) - ISNULL(hk.subsidi2, 0) AS ongkir, ISNULL(hk.subsidi, 0) AS subsidi FROM sementrack.harga_kirim hk
               WHERE tm.delivery_type NOT LIKE N'LOCO%' AND hk.dist_code = s.dist_code AND hk.product_code = s.product_code
                 AND hk.delivery_type = tm.delivery_type AND hk.zone = UPPER(TRIM(ISNULL(s.zona_kirim, N'')))
                 AND s.do_date >= hk.berlaku_dari AND (hk.berlaku_sampai IS NULL OR s.do_date <= hk.berlaku_sampai)
                 AND (hk.warehouse = ISNULL(s.warehouse, N'')
                      OR (hk.warehouse <> N'' AND ISNULL(s.warehouse, N'') LIKE N'%' + hk.warehouse + N'%')
                      OR (ISNULL(s.warehouse, N'') <> N'' AND hk.warehouse LIKE N'%' + s.warehouse + N'%')
                      OR NOT EXISTS (SELECT 1 FROM sementrack.harga_kirim k2
                                     WHERE k2.dist_code = hk.dist_code AND k2.product_code = hk.product_code AND k2.delivery_type = hk.delivery_type
                                       AND k2.zone = hk.zone AND k2.warehouse <> hk.warehouse
                                       AND s.do_date >= k2.berlaku_dari AND (k2.berlaku_sampai IS NULL OR s.do_date <= k2.berlaku_sampai)))
               ORDER BY CASE WHEN hk.warehouse = ISNULL(s.warehouse, N'') THEN 0 ELSE 1 END, hk.berlaku_dari DESC) tk
  WHERE s.dist_code = k.dist_code AND s.do_no = k.do_no
) j;
GO
CREATE OR ALTER VIEW sementrack.v_ongkos_kemasan AS
WITH d AS (
  SELECT o.dist_code, o.periode, o.do_no, o.biaya, o.ton_kirim, o.ton_do, o.tagih, UPPER(TRIM(ISNULL(o.zona_kirim, N''))) AS zona, o.tipe_kirim,
         CASE WHEN o.tagih_sumber = N'floor' THEN 1 ELSE 0 END AS is_floor
  FROM sementrack.v_ongkos_do o
  WHERE o.ton_do > 0
), l AS (
  SELECT s.dist_code, s.do_no, s.order_qty, x.ton,
         CAST(ROUND(x.ton * 1000 / s.order_qty, 0) AS int) AS kg,
         CASE WHEN ISNULL(s.harga_kirim, 0) <> 0 OR ISNULL(s.diskon_kirim, 0) <> 0 OR ISNULL(s.tambah_kirim, 0) <> 0
              THEN (ISNULL(s.harga_kirim, 0) - ISNULL(s.diskon_kirim, 0) + ISNULL(s.tambah_kirim, 0)) * s.order_qty END AS tagih_baris   -- tanpa handling
  FROM sementrack.sellout_j073 s
  CROSS APPLY (SELECT sementrack.j073_ton(s.product_code, s.product_name, s.order_qty) AS ton) x
  WHERE s.order_qty > 0 AND x.ton > 0
)
SELECT d.dist_code, d.periode, d.zona, d.tipe_kirim, l.kg AS kemasan_kg,
       COUNT(DISTINCT d.do_no) AS jumlah_do,
       SUM(l.order_qty * d.ton_kirim / d.ton_do) AS zak,
       SUM(l.ton * d.ton_kirim / d.ton_do) AS ton,
       SUM(d.biaya * l.ton / d.ton_do) AS biaya,
       SUM(CASE WHEN d.is_floor = 0 THEN COALESCE(l.tagih_baris * d.ton_kirim / d.ton_do, d.tagih * l.ton / d.ton_do) END) AS tagih,
       SUM(CASE WHEN d.is_floor = 0 AND (l.tagih_baris IS NOT NULL OR d.tagih IS NOT NULL) THEN l.order_qty * d.ton_kirim / d.ton_do END) AS zak_tagih,
       SUM(CASE WHEN d.is_floor = 0 AND l.tagih_baris IS NOT NULL THEN l.order_qty * d.ton_kirim / d.ton_do END) AS zak_rincian
FROM d
JOIN l ON l.dist_code = d.dist_code AND l.do_no = d.do_no
GROUP BY d.dist_code, d.periode, d.zona, d.tipe_kirim, l.kg;
GO
GRANT SELECT ON sementrack.v_ongkos_do TO PUBLIC;
GRANT SELECT ON sementrack.v_ongkos_kemasan TO PUBLIC;
GO
/* Cek: ton per sumber ongkir */
SELECT tagih_sumber, COUNT(*) AS do_count, CAST(SUM(ton_kirim) AS decimal(20,1)) AS ton FROM sementrack.v_ongkos_do GROUP BY tagih_sumber ORDER BY ton DESC;
