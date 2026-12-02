/* 37_tahun_berikut.sql — supaya tahun-tahun berikutnya tidak perlu mengubah kode (jalankan setelah 31). Aman dijalankan ulang.
   hari_libur  : libur nasional untuk hitungan hari kerja (Rekap Harian, target mingguan). Isi tahun baru di
                 Kelola Data → Tabel → Hari libur setelah SKB 3 Menteri terbit (biasanya September tahun sebelumnya).
                 Tahun yang belum diisi: hanya hari Minggu yang dihitung libur, web menampilkan peringatan.
   v_hari_libur: isi tabel untuk web. */
SET NOCOUNT ON;
GO
IF OBJECT_ID(N'sementrack.hari_libur', N'U') IS NULL
CREATE TABLE sementrack.hari_libur (
  tanggal date NOT NULL CONSTRAINT PK_hari_libur PRIMARY KEY,
  nama nvarchar(120) NULL
);
GO
MERGE sementrack.hari_libur AS t
USING (VALUES
  ('20260101', N'Tahun Baru'), ('20260116', N'Isra Mikraj'), ('20260217', N'Tahun Baru Imlek'), ('20260319', N'Nyepi'),
  ('20260321', N'Idulfitri'), ('20260322', N'Idulfitri'), ('20260403', N'Wafat Yesus Kristus'), ('20260405', N'Paskah'),
  ('20260501', N'Hari Buruh'), ('20260514', N'Kenaikan Yesus Kristus'), ('20260527', N'Iduladha'), ('20260531', N'Waisak'),
  ('20260601', N'Hari Lahir Pancasila'), ('20260616', N'Tahun Baru Islam'), ('20260817', N'Hari Kemerdekaan'),
  ('20260825', N'Maulid Nabi'), ('20261225', N'Natal'),
  ('20270101', N'Tahun Baru'), ('20270105', N'Isra Mikraj'), ('20270206', N'Tahun Baru Imlek'), ('20270308', N'Nyepi'),
  ('20270310', N'Idulfitri'), ('20270311', N'Idulfitri'), ('20270326', N'Wafat Yesus Kristus'), ('20270328', N'Paskah'),
  ('20270501', N'Hari Buruh'), ('20270506', N'Kenaikan Yesus Kristus'), ('20270517', N'Iduladha'), ('20270520', N'Waisak'),
  ('20270601', N'Hari Lahir Pancasila'), ('20270606', N'Tahun Baru Islam'), ('20270815', N'Maulid Nabi'),
  ('20270817', N'Hari Kemerdekaan'), ('20271225', N'Natal'), ('20271226', N'Natal')
) AS s (tanggal, nama)
ON t.tanggal = s.tanggal
WHEN NOT MATCHED THEN INSERT (tanggal, nama) VALUES (s.tanggal, s.nama);
GO
CREATE OR ALTER VIEW sementrack.v_hari_libur AS SELECT tanggal, nama FROM sementrack.hari_libur;
GO
MERGE sementrack.tabel_edit AS t
USING (SELECT N'hari_libur' AS id, 79 AS urutan, N'Master' AS grup, N'Hari libur nasional' AS label,
              N'Libur nasional untuk hitungan hari kerja (Rekap Harian). Tambahkan tahun baru setelah SKB 3 Menteri terbit; tanpa cuti bersama.' AS keterangan,
              N'sementrack.hari_libur' AS objek, N'["tanggal"]' AS pk,
              N'[{"name":"tanggal","label":"Tanggal (YYYY-MM-DD)","tipe":"text","wajib":true},{"name":"nama","label":"Nama libur","tipe":"text","wajib":false}]' AS kolom,
              N'[]' AS filter, N'tanggal DESC' AS urut) AS s
ON t.id = s.id
WHEN MATCHED THEN UPDATE SET urutan = s.urutan, grup = s.grup, label = s.label, keterangan = s.keterangan, objek = s.objek,
  pk = s.pk, kolom = s.kolom, filter = s.filter, urut = s.urut
WHEN NOT MATCHED THEN INSERT (id, urutan, grup, label, keterangan, objek, pk, kolom, filter, urut)
  VALUES (s.id, s.urutan, s.grup, s.label, s.keterangan, s.objek, s.pk, s.kolom, s.filter, s.urut);
GO
