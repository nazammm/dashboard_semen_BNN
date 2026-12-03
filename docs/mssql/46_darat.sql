/* 46_darat.sql — semen di jalan darat menuju gudang distributor. Jalankan setelah 02 (Sell In) dan 31 (peta). Aman diulang.
   - darat_lama: lama perjalanan truk (hari) per asal x zona tujuan, bisa diubah di Kelola Data -> Tabel. Pola memakai LIKE (%).
     Baris dengan prioritas terkecil yang cocok dipakai.
   - v_darat_jalan: kiriman Sell In TIRO tipe Gudang lewat darat (bukan ke pelabuhan, bukan ambil di terminal) yang menurut
     lama perjalanannya belum sampai: tanggal kirim + hari >= hari ini (WIB). Satu baris = satu pengiriman (SDO / truk).
     Ini perkiraan: data penerimaan gudang per truk belum ada. */
SET NOCOUNT ON;
GO
IF OBJECT_ID(N'sementrack.darat_lama', N'U') IS NULL
BEGIN
  CREATE TABLE sementrack.darat_lama (
    prioritas int NOT NULL CONSTRAINT PK_darat_lama PRIMARY KEY,
    asal_pola nvarchar(200) NOT NULL, zona_pola nvarchar(200) NOT NULL, hari int NOT NULL,
    keterangan nvarchar(400) NULL
  );
  INSERT INTO sementrack.darat_lama (prioritas, asal_pola, zona_pola, hari, keterangan) VALUES
    (10, N'ITP-CITEUREUP', N'Lampung', 2, N'Citeureup ke Lampung lewat Merak - Bakauheni'),
    (20, N'ITP-CITEUREUP', N'%', 4, N'Citeureup ke Jambi / Bengkulu / Sumsel lewat Merak - Bakauheni'),
    (30, N'%Terminal%', N'%', 1, N'Terminal ke gudang di pulau yang sama'),
    (99, N'%', N'%', 2, N'Lainnya');
END
GO
MERGE sementrack.tabel_edit AS t
USING (SELECT N'darat_lama' AS id, 82 AS urutan, N'Master' AS grup, N'Lama perjalanan darat ke gudang' AS label,
              N'Berapa hari truk dari pabrik / terminal sampai gudang, per asal (Asal Pengiriman TIRO) dan zona tujuan. Dipakai untuk menghitung semen di jalan darat. Pola boleh memakai % (mis. %Terminal%); prioritas terkecil yang cocok dipakai.' AS keterangan,
              N'sementrack.darat_lama' AS objek, N'["prioritas"]' AS pk,
              N'[{"name":"prioritas","label":"Prioritas","tipe":"int","wajib":true},{"name":"asal_pola","label":"Asal (pola)","tipe":"text","wajib":true},{"name":"zona_pola","label":"Zona tujuan (pola)","tipe":"text","wajib":true},{"name":"hari","label":"Hari","tipe":"int","wajib":true},{"name":"keterangan","label":"Keterangan","tipe":"text"}]' AS kolom,
              N'[]' AS filter, N'prioritas' AS urut) AS s
ON t.id = s.id
WHEN MATCHED THEN UPDATE SET urutan = s.urutan, grup = s.grup, label = s.label, keterangan = s.keterangan, objek = s.objek, pk = s.pk, kolom = s.kolom, filter = s.filter, urut = s.urut
WHEN NOT MATCHED THEN INSERT (id, urutan, grup, label, keterangan, objek, pk, kolom, filter, urut)
  VALUES (s.id, s.urutan, s.grup, s.label, s.keterangan, s.objek, s.pk, s.kolom, s.filter, s.urut);
GO
CREATE OR ALTER VIEW sementrack.v_darat_jalan AS
WITH h AS (SELECT CAST(SWITCHOFFSET(SYSDATETIMEOFFSET(), '+07:00') AS date) AS hari_ini)
SELECT LEFT(b.distributor, CHARINDEX(N' - ', b.distributor + N' - ') - 1) AS dist_code, b.distributor, b.asal_pengiriman AS asal,
       b.nama_tujuan AS tujuan, b.kota_tujuan AS kota, b.kode_tujuan, b.zona_group, b.tanggal, b.order_no, b.sdo, b.nomor_truk, b.tipe_produk,
       CAST(b.ton AS decimal(20,3)) AS ton, l.hari, DATEADD(day, l.hari, b.tanggal) AS perkiraan_tiba,
       CASE WHEN b.asal_pengiriman LIKE N'%Terminal%' THEN N'Terminal' ELSE N'Pabrik' END AS dari,
       (SELECT MAX(x.tanggal) FROM sementrack.sellin_bnn x) AS data_sampai
FROM sementrack.sellin_bnn b
CROSS JOIN h
CROSS APPLY (SELECT TOP (1) d.hari FROM sementrack.darat_lama d
             WHERE b.asal_pengiriman LIKE d.asal_pola AND ISNULL(b.zona_group, N'') LIKE d.zona_pola ORDER BY d.prioritas) l
WHERE b.tipe_pesanan = N'Gudang'
  AND b.tanggal >= DATEADD(day, -14, h.hari_ini)
  AND DATEADD(day, l.hari, b.tanggal) >= h.hari_ini
  AND b.nama_tujuan NOT LIKE N'%pelabuhan%' AND b.nama_tujuan NOT LIKE N'%port%'
  AND b.nama_tujuan NOT LIKE N'Terminal%';     -- ambil sendiri di terminal (loco), tujuan akhirnya tidak diketahui
GO
SELECT COUNT(*) AS kiriman_di_jalan, SUM(ton) AS ton FROM sementrack.v_darat_jalan;
