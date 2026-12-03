/* 47_kapal_status.sql — tahap kapal yang lebih jujur + daftar kapal yang statusnya perlu diperbarui. Jalankan setelah 27. Aman diulang.
   Status voyage / jadwal di ERP Logistic sering terlambat diperbarui, sedangkan GRR lebih cepat mengikuti kenyataan.
   - v_kapal_erp: v_kapal lama (tahap persis dari ERP Logistic).
   - v_kapal: sama, tetapi
       * semen sudah diterima penuh (ton belum diterima = 0)            -> f_selesai ("Selesai bongkar")
       * perkiraan tiba sudah lewat > 7 hari, belum tercatat tiba        -> e_bongkar (dianggap sudah tiba)
       * tanpa PO di ERP (ton dari muatan Voyage Detail, tidak ada GRR), tiba > 7 hari -> f_selesai, belum diterima 0
     dan kolom tambahan: tahap_erp (tahap asli), perlu_update (alasan status kapal perlu diperbarui admin logistik). */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW sementrack.v_kapal_erp AS
WITH po AS (
  SELECT p.dist_code, p.schedule_code, MAX(p.kapal) AS kapal_po, MAX(p.etd) AS etd,
         SUM(p.ton) AS ton, SUM(p.ton_grr) AS ton_grr, SUM(p.ton_os) AS ton_os, COUNT(DISTINCT p.po_code) AS jumlah_po
  FROM sementrack.kapal_po p
  WHERE p.ton > 0 AND p.schedule_code LIKE N'S%' AND ISNULL(p.status, N'') NOT LIKE N'%Cancel%' AND ISNULL(p.status, N'') NOT LIKE N'%Reject%'
  GROUP BY p.dist_code, p.schedule_code
), vy AS (
  SELECT v.*, ROW_NUMBER() OVER (PARTITION BY v.schedule_code ORDER BY v.sandar DESC, v.voyage_code DESC) AS n
  FROM sementrack.kapal_voyage v WHERE v.schedule_code IS NOT NULL
), kode AS (
  SELECT schedule_code FROM sementrack.kapal_jadwal UNION SELECT schedule_code FROM vy WHERE n = 1 UNION SELECT schedule_code FROM po
), layar AS (   -- rata-rata lama berlayar per distributor (untuk perkiraan tiba kapal yang sedang berlayar)
  SELECT dist_code, AVG(CAST(DATEDIFF(day, berangkat, tiba) AS decimal(10,2))) AS hari
  FROM sementrack.kapal_voyage WHERE berangkat IS NOT NULL AND tiba IS NOT NULL AND tiba >= berangkat GROUP BY dist_code
), x AS (
  SELECT k.schedule_code, COALESCE(vy.dist_code, j.dist_code, po.dist_code) AS dist_code,
         vy.voyage_code, COALESCE(vy.kapal, j.kapal, po.kapal_po) AS kapal, vy.muatan,
         COALESCE(vy.port_asal, j.port_asal) AS port_asal, COALESCE(vy.port_tujuan, j.port_tujuan) AS port_tujuan,
         j.est_muat, COALESCE(j.est_berangkat, po.etd) AS est_berangkat, j.est_tiba, j.status AS status_jadwal,
         vy.sandar, vy.berangkat, vy.tiba, vy.selesai_bongkar,
         -- ton: PO ke prinsipal; kalau PO tidak tertarik, muatan dari Voyage Detail (belum diterima = sampai selesai bongkar)
         COALESCE(po.ton, vp.ton) AS ton, po.ton_grr,
         COALESCE(po.ton_os, CASE WHEN vy.selesai_bongkar IS NULL THEN vp.ton ELSE 0 END) AS ton_os, po.jumlah_po, vp.semen
  FROM kode k
  LEFT JOIN sementrack.kapal_jadwal j ON j.schedule_code = k.schedule_code
  LEFT JOIN vy ON vy.schedule_code = k.schedule_code AND vy.n = 1
  LEFT JOIN po ON po.schedule_code = k.schedule_code
  LEFT JOIN sementrack.kapal_voyage_produk vp ON vp.voyage_code = vy.voyage_code
)
SELECT x.dist_code, ISNULL(dn.dist_code, x.dist_code) AS kode, ISNULL(dn.dist_name, x.dist_code) AS nama, ISNULL(rg.region, N'Tanpa region') AS region,
       x.schedule_code, x.voyage_code, x.kapal, x.muatan, x.port_asal, x.port_tujuan,
       x.est_muat, x.est_berangkat, x.est_tiba, x.status_jadwal, x.sandar, x.berangkat, x.tiba, x.selesai_bongkar,
       CASE WHEN x.tiba IS NOT NULL THEN x.tiba
            WHEN x.berangkat IS NOT NULL THEN COALESCE(CASE WHEN x.est_tiba >= x.berangkat THEN x.est_tiba END,
                                                        DATEADD(day, CAST(ROUND(ISNULL(l.hari, 5), 0) AS int), x.berangkat))
            ELSE x.est_tiba END AS perkiraan_tiba,
       CASE WHEN x.selesai_bongkar IS NOT NULL OR x.status_jadwal LIKE N'%Selesai%' THEN N'f_selesai'
            WHEN x.tiba IS NOT NULL THEN N'e_bongkar'
            WHEN x.berangkat IS NOT NULL OR x.status_jadwal LIKE N'%Depart%' THEN N'd_berlayar'
            WHEN x.sandar IS NOT NULL OR x.status_jadwal LIKE N'%Loading%' THEN N'c_muat'
            ELSE N'b_terjadwal' END AS tahap,
       x.ton, x.ton_grr, x.ton_os, ISNULL(x.jumlah_po, 0) AS jumlah_po
FROM x
LEFT JOIN layar l ON l.dist_code = x.dist_code
OUTER APPLY (SELECT TOP (1) d.dist_code, d.dist_name FROM dbo.distributor d WHERE d.kode_erp = x.dist_code ORDER BY d.dist_code) dn
OUTER APPLY (SELECT TOP (1) sd.region FROM sementrack.stock_gudang g JOIN sementrack.stock_daerah sd ON sd.daerah = g.daerah
             WHERE g.dist_code = x.dist_code ORDER BY sd.urutan) rg
WHERE x.dist_code IS NOT NULL
  -- semen saja: muatan voyage semen, atau belum diketahui tapi ada PO semen di jadwal itu
  AND (x.semen = 1 OR (x.semen IS NULL AND ISNULL(x.jumlah_po, 0) > 0))
  AND (ISNULL(x.ton_os, 0) > 0 OR (x.selesai_bongkar IS NULL AND ISNULL(x.status_jadwal, N'') NOT LIKE N'%Selesai%'
       AND ISNULL(x.tiba, x.est_tiba) >= DATEADD(day, -45, CAST(SWITCHOFFSET(SYSDATETIMEOFFSET(), '+07:00') AS date))));
GO
CREATE OR ALTER VIEW sementrack.v_kapal AS
WITH h AS (SELECT CAST(SWITCHOFFSET(SYSDATETIMEOFFSET(), '+07:00') AS date) AS hari_ini)
SELECT k.dist_code, k.kode, k.nama, k.region, k.schedule_code, k.voyage_code, k.kapal, k.muatan, k.port_asal, k.port_tujuan,
       k.est_muat, k.est_berangkat, k.est_tiba, k.status_jadwal, k.sandar, k.berangkat, k.tiba, k.selesai_bongkar, k.perkiraan_tiba,
       CASE WHEN k.tahap <> N'f_selesai' AND ISNULL(k.ton, 0) > 0 AND ISNULL(k.ton_os, 0) <= 0.5 THEN N'f_selesai'
            WHEN k.tahap = N'e_bongkar' AND ISNULL(k.jumlah_po, 0) = 0 AND k.tiba < DATEADD(day, -7, h.hari_ini) THEN N'f_selesai'
            WHEN k.tahap IN (N'b_terjadwal', N'c_muat', N'd_berlayar') AND k.perkiraan_tiba < DATEADD(day, -7, h.hari_ini) THEN N'e_bongkar'
            ELSE k.tahap END AS tahap,
       k.ton, k.ton_grr,
       CASE WHEN ISNULL(k.jumlah_po, 0) = 0 AND k.tiba < DATEADD(day, -7, h.hari_ini) THEN 0 ELSE k.ton_os END AS ton_os, k.jumlah_po, k.tahap AS tahap_erp,
       CASE WHEN k.tahap <> N'f_selesai' AND ISNULL(k.ton, 0) > 0 AND ISNULL(k.ton_os, 0) <= 0.5 AND k.tahap IN (N'b_terjadwal', N'c_muat', N'd_berlayar')
                 AND k.perkiraan_tiba >= h.hari_ini THEN N'GRR penuh sebelum perkiraan tiba'
            WHEN k.tahap <> N'f_selesai' AND ISNULL(k.ton, 0) > 0 AND ISNULL(k.ton_os, 0) <= 0.5 THEN N'Sudah diterima gudang, status ERP belum selesai bongkar'
            WHEN k.tahap = N'd_berlayar' AND k.perkiraan_tiba < DATEADD(day, -3, h.hari_ini)
                 THEN CONCAT(N'Berlayar, perkiraan tiba lewat ', DATEDIFF(day, k.perkiraan_tiba, h.hari_ini), N' hari')
            WHEN k.tahap = N'b_terjadwal' AND k.est_muat < DATEADD(day, -2, h.hari_ini)
                 THEN CONCAT(N'Masih terjadwal, rencana muat lewat ', DATEDIFF(day, k.est_muat, h.hari_ini), N' hari')
            WHEN k.tahap = N'c_muat' AND k.est_berangkat < DATEADD(day, -3, h.hari_ini)
                 THEN CONCAT(N'Masih muat, rencana berangkat lewat ', DATEDIFF(day, k.est_berangkat, h.hari_ini), N' hari')
            WHEN k.tahap = N'e_bongkar' AND k.tiba < DATEADD(day, -10, h.hari_ini)
                 THEN CONCAT(N'Bongkar sudah ', DATEDIFF(day, k.tiba, h.hari_ini), N' hari, belum selesai', CASE WHEN ISNULL(k.jumlah_po, 0) = 0 THEN N' (tanpa PO di ERP, dianggap sudah diterima)' ELSE N'' END)
            WHEN ISNULL(k.ton_grr, 0) > 0.5 AND k.tahap IN (N'b_terjadwal', N'c_muat', N'd_berlayar') AND k.perkiraan_tiba >= h.hari_ini
                 THEN N'Sebagian sudah GRR sebelum tiba' END AS perlu_update
FROM sementrack.v_kapal_erp k CROSS JOIN h;
GO
SELECT tahap_erp, tahap, COUNT(*) AS kapal, SUM(ton_os) AS ton_belum_diterima FROM sementrack.v_kapal GROUP BY tahap_erp, tahap ORDER BY tahap_erp, tahap;
SELECT perlu_update, COUNT(*) AS kapal FROM sementrack.v_kapal WHERE perlu_update IS NOT NULL GROUP BY perlu_update;
