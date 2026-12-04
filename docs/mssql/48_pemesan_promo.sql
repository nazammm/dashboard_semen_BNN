/* 48_pemesan_promo.sql — pemesan OS DO (subdist) dan analisis promo dari J073. Jalankan setelah 02, 04, 18, 38, 42. Aman diulang.

   1. v_os_do_pemesan: OS DO TIRO (v_outstanding_do) per pemesan.
      Di TIRO, subdist yang punya akun sendiri (mis. 7392 Cahaya Baru, 7393 Kencana, 7395 Jaya Abadi Perkasa) memesan atas nama
      akunnya. Subdist yang tidak terdaftar memesan lewat akun 4401 BANGUNSUKSES NIAGATAMA NUSANTARA; TIRO hanya mencatat pelabuhan
      tujuannya, jadi nama subdistnya diambil dari Rekap DO Harian admin (kolom wilayah) lewat nomor order yang sama.
      Order 4401 yang tidak ada di Rekap DO = "Bangunsukses (subdist belum tercatat)".
   2. v_promo_j073_bulanan: penjualan semen J073 per bulan x distributor x produk x program promo (Promo ID kosong = tanpa promo):
      DO, toko, zak, zak bonus, nilai bersih, dan keempat kolom potongan ERP apa adanya (Bonus / Discount / Cash Back / Promo Amount).
   3. v_promo_j073_efek: per program promo: toko yang ikut, bulan aktif, zak, potongan, dan perbandingan zak per bulan-beli toko yang
      sama: saat memakai promo itu vs bulan-beli tanpa promo apa pun dalam rentang 3 bulan sebelum s.d. 3 bulan sesudah program
      (hanya toko yang punya keduanya).
   potongan = nilai terbesar antara |Promo Amount| dan |Bonus| + |Discount| + |Cash Back| per baris, supaya tidak dihitung dobel kalau
   Promo Amount ternyata total dari ketiganya (lihat hasil cek di akhir skrip). Keempat kolom asli tetap ditampilkan. */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW sementrack.v_os_do_pemesan AS
WITH rk AS (
  SELECT r.no_order, MAX(r.wilayah) AS wilayah
  FROM sementrack.rekap_do r
  JOIN sementrack.rekap_do_tiro x ON x.tahun = r.tahun AND x.jenis = r.jenis AND x.baris = r.baris
  WHERE x.tiro_kode = N'4401' AND r.wilayah IS NOT NULL
  GROUP BY r.no_order
), o AS (
  SELECT o.*, LEFT(o.distributor, CHARINDEX(N' - ', o.distributor + N' - ') - 1) AS kode,
         LEFT(o.order_no, CHARINDEX(N' - ', o.order_no + N' - ') - 1) AS order_dasar
  FROM sementrack.v_outstanding_do o
)
SELECT o.region, o.distributor, o.dist_nama, o.kode,
       CASE WHEN o.kode = N'4401' THEN COALESCE(rk.wilayah, N'Bangunsukses (subdist belum tercatat)') ELSE o.dist_nama END AS pemesan,
       CAST(CASE WHEN o.kode = N'4401' THEN 0 ELSE 1 END AS bit) AS akun_tiro_sendiri,
       o.status, o.semen, o.jalur,
       COUNT(*) AS orders, CAST(SUM(o.sisa_ton) AS decimal(20,3)) AS ton,
       CAST(SUM(CASE WHEN o.lewat_hari > 0 THEN o.sisa_ton ELSE 0 END) AS decimal(20,3)) AS ton_lewat,
       MIN(o.tanggal_order) AS order_tertua, MAX(o.tanggal_order) AS order_terbaru
FROM o LEFT JOIN rk ON rk.no_order = o.order_dasar AND o.kode = N'4401'
GROUP BY o.region, o.distributor, o.dist_nama, o.kode,
         CASE WHEN o.kode = N'4401' THEN COALESCE(rk.wilayah, N'Bangunsukses (subdist belum tercatat)') ELSE o.dist_nama END,
         o.status, o.semen, o.jalur;
GO

CREATE OR ALTER VIEW sementrack.v_promo_j073_bulanan AS
SELECT DATEFROMPARTS(YEAR(j.do_date), MONTH(j.do_date), 1) AS periode, j.dist_code, j.product_code, MAX(j.product_name) AS product_name,
       CASE WHEN j.product_code LIKE N'RJW%' THEN N'RJW' WHEN j.product_code LIKE N'CWC%' THEN N'CWC' ELSE N'STR' END AS semen,
       CASE WHEN MAX(j.product_name) LIKE N'%40%KG%' OR MAX(j.product_name) LIKE N'%40 KG%' THEN 40 ELSE 50 END AS kg,
       CASE WHEN j.cust_group IS NULL THEN N'RETAIL' ELSE N'PROYEK' END AS segmen,
       NULLIF(TRIM(j.promo_id), N'') AS promo_id,
       COUNT(DISTINCT j.do_no) AS do_n, COUNT(DISTINCT j.customer_code) AS toko,
       CAST(SUM(ISNULL(j.product_qty, j.order_qty)) AS decimal(20,3)) AS zak, CAST(SUM(ISNULL(j.bonus_qty, 0)) AS decimal(20,3)) AS zak_bonus,
       CAST(SUM(ISNULL(j.net_amount, 0)) AS decimal(20,2)) AS nilai_bersih,
       CAST(SUM(ABS(ISNULL(j.bonus_amount, 0))) AS decimal(20,2)) AS bonus_amount,
       CAST(SUM(ABS(ISNULL(j.discount_amount, 0))) AS decimal(20,2)) AS discount_amount,
       CAST(SUM(ABS(ISNULL(j.cash_back_amount, 0))) AS decimal(20,2)) AS cash_back_amount,
       CAST(SUM(ABS(ISNULL(j.promo_amount, 0))) AS decimal(20,2)) AS promo_amount,
       CAST(SUM(CASE WHEN ABS(ISNULL(j.promo_amount, 0)) > ABS(ISNULL(j.bonus_amount, 0)) + ABS(ISNULL(j.discount_amount, 0)) + ABS(ISNULL(j.cash_back_amount, 0))
                THEN ABS(ISNULL(j.promo_amount, 0)) ELSE ABS(ISNULL(j.bonus_amount, 0)) + ABS(ISNULL(j.discount_amount, 0)) + ABS(ISNULL(j.cash_back_amount, 0)) END) AS decimal(20,2)) AS potongan
FROM sementrack.sellout_j073 j
WHERE (j.product_code LIKE N'CMT[0-9]%' OR j.product_code LIKE N'RJW[0-9]%' OR j.product_code LIKE N'CWC[0-9]%')
GROUP BY DATEFROMPARTS(YEAR(j.do_date), MONTH(j.do_date), 1), j.dist_code, j.product_code,
         CASE WHEN j.cust_group IS NULL THEN N'RETAIL' ELSE N'PROYEK' END, NULLIF(TRIM(j.promo_id), N'');
GO

CREATE OR ALTER VIEW sementrack.v_promo_j073_efek AS
WITH tm AS (   -- toko x bulan beli: zak, dan apakah ada promo apa pun bulan itu
  SELECT j.dist_code, j.customer_code, DATEFROMPARTS(YEAR(j.do_date), MONTH(j.do_date), 1) AS bulan,
         SUM(ISNULL(j.product_qty, j.order_qty)) AS zak, MAX(CASE WHEN NULLIF(TRIM(j.promo_id), N'') IS NOT NULL THEN 1 ELSE 0 END) AS ada_promo
  FROM sementrack.sellout_j073 j
  WHERE (j.product_code LIKE N'CMT[0-9]%' OR j.product_code LIKE N'RJW[0-9]%' OR j.product_code LIKE N'CWC[0-9]%')
  GROUP BY j.dist_code, j.customer_code, DATEFROMPARTS(YEAR(j.do_date), MONTH(j.do_date), 1)
), pt AS (     -- toko x bulan x program promo
  SELECT j.dist_code, NULLIF(TRIM(j.promo_id), N'') AS promo_id, j.customer_code, DATEFROMPARTS(YEAR(j.do_date), MONTH(j.do_date), 1) AS bulan,
         SUM(ISNULL(j.product_qty, j.order_qty)) AS zak, SUM(ISNULL(j.bonus_qty, 0)) AS zak_bonus, COUNT(DISTINCT j.do_no) AS do_n,
         SUM(ISNULL(j.net_amount, 0)) AS nilai_bersih, SUM(ABS(ISNULL(j.bonus_amount, 0))) AS bonus_amount, SUM(ABS(ISNULL(j.discount_amount, 0))) AS discount_amount,
         SUM(ABS(ISNULL(j.cash_back_amount, 0))) AS cash_back_amount, SUM(ABS(ISNULL(j.promo_amount, 0))) AS promo_amount,
         SUM(CASE WHEN ABS(ISNULL(j.promo_amount, 0)) > ABS(ISNULL(j.bonus_amount, 0)) + ABS(ISNULL(j.discount_amount, 0)) + ABS(ISNULL(j.cash_back_amount, 0))
                THEN ABS(ISNULL(j.promo_amount, 0)) ELSE ABS(ISNULL(j.bonus_amount, 0)) + ABS(ISNULL(j.discount_amount, 0)) + ABS(ISNULL(j.cash_back_amount, 0)) END) AS potongan
  FROM sementrack.sellout_j073 j
  WHERE NULLIF(TRIM(j.promo_id), N'') IS NOT NULL
    AND (j.product_code LIKE N'CMT[0-9]%' OR j.product_code LIKE N'RJW[0-9]%' OR j.product_code LIKE N'CWC[0-9]%')
  GROUP BY j.dist_code, NULLIF(TRIM(j.promo_id), N''), j.customer_code, DATEFROMPARTS(YEAR(j.do_date), MONTH(j.do_date), 1)
), p AS (
  SELECT dist_code, promo_id, MIN(bulan) AS bulan_awal, MAX(bulan) AS bulan_akhir FROM pt GROUP BY dist_code, promo_id
), banding AS (  -- toko yang punya bulan-beli saat promo DAN bulan-beli tanpa promo apa pun (3 bulan sebelum s.d. 3 bulan sesudah program)
  SELECT t.dist_code, t.promo_id, t.customer_code, t.bulan_saat, t.zak_saat, COUNT(*) AS bulan_tanpa, SUM(tm.zak) AS zak_tanpa
  FROM (SELECT dist_code, promo_id, customer_code, COUNT(*) AS bulan_saat, SUM(zak) AS zak_saat FROM pt GROUP BY dist_code, promo_id, customer_code) t
  JOIN p ON p.dist_code = t.dist_code AND p.promo_id = t.promo_id
  JOIN tm ON tm.dist_code = t.dist_code AND tm.customer_code = t.customer_code AND tm.ada_promo = 0
         AND tm.bulan BETWEEN DATEADD(month, -3, p.bulan_awal) AND DATEADD(month, 3, p.bulan_akhir)
  GROUP BY t.dist_code, t.promo_id, t.customer_code, t.bulan_saat, t.zak_saat
), b AS (
  SELECT dist_code, promo_id, COUNT(*) AS toko_banding, SUM(bulan_saat) AS bulan_saat, SUM(zak_saat) AS zak_saat, SUM(bulan_tanpa) AS bulan_tanpa, SUM(zak_tanpa) AS zak_tanpa
  FROM banding GROUP BY dist_code, promo_id
), agg AS (
  SELECT p.dist_code, p.promo_id, p.bulan_awal, p.bulan_akhir,
         COUNT(DISTINCT pt.customer_code) AS toko, SUM(pt.do_n) AS do_n, COUNT(DISTINCT pt.bulan) AS bulan_promo,
         SUM(pt.zak) AS zak, SUM(pt.zak_bonus) AS zak_bonus, SUM(pt.nilai_bersih) AS nilai_bersih, SUM(pt.bonus_amount) AS bonus_amount,
         SUM(pt.discount_amount) AS discount_amount, SUM(pt.cash_back_amount) AS cash_back_amount, SUM(pt.promo_amount) AS promo_amount, SUM(pt.potongan) AS potongan
  FROM p JOIN pt ON pt.dist_code = p.dist_code AND pt.promo_id = p.promo_id
  GROUP BY p.dist_code, p.promo_id, p.bulan_awal, p.bulan_akhir
)
SELECT a.dist_code, a.promo_id, a.bulan_awal, a.bulan_akhir, a.toko, a.do_n, a.bulan_promo,
       CAST(a.zak AS decimal(20,3)) AS zak, CAST(a.zak_bonus AS decimal(20,3)) AS zak_bonus, CAST(a.nilai_bersih AS decimal(20,2)) AS nilai_bersih,
       CAST(a.bonus_amount AS decimal(20,2)) AS bonus_amount, CAST(a.discount_amount AS decimal(20,2)) AS discount_amount,
       CAST(a.cash_back_amount AS decimal(20,2)) AS cash_back_amount, CAST(a.promo_amount AS decimal(20,2)) AS promo_amount, CAST(a.potongan AS decimal(20,2)) AS potongan,
       ISNULL(b.toko_banding, 0) AS toko_banding, b.bulan_saat, CAST(b.zak_saat * 1.0 / NULLIF(b.bulan_saat, 0) AS decimal(20,3)) AS zak_per_bulan_saat,
       b.bulan_tanpa, CAST(b.zak_tanpa * 1.0 / NULLIF(b.bulan_tanpa, 0) AS decimal(20,3)) AS zak_per_bulan_tanpa
FROM agg a LEFT JOIN b ON b.dist_code = a.dist_code AND b.promo_id = a.promo_id;
GO

/* 4. v_wilayah_titik: titik tengah toko per distributor x kabupaten x kecamatan x zona kirim (J073 12 bulan terakhir + koordinat master toko),
      untuk simulasi rencana kirim (jarak / rute dari asal ke wilayah tujuan). */
CREATE OR ALTER VIEW sementrack.v_wilayah_titik AS
WITH c AS (
  SELECT j.dist_code, j.customer_code,
         MAX(NULLIF(TRIM(j.kabupaten), N'')) AS kabupaten, MAX(NULLIF(TRIM(j.kecamatan), N'')) AS kecamatan, MAX(NULLIF(UPPER(TRIM(j.zona_kirim)), N'')) AS zona
  FROM sementrack.sellout_j073 j
  WHERE j.do_date >= DATEADD(month, -12, CAST(GETDATE() AS date))
  GROUP BY j.dist_code, j.customer_code
)
SELECT c.dist_code, c.kabupaten, c.kecamatan, c.zona,
       CAST(AVG(CAST(t.latitude AS float)) AS decimal(10,6)) AS lat, CAST(AVG(CAST(t.longitude AS float)) AS decimal(10,6)) AS lng, COUNT(*) AS toko
FROM c JOIN dbo.toko t ON t.cust_code = c.customer_code
WHERE t.latitude IS NOT NULL AND t.longitude IS NOT NULL AND t.latitude <> 0 AND t.longitude <> 0
  AND t.latitude BETWEEN -11 AND 6 AND t.longitude BETWEEN 95 AND 141
GROUP BY c.dist_code, c.kabupaten, c.kecamatan, c.zona;
GO

/* Cek arti kolom potongan J073: apakah Promo Amount = Bonus + Discount + Cash Back (total) atau komponen tersendiri */
SELECT COUNT(*) AS baris_berpromo,
       SUM(CASE WHEN ABS(ABS(ISNULL(promo_amount, 0)) - (ABS(ISNULL(bonus_amount, 0)) + ABS(ISNULL(discount_amount, 0)) + ABS(ISNULL(cash_back_amount, 0)))) < 1
                 AND ISNULL(promo_amount, 0) <> 0 THEN 1 ELSE 0 END) AS promo_sama_jumlah_lain,
       SUM(CASE WHEN ISNULL(promo_amount, 0) <> 0 AND ISNULL(bonus_amount, 0) = 0 AND ISNULL(discount_amount, 0) = 0 AND ISNULL(cash_back_amount, 0) = 0 THEN 1 ELSE 0 END) AS hanya_promo_amount,
       SUM(ABS(ISNULL(bonus_amount, 0))) AS bonus, SUM(ABS(ISNULL(discount_amount, 0))) AS diskon, SUM(ABS(ISNULL(cash_back_amount, 0))) AS cash_back,
       SUM(ABS(ISNULL(promo_amount, 0))) AS promo
FROM sementrack.sellout_j073 WHERE NULLIF(TRIM(promo_id), N'') IS NOT NULL;
SELECT COUNT(*) AS baris_pemesan, SUM(ton) AS ton FROM sementrack.v_os_do_pemesan;
