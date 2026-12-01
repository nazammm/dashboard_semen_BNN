-- PG twin dari docs/mssql/31_peta_alur.sql
CREATE TABLE IF NOT EXISTS sementrack.titik_peta (
  kata_kunci text PRIMARY KEY, jenis text NOT NULL CHECK (jenis IN ('pabrik','terminal','gudang_itp','pelabuhan')),
  nama text NOT NULL, lat numeric(10,6) NOT NULL, lng numeric(10,6) NOT NULL, perkiraan int NOT NULL DEFAULT 1,
  CHECK (lat BETWEEN -11 AND 7 AND lng BETWEEN 94 AND 142));
INSERT INTO sementrack.titik_peta (kata_kunci, jenis, nama, lat, lng, perkiraan) VALUES ('CITEUREUP', 'pabrik', 'Pabrik Indocement Citeureup', -6.485246, 106.919381, 0),
  ('CONTAINER YARD', 'gudang_itp', 'Citeureup Container Yard', -6.470000, 106.930000, 1),
  ('SUNDA KELAPA WAREHOUSE', 'gudang_itp', 'Gudang Indocement Sunda Kelapa', -6.124000, 106.812000, 1),
  ('TANJUNG PRIOK PORT WAREHOUSE', 'gudang_itp', 'Gudang Indocement Pelabuhan Tanjung Priok', -6.110000, 106.880000, 1),
  ('MARUNDA PORT WAREHOUSE', 'gudang_itp', 'Gudang Indocement Marunda', -6.090000, 106.960000, 1),
  ('LAMPUNG TERMINAL', 'terminal', 'Terminal Indocement Lampung (Tarahan)', -5.532948, 105.358811, 0),
  ('PALEMBANG TERMINAL', 'terminal', 'Terminal Indocement Palembang (Lais)', -2.981294, 104.830704, 0),
  ('PONTIANAK TERMINAL', 'terminal', 'Terminal Indocement Pontianak', -0.030000, 109.300000, 1),
  ('PRIOK', 'pelabuhan', 'Pelabuhan Tanjung Priok', -6.132055, 106.871483, 0),
  ('SUNDA KELAPA', 'pelabuhan', 'Pelabuhan Sunda Kelapa', -6.127439, 106.809034, 0),
  ('MARUNDA', 'pelabuhan', 'Pelabuhan Marunda', -6.066667, 106.966667, 0),
  ('BELAWAN', 'pelabuhan', 'Pelabuhan Belawan', 3.788000, 98.694000, 1),
  ('KUALA TANJUNG', 'pelabuhan', 'Pelabuhan Kuala Tanjung', 3.361000, 99.455000, 1),
  ('PANGKAL BALAM', 'pelabuhan', 'Pelabuhan Pangkal Balam (Bangka)', -2.100000, 106.136000, 1),
  ('TANJUNG PANDAN', 'pelabuhan', 'Pelabuhan Tanjung Pandan (Belitung)', -2.740000, 107.631000, 1),
  ('PONTIANAK', 'pelabuhan', 'Pelabuhan Pontianak', -0.019000, 109.337000, 1),
  ('KETAPANG', 'pelabuhan', 'Pelabuhan Ketapang', -1.832000, 109.970000, 1),
  ('BATU AMPAR', 'pelabuhan', 'Pelabuhan Batu Ampar (Batam)', 1.164000, 103.996000, 1),
  ('TJ. PINANG', 'pelabuhan', 'Pelabuhan Tanjung Pinang', 0.919000, 104.444000, 1),
  ('TANJUNG PINANG', 'pelabuhan', 'Pelabuhan Tanjung Pinang', 0.919000, 104.444000, 1),
  ('BALAI KARIMUN', 'pelabuhan', 'Pelabuhan Tanjung Balai Karimun', 0.993000, 103.440000, 1),
  ('BOOM BARU', 'pelabuhan', 'Pelabuhan Boom Baru (Palembang)', -2.979000, 104.778000, 1),
  ('TALANG DUKU', 'pelabuhan', 'Pelabuhan Talang Duku (Jambi)', -1.556000, 103.681000, 1),
  ('TELUK BAYUR', 'pelabuhan', 'Pelabuhan Teluk Bayur (Padang)', -1.001000, 100.372000, 1),
  ('PULAU BAAI', 'pelabuhan', 'Pelabuhan Pulau Baai (Bengkulu)', -3.902000, 102.305000, 1),
  ('DUMAI', 'pelabuhan', 'Pelabuhan Dumai', 1.687000, 101.454000, 1),
  ('PERAWANG', 'pelabuhan', 'Pelabuhan Perawang (Sungai Siak)', 0.670065, 101.633100, 1),
  ('SUNGAI DUKU', 'pelabuhan', 'Pelabuhan Sungai Duku (Pekanbaru, Sungai Siak)', 0.544000, 101.453000, 1),
  ('PEKANBARU', 'pelabuhan', 'Pelabuhan Sungai Duku (Pekanbaru, Sungai Siak)', 0.544000, 101.453000, 1),
  ('SELAT PANJANG', 'pelabuhan', 'Pelabuhan Selat Panjang', 1.011000, 102.716000, 1),
  ('TEMBILAHAN', 'pelabuhan', 'Pelabuhan Tembilahan (Sungai Indragiri)', -0.329000, 103.165000, 1)
ON CONFLICT (kata_kunci) DO UPDATE SET nama = EXCLUDED.nama, lat = EXCLUDED.lat, lng = EXCLUDED.lng;
INSERT INTO sementrack.tabel_edit (id, urutan, grup, label, keterangan, objek, pk, kolom, filter, urut)
VALUES ('titik_peta', 78, 'Master', 'Titik peta (pabrik, terminal, pelabuhan)', 'Titik untuk peta alur barang. Kata kunci (huruf besar) dicocokkan dengan nama asal pengiriman / tujuan TIRO dan nama pelabuhan kapal ERP; yang terpanjang menang. Latitude selatan khatulistiwa bernilai minus. Perkiraan = 1 kalau belum dicek.', 'sementrack.titik_peta',
        ARRAY['kata_kunci'], '[{"name":"kata_kunci","label":"Kata kunci","tipe":"text","wajib":true},{"name":"jenis","label":"Jenis (pabrik / terminal / gudang_itp / pelabuhan)","tipe":"text","wajib":true},{"name":"nama","label":"Nama","tipe":"text","wajib":true},{"name":"lat","label":"Latitude","tipe":"num","wajib":true},{"name":"lng","label":"Longitude","tipe":"num","wajib":true},{"name":"perkiraan","label":"Perkiraan (1/0)","tipe":"num","wajib":true}]'::jsonb, ARRAY['jenis'], 'jenis, kata_kunci')
ON CONFLICT (id) DO UPDATE SET kolom = EXCLUDED.kolom, keterangan = EXCLUDED.keterangan;
CREATE OR REPLACE VIEW sementrack.v_titik_peta AS SELECT kata_kunci, jenis, nama, lat, lng, perkiraan FROM sementrack.titik_peta;
DROP VIEW IF EXISTS sementrack.v_arus_kirim;
CREATE VIEW sementrack.v_arus_kirim AS
SELECT b.asal_pengiriman AS asal, b.nama_tujuan AS tujuan, b.kota_tujuan AS kota, b.kode_tujuan, split_part(b.distributor, ' - ', 1) AS dist_code, b.tipe_pesanan,
       SUM(b.ton) AS ton, COUNT(*) AS pengiriman, COUNT(DISTINCT b.nomor_truk) AS truk, MIN(b.tanggal) AS dari, MAX(b.tanggal) AS sampai
FROM sementrack.sellin_bnn b
WHERE b.tanggal > (SELECT MAX(tanggal) FROM sementrack.sellin_bnn) - 30
GROUP BY 1, 2, 3, 4, 5, 6;
CREATE OR REPLACE VIEW sementrack.v_gudang_titik AS SELECT dist_code, gudang, lat, lng FROM sementrack.gudang_lokasi;
CREATE OR REPLACE VIEW sementrack.v_kirim_toko AS
SELECT j.dist_code, j.warehouse AS gudang, j.customer_code, MAX(j.customer_name) AS customer_name,
       CASE WHEN j.delivery_type LIKE 'LG%' THEN 0 ELSE 1 END AS dikirim,
       SUM(coalesce(sementrack.j073_ton(j.product_code, j.product_name, coalesce(j.qty_kirim, j.order_qty)), 0)) AS ton,
       COUNT(DISTINCT j.do_no) AS jumlah_do, MAX(j.do_date) AS terakhir
FROM sementrack.sellout_j073 j
WHERE j.do_date > (SELECT MAX(do_date) FROM sementrack.sellout_j073) - 30
GROUP BY 1, 2, 3, 5;
