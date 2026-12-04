/* 50_ongkos_zak.sql — bayar truk PER ZAK SUNGGUHAN (zak 40 kg dan 50 kg sendiri-sendiri). Jalankan setelah 22, 34, 44, 49. Aman diulang.
   ORDB019 menulis ongkos per baris produk: Qty x Harga UOM = Total, semen dan non-semen terpisah (Total Semen / Total Non Semen per
   No Foad). Jadi ongkos per zak tidak perlu dikira dari ton: zak 40 kg = Total baris zak 40 kg / Qty-nya, zak 50 kg begitu juga.
   Rekap logistik / J082 juga punya harga per zak per baris (Jml Harga).
   Urutan dipakai per perjalanan (No Foad):
     per_baris  = perjalanan yang ongkosnya tertulis per baris (ORDB019 Total, atau Jml Harga rekap): baris semen memakai Total-nya
                  sendiri; ongkos barang non-semen tidak ikut.
     bagi_berat = perjalanan yang ongkosnya hanya satu angka per perjalanan (rekap logistik tanpa harga per baris): dibagi ke baris
                  menurut berat (zak x kg; non-semen dari 44_muatan.sql), karena hanya itu yang diketahui.
   Hanya angkutan ke toko (bukan ke gudang), semen dan semen putih (ton > 0). kg per zak = ton x 1000 / qty (40 / 50). */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW sementrack.v_ongkos_zak AS
WITH r AS (   -- baris produk semen per perjalanan, dengan qty (zak) dan ongkos baris
  SELECT k.dist_code, k.periode, k.foad, k.do_no, k.product_code, k.qty, k.total, k.ton
  FROM sementrack.ongkos_kirim k
  WHERE k.ton > 0 AND k.qty > 0 AND ISNULL(TRIM(k.do_no), N'') NOT IN (N'-', N'')
  UNION ALL
  SELECT l.dist_code, l.periode, l.foad, l.do_no, l.product_code, l.qty, ISNULL(l.jml_harga, 0), l.ton
  FROM sementrack.logistik_kirim l
  WHERE l.ton > 0 AND l.qty > 0 AND ISNULL(TRIM(l.do_no), N'') NOT IN (N'-', N'') AND ISNULL(l.jalur, N'') NOT IN (N'gudang_gudang', N'pabrik_gudang')
    AND NOT EXISTS (SELECT 1 FROM sementrack.ongkos_kirim k WHERE k.dist_code = l.dist_code AND k.foad = l.foad)
), tb AS (    -- total ongkos baris semua barang (semen + non-semen) per perjalanan, dan ton semen
  SELECT b.dist_code, b.foad, SUM(b.total) AS total_baris FROM sementrack.v_ongkos_baris b GROUP BY b.dist_code, b.foad
), ts AS (
  SELECT dist_code, foad, SUM(ton) AS ton_semen FROM r GROUP BY dist_code, foad
), x AS (
  SELECT r.dist_code, r.periode, r.foad, r.do_no, r.qty,
         CAST(ROUND(r.ton * 1000 / r.qty, 0) AS int) AS kg, r.ton,
         t.zona, t.segmen, t.transporter, t.truk, t.jalur, t.status_transporter,
         -- baris semen bertotal 0 di perjalanan yang ongkosnya per baris: ongkosnya tidak diketahui, tidak dihitung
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
SELECT x.dist_code, x.periode, x.zona, x.segmen, x.transporter, x.truk, x.jalur, x.kg, x.sumber,
       d.tipe_kirim, d.kecamatan, d.kabupaten, ISNULL(NULLIF(d.zona_kirim, N''), x.zona) AS zona_kirim,
       COUNT(DISTINCT x.foad) AS trip, COUNT(DISTINCT x.do_no) AS do_n,
       CAST(SUM(x.qty) AS decimal(20,2)) AS zak, CAST(SUM(x.ton) AS decimal(20,3)) AS ton, CAST(SUM(ISNULL(x.biaya, 0)) AS decimal(20,2)) AS biaya
FROM x
LEFT JOIN sementrack.v_ongkos_do d ON d.dist_code = x.dist_code AND d.periode = x.periode AND d.do_no = x.do_no
GROUP BY x.dist_code, x.periode, x.zona, x.segmen, x.transporter, x.truk, x.jalur, x.kg, x.sumber, d.tipe_kirim, d.kecamatan, d.kabupaten,
         ISNULL(NULLIF(d.zona_kirim, N''), x.zona);
GO
GRANT SELECT ON sementrack.v_ongkos_zak TO PUBLIC;
GO
/* Cek: per distributor x bulan x kg, bagian zak yang ongkosnya tertulis per baris */
SELECT TOP (40) dist_code, periode, kg, SUM(zak) AS zak, SUM(CASE WHEN sumber = N'per_baris' THEN zak ELSE 0 END) AS zak_per_baris,
       SUM(CASE WHEN sumber = N'bagi_berat' THEN zak ELSE 0 END) AS zak_bagi_berat,
       CAST(SUM(biaya) / NULLIF(SUM(CASE WHEN sumber IS NOT NULL THEN zak END), 0) AS decimal(20,0)) AS rp_per_zak
FROM sementrack.v_ongkos_zak GROUP BY dist_code, periode, kg ORDER BY periode DESC, dist_code, kg;
