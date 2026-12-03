-- Kembaran PostgreSQL (preview) untuk docs/mssql/42_rekap_do.sql
alter table sementrack.kelola_log drop constraint if exists kelola_log_dataset_check;
alter table sementrack.kelola_log add constraint kelola_log_dataset_check
  check (dataset in ('transaksi', 'sellin', 'dofas', 'erp', 'j073', 'target', 'outstanding', 'tabel', 'stock', 'ongkos', 'harga', 'logistik', 'promo', 'kapal', 'rekapdo'));
create table if not exists sementrack.rekap_do (
  tahun int not null, jenis text not null, baris int not null,
  tgl_do date, daerah text, wilayah text, nama_do text, ket_do text, kapal text, pel text, tipe text, semen text,
  zak numeric, ton numeric, harga numeric, total numeric, cif text, sj numeric, kelipatan numeric, no_order text, ket text,
  bnn text, pr text, po text, sdo text, mdo text, bulan int, status text, warna text, status_admin text,
  diunggah timestamp not null default now(),
  primary key (tahun, jenis, baris)
);
create table if not exists sementrack.rekapdo_wilayah (wilayah text primary key, tiro_kode text not null);
create table if not exists sementrack.rekapdo_wilayah_auto (wilayah text primary key, tiro_kode text not null, cocok int not null);
insert into sementrack.tabel_edit (id, urutan, grup, label, keterangan, objek, pk, kolom, filter, urut)
values ('rekapdo_wilayah', 81, 'Master', 'Wilayah Rekap DO -> kode TIRO',
  'Kolom WILAYAH / NAMA DO di Rekap DO Harian dan kode distributor TIRO-nya. Kosong = ditebak otomatis dari order yang nomor & tanggalnya sama.',
  'sementrack.rekapdo_wilayah', array['wilayah'],
  '[{"name":"wilayah","label":"Wilayah / nama DO","tipe":"text","wajib":true},{"name":"tiro_kode","label":"Kode TIRO","tipe":"text","wajib":true}]'::jsonb, '{}', 'wilayah')
on conflict (id) do update set label = excluded.label, keterangan = excluded.keterangan, kolom = excluded.kolom;

create or replace function sementrack.rekapdo_simpan(p_tahun int, p_rows json, p_user text, p_file text default null)
returns table(rows_saved int, rows_deleted int, ton numeric, tgl_terakhir date)
language plpgsql security definer set search_path to 'sementrack', 'public', 'pg_temp' as $f$
declare v_old int; v_new int;
begin
  if p_tahun is null or p_tahun < 2020 or p_tahun > 2100 then raise exception 'Tahun Rekap DO tidak valid' using errcode = '22023'; end if;
  if json_typeof(p_rows) <> 'array' or json_array_length(p_rows) = 0 then raise exception 'Tidak ada baris Rekap DO' using errcode = '22023'; end if;
  delete from sementrack.rekap_do where tahun = p_tahun; get diagnostics v_old = row_count;
  insert into sementrack.rekap_do (tahun, jenis, baris, tgl_do, daerah, wilayah, nama_do, ket_do, kapal, pel, tipe, semen, zak, ton, harga, total, cif,
    sj, kelipatan, no_order, ket, bnn, pr, po, sdo, mdo, bulan, status, warna, status_admin)
  select p_tahun, x->>'jenis', (x->>'baris')::int, case when x->>'tgl_do' ~ '^\d{4}-\d{2}-\d{2}$' then (x->>'tgl_do')::date end,
    nullif(btrim(x->>'daerah'), ''), nullif(btrim(x->>'wilayah'), ''), nullif(btrim(x->>'nama_do'), ''), nullif(btrim(x->>'ket_do'), ''),
    nullif(btrim(x->>'kapal'), ''), nullif(btrim(x->>'pel'), ''), nullif(btrim(x->>'tipe'), ''), nullif(nullif(btrim(x->>'semen'), ''), '-'),
    case when x->>'zak' ~ '^-?[0-9.]+$' then (x->>'zak')::numeric end, case when x->>'ton' ~ '^-?[0-9.]+$' then (x->>'ton')::numeric end,
    case when x->>'harga' ~ '^-?[0-9.]+$' then (x->>'harga')::numeric end, case when x->>'total' ~ '^-?[0-9.]+$' then (x->>'total')::numeric end,
    nullif(btrim(x->>'cif'), ''), case when x->>'sj' ~ '^-?[0-9.]+$' then (x->>'sj')::numeric end, case when x->>'kelipatan' ~ '^-?[0-9.]+$' then (x->>'kelipatan')::numeric end,
    nullif(btrim(x->>'no_order'), ''), nullif(nullif(btrim(x->>'ket'), ''), '-'), nullif(nullif(btrim(x->>'bnn'), ''), '-'), nullif(nullif(btrim(x->>'pr'), ''), '-'),
    nullif(nullif(btrim(x->>'po'), ''), '-'), nullif(nullif(btrim(x->>'sdo'), ''), '-'), nullif(nullif(btrim(x->>'mdo'), ''), '-'),
    case when x->>'bulan' ~ '^[0-9]+$' then (x->>'bulan')::int end, nullif(btrim(x->>'status'), ''), nullif(x->>'warna', ''), nullif(btrim(x->>'status_admin'), '')
  from json_array_elements(p_rows) x;
  get diagnostics v_new = row_count;
  -- tebakan wilayah -> kode TIRO: kode yang paling sering punya order dengan nomor & tanggal sama
  delete from sementrack.rekapdo_wilayah_auto;
  insert into sementrack.rekapdo_wilayah_auto (wilayah, tiro_kode, cocok)
  select wilayah, kode, n from (
    select r.wilayah, t.kode, count(*)::int n, row_number() over (partition by r.wilayah order by count(*) desc, t.kode) rn
    from sementrack.rekap_do r join sementrack.v_tiro_order t on t.order_no = r.no_order and t.tanggal_order = r.tgl_do
    where r.wilayah is not null group by r.wilayah, t.kode) x where rn = 1;
  insert into sementrack.kelola_log (dataset, aksi, created_by, source, file_name, date_from, date_to, rows_read, rows_saved, rows_deleted, status, finished_at)
  values ('rekapdo', 'upload', p_user, 'file', p_file, (select min(r.tgl_do) from sementrack.rekap_do r where r.tahun = p_tahun),
          (select max(r.tgl_do) from sementrack.rekap_do r where r.tahun = p_tahun), v_new, v_new, v_old, 'selesai', now());
  perform sementrack.rekapdo_hitung();
  return query select v_new, v_old, (select sum(r.ton) from sementrack.rekap_do r where r.tahun = p_tahun and coalesce(r.status, '') <> 'CANCEL'),
    (select max(r.tgl_do) from sementrack.rekap_do r where r.tahun = p_tahun);
end $f$;

create or replace view sementrack.v_tiro_order as
select split_part(p.distributor, ' - ', 1) as kode, split_part(p.order_no, ' - ', 1) as order_no,
       min(p.tanggal_order) as tanggal_order, max(p.estimasi_kirim) as estimasi_kirim, max(p.kirim_terakhir) as kirim_terakhir,
       round(sum(case when p.status_order <> 'Reject' then p.order_qty * sementrack.sellin_kg(p.tipe_produk) / 1000 else 0 end), 3) as ton_order,
       round(sum(coalesce(p.delivery_qty, 0) * sementrack.sellin_kg(p.tipe_produk) / 1000), 3) as ton_kirim,
       round(sum(case when p.status_order = 'Reject' then p.order_qty * sementrack.sellin_kg(p.tipe_produk) / 1000 else 0 end), 3) as ton_tolak,
       max(case when p.status_order = 'Not Verified' then 1 else 0 end) as ada_belum_verifikasi,
       max(p.alasan_reject) as alasan_tolak, max(p.asal_pengiriman) as asal, max(p.tipe_pesanan) as tipe_pesanan, max(p.loco_franco) as loco_franco,
       count(*)::int as baris, max(u.posisi) as posisi
from sementrack.sellin_po p join sementrack.sellin_po_upload u on u.id = p.upload_id
group by 1, 2;

create table if not exists sementrack.rekap_do_tiro (
  tahun int not null, jenis text not null, baris int not null, tiro_kode text, tiro_tanggal date, estimasi_kirim date, kirim_terakhir date,
  tiro_ton numeric, tiro_kirim numeric, tiro_tolak numeric, alasan_tolak text, tiro_asal text, tiro_posisi date, status_tiro text not null,
  ton_order_rekap numeric, selisih_ton numeric, erp_kapal text, erp_sdo text, erp_ton numeric, erp_ton_grr numeric, kapal_beda int not null,
  dihitung timestamp not null default now(), primary key (tahun, jenis, baris)
);
alter table sementrack.rekap_do_tiro add column if not exists sdo_awal text, add column if not exists sdo_akhir text, add column if not exists sdo_jumlah int,
  add column if not exists truk_jumlah int, add column if not exists kirim_pertama date, add column if not exists kirim_ton numeric;
create or replace function sementrack.rekapdo_hitung() returns void
language plpgsql security definer set search_path to 'sementrack', 'public', 'pg_temp' as $f$
declare v_posisi date := (select max(u.posisi) from sementrack.sellin_po_upload u);
begin
  delete from sementrack.rekap_do_tiro;
  insert into sementrack.rekap_do_tiro (tahun, jenis, baris, tiro_kode, tiro_tanggal, estimasi_kirim, kirim_terakhir, tiro_ton, tiro_kirim, tiro_tolak,
    alasan_tolak, tiro_asal, tiro_posisi, status_tiro, ton_order_rekap, selisih_ton, erp_kapal, erp_sdo, erp_ton, erp_ton_grr, kapal_beda,
    sdo_awal, sdo_akhir, sdo_jumlah, truk_jumlah, kirim_pertama, kirim_ton)
  with sd as (select split_part(b.distributor, ' - ', 1) kode, split_part(b.order_no, ' - ', 1) o, min(b.sdo) sdo_awal, max(b.sdo) sdo_akhir,
                     count(distinct b.sdo)::int sdo_jumlah, count(distinct b.nomor_truk)::int truk_jumlah, min(b.tanggal) kirim_pertama, sum(b.ton) kirim_ton
              from sementrack.sellin_bnn b where b.sdo is not null and split_part(b.order_no, ' - ', 1) in (select no_order from sementrack.rekap_do) group by 1, 2),
  t as (select * from sementrack.v_tiro_order t where t.order_no in (select no_order from sementrack.rekap_do)),
  r as (select r.*, coalesce(w.tiro_kode, wa.tiro_kode) kode from sementrack.rekap_do r
        left join sementrack.rekapdo_wilayah w on w.wilayah = r.wilayah left join sementrack.rekapdo_wilayah_auto wa on wa.wilayah = r.wilayah)
  select r.tahun, r.jenis, r.baris, r.kode, t.tanggal_order, t.estimasi_kirim, t.kirim_terakhir, t.ton_order, t.ton_kirim, t.ton_tolak, t.alasan_tolak, t.asal, v_posisi,
    case when r.status = 'CANCEL' then 'Batal'
         when r.no_order is null or r.no_order !~ '^[0-9]+$' then 'Tanpa no. order'
         when t.order_no is null and r.tgl_do > v_posisi then 'Menunggu data TIRO'
         when t.order_no is null then 'Belum ada di TIRO'
         when t.ton_order = 0 and t.ton_tolak > 0 then 'Ditolak ITP'
         when t.ada_belum_verifikasi = 1 then 'Belum verifikasi ITP'
         when t.ton_kirim >= t.ton_order - 0.01 then 'Terkirim'
         when t.ton_kirim > 0 then 'Terkirim sebagian'
         else 'Belum dikirim' end,
    sum(case when coalesce(r.status, '') <> 'CANCEL' then r.ton end) over (partition by r.kode, r.no_order, r.tahun),
    case when t.order_no is not null and coalesce(r.status, '') <> 'CANCEL'
         then sum(case when coalesce(r.status, '') <> 'CANCEL' then r.ton end) over (partition by r.kode, r.no_order, r.tahun) - t.ton_order end,
    po.kapal, po.schedule_code, po.ton, po.ton_grr,
    case when po.kapal is not null and r.kapal is not null
          and upper(replace(replace(po.kapal, ',KM', ''), ' ', '')) <> upper(replace(replace(r.kapal, ',KM', ''), ' ', '')) then 1 else 0 end,
    sd.sdo_awal, sd.sdo_akhir, sd.sdo_jumlah, sd.truk_jumlah, sd.kirim_pertama, sd.kirim_ton
  from r left join t on t.kode = r.kode and t.order_no = r.no_order left join sd on sd.kode = r.kode and sd.o = r.no_order
  left join lateral (select p.kapal, p.schedule_code, sum(p.ton) over () as ton, sum(p.ton_grr) over () as ton_grr
                     from sementrack.kapal_po p where r.po is not null and p.po_code = r.po limit 1) po on true;
end $f$;
drop view if exists sementrack.v_rekap_do;
create view sementrack.v_rekap_do as
select r.tahun, r.jenis, r.baris, r.tgl_do, r.daerah, r.wilayah, r.nama_do, r.ket_do, r.kapal, r.pel, r.tipe, r.semen, r.zak, r.ton, r.harga, r.total, r.cif,
       r.sj, r.kelipatan, r.no_order, r.ket, r.bnn, r.pr, r.po, r.sdo, r.mdo, r.bulan, r.status, r.warna, r.status_admin, r.diunggah,
       x.tiro_kode, x.tiro_tanggal, x.estimasi_kirim, x.kirim_terakhir, x.tiro_ton, x.tiro_kirim, x.tiro_tolak, x.alasan_tolak, x.tiro_asal, x.tiro_posisi,
       coalesce(x.status_tiro, 'Belum dicocokkan') as status_tiro, x.ton_order_rekap, x.selisih_ton,
       x.erp_kapal, x.erp_sdo, x.erp_ton, x.erp_ton_grr, coalesce(x.kapal_beda, 0) as kapal_beda,
       x.sdo_awal, x.sdo_akhir, x.sdo_jumlah, x.truk_jumlah, x.kirim_pertama, x.kirim_ton
from sementrack.rekap_do r left join sementrack.rekap_do_tiro x on x.tahun = r.tahun and x.jenis = r.jenis and x.baris = r.baris;
select sementrack.rekapdo_hitung();
