/* 48_pemesan_promo.sql — pemesan OS DO (subdist), promo, titik wilayah. Jalankan setelah 02, 04, 18, 25, 38, 42. Aman diulang.

   1. v_os_do_pemesan: OS DO TIRO (v_outstanding_do) per pemesan.
      Di TIRO, subdist yang punya akun sendiri (mis. 7392 Cahaya Baru, 7393 Kencana, 7395 Jaya Abadi Perkasa) memesan atas nama
      akunnya. Subdist yang tidak terdaftar memesan lewat akun 4401 BANGUNSUKSES NIAGATAMA NUSANTARA; TIRO hanya mencatat pelabuhan
      tujuannya, jadi nama subdistnya diambil dari Rekap DO Harian admin (kolom wilayah) lewat nomor order yang sama.
      Order 4401 yang tidak ada di Rekap DO = "Bangunsukses (subdist belum tercatat)".
   2. v_promo_j073_bulanan: zak semen J073 per bulan x distributor x produk (pembanding: berapa persen zak yang dapat promo).
   3. v_promo_produk: detail promo dari J078 DO Promo Detail (tabel promo_do, 25_efektivitas.sql) per produk, untuk potongan per zak
      40 kg / 50 kg. Efek promo (toko yang sama, bulan dapat promo vs tanpa) tetap dari v_promo_efek (25_efektivitas.sql).
   4. v_wilayah_titik: titik tengah toko per kecamatan / zona, untuk simulasi rencana kirim. */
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

DROP VIEW IF EXISTS sementrack.v_promo_j073_efek;   -- diganti v_promo_produk (detail promo dari J078)
GO
/* v_promo_produk: detail promo J078 (sementrack.promo_do, 25_efektivitas.sql) per distributor x bulan x segmen x jenis x program x produk.
   jenis: produk (baris produk DO berpromo), potongan (potongan langsung per zak), voucher (cash back voucher diberikan),
   pakai_voucher (voucher lama dipakai; bukan biaya baru). zak = Qty Diskon (potongan) / qty produk (voucher, produk);
   biaya = Total Diskon / nilai voucher. kg per zak dari nama produk (40 KG / 50 KG). Hanya semen (ton > 0). */
CREATE OR ALTER VIEW sementrack.v_promo_produk AS
SELECT p.dist_code, DATEFROMPARTS(YEAR(p.do_date), MONTH(p.do_date), 1) AS periode, ISNULL(p.segmen, N'RETAIL') AS segmen, p.jenis,
       CASE WHEN p.jenis = N'produk' THEN N'' WHEN p.jenis = N'pakai_voucher' THEN N'Pemakaian voucher' ELSE ISNULL(p.promo, N'(tanpa nama)') END AS promo,
       MAX(p.promo_type) AS promo_type, ISNULL(p.product_code, N'') AS product_code, MAX(p.product_name) AS product_name, k.kg,
       COUNT(DISTINCT p.do_no) AS do_n, COUNT(DISTINCT p.cust_code) AS toko,
       CAST(SUM(ISNULL(p.qty, 0)) AS decimal(20,3)) AS zak, CAST(SUM(p.ton) AS decimal(20,3)) AS ton,
       CAST(SUM(ISNULL(p.nilai, 0)) AS decimal(20,2)) AS biaya, CAST(SUM(ISNULL(p.net_amount, 0)) AS decimal(20,2)) AS net,
       -- baris produk: J078 memuat SEMUA DO (bukan hanya yang berpromo); bagian DO yang dapat potongan / voucher:
       COUNT(DISTINCT CASE WHEN a.ada = 1 THEN p.do_no END) AS do_promo,
       CAST(SUM(CASE WHEN a.ada = 1 THEN ISNULL(p.qty, 0) ELSE 0 END) AS decimal(20,3)) AS zak_promo
FROM sementrack.promo_do p
CROSS APPLY (SELECT CASE WHEN p.product_name LIKE N'%40%KG%' THEN 40 WHEN p.product_name LIKE N'%50%KG%' THEN 50 END AS kg) k
CROSS APPLY (SELECT CASE WHEN p.jenis = N'produk' AND EXISTS (SELECT 1 FROM sementrack.promo_do q
                  WHERE q.dist_code = p.dist_code AND q.do_no = p.do_no AND q.jenis IN (N'potongan', N'voucher')
                    AND ISNULL(q.product_code, N'') = ISNULL(p.product_code, N'')) THEN 1 ELSE 0 END AS ada) a
WHERE p.ton > 0
GROUP BY p.dist_code, DATEFROMPARTS(YEAR(p.do_date), MONTH(p.do_date), 1), ISNULL(p.segmen, N'RETAIL'), p.jenis,
         CASE WHEN p.jenis = N'produk' THEN N'' WHEN p.jenis = N'pakai_voucher' THEN N'Pemakaian voucher' ELSE ISNULL(p.promo, N'(tanpa nama)') END,
         ISNULL(p.product_code, N''), k.kg;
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

SELECT jenis, COUNT(*) AS baris, SUM(zak) AS zak, SUM(biaya) AS biaya FROM sementrack.v_promo_produk GROUP BY jenis;
SELECT COUNT(*) AS baris_pemesan, SUM(ton) AS ton FROM sementrack.v_os_do_pemesan;
