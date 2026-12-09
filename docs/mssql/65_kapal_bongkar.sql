/* 65_kapal_bongkar.sql — barang di kapal dihitung dari muatan dan bongkaran voyage. Jalankan setelah 27, 33, 45, 47. Aman diulang.
   Cek di ERP Logistic (Des 2026):
   - GRR kapal = "GRR PELABUHAN" di pelabuhan MUAT (Tanjung Priok, Sunda Kelapa, Marunda, Belawan), bukan di gudang tujuan.
     PO "sudah GRR" = semen sudah masuk pelabuhan muat; "OS GRR" = belum masuk pelabuhan (masih di pabrik).
   - Satu voyage bisa memuat semen dari beberapa jadwal (mis. jadwal subdist ikut kapal distributor induk), sedangkan voyage
     hanya mencatat satu kode jadwal. Jadi isi kapal diambil dari muatan di Voyage Detail, bukan dari PO per jadwal.
   - Semen diterima gudang tujuan = tabel mutasi di Voyage Detail (per truk: tanggal mutasi, SJ full, bagus). Status ERP
     "Closing Bongkaran" sering terlambat diisi walaupun mutasi sudah penuh.
   Isi:
   - kapal_voyage_bongkar       : per voyage: ton semen dibongkar ke gudang, ton rusak, tanggal bongkar awal / akhir, jumlah truk
   - kapal_bongkar_simpan       : dari @p_voyage yang sama dengan kapal_simpan (kolom 18 dst., Nazam Auto Task 2026.12.09.3)
   - v_kapal_erp / v_kapal      : dibuat ulang. ton = muatan semen kapal; ton_kapal = semen masih di kapal (belum dibongkar);
                                  ton_os = ton_kapal (nama lama, dipakai halaman lain); ton_po / ton_grr / ton_po_os = PO jadwal itu.
   - v_kapal_riwayat            : ton = muatan voyage (sebelumnya PO jadwal). */
SET NOCOUNT ON;
GO
IF OBJECT_ID(N'sementrack.kapal_voyage_bongkar', N'U') IS NULL
CREATE TABLE sementrack.kapal_voyage_bongkar (
  voyage_code nvarchar(30) NOT NULL CONSTRAINT PK_kapal_voyage_bongkar PRIMARY KEY,
  ton_bongkar decimal(18,3) NULL,        -- semen dibongkar ke gudang tujuan (SJ full)
  ton_rusak decimal(18,3) NULL,          -- SJ full dikurangi bagus
  bongkar_awal date NULL,
  bongkar_akhir date NULL,
  truk int NULL,
  diambil datetime2(0) NOT NULL CONSTRAINT DF_kapal_voyage_bongkar_diambil DEFAULT (SYSDATETIME())
);
GO
/* @p_voyage: baris voyage kapal_simpan; dipakai kolom 0 (voyage_code), 18 ton_bongkar, 19 ton_rusak, 20 bongkar_awal,
   21 bongkar_akhir, 22 truk. Baris tanpa kolom 18 (Auto Task lama, atau detail tidak terbaca) dilewati. */
CREATE OR ALTER PROCEDURE sementrack.kapal_bongkar_simpan @p_voyage nvarchar(max)
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  IF ISJSON(ISNULL(@p_voyage, N'[]')) = 0 THROW 52028, N'Data voyage tidak terbaca', 1;
  SELECT UPPER(TRIM(JSON_VALUE(r.[value], '$[0]'))) AS voyage_code,
         TRY_CONVERT(decimal(18,3), NULLIF(JSON_VALUE(r.[value], '$[18]'), N'')) AS ton_bongkar,
         TRY_CONVERT(decimal(18,3), NULLIF(JSON_VALUE(r.[value], '$[19]'), N'')) AS ton_rusak,
         TRY_CONVERT(date, NULLIF(JSON_VALUE(r.[value], '$[20]'), N''), 23) AS bongkar_awal,
         TRY_CONVERT(date, NULLIF(JSON_VALUE(r.[value], '$[21]'), N''), 23) AS bongkar_akhir,
         TRY_CONVERT(int, NULLIF(JSON_VALUE(r.[value], '$[22]'), N'')) AS truk,
         JSON_VALUE(r.[value], '$[18]') AS ada
  INTO #b FROM OPENJSON(ISNULL(@p_voyage, N'[]')) r;
  -- kolom 18 ada (boleh kosong = belum dibongkar); baris lama tanpa kolom itu dilewati
  DELETE FROM #b WHERE ISNULL(voyage_code, N'') = N'' OR ada IS NULL;
  ;WITH d AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY voyage_code ORDER BY ISNULL(ton_bongkar, 0) DESC) AS n FROM #b) DELETE FROM d WHERE n > 1;
  MERGE sementrack.kapal_voyage_bongkar AS t
  USING #b AS s ON t.voyage_code = s.voyage_code
  WHEN MATCHED THEN UPDATE SET ton_bongkar = s.ton_bongkar, ton_rusak = s.ton_rusak, bongkar_awal = s.bongkar_awal,
       bongkar_akhir = s.bongkar_akhir, truk = s.truk, diambil = SYSDATETIME()
  WHEN NOT MATCHED THEN INSERT (voyage_code, ton_bongkar, ton_rusak, bongkar_awal, bongkar_akhir, truk)
       VALUES (s.voyage_code, s.ton_bongkar, s.ton_rusak, s.bongkar_awal, s.bongkar_akhir, s.truk);
  SELECT @@ROWCOUNT AS bongkar_saved;
END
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
         vp.ton AS ton_muat, vp.semen, bk.ton_bongkar, bk.ton_rusak, bk.bongkar_awal, bk.bongkar_akhir,
         po.ton AS ton_po, po.ton_grr, po.ton_os AS ton_po_os, po.jumlah_po
  FROM kode k
  LEFT JOIN sementrack.kapal_jadwal j ON j.schedule_code = k.schedule_code
  LEFT JOIN vy ON vy.schedule_code = k.schedule_code AND vy.n = 1
  LEFT JOIN po ON po.schedule_code = k.schedule_code
  LEFT JOIN sementrack.kapal_voyage_produk vp ON vp.voyage_code = vy.voyage_code
  LEFT JOIN sementrack.kapal_voyage_bongkar bk ON bk.voyage_code = vy.voyage_code
), t AS (
  SELECT x.*,
         CASE WHEN x.selesai_bongkar IS NOT NULL OR x.status_jadwal LIKE N'%Selesai%'
                   OR (x.ton_muat > 0 AND ISNULL(x.ton_bongkar, 0) >= x.ton_muat * 0.99) THEN N'f_selesai'
              WHEN x.tiba IS NOT NULL OR ISNULL(x.ton_bongkar, 0) > 0 THEN N'e_bongkar'
              WHEN x.berangkat IS NOT NULL OR x.status_jadwal LIKE N'%Depart%' THEN N'd_berlayar'
              WHEN x.sandar IS NOT NULL OR x.status_jadwal LIKE N'%Loading%' THEN N'c_muat'
              ELSE N'b_terjadwal' END AS tahap
  FROM x
)
SELECT t.dist_code, ISNULL(dn.dist_code, t.dist_code) AS kode, ISNULL(dn.dist_name, t.dist_code) AS nama, ISNULL(rg.region, N'Tanpa region') AS region,
       t.schedule_code, t.voyage_code, t.kapal, t.muatan, t.port_asal, t.port_tujuan,
       t.est_muat, t.est_berangkat, t.est_tiba, t.status_jadwal, t.sandar, t.berangkat, t.tiba, t.selesai_bongkar,
       CASE WHEN t.tiba IS NOT NULL THEN t.tiba
            WHEN t.berangkat IS NOT NULL THEN COALESCE(CASE WHEN t.est_tiba >= t.berangkat THEN t.est_tiba END,
                                                        DATEADD(day, CAST(ROUND(ISNULL(l.hari, 5), 0) AS int), t.berangkat))
            ELSE t.est_tiba END AS perkiraan_tiba,
       t.tahap,
       -- ton = muatan semen kapal (Voyage Detail); jadwal tanpa voyage: rencana dari PO
       COALESCE(t.ton_muat, t.ton_po) AS ton, t.ton_muat, t.ton_bongkar, t.ton_rusak, t.bongkar_awal, t.bongkar_akhir,
       -- semen yang masih di kapal (dimuat, belum dibongkar ke gudang)
       CASE WHEN t.tahap = N'f_selesai' THEN 0
            WHEN t.voyage_code IS NOT NULL AND t.ton_muat IS NOT NULL THEN CASE WHEN t.ton_muat > ISNULL(t.ton_bongkar, 0) THEN t.ton_muat - ISNULL(t.ton_bongkar, 0) ELSE 0 END
            WHEN t.voyage_code IS NOT NULL AND t.tahap IN (N'd_berlayar', N'e_bongkar') THEN t.ton_po   -- muatan belum terbaca: pakai PO
            END AS ton_kapal,
       t.ton_po, t.ton_grr, t.ton_po_os, ISNULL(t.jumlah_po, 0) AS jumlah_po
FROM t
LEFT JOIN layar l ON l.dist_code = t.dist_code
OUTER APPLY (SELECT TOP (1) d.dist_code, d.dist_name FROM dbo.distributor d WHERE d.kode_erp = t.dist_code ORDER BY d.dist_code) dn
OUTER APPLY (SELECT TOP (1) sd.region FROM sementrack.stock_gudang g JOIN sementrack.stock_daerah sd ON sd.daerah = g.daerah
             WHERE g.dist_code = t.dist_code ORDER BY sd.urutan) rg
WHERE t.dist_code IS NOT NULL
  -- semen saja: muatan voyage semen, atau muatan belum diketahui tapi ada PO semen di jadwal itu
  AND (t.semen = 1 OR (t.semen IS NULL AND ISNULL(t.jumlah_po, 0) > 0))
  AND (
    -- voyage: belum selesai, atau selesai dalam 14 hari terakhir
    (t.voyage_code IS NOT NULL AND (t.tahap <> N'f_selesai'
       OR COALESCE(t.bongkar_akhir, t.selesai_bongkar, t.tiba) >= DATEADD(day, -14, CAST(SWITCHOFFSET(SYSDATETIMEOFFSET(), '+07:00') AS date))))
    -- jadwal tanpa voyage: PO masih ada sisa, atau rencana berangkat 30 hari terakhir / ke depan
    OR (t.voyage_code IS NULL AND t.tahap <> N'f_selesai' AND (ISNULL(t.ton_po_os, 0) > 0
       OR ISNULL(t.est_berangkat, t.est_muat) >= DATEADD(day, -30, CAST(SWITCHOFFSET(SYSDATETIMEOFFSET(), '+07:00') AS date)))));
GO
CREATE OR ALTER VIEW sementrack.v_kapal AS
WITH h AS (SELECT CAST(SWITCHOFFSET(SYSDATETIMEOFFSET(), '+07:00') AS date) AS hari_ini), k AS (
  SELECT k.*, CASE WHEN k.voyage_code IS NOT NULL AND k.tahap IN (N'c_muat', N'd_berlayar') AND k.perkiraan_tiba < DATEADD(day, -7, h.hari_ini)
                   THEN N'e_bongkar' ELSE k.tahap END AS tahap_web, h.hari_ini
  FROM sementrack.v_kapal_erp k CROSS JOIN h
)
SELECT k.dist_code, k.kode, k.nama, k.region, k.schedule_code, k.voyage_code, k.kapal, k.muatan, k.port_asal, k.port_tujuan,
       k.est_muat, k.est_berangkat, k.est_tiba, k.status_jadwal, k.sandar, k.berangkat, k.tiba, k.selesai_bongkar, k.perkiraan_tiba,
       k.tahap_web AS tahap, k.ton, k.ton_muat, k.ton_bongkar, k.ton_rusak, k.bongkar_awal, k.bongkar_akhir,
       k.ton_kapal, k.ton_kapal AS ton_os, k.ton_po, k.ton_grr, k.ton_po_os, k.jumlah_po, k.tahap AS tahap_erp,
       CASE WHEN k.tahap = N'f_selesai' AND k.selesai_bongkar IS NULL AND ISNULL(k.status_jadwal, N'') NOT LIKE N'%Selesai%' AND k.voyage_code IS NOT NULL
                 THEN N'Semua semen sudah dibongkar ke gudang, closing bongkaran belum diisi'
            WHEN k.tahap = N'e_bongkar' AND k.tiba IS NOT NULL AND ISNULL(k.ton_bongkar, 0) = 0 AND k.tiba < DATEADD(day, -3, k.hari_ini)
                 THEN CONCAT(N'Tiba ', DATEDIFF(day, k.tiba, k.hari_ini), N' hari, belum ada mutasi bongkar')
            WHEN k.tahap = N'e_bongkar' AND k.tiba < DATEADD(day, -10, k.hari_ini)
                 THEN CONCAT(N'Bongkar sudah ', DATEDIFF(day, k.tiba, k.hari_ini), N' hari, belum selesai')
            WHEN k.tahap_web = N'e_bongkar' AND k.tahap <> N'e_bongkar'
                 THEN CONCAT(N'Perkiraan tiba lewat ', DATEDIFF(day, k.perkiraan_tiba, k.hari_ini), N' hari, belum tercatat tiba')
            WHEN k.tahap = N'd_berlayar' AND k.perkiraan_tiba < DATEADD(day, -3, k.hari_ini)
                 THEN CONCAT(N'Berlayar, perkiraan tiba lewat ', DATEDIFF(day, k.perkiraan_tiba, k.hari_ini), N' hari')
            WHEN k.tahap = N'c_muat' AND k.est_berangkat < DATEADD(day, -3, k.hari_ini)
                 THEN CONCAT(N'Masih muat, rencana berangkat lewat ', DATEDIFF(day, k.est_berangkat, k.hari_ini), N' hari') END AS perlu_update
FROM k;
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
       v.sandar, v.berangkat, v.tiba, COALESCE(v.selesai_bongkar, CASE WHEN vp.ton > 0 AND bk.ton_bongkar >= vp.ton * 0.99 THEN bk.bongkar_akhir END) AS selesai_bongkar,
       j.est_tiba,
       CASE WHEN v.berangkat >= v.sandar THEN DATEDIFF(day, v.sandar, v.berangkat) END AS hari_muat,
       CASE WHEN v.tiba >= v.berangkat THEN DATEDIFF(day, v.berangkat, v.tiba) END AS hari_layar,
       CASE WHEN COALESCE(v.selesai_bongkar, CASE WHEN vp.ton > 0 AND bk.ton_bongkar >= vp.ton * 0.99 THEN bk.bongkar_akhir END) >= v.tiba
            THEN DATEDIFF(day, v.tiba, COALESCE(v.selesai_bongkar, CASE WHEN vp.ton > 0 AND bk.ton_bongkar >= vp.ton * 0.99 THEN bk.bongkar_akhir END)) END AS hari_bongkar,
       CASE WHEN v.tiba IS NOT NULL AND j.est_tiba IS NOT NULL THEN DATEDIFF(day, j.est_tiba, v.tiba) END AS telat_hari,
       COALESCE(vp.ton, po.ton) AS ton,
       CASE WHEN v.selesai_bongkar IS NOT NULL OR j.status LIKE N'%selesai%' OR (vp.ton > 0 AND bk.ton_bongkar >= vp.ton * 0.99) THEN 1 ELSE 0 END AS selesai
FROM sementrack.kapal_voyage v
LEFT JOIN sementrack.kapal_jadwal j ON j.schedule_code = v.schedule_code
LEFT JOIN po ON po.schedule_code = v.schedule_code
LEFT JOIN sementrack.kapal_voyage_produk vp ON vp.voyage_code = v.voyage_code
LEFT JOIN sementrack.kapal_voyage_bongkar bk ON bk.voyage_code = v.voyage_code
OUTER APPLY (SELECT TOP (1) d.dist_code FROM dbo.distributor d WHERE d.kode_erp = v.dist_code ORDER BY d.dist_code) dn
OUTER APPLY (SELECT TOP (1) sd.region FROM sementrack.stock_gudang g JOIN sementrack.stock_daerah sd ON sd.daerah = g.daerah
             WHERE g.dist_code = v.dist_code ORDER BY sd.urutan) rg
WHERE v.berangkat IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM sementrack.kapal_voyage_produk vp WHERE vp.voyage_code = v.voyage_code AND vp.semen = 0);   -- bukan semen tidak dihitung
GO
-- cek: per tahap, ton semen masih di kapal dan PO yang belum masuk pelabuhan
SELECT tahap, COUNT(*) AS jadwal, SUM(CASE WHEN voyage_code IS NOT NULL THEN 1 ELSE 0 END) AS voyage,
       SUM(ton_muat) AS ton_muat, SUM(ton_bongkar) AS ton_bongkar, SUM(ton_kapal) AS ton_di_kapal, SUM(ton_po_os) AS ton_po_belum_pelabuhan
FROM sementrack.v_kapal GROUP BY tahap ORDER BY tahap;
SELECT perlu_update, COUNT(*) AS kapal FROM sementrack.v_kapal WHERE perlu_update IS NOT NULL GROUP BY perlu_update;
SELECT COUNT(*) AS voyage_ada_bongkar, SUM(ton_bongkar) AS ton_bongkar FROM sementrack.kapal_voyage_bongkar;
