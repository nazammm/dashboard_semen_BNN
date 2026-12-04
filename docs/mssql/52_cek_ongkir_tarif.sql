/* 52_cek_ongkir_tarif.sql — CEK SAJA (tidak mengubah data). Kolom pengiriman di baris DO J073 dibandingkan dengan komponen tarif
   ERP (harga_kirim) yang berlaku di tanggal DO itu, untuk memastikan padanannya:
     Delivery Price          vs Transport
     Delivery Discount Price vs Subsidi (nilai mutlak), atau Subsidi + Subsidi kedua
     Handling Cost           vs Handling, atau Handling + Subsidi kedua
     total pengiriman DO     vs ongkir tarif (Net Price - (Price - Discount))
   "Sama" = selisih per zak <= Rp1. Hanya baris semen franco yang punya rincian pengiriman dan ketemu tarifnya.
   Jalankan di SSMS, kirim hasil 3 tabel ke Claude. Tidak ada nama toko di hasilnya. */
SET NOCOUNT ON;
IF OBJECT_ID('tempdb..#c') IS NOT NULL DROP TABLE #c;
SELECT j.dist_code, j.do_no, j.do_date, j.product_code, UPPER(TRIM(ISNULL(j.zona_kirim, N''))) AS zona, tm.delivery_type AS tipe, j.order_qty AS zak,
       ISNULL(j.harga_kirim, 0) AS dp, ISNULL(j.diskon_kirim, 0) AS dd, ISNULL(j.tambah_kirim, 0) AS da, ISNULL(j.handling, 0) AS hc,
       tk.transport, tk.subsidi, tk.handling, tk.subsidi2, tk.ongkir
INTO #c
FROM sementrack.sellout_j073 j
OUTER APPLY (SELECT TOP (1) m.delivery_type FROM sementrack.harga_tipe_map m
             WHERE m.kode = UPPER(LEFT(LTRIM(j.delivery_type), CHARINDEX(N' ', LTRIM(j.delivery_type) + N' ') - 1))) tm
OUTER APPLY (SELECT TOP (1) ISNULL(hk.transport, 0) AS transport, ISNULL(hk.subsidi, 0) AS subsidi, ISNULL(hk.handling, 0) AS handling,
                    ISNULL(hk.subsidi2, 0) AS subsidi2, hk.ongkir
             FROM sementrack.harga_kirim hk
             WHERE hk.dist_code = j.dist_code AND hk.product_code = j.product_code AND hk.delivery_type = tm.delivery_type
               AND hk.zone = UPPER(TRIM(ISNULL(j.zona_kirim, N'')))
               AND j.do_date >= hk.berlaku_dari AND (hk.berlaku_sampai IS NULL OR j.do_date <= hk.berlaku_sampai)
               AND (hk.warehouse = ISNULL(j.warehouse, N'') OR (hk.warehouse <> N'' AND ISNULL(j.warehouse, N'') LIKE N'%' + hk.warehouse + N'%')
                    OR (ISNULL(j.warehouse, N'') <> N'' AND hk.warehouse LIKE N'%' + j.warehouse + N'%'))
             ORDER BY CASE WHEN hk.warehouse = ISNULL(j.warehouse, N'') THEN 0 ELSE 1 END, hk.berlaku_dari DESC) tk
WHERE sementrack.j073_ton(j.product_code, j.product_name, j.order_qty) > 0 AND j.order_qty > 0
  AND tm.delivery_type IS NOT NULL AND tm.delivery_type NOT LIKE N'LOCO%'
  AND j.do_date >= '2026-01-01';

/* 1. Gambaran: berapa baris franco yang punya rincian dan ketemu tarif */
SELECT COUNT(*) AS baris_franco,
       SUM(CASE WHEN dp <> 0 OR dd <> 0 OR da <> 0 THEN 1 ELSE 0 END) AS ada_rincian_di_do,
       SUM(CASE WHEN ongkir IS NOT NULL THEN 1 ELSE 0 END) AS ketemu_tarif,
       SUM(CASE WHEN (dp <> 0 OR dd <> 0 OR da <> 0) AND ongkir IS NOT NULL THEN 1 ELSE 0 END) AS dua_duanya
FROM #c;

/* 2. Padanan kolom: % baris yang sama (selisih <= Rp1 per zak), dari baris yang punya rincian dan tarif */
WITH b AS (SELECT * FROM #c WHERE (dp <> 0 OR dd <> 0 OR da <> 0) AND ongkir IS NOT NULL)
SELECT COUNT(*) AS baris,
  CAST(100.0 * SUM(CASE WHEN ABS(dp - transport) <= 1 THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0) AS decimal(5,1)) AS pct_dp_eq_transport,
  CAST(100.0 * SUM(CASE WHEN ABS(ABS(dd) - ABS(subsidi)) <= 1 THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0) AS decimal(5,1)) AS pct_dd_eq_subsidi,
  CAST(100.0 * SUM(CASE WHEN ABS(ABS(dd) - ABS(subsidi + subsidi2)) <= 1 THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0) AS decimal(5,1)) AS pct_dd_eq_subsidi_plus_sub2,
  CAST(100.0 * SUM(CASE WHEN ABS(hc - handling) <= 1 THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0) AS decimal(5,1)) AS pct_hc_eq_handling,
  CAST(100.0 * SUM(CASE WHEN ABS(hc - (handling + subsidi2)) <= 1 THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0) AS decimal(5,1)) AS pct_hc_eq_handling_plus_sub2,
  CAST(100.0 * SUM(CASE WHEN ABS((dp - dd + da + hc) - ongkir) <= 1 THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0) AS decimal(5,1)) AS pct_total_eq_ongkir,
  CAST(100.0 * SUM(CASE WHEN ABS((dp - dd + da) - (transport + subsidi)) <= 1 THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0) AS decimal(5,1)) AS pct_tanpa_handling_eq_transport_subsidi,
  CAST(AVG(dp) AS decimal(12,0)) AS rata_dp, CAST(AVG(transport) AS decimal(12,0)) AS rata_transport,
  CAST(AVG(dd) AS decimal(12,0)) AS rata_dd, CAST(AVG(subsidi) AS decimal(12,0)) AS rata_subsidi,
  CAST(AVG(hc) AS decimal(12,0)) AS rata_hc, CAST(AVG(handling) AS decimal(12,0)) AS rata_handling, CAST(AVG(subsidi2) AS decimal(12,0)) AS rata_subsidi2,
  CAST(AVG(dp - dd + da + hc) AS decimal(12,0)) AS rata_total_do, CAST(AVG(ongkir) AS decimal(12,0)) AS rata_ongkir_tarif
FROM b;

/* 3. Contoh 25 baris yang total pengirimannya beda dengan tarif (per zak), selisih terbesar dulu */
SELECT TOP (25) dist_code, do_no, do_date, product_code, zona, tipe, zak, dp, dd, da, hc, transport, subsidi, handling, subsidi2, ongkir,
       CAST((dp - dd + da + hc) - ongkir AS decimal(12,0)) AS selisih_per_zak
FROM #c WHERE (dp <> 0 OR dd <> 0 OR da <> 0) AND ongkir IS NOT NULL AND ABS((dp - dd + da + hc) - ongkir) > 1
ORDER BY ABS((dp - dd + da + hc) - ongkir) * zak DESC;
DROP TABLE #c;
