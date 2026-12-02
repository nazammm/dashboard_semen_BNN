/* 40_excel.sql — data untuk Excel yang di-refresh langsung dari web (Power Query → /api/excel/...). Aman dijalankan ulang.
   v_excel_sellout: sell out per bulan dengan nama baris (daerah, distributor / subdist), tipe semen, ton, dan TA. */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW sementrack.v_excel_sellout AS
SELECT p.region, p.nama, p.jenis, p.urutan, x.tahun, x.bulan, x.tipe, SUM(x.ton) AS ton, SUM(x.ta) AS ta
FROM (
  SELECT m.peta_id, m.tahun, m.bulan, m.tipe, m.ton, CAST(NULL AS decimal(20,6)) AS ta FROM sementrack.v_sellout_bnn_monthly m
  UNION ALL
  SELECT t.peta_id, t.tahun, t.bulan, t.tipe, CAST(NULL AS decimal(20,6)), t.ta FROM sementrack.v_sellout_bnn_ta t
) x
JOIN sementrack.v_sellout_bnn_peta p ON p.id = x.peta_id
GROUP BY p.region, p.nama, p.jenis, p.urutan, x.tahun, x.bulan, x.tipe;
GO
SELECT TOP (10) * FROM sementrack.v_excel_sellout ORDER BY tahun DESC, bulan DESC, urutan;
