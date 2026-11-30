/* 32_logistik_hub.sql — halaman Logistik: kartu kegiatan hari terakhir dan rapor vendor angkutan (jalankan setelah 31).
   Aman dijalankan ulang.

   v_logistik_hari : kegiatan pada tanggal data terakhir tiap sumber:
                     pabrik_kirim (TIRO: pengiriman, truk, ton), do_toko (J073: DO, toko, ton), kirim_toko (J082: SJ, truk, ton).
   v_vendor_rapor  : per distributor x bulan x transporter dari v_ongkos_trip (ORDB019 + J082):
                     perjalanan, truk, ton, isi truk, ongkos per ton, ketepatan kirim terhadap Est. Delv. Date, lama DO -> kirim. */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW sementrack.v_logistik_hari AS
SELECT N'pabrik_kirim' AS jenis, b.tanggal, COUNT(*) AS jumlah, COUNT(DISTINCT b.nomor_truk) AS armada,
       COUNT(DISTINCT LEFT(b.distributor, CHARINDEX(N' - ', b.distributor + N' - ') - 1)) AS pihak, SUM(b.ton) AS ton
FROM sementrack.sellin_bnn b
WHERE b.tanggal = (SELECT MAX(tanggal) FROM sementrack.sellin_bnn)
GROUP BY b.tanggal
UNION ALL
SELECT N'do_toko', j.do_date, COUNT(DISTINCT j.dist_code + N'|' + j.do_no), COUNT(DISTINCT j.dist_code), COUNT(DISTINCT j.customer_code),
       SUM(ISNULL(sementrack.j073_ton(j.product_code, j.product_name, j.order_qty), 0))
FROM sementrack.sellout_j073 j
WHERE j.do_date = (SELECT MAX(do_date) FROM sementrack.sellout_j073)
GROUP BY j.do_date
UNION ALL
SELECT N'kirim_toko', l.kirim_date, COUNT(DISTINCT l.dist_code + N'|' + ISNULL(l.sj_no, l.foad)), COUNT(DISTINCT l.plat), COUNT(DISTINCT l.cust_code),
       SUM(COALESCE(NULLIF(l.ton, 0), l.berat_ton))
FROM sementrack.logistik_kirim l
WHERE l.kirim_date = (SELECT MAX(kirim_date) FROM sementrack.logistik_kirim WHERE kirim_date <= CAST(GETDATE() AS date))
GROUP BY l.kirim_date;
GO

CREATE OR ALTER VIEW sementrack.v_vendor_rapor AS
SELECT t.dist_code, t.periode, ISNULL(NULLIF(t.transporter, N''), N'(tanpa nama)') AS transporter, MAX(t.status_transporter) AS status_transporter,
       COUNT(*) AS trip, COUNT(DISTINCT t.truk) AS truk, SUM(t.ton) AS ton, SUM(CASE WHEN t.ke_gudang = 1 THEN t.ton ELSE 0 END) AS ton_ke_gudang,
       SUM(CASE WHEN t.biaya > 0 THEN t.biaya ELSE 0 END) AS biaya, SUM(CASE WHEN t.biaya > 0 THEN t.ton ELSE 0 END) AS ton_berbiaya,
       SUM(CASE WHEN t.truk_max_ton > 0 AND t.isi_truk IS NOT NULL THEN t.ton ELSE 0 END) AS ton_isi,
       SUM(CASE WHEN t.truk_max_ton > 0 AND t.isi_truk IS NOT NULL THEN t.truk_max_ton ELSE 0 END) AS kapasitas,
       SUM(CASE WHEN t.truk_max_ton > 0 AND t.isi_truk < 0.8 THEN 1 ELSE 0 END) AS trip_kurang_isi,
       SUM(ISNULL(t.ton_est, 0)) AS ton_est, SUM(ISNULL(t.ton_telat, 0)) AS ton_telat,
       SUM(ISNULL(t.hari_kirim, 0) * ISNULL(t.ton_waktu, 0)) AS hari_x_ton, SUM(ISNULL(t.ton_waktu, 0)) AS ton_waktu
FROM sementrack.v_ongkos_trip t
WHERE t.ton > 0
GROUP BY t.dist_code, t.periode, ISNULL(NULLIF(t.transporter, N''), N'(tanpa nama)');
GO
