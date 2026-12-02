/* 39_rencana_kirim.sql — Logistik → Rencana kirim (rekomendasi angkutan per zona + simulasi rute) dan efektivitas per kecamatan.
   Jalankan setelah 22_logistik.sql (v_ongkos_do). Aman dijalankan ulang.
   v_angkut_lokasi: per distributor (kode ERP), bulan, kabupaten, kecamatan, zona kirim J073, tipe kirim, transporter:
   jumlah DO, rit, ton DO / ton terkirim, biaya angkut (ERP + rekap logistik), ongkir yang ditagih ke toko, subsidi.
   Dipakai untuk: transporter yang paling murah / paling sering ke zona itu, isi rata-rata per rit (jumlah truk), dan
   Rp/ton per kecamatan. */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW sementrack.v_angkut_lokasi AS
SELECT d.dist_code, d.periode,
       ISNULL(NULLIF(d.kabupaten, N''), N'(tanpa kabupaten)') AS kabupaten,
       ISNULL(NULLIF(d.kecamatan, N''), N'(tanpa kecamatan)') AS kecamatan,
       ISNULL(NULLIF(d.zona_kirim, N''), ISNULL(NULLIF(d.zona, N''), N'(tanpa zona)')) AS zona,
       ISNULL(d.tipe_kirim, N'') AS tipe_kirim,
       ISNULL(NULLIF(d.transporter, N''), N'(tanpa nama)') AS transporter,
       MAX(d.truk) AS truk,
       COUNT(*) AS jumlah_do, COUNT(DISTINCT d.customer_code) AS toko,
       SUM(ISNULL(d.trip, 0)) AS trip, SUM(ISNULL(d.ton_do, 0)) AS ton_do, SUM(ISNULL(d.ton_kirim, 0)) AS ton_kirim,
       SUM(CASE WHEN d.biaya > 0 THEN d.biaya ELSE 0 END) AS biaya,
       SUM(CASE WHEN d.biaya > 0 THEN d.ton_kirim ELSE 0 END) AS ton_berbiaya,
       SUM(CASE WHEN d.tagih IS NOT NULL THEN d.tagih ELSE 0 END) AS tagih,
       SUM(CASE WHEN d.tagih IS NOT NULL THEN d.ton_do ELSE 0 END) AS ton_tagih,
       SUM(ISNULL(d.subsidi, 0)) AS subsidi,
       MAX(d.do_date) AS terakhir
FROM sementrack.v_ongkos_do d
WHERE ISNULL(d.ton_kirim, 0) > 0 OR ISNULL(d.ton_do, 0) > 0
GROUP BY d.dist_code, d.periode, ISNULL(NULLIF(d.kabupaten, N''), N'(tanpa kabupaten)'), ISNULL(NULLIF(d.kecamatan, N''), N'(tanpa kecamatan)'),
         ISNULL(NULLIF(d.zona_kirim, N''), ISNULL(NULLIF(d.zona, N''), N'(tanpa zona)')), ISNULL(d.tipe_kirim, N''),
         ISNULL(NULLIF(d.transporter, N''), N'(tanpa nama)');
GO
SELECT TOP (10) * FROM sementrack.v_angkut_lokasi ORDER BY ton_kirim DESC;
