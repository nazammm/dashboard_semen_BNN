-- PG twin dari docs/mssql/32_logistik_hub.sql
CREATE OR REPLACE VIEW sementrack.v_logistik_hari AS
SELECT 'pabrik_kirim'::text AS jenis, b.tanggal, COUNT(*) AS jumlah, COUNT(DISTINCT b.nomor_truk) AS armada,
       COUNT(DISTINCT split_part(b.distributor, ' - ', 1)) AS pihak, SUM(b.ton) AS ton
FROM sementrack.sellin_bnn b WHERE b.tanggal = (SELECT MAX(tanggal) FROM sementrack.sellin_bnn) GROUP BY b.tanggal
UNION ALL
SELECT 'do_toko', j.do_date, COUNT(DISTINCT j.dist_code || '|' || j.do_no), COUNT(DISTINCT j.dist_code), COUNT(DISTINCT j.customer_code),
       SUM(coalesce(sementrack.j073_ton(j.product_code, j.product_name, j.order_qty), 0))
FROM sementrack.sellout_j073 j WHERE j.do_date = (SELECT MAX(do_date) FROM sementrack.sellout_j073) GROUP BY j.do_date
UNION ALL
SELECT 'kirim_toko', l.kirim_date, COUNT(DISTINCT l.dist_code || '|' || coalesce(l.sj_no, l.foad)), COUNT(DISTINCT l.plat), COUNT(DISTINCT l.cust_code),
       SUM(coalesce(nullif(l.ton, 0), l.berat_ton))
FROM sementrack.logistik_kirim l WHERE l.kirim_date = (SELECT MAX(kirim_date) FROM sementrack.logistik_kirim WHERE kirim_date <= CURRENT_DATE) GROUP BY l.kirim_date;
CREATE OR REPLACE VIEW sementrack.v_vendor_rapor AS
SELECT t.dist_code, t.periode, coalesce(nullif(t.transporter, ''), '(tanpa nama)') AS transporter, MAX(t.status_transporter) AS status_transporter,
       COUNT(*) AS trip, COUNT(DISTINCT t.truk) AS truk, SUM(t.ton) AS ton, SUM(CASE WHEN t.ke_gudang THEN t.ton ELSE 0 END) AS ton_ke_gudang,
       SUM(CASE WHEN t.biaya > 0 THEN t.biaya ELSE 0 END) AS biaya, SUM(CASE WHEN t.biaya > 0 THEN t.ton ELSE 0 END) AS ton_berbiaya,
       SUM(CASE WHEN t.truk_max_ton > 0 AND t.isi_truk IS NOT NULL THEN t.ton ELSE 0 END) AS ton_isi,
       SUM(CASE WHEN t.truk_max_ton > 0 AND t.isi_truk IS NOT NULL THEN t.truk_max_ton ELSE 0 END) AS kapasitas,
       SUM(CASE WHEN t.truk_max_ton > 0 AND t.isi_truk < 0.8 THEN 1 ELSE 0 END) AS trip_kurang_isi,
       SUM(coalesce(t.ton_est, 0)) AS ton_est, SUM(coalesce(t.ton_telat, 0)) AS ton_telat,
       SUM(coalesce(t.hari_kirim, 0) * coalesce(t.ton_waktu, 0)) AS hari_x_ton, SUM(coalesce(t.ton_waktu, 0)) AS ton_waktu
FROM sementrack.v_ongkos_trip t WHERE t.ton > 0
GROUP BY 1, 2, 3;
