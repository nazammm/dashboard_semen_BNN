-- Kembaran PostgreSQL (preview) untuk docs/mssql/46_darat.sql
create table if not exists sementrack.darat_lama (
  prioritas int primary key, asal_pola text not null, zona_pola text not null, hari int not null, keterangan text
);
insert into sementrack.darat_lama (prioritas, asal_pola, zona_pola, hari, keterangan) values
  (10, 'ITP-CITEUREUP', 'Lampung', 2, 'Citeureup ke Lampung lewat Merak - Bakauheni'),
  (20, 'ITP-CITEUREUP', '%', 4, 'Citeureup ke Jambi / Bengkulu / Sumsel lewat Merak - Bakauheni'),
  (30, '%Terminal%', '%', 1, 'Terminal ke gudang di pulau yang sama'),
  (99, '%', '%', 2, 'Lainnya')
on conflict (prioritas) do nothing;
insert into sementrack.tabel_edit (id, urutan, grup, label, keterangan, objek, pk, kolom, filter, urut)
values ('darat_lama', 82, 'Master', 'Lama perjalanan darat ke gudang',
  'Berapa hari truk dari pabrik / terminal sampai gudang, per asal (Asal Pengiriman TIRO) dan zona tujuan. Pola boleh memakai % (mis. %Terminal%); prioritas terkecil yang cocok dipakai.',
  'sementrack.darat_lama', array['prioritas'],
  '[{"name":"prioritas","label":"Prioritas","tipe":"int","wajib":true},{"name":"asal_pola","label":"Asal (pola)","tipe":"text","wajib":true},{"name":"zona_pola","label":"Zona tujuan (pola)","tipe":"text","wajib":true},{"name":"hari","label":"Hari","tipe":"int","wajib":true},{"name":"keterangan","label":"Keterangan","tipe":"text"}]'::jsonb, '{}', 'prioritas')
on conflict (id) do update set label = excluded.label, keterangan = excluded.keterangan, kolom = excluded.kolom;

create or replace view sementrack.v_darat_jalan as
with h as (select (now() at time zone 'Asia/Jakarta')::date as hari_ini)
select split_part(b.distributor, ' - ', 1) as dist_code, b.distributor, b.asal_pengiriman as asal, b.nama_tujuan as tujuan, b.kota_tujuan as kota,
       b.kode_tujuan, b.zona_group, b.tanggal, b.order_no, b.sdo, b.nomor_truk, b.tipe_produk, round(b.ton, 3) as ton, l.hari,
       b.tanggal + l.hari as perkiraan_tiba, case when b.asal_pengiriman ilike '%Terminal%' then 'Terminal' else 'Pabrik' end as dari,
       (select max(x.tanggal) from sementrack.sellin_bnn x) as data_sampai
from sementrack.sellin_bnn b cross join h
cross join lateral (select d.hari from sementrack.darat_lama d
                    where b.asal_pengiriman like d.asal_pola and coalesce(b.zona_group, '') like d.zona_pola order by d.prioritas limit 1) l
where b.tipe_pesanan = 'Gudang' and b.tanggal >= h.hari_ini - 14 and b.tanggal + l.hari >= h.hari_ini
  and b.nama_tujuan !~* 'pelabuhan|port' and b.nama_tujuan !~* '^terminal';
