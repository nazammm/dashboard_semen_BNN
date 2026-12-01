/* 33_kapal_riwayat.sql — riwayat pelayaran kapal per voyage (jalankan setelah 27). Aman dijalankan ulang.
   v_kapal_riwayat: satu baris per voyage yang sudah berangkat: rute, lama muat / berlayar / bongkar (hari),
   perkiraan tiba di jadwal vs tiba sebenarnya (telat_hari > 0 = terlambat), ton PO semen di jadwal itu. Voyage bukan semen (27_stok_erp_kapal.sql, kapal_voyage_produk) tidak dihitung.
   Riwayat bertambah setiap Nazam Auto Task menarik bagian Kapal (2 bulan terakhir); untuk mengisi riwayat lama,
   jalankan sekali "Ambil riwayat kapal 12 bulan" di aplikasi. */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW sementrack.v_kapal_riwayat AS
WITH po AS (
  SELECT p.schedule_code, SUM(p.ton) AS ton
  FROM sementrack.kapal_po p
  WHERE p.ton > 0 AND ISNULL(p.status, N'') NOT LIKE N'%Cancel%' AND ISNULL(p.status, N'') NOT LIKE N'%Reject%'
  GROUP BY p.schedule_code
)
SELECT v.voyage_code, v.dist_code, ISNULL(dn.dist_code, v.dist_code) AS kode, ISNULL(rg.region, N'Tanpa region') AS region,
       v.kapal, v.muatan, v.port_asal, v.port_tujuan, v.schedule_code,
       v.sandar, v.berangkat, v.tiba, v.selesai_bongkar, j.est_tiba,
       CASE WHEN v.berangkat >= v.sandar THEN DATEDIFF(day, v.sandar, v.berangkat) END AS hari_muat,
       CASE WHEN v.tiba >= v.berangkat THEN DATEDIFF(day, v.berangkat, v.tiba) END AS hari_layar,
       CASE WHEN v.selesai_bongkar >= v.tiba THEN DATEDIFF(day, v.tiba, v.selesai_bongkar) END AS hari_bongkar,
       CASE WHEN v.tiba IS NOT NULL AND j.est_tiba IS NOT NULL THEN DATEDIFF(day, j.est_tiba, v.tiba) END AS telat_hari,
       COALESCE(po.ton, vp.ton) AS ton,
       CASE WHEN v.selesai_bongkar IS NOT NULL OR j.status LIKE N'%selesai%' THEN 1 ELSE 0 END AS selesai
FROM sementrack.kapal_voyage v
LEFT JOIN sementrack.kapal_jadwal j ON j.schedule_code = v.schedule_code
LEFT JOIN po ON po.schedule_code = v.schedule_code
LEFT JOIN sementrack.kapal_voyage_produk vp ON vp.voyage_code = v.voyage_code
OUTER APPLY (SELECT TOP (1) d.dist_code FROM dbo.distributor d WHERE d.kode_erp = v.dist_code ORDER BY d.dist_code) dn
OUTER APPLY (SELECT TOP (1) sd.region FROM sementrack.stock_gudang g JOIN sementrack.stock_daerah sd ON sd.daerah = g.daerah
             WHERE g.dist_code = v.dist_code ORDER BY sd.urutan) rg
WHERE v.berangkat IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM sementrack.kapal_voyage_produk vp WHERE vp.voyage_code = v.voyage_code AND vp.semen = 0);   -- bukan semen (mis. GRC) tidak dihitung
GO
