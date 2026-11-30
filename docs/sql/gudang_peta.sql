-- PG twin dari docs/mssql/29_gudang_peta.sql
CREATE TABLE IF NOT EXISTS sementrack.gudang_lokasi (
  dist_code text NOT NULL, gudang text NOT NULL, lat numeric(10,6) NOT NULL, lng numeric(10,6) NOT NULL,
  PRIMARY KEY (dist_code, gudang), CHECK (lat BETWEEN -11 AND 7 AND lng BETWEEN 94 AND 142));
INSERT INTO sementrack.gudang_lokasi (dist_code, gudang, lat, lng) VALUES
  ('6984', 'CILEGON', -6.003149, 106.096451), ('6984', 'WAYLUNIK', -5.450643, 105.304665), ('6984', 'TARAHAN', -5.530959, 105.356205),
  ('6984', 'GUDANG AKSESORIS', -5.449971, 105.264158), ('6984', 'BMM VIRTUAL LOCO', -5.532948, 105.358811), ('6984', 'BMM-TRANSIT LULUT', -6.485246, 106.919381),
  ('6981', 'PM VIRTUAL WAREHOUSE', -2.981294, 104.830704), ('6981', 'SUKAJAYA', -2.913115, 104.742288), ('6981', 'PM VIRTUAL LAHAT', -2.913115, 104.742288),
  ('6981', 'PM VIRTUAL LOCO', -2.913115, 104.742288), ('6981', 'BATURAJA', -4.106208, 104.164538), ('6984', 'BMM VIRTUAL SILO', -5.532948, 105.358811),
  ('6981', 'PERINTIS', -2.973154, 104.775296), ('6981', 'VIRTUAL LOCO CITEUREUP', -6.485246, 106.919381), ('6981', 'PMN-TRANSIT LULUT', -6.485246, 106.919381),
  ('4094', 'ISA MEDAN', 3.784303, 98.694221), ('4094', 'KIM II MABAR', 3.677721, 98.690546), ('4094', 'KIM 3', 3.677721, 98.690546),
  ('1001P', 'WAJOK', 0.039067, 109.230351), ('1001P', 'BUMIRAYA', 0.077257, 109.383), ('1001P', 'PTK VIRTUAL WAREHOUSE', 0.51022, 108.912402),
  ('6984', 'TRANSIT BMM', -6.485246, 106.919381), ('4094', 'LULUT', -6.485246, 106.919381), ('6983', 'BANGKA', -2.107049, 106.144632),
  ('6983', 'GMD VIRTUAL WAREHOUSE', -3.08221, 104.725424), ('6983', 'GUDANG BELITUNG', -2.778355, 107.753759), ('6983', 'GMD-TRANSIT LULUT', -6.485246, 106.919381),
  ('4094', 'ISA-TRANSIT LULUT', -6.485246, 106.919381), ('4094', 'TRANSIT PEKANBARU', 0.683319, 101.650707), ('9757', 'JMB VIRTUAL LOCO', -2.981294, 104.830704),
  ('9757', 'JMB', -1.67548, 103.611441), ('9757', 'JMB VIRTUAL WAREHOUSE', -1.840837, 102.541212), ('9757', 'MUARA BUNGO', -1.456952, 102.121696),
  ('9757', 'JMB VIRTUAL KOTA BARU', -2.981294, 104.830704), ('4708', 'CBS VIRTUAL WAREHOUSE', -0.995946, 100.370345), ('4708', 'PINANG MAS', -0.969188, 100.400001),
  ('4708', 'GUDANG CORTINDO', -0.972946, 100.39736), ('4708', 'DHAMASRAYA', -1.001813, 101.571997), ('4708', 'SATELIT BKT TINGGI', -0.279791, 100.387058),
  ('4708', 'SATELIT SOLOK', -0.804718, 100.657891), ('4708', 'PARIAMAN', -0.574981, 100.097521), ('4708', 'PASAMAN', 0.063889, 99.81888),
  ('4708', 'CBS-TRANSIT LULUT', -6.485246, 106.919381), ('9757', 'JMB-TRANSIT LULUT', -6.485246, 106.919381), ('9757', 'ITP-LAIS', -2.981294, 104.830704),
  ('9575', 'PKB VIRTUAL WAREHOUSE', 0.683319, 101.650707), ('9575', 'GUDANG PKB', 0.514974, 101.328813), ('9757', 'PM', -2.913115, 104.742288),
  ('4708', 'PINANG MAS 2', -0.969188, 100.400001), ('9575', 'PKB-TRANSIT LULUT', -6.485246, 106.919381), ('4094', 'ISA VIRTUAL CURAH', 3.361605, 99.44936),
  ('6981', 'PM VIRTUAL CURAH', -2.913115, 104.742288), ('9757', 'GUDANG ANUGRAH', -1.549888, 103.635809), ('6980', 'GUDANG BKP', -3.876686, 102.315056),
  ('6980', 'VIRTUAL WAREHOUSE CITEUREUP', -6.485246, 106.919381), ('6980', 'BKP VIRTUAL WAREHOUSE', -5.532948, 105.358811), ('9757', 'JAKARTA', -6.196979, 106.982846),
  ('6980', 'BKP-TRANSIT LULUT', -6.485246, 106.919381), ('9757', 'YOGYA', -7.774649, 110.463289), ('9757', 'ITP-TARAHAN', -5.532948, 105.358811),
  ('9757', 'CITEUREUP', -6.485246, 106.919381), ('9757', 'TARAHAN', -5.530959, 105.356205), ('6984', 'BMM VIRTUAL CURAH', -5.532948, 105.358811),
  ('9757', 'PABRIK KAWAT', -6.180308, 106.311204), ('9757', 'PABRIK ASBES', -6.135829, 106.272768), ('9757', 'INDRALAYA', -3.08221, 104.725424),
  ('9757', 'ITP - TARAHAN', -5.532948, 105.358811), ('9757', 'LAIS', -2.981294, 104.830704), ('9757', 'TERAHAN', -5.530959, 105.356205),
  ('9757', 'PALEMBANG', -2.913115, 104.742288), ('1001P', 'PTK VIRTUAL CURAH', 0.039067, 109.230351), ('1001K', 'KETAPANG', -1.794956, 109.983926),
  ('1001K', 'KTP-TRANSIT LULUT', -6.485246, 106.919381), ('9757', 'JMB VIRTUAL CURAH', -2.981294, 104.830704), ('9757', 'ITP-CITEUREUP', -6.485246, 106.919381),
  ('9757', 'PABRIK', -6.373299, 107.157213), ('6987', 'BATAM', 1.160815, 103.998964), ('6987', 'NSA-TRANSIT LULUT', -6.485246, 106.919381),
  ('6987', 'NSA VIRTUAL WAREHOUSE', 1.168734, 104.002335), ('6981', 'PEL. TANJUNG PRIOK', -6.132055, 106.871483), ('6983', 'PEL. SUNDA KELAPA', -6.127439, 106.809034),
  ('6983', 'PEL. MARUNDA', -6.066667, 106.966667), ('9575', 'DUMAI', 1.67775, 101.455117), ('9757', 'PLANT CUST', -1.549888, 103.635809)
ON CONFLICT DO NOTHING;
CREATE OR REPLACE VIEW sementrack.v_stock_peta AS
SELECT e.tanggal, e.dist_code, e.gudang_kode, COALESCE(MAX(e.gudang), MAX(g.gudang)) AS gudang,
       NULLIF(TRIM(MAX(g.daerah)), '') AS daerah, MAX(d.region) AS region, MAX(l.lat) AS lat, MAX(l.lng) AS lng,
       p.produk, p.jenis, SUM(e.bagus) AS zak, SUM(e.bagus * p.kg) / 1000.0 AS ton
FROM sementrack.stock_erp e
JOIN sementrack.stock_produk_erp p ON p.product_code = e.product_code
LEFT JOIN sementrack.stock_gudang g ON g.dist_code = e.dist_code AND g.gudang_kode = e.gudang_kode
LEFT JOIN sementrack.stock_daerah d ON d.daerah = NULLIF(TRIM(g.daerah), '')
LEFT JOIN LATERAL (SELECT x.lat, x.lng FROM sementrack.gudang_lokasi x
             WHERE x.dist_code IN (e.dist_code, LEFT(e.dist_code, LENGTH(e.dist_code) - 1))
               AND UPPER(TRIM(x.gudang)) = UPPER(TRIM(REPLACE(COALESCE(e.gudang, g.gudang), ' (E)', '')))
             ORDER BY CASE WHEN x.dist_code = e.dist_code THEN 0 ELSE 1 END LIMIT 1) l ON true
GROUP BY e.tanggal, e.dist_code, e.gudang_kode, p.produk, p.jenis;
INSERT INTO sementrack.tabel_edit (id, urutan, grup, label, keterangan, objek, pk, kolom, filter, urut)
VALUES ('gudang_lokasi', 77, 'Master', 'Lokasi gudang (peta stok)', 'Titik gudang untuk peta stok. Nama gudang dicocokkan dengan nama gudang ERP (huruf besar/kecil dan akhiran (E) diabaikan); distributor 4094E / 9575B / 4403B ikut kode induknya. Latitude selatan khatulistiwa bernilai minus (mis. Padang -0.97).', 'sementrack.gudang_lokasi',
        ARRAY['dist_code','gudang'], '[{"name":"dist_code","label":"Distributor","tipe":"text","wajib":true},{"name":"gudang","label":"Nama gudang (seperti di ERP)","tipe":"text","wajib":true},{"name":"lat","label":"Latitude","tipe":"num","wajib":true},{"name":"lng","label":"Longitude","tipe":"num","wajib":true}]'::jsonb, ARRAY['dist_code'], 'dist_code, gudang')
ON CONFLICT (id) DO UPDATE SET keterangan = EXCLUDED.keterangan, kolom = EXCLUDED.kolom;
