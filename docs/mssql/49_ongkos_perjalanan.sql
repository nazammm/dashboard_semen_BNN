/* 49_ongkos_perjalanan.sql — ongkir dari toko vs bayar truk PER PERJALANAN (satu No FOAD ORDB019). Jalankan setelah 22, 34, 44. Aman diulang.
   Kenapa: ongkir yang dibayar toko dihitung per zak (tarif zona x zak, J073), sedangkan transporter dibayar per perjalanan (ORDB019).
   Membandingkan per zak berarti membagi ongkos truk ke tiap zak (menurut berat) = angka hitungan. Per perjalanan tidak perlu dibagi:
     tagih = jumlah ongkir yang dibayar semua DO di truk itu (v_ongkos_do.tagih, bagian DO yang ikut truk ini menurut ton);
     biaya = yang dibayar ke transporter untuk truk itu (v_ongkos_trip.biaya).
   Hanya perjalanan ke toko (bukan angkutan ke gudang). ton_tanpa_tagih > 0 = ada DO yang ongkirnya belum bisa dihitung. */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW sementrack.v_ongkos_perjalanan AS
WITH b AS (
  SELECT o.dist_code, o.periode, o.foad, o.do_no, SUM(o.ton) AS ton
  FROM sementrack.v_ongkos_baris o
  WHERE o.ton > 0 AND ISNULL(TRIM(o.do_no), N'') NOT IN (N'-', N'')
  GROUP BY o.dist_code, o.periode, o.foad, o.do_no
), z AS (
  SELECT s.dist_code, s.do_no, SUM(s.order_qty) AS zak, SUM(x.ton) AS ton
  FROM sementrack.sellout_j073 s
  CROSS APPLY (SELECT sementrack.j073_ton(s.product_code, s.product_name, s.order_qty) AS ton) x
  WHERE x.ton > 0
  GROUP BY s.dist_code, s.do_no
), bd AS (
  SELECT b.dist_code, b.periode, b.foad, b.do_no, b.ton, d.customer_code,
         CASE WHEN d.ton_kirim > 0 AND d.tagih IS NOT NULL THEN d.tagih * b.ton / d.ton_kirim END AS tagih,
         CASE WHEN z.ton > 0 THEN z.zak * b.ton / z.ton END AS zak
  FROM b
  LEFT JOIN sementrack.v_ongkos_do d ON d.dist_code = b.dist_code AND d.periode = b.periode AND d.do_no = b.do_no
  LEFT JOIN z ON z.dist_code = b.dist_code AND z.do_no = b.do_no
)
SELECT t.dist_code, t.periode, t.foad, t.kirim_date, t.transporter, t.truk, t.zona, t.tujuan, t.segmen, t.status_transporter, t.jalur,
       t.truk_max_ton, CAST(t.ton AS decimal(20,3)) AS ton, CAST(m.ton_non_semen AS decimal(20,3)) AS ton_non_semen,
       CAST(ISNULL(m.campur, 0) AS bit) AS campur, CAST(t.biaya AS decimal(20,2)) AS biaya,
       COUNT(DISTINCT bd.do_no) AS jumlah_do, COUNT(DISTINCT bd.customer_code) AS toko,
       CAST(SUM(bd.zak) AS decimal(20,2)) AS zak, CAST(SUM(bd.tagih) AS decimal(20,2)) AS tagih,
       CAST(SUM(CASE WHEN bd.tagih IS NULL THEN bd.ton ELSE 0 END) AS decimal(20,3)) AS ton_tanpa_tagih
FROM sementrack.v_ongkos_trip t
JOIN bd ON bd.dist_code = t.dist_code AND bd.periode = t.periode AND bd.foad = t.foad
LEFT JOIN sementrack.v_muatan_trip m ON m.dist_code = t.dist_code AND m.foad = t.foad
WHERE t.ke_gudang = 0
GROUP BY t.dist_code, t.periode, t.foad, t.kirim_date, t.transporter, t.truk, t.zona, t.tujuan, t.segmen, t.status_transporter, t.jalur,
         t.truk_max_ton, t.ton, m.ton_non_semen, m.campur, t.biaya;
GO
GRANT SELECT ON sementrack.v_ongkos_perjalanan TO PUBLIC;
GO
SELECT TOP (20) dist_code, periode, COUNT(*) AS perjalanan, SUM(biaya) AS bayar_truk, SUM(tagih) AS ongkir_toko
FROM sementrack.v_ongkos_perjalanan GROUP BY dist_code, periode ORDER BY periode DESC, dist_code;
