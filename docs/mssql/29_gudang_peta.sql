/* 29_gudang_peta.sql — titik gudang untuk peta stok (jalankan setelah 27). Aman dijalankan ulang.
   Sumber koordinat: daftar gudang dari tim logistik (30 Nov 2026). Dibetulkan saat dimuat:
   GUDANG BKP lat -38766861 -> -3.8766861, BANGKA 2.107049 -> -2.107049, KETAPANG 1.794956 -> -1.794956 (keduanya selatan
   khatulistiwa), PEL. MARUNDA 060400S 1065800E -> -6.066667, 106.966667, WAYLUNIK titik berlebih di longitude. */
SET NOCOUNT ON;
GO
IF OBJECT_ID(N'sementrack.gudang_lokasi', N'U') IS NULL
CREATE TABLE sementrack.gudang_lokasi (
  dist_code nvarchar(20) NOT NULL,
  gudang nvarchar(200) NOT NULL,
  lat decimal(10,6) NOT NULL,
  lng decimal(10,6) NOT NULL,
  CONSTRAINT PK_gudang_lokasi PRIMARY KEY (dist_code, gudang),
  CONSTRAINT CK_gudang_lokasi_koordinat CHECK (lat BETWEEN -11 AND 7 AND lng BETWEEN 94 AND 142)
);
GO
MERGE sementrack.gudang_lokasi AS t
USING (VALUES
  (N'6984', N'CILEGON', -6.003149, 106.096451), (N'6984', N'WAYLUNIK', -5.450643, 105.304665), (N'6984', N'TARAHAN', -5.530959, 105.356205),
  (N'6984', N'GUDANG AKSESORIS', -5.449971, 105.264158), (N'6984', N'BMM VIRTUAL LOCO', -5.532948, 105.358811), (N'6984', N'BMM-TRANSIT LULUT', -6.485246, 106.919381),
  (N'6981', N'PM VIRTUAL WAREHOUSE', -2.981294, 104.830704), (N'6981', N'SUKAJAYA', -2.913115, 104.742288), (N'6981', N'PM VIRTUAL LAHAT', -2.913115, 104.742288),
  (N'6981', N'PM VIRTUAL LOCO', -2.913115, 104.742288), (N'6981', N'BATURAJA', -4.106208, 104.164538), (N'6984', N'BMM VIRTUAL SILO', -5.532948, 105.358811),
  (N'6981', N'PERINTIS', -2.973154, 104.775296), (N'6981', N'VIRTUAL LOCO CITEUREUP', -6.485246, 106.919381), (N'6981', N'PMN-TRANSIT LULUT', -6.485246, 106.919381),
  (N'4094', N'ISA MEDAN', 3.784303, 98.694221), (N'4094', N'KIM II MABAR', 3.677721, 98.690546), (N'4094', N'KIM 3', 3.677721, 98.690546),
  (N'1001P', N'WAJOK', 0.039067, 109.230351), (N'1001P', N'BUMIRAYA', 0.077257, 109.383), (N'1001P', N'PTK VIRTUAL WAREHOUSE', 0.51022, 108.912402),
  (N'6984', N'TRANSIT BMM', -6.485246, 106.919381), (N'4094', N'LULUT', -6.485246, 106.919381), (N'6983', N'BANGKA', -2.107049, 106.144632),
  (N'6983', N'GMD VIRTUAL WAREHOUSE', -3.08221, 104.725424), (N'6983', N'GUDANG BELITUNG', -2.778355, 107.753759), (N'6983', N'GMD-TRANSIT LULUT', -6.485246, 106.919381),
  (N'4094', N'ISA-TRANSIT LULUT', -6.485246, 106.919381), (N'4094', N'TRANSIT PEKANBARU', 0.683319, 101.650707), (N'9757', N'JMB VIRTUAL LOCO', -2.981294, 104.830704),
  (N'9757', N'JMB', -1.67548, 103.611441), (N'9757', N'JMB VIRTUAL WAREHOUSE', -1.840837, 102.541212), (N'9757', N'MUARA BUNGO', -1.456952, 102.121696),
  (N'9757', N'JMB VIRTUAL KOTA BARU', -2.981294, 104.830704), (N'4708', N'CBS VIRTUAL WAREHOUSE', -0.995946, 100.370345), (N'4708', N'PINANG MAS', -0.969188, 100.400001),
  (N'4708', N'GUDANG CORTINDO', -0.972946, 100.39736), (N'4708', N'DHAMASRAYA', -1.001813, 101.571997), (N'4708', N'SATELIT BKT TINGGI', -0.279791, 100.387058),
  (N'4708', N'SATELIT SOLOK', -0.804718, 100.657891), (N'4708', N'PARIAMAN', -0.574981, 100.097521), (N'4708', N'PASAMAN', 0.063889, 99.81888),
  (N'4708', N'CBS-TRANSIT LULUT', -6.485246, 106.919381), (N'9757', N'JMB-TRANSIT LULUT', -6.485246, 106.919381), (N'9757', N'ITP-LAIS', -2.981294, 104.830704),
  (N'9575', N'PKB VIRTUAL WAREHOUSE', 0.683319, 101.650707), (N'9575', N'GUDANG PKB', 0.514974, 101.328813), (N'9757', N'PM', -2.913115, 104.742288),
  (N'4708', N'PINANG MAS 2', -0.969188, 100.400001), (N'9575', N'PKB-TRANSIT LULUT', -6.485246, 106.919381), (N'4094', N'ISA VIRTUAL CURAH', 3.361605, 99.44936),
  (N'6981', N'PM VIRTUAL CURAH', -2.913115, 104.742288), (N'9757', N'GUDANG ANUGRAH', -1.549888, 103.635809), (N'6980', N'GUDANG BKP', -3.876686, 102.315056),
  (N'6980', N'VIRTUAL WAREHOUSE CITEUREUP', -6.485246, 106.919381), (N'6980', N'BKP VIRTUAL WAREHOUSE', -5.532948, 105.358811), (N'9757', N'JAKARTA', -6.196979, 106.982846),
  (N'6980', N'BKP-TRANSIT LULUT', -6.485246, 106.919381), (N'9757', N'YOGYA', -7.774649, 110.463289), (N'9757', N'ITP-TARAHAN', -5.532948, 105.358811),
  (N'9757', N'CITEUREUP', -6.485246, 106.919381), (N'9757', N'TARAHAN', -5.530959, 105.356205), (N'6984', N'BMM VIRTUAL CURAH', -5.532948, 105.358811),
  (N'9757', N'PABRIK KAWAT', -6.180308, 106.311204), (N'9757', N'PABRIK ASBES', -6.135829, 106.272768), (N'9757', N'INDRALAYA', -3.08221, 104.725424),
  (N'9757', N'ITP - TARAHAN', -5.532948, 105.358811), (N'9757', N'LAIS', -2.981294, 104.830704), (N'9757', N'TERAHAN', -5.530959, 105.356205),
  (N'9757', N'PALEMBANG', -2.913115, 104.742288), (N'1001P', N'PTK VIRTUAL CURAH', 0.039067, 109.230351), (N'1001K', N'KETAPANG', -1.794956, 109.983926),
  (N'1001K', N'KTP-TRANSIT LULUT', -6.485246, 106.919381), (N'9757', N'JMB VIRTUAL CURAH', -2.981294, 104.830704), (N'9757', N'ITP-CITEUREUP', -6.485246, 106.919381),
  (N'9757', N'PABRIK', -6.373299, 107.157213), (N'6987', N'BATAM', 1.160815, 103.998964), (N'6987', N'NSA-TRANSIT LULUT', -6.485246, 106.919381),
  (N'6987', N'NSA VIRTUAL WAREHOUSE', 1.168734, 104.002335), (N'6981', N'PEL. TANJUNG PRIOK', -6.132055, 106.871483), (N'6983', N'PEL. SUNDA KELAPA', -6.127439, 106.809034),
  (N'6983', N'PEL. MARUNDA', -6.066667, 106.966667), (N'9575', N'DUMAI', 1.67775, 101.455117), (N'9757', N'PLANT CUST', -1.549888, 103.635809)
) AS s (dist_code, gudang, lat, lng)
ON t.dist_code = s.dist_code AND t.gudang = s.gudang
WHEN NOT MATCHED THEN INSERT (dist_code, gudang, lat, lng) VALUES (s.dist_code, s.gudang, s.lat, s.lng);
GO

MERGE sementrack.tabel_edit AS t
USING (SELECT N'gudang_lokasi' AS id, 77 AS urutan, N'Master' AS grup, N'Lokasi gudang (peta stok)' AS label,
              N'Titik gudang untuk peta stok. Nama gudang dicocokkan dengan nama gudang ERP (huruf besar/kecil dan akhiran (E) diabaikan); distributor 4094E / 9575B / 4403B ikut kode induknya. Latitude selatan khatulistiwa bernilai minus (mis. Padang -0.97).' AS keterangan,
              N'sementrack.gudang_lokasi' AS objek, N'["dist_code","gudang"]' AS pk,
              N'[{"name":"dist_code","label":"Distributor","tipe":"text","wajib":true},{"name":"gudang","label":"Nama gudang (seperti di ERP)","tipe":"text","wajib":true},{"name":"lat","label":"Latitude","tipe":"num","wajib":true},{"name":"lng","label":"Longitude","tipe":"num","wajib":true}]' AS kolom,
              N'["dist_code"]' AS filter, N'dist_code, gudang' AS urut) AS s
ON t.id = s.id
WHEN MATCHED THEN UPDATE SET urutan = s.urutan, grup = s.grup, label = s.label, keterangan = s.keterangan, objek = s.objek,
  pk = s.pk, kolom = s.kolom, filter = s.filter, urut = s.urut
WHEN NOT MATCHED THEN INSERT (id, urutan, grup, label, keterangan, objek, pk, kolom, filter, urut)
  VALUES (s.id, s.urutan, s.grup, s.label, s.keterangan, s.objek, s.pk, s.kolom, s.filter, s.urut);
GO

/* stok per gudang per tanggal per produk, dengan titik peta. daerah kosong = gudang tidak dihitung ke stok web */
CREATE OR ALTER VIEW sementrack.v_stock_peta AS
SELECT e.tanggal, e.dist_code, e.gudang_kode, COALESCE(MAX(e.gudang), MAX(g.gudang)) AS gudang,
       NULLIF(TRIM(MAX(g.daerah)), N'') AS daerah, MAX(d.region) AS region, MAX(l.lat) AS lat, MAX(l.lng) AS lng,
       p.produk, p.jenis, SUM(e.bagus) AS zak, SUM(e.bagus * p.kg) / 1000.0 AS ton
FROM sementrack.stock_erp e
JOIN sementrack.stock_produk_erp p ON p.product_code = e.product_code
LEFT JOIN sementrack.stock_gudang g ON g.dist_code = e.dist_code AND g.gudang_kode = e.gudang_kode
LEFT JOIN sementrack.stock_daerah d ON d.daerah = NULLIF(TRIM(g.daerah), N'')
OUTER APPLY (SELECT TOP (1) x.lat, x.lng FROM sementrack.gudang_lokasi x
             WHERE x.dist_code IN (e.dist_code, LEFT(e.dist_code, LEN(e.dist_code) - 1))
               AND UPPER(TRIM(x.gudang)) = UPPER(TRIM(REPLACE(COALESCE(e.gudang, g.gudang), N' (E)', N'')))
             ORDER BY CASE WHEN x.dist_code = e.dist_code THEN 0 ELSE 1 END) l
GROUP BY e.tanggal, e.dist_code, e.gudang_kode, p.produk, p.jenis;
GO
