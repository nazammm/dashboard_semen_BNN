/* 31_peta_alur.sql — titik pabrik / terminal / pelabuhan dan arus kirim pabrik untuk peta alur barang (jalankan setelah 30).
   Aman dijalankan ulang.

   titik_peta    : titik yang bukan gudang distributor. kata_kunci dicocokkan (huruf besar) dengan nama asal pengiriman TIRO,
                   nama tujuan TIRO ("Belawan, Pelabuhan"), dan nama pelabuhan kapal ERP ("PEL. BELAWAN"); kata kunci terpanjang menang.
                   Koordinat Indocement dari daftar logistik; pelabuhan tujuan PERKIRAAN, betulkan di Kelola Data → Tabel → Titik peta.
   v_titik_peta  : isi tabel untuk web.
   v_arus_kirim  : pengiriman pabrik 30 hari terakhir per asal x tujuan x distributor (ton, pengiriman, truk). Tipe Toko / Project =
                   dikirim langsung dari pabrik / terminal ke toko; kode tujuan 30xxxxxxxx = kode customer ERP distributor itu. */
SET NOCOUNT ON;
GO
IF OBJECT_ID(N'sementrack.titik_peta', N'U') IS NULL
CREATE TABLE sementrack.titik_peta (
  kata_kunci nvarchar(80) NOT NULL CONSTRAINT PK_titik_peta PRIMARY KEY,
  jenis nvarchar(20) NOT NULL CONSTRAINT CK_titik_peta_jenis CHECK (jenis IN (N'pabrik', N'terminal', N'gudang_itp', N'pelabuhan')),
  nama nvarchar(120) NOT NULL,
  lat decimal(10,6) NOT NULL,
  lng decimal(10,6) NOT NULL,
  perkiraan bit NOT NULL CONSTRAINT DF_titik_peta_perkiraan DEFAULT 1,
  CONSTRAINT CK_titik_peta_koordinat CHECK (lat BETWEEN -11 AND 7 AND lng BETWEEN 94 AND 142)
);
GO
MERGE sementrack.titik_peta AS t
USING (VALUES
  (N'CITEUREUP', N'pabrik', N'Pabrik Indocement Citeureup', -6.485246, 106.919381, 0),
  (N'CONTAINER YARD', N'gudang_itp', N'Citeureup Container Yard', -6.470000, 106.930000, 1),
  (N'SUNDA KELAPA WAREHOUSE', N'gudang_itp', N'Gudang Indocement Sunda Kelapa', -6.124000, 106.812000, 1),
  (N'TANJUNG PRIOK PORT WAREHOUSE', N'gudang_itp', N'Gudang Indocement Pelabuhan Tanjung Priok', -6.110000, 106.880000, 1),
  (N'MARUNDA PORT WAREHOUSE', N'gudang_itp', N'Gudang Indocement Marunda', -6.090000, 106.960000, 1),
  (N'LAMPUNG TERMINAL', N'terminal', N'Terminal Indocement Lampung (Tarahan)', -5.532948, 105.358811, 0),
  (N'PALEMBANG TERMINAL', N'terminal', N'Terminal Indocement Palembang (Lais)', -2.981294, 104.830704, 0),
  (N'PONTIANAK TERMINAL', N'terminal', N'Terminal Indocement Pontianak', -0.030000, 109.300000, 1),
  (N'PRIOK', N'pelabuhan', N'Pelabuhan Tanjung Priok', -6.132055, 106.871483, 0),
  (N'SUNDA KELAPA', N'pelabuhan', N'Pelabuhan Sunda Kelapa', -6.127439, 106.809034, 0),
  (N'MARUNDA', N'pelabuhan', N'Pelabuhan Marunda', -6.066667, 106.966667, 0),
  (N'BELAWAN', N'pelabuhan', N'Pelabuhan Belawan', 3.788000, 98.694000, 1),
  (N'KUALA TANJUNG', N'pelabuhan', N'Pelabuhan Kuala Tanjung', 3.361000, 99.455000, 1),
  (N'PANGKAL BALAM', N'pelabuhan', N'Pelabuhan Pangkal Balam (Bangka)', -2.100000, 106.136000, 1),
  (N'TANJUNG PANDAN', N'pelabuhan', N'Pelabuhan Tanjung Pandan (Belitung)', -2.740000, 107.631000, 1),
  (N'PONTIANAK', N'pelabuhan', N'Pelabuhan Pontianak', -0.019000, 109.337000, 1),
  (N'KETAPANG', N'pelabuhan', N'Pelabuhan Ketapang', -1.832000, 109.970000, 1),
  (N'BATU AMPAR', N'pelabuhan', N'Pelabuhan Batu Ampar (Batam)', 1.164000, 103.996000, 1),
  (N'TJ. PINANG', N'pelabuhan', N'Pelabuhan Tanjung Pinang', 0.919000, 104.444000, 1),
  (N'TANJUNG PINANG', N'pelabuhan', N'Pelabuhan Tanjung Pinang', 0.919000, 104.444000, 1),
  (N'BALAI KARIMUN', N'pelabuhan', N'Pelabuhan Tanjung Balai Karimun', 0.993000, 103.440000, 1),
  (N'BOOM BARU', N'pelabuhan', N'Pelabuhan Boom Baru (Palembang)', -2.979000, 104.778000, 1),
  (N'TALANG DUKU', N'pelabuhan', N'Pelabuhan Talang Duku (Jambi)', -1.556000, 103.681000, 1),
  (N'TELUK BAYUR', N'pelabuhan', N'Pelabuhan Teluk Bayur (Padang)', -1.001000, 100.372000, 1),
  (N'PULAU BAAI', N'pelabuhan', N'Pelabuhan Pulau Baai (Bengkulu)', -3.902000, 102.305000, 1),
  (N'DUMAI', N'pelabuhan', N'Pelabuhan Dumai', 1.687000, 101.454000, 1),
  (N'PERAWANG', N'pelabuhan', N'Pelabuhan Perawang (Sungai Siak)', 0.670065, 101.633100, 1),
  (N'SUNGAI DUKU', N'pelabuhan', N'Pelabuhan Sungai Duku (Pekanbaru, Sungai Siak)', 0.544000, 101.453000, 1),
  (N'PEKANBARU', N'pelabuhan', N'Pelabuhan Sungai Duku (Pekanbaru, Sungai Siak)', 0.544000, 101.453000, 1),
  (N'SELAT PANJANG', N'pelabuhan', N'Pelabuhan Selat Panjang', 1.011000, 102.716000, 1),
  (N'TEMBILAHAN', N'pelabuhan', N'Pelabuhan Tembilahan (Sungai Indragiri)', -0.329000, 103.165000, 1)
) AS s (kata_kunci, jenis, nama, lat, lng, perkiraan)
ON t.kata_kunci = s.kata_kunci
WHEN NOT MATCHED THEN INSERT (kata_kunci, jenis, nama, lat, lng, perkiraan) VALUES (s.kata_kunci, s.jenis, s.nama, s.lat, s.lng, s.perkiraan);
GO
/* koreksi titik awal yang belum diubah pengguna (Perawang dari daftar pelabuhan; pelabuhan sungai diberi nama sungainya) */
UPDATE sementrack.titik_peta SET lat = 0.670065, lng = 101.633100, nama = N'Pelabuhan Perawang (Sungai Siak)'
WHERE kata_kunci = N'PERAWANG' AND lat = 0.656000 AND lng = 101.603000;
UPDATE sementrack.titik_peta SET nama = N'Pelabuhan Tembilahan (Sungai Indragiri)'
WHERE kata_kunci = N'TEMBILAHAN' AND nama = N'Pelabuhan Tembilahan';
GO

MERGE sementrack.tabel_edit AS t
USING (SELECT N'titik_peta' AS id, 78 AS urutan, N'Master' AS grup, N'Titik peta (pabrik, terminal, pelabuhan)' AS label,
              N'Titik untuk peta alur barang. Kata kunci (huruf besar) dicocokkan dengan nama asal pengiriman / tujuan TIRO dan nama pelabuhan kapal ERP; yang terpanjang menang. Latitude selatan khatulistiwa bernilai minus. Perkiraan = 1 kalau belum dicek.' AS keterangan,
              N'sementrack.titik_peta' AS objek, N'["kata_kunci"]' AS pk,
              N'[{"name":"kata_kunci","label":"Kata kunci","tipe":"text","wajib":true},{"name":"jenis","label":"Jenis (pabrik / terminal / gudang_itp / pelabuhan)","tipe":"text","wajib":true},{"name":"nama","label":"Nama","tipe":"text","wajib":true},{"name":"lat","label":"Latitude","tipe":"num","wajib":true},{"name":"lng","label":"Longitude","tipe":"num","wajib":true},{"name":"perkiraan","label":"Perkiraan (1/0)","tipe":"num","wajib":true}]' AS kolom,
              N'["jenis"]' AS filter, N'jenis, kata_kunci' AS urut) AS s
ON t.id = s.id
WHEN MATCHED THEN UPDATE SET urutan = s.urutan, grup = s.grup, label = s.label, keterangan = s.keterangan, objek = s.objek,
  pk = s.pk, kolom = s.kolom, filter = s.filter, urut = s.urut
WHEN NOT MATCHED THEN INSERT (id, urutan, grup, label, keterangan, objek, pk, kolom, filter, urut)
  VALUES (s.id, s.urutan, s.grup, s.label, s.keterangan, s.objek, s.pk, s.kolom, s.filter, s.urut);
GO

CREATE OR ALTER VIEW sementrack.v_titik_peta AS
SELECT kata_kunci, jenis, nama, lat, lng, perkiraan FROM sementrack.titik_peta;
GO

/* pengiriman pabrik 30 hari terakhir (TIRO, per tanggal kirim) per asal x tujuan x distributor */
CREATE OR ALTER VIEW sementrack.v_arus_kirim AS
SELECT b.asal_pengiriman AS asal, b.nama_tujuan AS tujuan, b.kota_tujuan AS kota, b.kode_tujuan,
       LEFT(b.distributor, CHARINDEX(N' - ', b.distributor + N' - ') - 1) AS dist_code, b.tipe_pesanan,
       SUM(b.ton) AS ton, COUNT(*) AS pengiriman, COUNT(DISTINCT b.nomor_truk) AS truk,
       MIN(b.tanggal) AS dari, MAX(b.tanggal) AS sampai
FROM sementrack.sellin_bnn b
WHERE b.tanggal > DATEADD(day, -30, (SELECT MAX(tanggal) FROM sementrack.sellin_bnn))
GROUP BY b.asal_pengiriman, b.nama_tujuan, b.kota_tujuan, b.kode_tujuan, LEFT(b.distributor, CHARINDEX(N' - ', b.distributor + N' - ') - 1), b.tipe_pesanan;
GO

/* titik semua gudang distributor (dari 29_gudang_peta.sql) untuk mencocokkan tujuan kirim pabrik */
CREATE OR ALTER VIEW sementrack.v_gudang_titik AS
SELECT dist_code, gudang, lat, lng FROM sementrack.gudang_lokasi;
GO

/* kiriman distributor ke toko 30 hari terakhir (J073: gudang -> toko), dikirim = bukan ambil di gudang (LG) */
CREATE OR ALTER VIEW sementrack.v_kirim_toko AS
SELECT j.dist_code, j.warehouse AS gudang, j.customer_code, MAX(j.customer_name) AS customer_name,
       CASE WHEN j.delivery_type LIKE N'LG%' THEN 0 ELSE 1 END AS dikirim,
       SUM(ISNULL(sementrack.j073_ton(j.product_code, j.product_name, ISNULL(j.qty_kirim, j.order_qty)), 0)) AS ton,
       COUNT(DISTINCT j.do_no) AS jumlah_do, MAX(j.do_date) AS terakhir
FROM sementrack.sellout_j073 j
WHERE j.do_date > DATEADD(day, -30, (SELECT MAX(do_date) FROM sementrack.sellout_j073))
GROUP BY j.dist_code, j.warehouse, j.customer_code, CASE WHEN j.delivery_type LIKE N'LG%' THEN 0 ELSE 1 END;
GO
