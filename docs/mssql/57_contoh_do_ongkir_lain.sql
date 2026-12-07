/* 57_contoh_do_ongkir_lain.sql — CEK SAJA (tidak mengubah data). Satu tabel hasil.
   Contoh DO franco RETAIL yang kolom ongkirnya kosong dan Product Price - Loco tidak sama dengan tarif maupun 0
   ("lain"), serta yang tarifnya tidak ketemu. 10 DO per kelompok, zak terbanyak. Tanpa nama toko.
   Perlu 51_ongkosan_test.sql versi 7 Des 2026. */
SET NOCOUNT ON;
WITH k AS (
  SELECT d.dist_code, d.do_no, d.do_date, d.product_code, d.zona, d.tipe, d.warehouse, d.zak - d.zak_rinci AS zak,
         d.harga_nr_x / NULLIF(d.order_nr_harga, 0) AS product_price, d.harga_loco, d.t_ongkir AS tarif
  FROM sementrack.v_ongkosan_do d
  WHERE d.loco = 0 AND d.segmen = N'RETAIL' AND d.zak > d.zak_rinci AND d.zak_dh = 0 AND d.do_date >= '2026-01-01'
    AND d.order_nr_harga = d.order_nr AND d.harga_loco IS NOT NULL
), g AS (
  SELECT k.*, CASE WHEN tarif IS NULL THEN N'tarif tidak ketemu' ELSE N'lain' END AS kelompok,
         ROW_NUMBER() OVER (PARTITION BY CASE WHEN tarif IS NULL THEN 1 ELSE 0 END ORDER BY zak DESC) AS urut
  FROM k
)
SELECT kelompok, dist_code, do_no, do_date, product_code, zona, tipe, warehouse, CAST(zak AS decimal(12,0)) AS zak,
       CAST(product_price AS decimal(12,0)) AS product_price, CAST(harga_loco AS decimal(12,0)) AS harga_loco,
       CAST(product_price - harga_loco AS decimal(12,0)) AS harga_minus_loco, CAST(tarif AS decimal(12,0)) AS tarif_ongkir
FROM g WHERE urut <= 10 ORDER BY kelompok, zak DESC;
