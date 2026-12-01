-- stok_erp_kapal.sql · Stok gudang dari ERP + barang di kapal (PostgreSQL; kembaran docs/mssql/27_stok_erp_kapal.sql).
-- Jalankan setelah stock_semen.sql dan efektivitas.sql.
begin;

-- ---------- 1. stok ERP ----------
create table if not exists sementrack.stock_erp (
  tanggal date not null, dist_code text not null, gudang_kode text not null, gudang text, product_code text not null,
  awal numeric, masuk numeric, keluar numeric, bagus numeric not null, rusak numeric, diambil timestamptz not null default now(),
  primary key (tanggal, dist_code, gudang_kode, product_code)
);
create table if not exists sementrack.stock_gudang (
  dist_code text not null, gudang_kode text not null, gudang text, daerah text, primary key (dist_code, gudang_kode)
);
insert into sementrack.stock_gudang (dist_code, gudang_kode, gudang, daerah) values
  ('1001K', '33', 'KETAPANG', 'KETAPANG'),
  ('1001P', '31', 'WAJOK', 'PTK WAJOK'), ('1001P', '47', 'BUMIRAYA', 'PTK BUMI RAYA'),
  ('4094', '134', 'KIM II MABAR', 'MEDAN KIM 2'), ('4094', '38', 'KIM 3', 'MEDAN KIM 3'), ('4094', '135', 'KOTA BANGUN', 'MEDAN KOTA BANGUN'),
  ('4094E', '144', 'KIM II MABAR (E)', 'MEDAN KIM 2'), ('4094E', '145', 'KIM 3 (E)', 'MEDAN KIM 3'), ('4094E', '149', 'KOTA BANGUN (E)', 'MEDAN KOTA BANGUN'),
  ('4403', '100', 'GUDANG PELINDO', 'NC SELAT PANJANG'),
  ('4403B', '102', 'GUDANG NC TJ BALAI', 'NC TJ BALAI KARIMUN 01'), ('4403B', '136', 'GUDANG NC TJ BALAI 2', 'NC TJ BALAI KARIMUN 02'),
  ('4708', '10', 'PINANG MAS', 'PADANG'),
  ('6980', '1', 'GUDANG BKP', 'BENGKULU'),
  ('6981', '35', 'BATURAJA', 'PM BATURAJA'), ('6981', '5', 'SUKAJAYA', 'PM SUKAJAYA'), ('6981', '57', 'PERINTIS', 'PM GD. PERINTIS'),
  ('6983', '9', 'BANGKA', 'BANGKA'),
  ('6984', '15', 'CILEGON', 'BMM CILEGON'), ('6984', '17', 'WAYLUNIK', 'BMM WAYLUNIK'), ('6984', '56', 'TARAHAN', 'BMM TARAHAN'),
  ('6987', '13', 'BATAM', 'BATAM'),
  ('9575', '18', 'GUDANG PKB', 'PEKANBARU'), ('9575', '139', 'DUMAI', 'PEKANBARU - DUMAI'),
  ('9575B', '105', 'GUDANG BENGKALIS', 'PEKANBARU - BENGKALIS'),
  ('9757', '44', 'JMB', 'JAMBI'), ('9757', '108', 'MUARA BUNGO', 'JAMBI - BUNGO'), ('9757', '109', 'MUARA SABAK', 'JAMBI - MUARA SABAK')
on conflict do nothing;
create table if not exists sementrack.stock_produk_erp (
  product_code text primary key, produk text not null, jenis text not null check (jenis in ('STR', 'RJW', 'CWC')), kg numeric not null check (kg > 0)
);
insert into sementrack.stock_produk_erp values
  ('CMT002', 'PCC 50', 'STR', 50), ('CMT001', 'PCC 40', 'STR', 40), ('CWC001', 'WC 40', 'CWC', 40),
  ('RJW003', 'RAJAWALI 50', 'RJW', 50), ('RJW002', 'RAJAWALI 50', 'RJW', 50), ('RJW004', 'RAJAWALI 40', 'RJW', 40), ('RJW001', 'RAJAWALI 40', 'RJW', 40)
on conflict do nothing;

alter table sementrack.kelola_log drop constraint if exists kelola_log_dataset_check;
alter table sementrack.kelola_log add constraint kelola_log_dataset_check
  check (dataset in ('transaksi', 'sellin', 'dofas', 'erp', 'j073', 'target', 'outstanding', 'tabel', 'stock', 'ongkos', 'harga', 'logistik', 'promo', 'kapal'));

insert into sementrack.tabel_edit (id, urutan, grup, label, keterangan, objek, pk, kolom, filter, urut) values
('stock_gudang', 76, 'Master', 'Gudang ERP stok',
 'Gudang ERP (per distributor) yang dihitung ke daerah stok (Stok ERP). Gudang baru dari ERP masuk otomatis tanpa daerah; isi daerahnya kalau ingin dihitung. Kosongkan untuk gudang transit / virtual / tutup.',
 'sementrack.stock_gudang', '{dist_code,gudang_kode}',
 '[{"name":"dist_code","label":"Distributor","tipe":"text","wajib":true},{"name":"gudang_kode","label":"Kode gudang","tipe":"text","wajib":true},{"name":"gudang","label":"Nama gudang ERP","tipe":"text"},{"name":"daerah","label":"Daerah stok","tipe":"text"}]',
 '{dist_code}', 'dist_code, daerah, gudang_kode')
on conflict (id) do update set urutan = excluded.urutan, grup = excluded.grup, label = excluded.label, keterangan = excluded.keterangan,
  objek = excluded.objek, pk = excluded.pk, kolom = excluded.kolom, filter = excluded.filter, urut = excluded.urut;

drop function if exists sementrack.stock_erp_simpan(json, text, text);
create function sementrack.stock_erp_simpan(p_rows json, p_user text, p_file text default null)
returns table(rows_saved integer, rows_deleted integer, tanggal_dari date, tanggal_sampai date, jumlah_tanggal integer, ton_terakhir numeric,
              gudang_baru integer, gudang_tidak_dihitung text)
language plpgsql security definer
set search_path to 'sementrack', 'public', 'pg_temp'
as $$
#variable_conflict use_column
declare v_old integer; v_new integer; v_baru integer; v_dari date; v_sampai date; v_ton numeric;
begin
  if json_typeof(p_rows) <> 'array' or json_array_length(p_rows) = 0 then raise exception 'Tidak ada baris stok ERP' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('stock_semen'));
  create temp table _e on commit drop as
  select nullif(r.v ->> 0, '')::date as tanggal, upper(btrim(r.v ->> 1)) as dist_code, btrim(r.v ->> 2) as gudang_kode, nullif(btrim(r.v ->> 3), '') as gudang,
         upper(btrim(r.v ->> 4)) as product_code, nullif(r.v ->> 5, '')::numeric as awal, nullif(r.v ->> 6, '')::numeric as masuk,
         nullif(r.v ->> 7, '')::numeric as keluar, coalesce(nullif(r.v ->> 8, '')::numeric, 0) as bagus, nullif(r.v ->> 9, '')::numeric as rusak
  from json_array_elements(p_rows) r(v);
  if exists (select 1 from _e where tanggal is null or coalesce(dist_code, '') = '' or coalesce(gudang_kode, '') = '' or coalesce(product_code, '') = '') then
    raise exception 'Tanggal, distributor, kode gudang, dan kode produk wajib diisi' using errcode = '22023'; end if;
  if exists (select 1 from _e where tanggal > (now() at time zone 'Asia/Jakarta')::date) then raise exception 'Ada tanggal stok setelah hari ini' using errcode = '22023'; end if;
  if exists (select 1 from _e group by tanggal, dist_code, gudang_kode, product_code having count(*) > 1) then
    raise exception 'Baris ganda: tanggal x distributor x gudang x produk muncul lebih dari sekali' using errcode = '22023'; end if;

  insert into sementrack.stock_gudang (dist_code, gudang_kode, gudang, daerah)
  select distinct on (dist_code, gudang_kode) dist_code, gudang_kode, gudang, null from _e on conflict do nothing;
  get diagnostics v_baru = row_count;
  delete from sementrack.stock_erp s using (select distinct tanggal, dist_code from _e) k where k.tanggal = s.tanggal and k.dist_code = s.dist_code;
  insert into sementrack.stock_erp (tanggal, dist_code, gudang_kode, gudang, product_code, awal, masuk, keluar, bagus, rusak)
  select tanggal, dist_code, gudang_kode, gudang, product_code, awal, masuk, keluar, bagus, rusak from _e;

  create temp table _s on commit drop as
  select e.tanggal, g.daerah, p.produk, max(p.jenis) as jenis, max(p.kg) as kg, sum(greatest(e.bagus, 0)) as zak
  from sementrack.stock_erp e
  join (select distinct tanggal, dist_code from _e) k on k.tanggal = e.tanggal and k.dist_code = e.dist_code
  join sementrack.stock_gudang g on g.dist_code = e.dist_code and g.gudang_kode = e.gudang_kode and nullif(btrim(g.daerah), '') is not null
  join sementrack.stock_produk_erp p on p.product_code = e.product_code
  group by e.tanggal, g.daerah, p.produk;
  insert into _s (tanggal, daerah, produk, jenis, kg, zak)
  select k.tanggal, g.daerah, p.produk, max(p.jenis), max(p.kg), 0
  from (select distinct tanggal, dist_code from _e) k
  join sementrack.stock_gudang g on g.dist_code = k.dist_code and nullif(btrim(g.daerah), '') is not null
  join sementrack.stock_produk_erp p on true
  where not exists (select 1 from _s s where s.tanggal = k.tanggal and s.daerah = g.daerah and s.produk = p.produk)
    and exists (select 1 from sementrack.stock_semen x where x.tanggal = k.tanggal and x.daerah = g.daerah and x.produk = p.produk)
  group by k.tanggal, g.daerah, p.produk;

  with d as (delete from sementrack.stock_semen x using (select distinct tanggal, daerah from _s) d where d.tanggal = x.tanggal and d.daerah = x.daerah returning 1)
  select count(*) into v_old from d;
  insert into sementrack.stock_semen (tanggal, daerah, produk, jenis, kg, zak, ton)
  select tanggal, daerah, produk, jenis, kg, zak, round(zak * kg / 1000.0, 3) from _s;
  get diagnostics v_new = row_count;
  select min(tanggal), max(tanggal) into v_dari, v_sampai from _e;
  select coalesce(sum(round(zak * kg / 1000.0, 3)), 0) into v_ton from _s where tanggal = v_sampai;
  insert into sementrack.kelola_log (dataset, aksi, created_by, source, file_name, date_from, date_to, dist_codes, rows_read, rows_saved, rows_deleted, status, finished_at)
  select 'stock', 'upload', p_user, 'erp', p_file, v_dari, v_sampai, array_agg(distinct dist_code order by dist_code), count(*), v_new, v_old, 'selesai', now() from _e;
  return query
  select v_new, v_old, v_dari, v_sampai, (select count(distinct tanggal)::int from _e), v_ton, v_baru,
         (select string_agg(x.dist_code || ' ' || coalesce(x.gudang, '') || ' (' || x.gudang_kode || ') ' || to_char(x.zak, 'FM999G999G990') || ' zak', '; ')
          from (select e.dist_code, max(e.gudang) as gudang, e.gudang_kode, sum(e.bagus) as zak
                from _e e join sementrack.stock_produk_erp p on p.product_code = e.product_code
                where e.tanggal = v_sampai and not exists (select 1 from sementrack.stock_gudang g where g.dist_code = e.dist_code and g.gudang_kode = e.gudang_kode and nullif(btrim(g.daerah), '') is not null)
                group by e.dist_code, e.gudang_kode having sum(e.bagus) > 0) x);
end $$;

drop view if exists sementrack.v_stock_gudang;
create view sementrack.v_stock_gudang as
select g.dist_code, g.gudang_kode, coalesce(s.gudang, g.gudang) as gudang, nullif(btrim(g.daerah), '') as daerah, s.tanggal, s.zak
from sementrack.stock_gudang g
left join lateral (select e.tanggal, max(e.gudang) as gudang, sum(e.bagus) as zak
                   from sementrack.stock_erp e join sementrack.stock_produk_erp p on p.product_code = e.product_code
                   where e.dist_code = g.dist_code and e.gudang_kode = g.gudang_kode
                   group by e.tanggal order by e.tanggal desc limit 1) s on true;

-- ---------- 2. kapal ----------
create table if not exists sementrack.kapal_voyage (
  voyage_code text primary key, dist_code text not null, no_voyage text, kapal text, muatan text, port_asal text, port_tujuan text,
  schedule_code text, schedule_date date, sandar date, berangkat date, tiba date, selesai_bongkar date, ba date, selesai date,
  diambil timestamptz not null default now()
);
create index if not exists kapal_voyage_schedule_idx on sementrack.kapal_voyage (schedule_code);
create table if not exists sementrack.kapal_voyage_produk (voyage_code text primary key, produk text, semen boolean, diambil timestamptz not null default now());
alter table sementrack.kapal_voyage_produk add column if not exists ton numeric;
create table if not exists sementrack.kapal_jadwal (
  schedule_code text primary key, dist_code text not null, kapal text, no_voyage text, port_asal text, port_tujuan text,
  est_muat date, est_berangkat date, est_tiba date, status text, diambil timestamptz not null default now()
);
create table if not exists sementrack.kapal_po (
  id bigserial primary key, dist_code text not null, po_code text not null, po_date date not null, status text, principal text,
  product_code text, product_name text, schedule_code text, kapal text, etd date,
  qty numeric not null, qty_grr numeric not null, qty_os numeric not null, ton numeric not null, ton_grr numeric not null, ton_os numeric not null,
  diambil timestamptz not null default now()
);
create index if not exists kapal_po_dist_tgl_idx on sementrack.kapal_po (dist_code, po_date);

drop function if exists sementrack.kapal_simpan(json, json, json, date, date, text, text);
create function sementrack.kapal_simpan(p_voyage json, p_jadwal json, p_po json, p_po_dari date, p_po_sampai date, p_user text, p_file text default null)
returns table(voyage_saved integer, jadwal_saved integer, po_saved integer, po_deleted integer, ton_os_kapal numeric, kapal_berlayar integer)
language plpgsql security definer
set search_path to 'sementrack', 'public', 'pg_temp'
as $$
#variable_conflict use_column
declare v_v integer := 0; v_j integer := 0; v_p integer := 0; v_old integer := 0;
begin
  if json_array_length(coalesce(p_voyage, '[]')) + json_array_length(coalesce(p_jadwal, '[]')) + json_array_length(coalesce(p_po, '[]')) = 0 then
    raise exception 'Tidak ada baris voyage, jadwal, maupun PO' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('kapal'));
  create temp table _v on commit drop as
  select distinct on (upper(btrim(r.v ->> 0))) upper(btrim(r.v ->> 0)) as voyage_code, upper(btrim(r.v ->> 1)) as dist_code,
         nullif(btrim(r.v ->> 2), '') as no_voyage, nullif(btrim(r.v ->> 3), '') as kapal, nullif(btrim(r.v ->> 4), '') as muatan,
         nullif(btrim(r.v ->> 5), '') as port_asal, nullif(btrim(r.v ->> 6), '') as port_tujuan, nullif(upper(btrim(r.v ->> 7)), '') as schedule_code,
         nullif(r.v ->> 8, '')::date as schedule_date, nullif(r.v ->> 9, '')::date as sandar, nullif(r.v ->> 10, '')::date as berangkat,
         nullif(r.v ->> 11, '')::date as tiba, nullif(r.v ->> 12, '')::date as selesai_bongkar, nullif(r.v ->> 13, '')::date as ba,
         nullif(r.v ->> 14, '')::date as selesai, nullif(btrim(r.v ->> 15), '') as produk,
         case nullif(r.v ->> 16, '') when '1' then true when '0' then false end as semen, nullif(r.v ->> 17, '')::numeric as ton
  from json_array_elements(coalesce(p_voyage, '[]')) r(v) where coalesce(r.v ->> 0, '') <> '' and coalesce(r.v ->> 1, '') <> '';
  create temp table _j on commit drop as
  select distinct on (upper(btrim(r.v ->> 0))) upper(btrim(r.v ->> 0)) as schedule_code, upper(btrim(r.v ->> 1)) as dist_code,
         nullif(btrim(r.v ->> 2), '') as kapal, nullif(btrim(r.v ->> 3), '') as no_voyage, nullif(btrim(r.v ->> 4), '') as port_asal,
         nullif(btrim(r.v ->> 5), '') as port_tujuan, nullif(r.v ->> 6, '')::date as est_muat, nullif(r.v ->> 7, '')::date as est_berangkat,
         nullif(r.v ->> 8, '')::date as est_tiba, nullif(btrim(r.v ->> 9), '') as status
  from json_array_elements(coalesce(p_jadwal, '[]')) r(v) where coalesce(r.v ->> 0, '') <> '' and coalesce(r.v ->> 1, '') <> '';
  create temp table _p on commit drop as
  select upper(btrim(r.v ->> 0)) as dist_code, btrim(r.v ->> 1) as po_code, nullif(r.v ->> 2, '')::date as po_date, nullif(btrim(r.v ->> 3), '') as status,
         nullif(btrim(r.v ->> 4), '') as principal, nullif(upper(btrim(r.v ->> 5)), '') as product_code, nullif(btrim(r.v ->> 6), '') as product_name,
         nullif(upper(btrim(r.v ->> 7)), '') as schedule_code, nullif(btrim(r.v ->> 8), '') as kapal, nullif(r.v ->> 9, '')::date as etd,
         coalesce(nullif(r.v ->> 10, '')::numeric, 0) as qty, coalesce(nullif(r.v ->> 11, '')::numeric, 0) as qty_grr, coalesce(nullif(r.v ->> 12, '')::numeric, 0) as qty_os
  from json_array_elements(coalesce(p_po, '[]')) r(v);
  if exists (select 1 from _p where coalesce(dist_code, '') = '' or coalesce(po_code, '') = '' or po_date is null) then
    raise exception 'Baris PO tanpa distributor, nomor PO, atau tanggal PO' using errcode = '22023'; end if;

  insert into sementrack.kapal_voyage (voyage_code, dist_code, no_voyage, kapal, muatan, port_asal, port_tujuan, schedule_code, schedule_date,
                                       sandar, berangkat, tiba, selesai_bongkar, ba, selesai, diambil)
  select voyage_code, dist_code, no_voyage, kapal, muatan, port_asal, port_tujuan, schedule_code, schedule_date, sandar, berangkat, tiba, selesai_bongkar, ba, selesai, now() from _v
  on conflict (voyage_code) do update set dist_code = excluded.dist_code, no_voyage = excluded.no_voyage, kapal = excluded.kapal, muatan = excluded.muatan,
    port_asal = excluded.port_asal, port_tujuan = excluded.port_tujuan, schedule_code = excluded.schedule_code, schedule_date = excluded.schedule_date,
    sandar = excluded.sandar, berangkat = excluded.berangkat, tiba = excluded.tiba, selesai_bongkar = excluded.selesai_bongkar, ba = excluded.ba,
    selesai = excluded.selesai, diambil = now();
  get diagnostics v_v = row_count;
  insert into sementrack.kapal_voyage_produk (voyage_code, produk, semen, ton) select voyage_code, produk, semen, ton from _v where produk is not null
  on conflict (voyage_code) do update set produk = excluded.produk, semen = excluded.semen, ton = excluded.ton, diambil = now();
  insert into sementrack.kapal_jadwal (schedule_code, dist_code, kapal, no_voyage, port_asal, port_tujuan, est_muat, est_berangkat, est_tiba, status, diambil)
  select schedule_code, dist_code, kapal, no_voyage, port_asal, port_tujuan, est_muat, est_berangkat, est_tiba, status, now() from _j
  on conflict (schedule_code) do update set dist_code = excluded.dist_code, kapal = excluded.kapal, no_voyage = excluded.no_voyage, port_asal = excluded.port_asal,
    port_tujuan = excluded.port_tujuan, est_muat = excluded.est_muat, est_berangkat = excluded.est_berangkat, est_tiba = excluded.est_tiba,
    status = excluded.status, diambil = now();
  get diagnostics v_j = row_count;
  if exists (select 1 from _p) then
    with d as (delete from sementrack.kapal_po k
               using (select dist_code, coalesce(p_po_dari, min(po_date)) a, coalesce(p_po_sampai, max(po_date)) b from _p group by dist_code) d
               where d.dist_code = k.dist_code and k.po_date between d.a and d.b returning 1)
    select count(*) into v_old from d;
    insert into sementrack.kapal_po (dist_code, po_code, po_date, status, principal, product_code, product_name, schedule_code, kapal, etd,
                                     qty, qty_grr, qty_os, ton, ton_grr, ton_os)
    select dist_code, po_code, po_date, status, principal, product_code, product_name, schedule_code, kapal, etd, qty, qty_grr, qty_os,
           coalesce(sementrack.j073_ton(product_code, product_name, qty), 0), coalesce(sementrack.j073_ton(product_code, product_name, qty_grr), 0),
           coalesce(sementrack.j073_ton(product_code, product_name, qty_os), 0)
    from _p;
    get diagnostics v_p = row_count;
  end if;
  insert into sementrack.kelola_log (dataset, aksi, created_by, source, file_name, date_from, date_to, dist_codes, rows_read, rows_saved, rows_deleted, status, finished_at)
  values ('kapal', 'upload', p_user, 'erp', p_file, (select min(po_date) from _p), (select max(po_date) from _p),
          (select array_agg(distinct d order by d) from (select dist_code d from _p union select dist_code from _v union select dist_code from _j) x),
          (select count(*) from _v) + (select count(*) from _j) + (select count(*) from _p), v_v + v_j + v_p, v_old, 'selesai', now());
  return query select v_v, v_j, v_p, v_old,
    (select sum(coalesce(sementrack.j073_ton(product_code, product_name, qty_os), 0)) from _p where schedule_code like 'S%'),
    (select count(*)::int from _v where berangkat is not null and tiba is null);
end $$;

-- create or replace: view lain (v_alur_ringkas, v_kapal_riwayat) bergantung pada v_kapal
create or replace view sementrack.v_kapal as
with po as (
  select p.dist_code, p.schedule_code, max(p.kapal) as kapal_po, max(p.etd) as etd,
         sum(p.ton) as ton, sum(p.ton_grr) as ton_grr, sum(p.ton_os) as ton_os, count(distinct p.po_code)::int as jumlah_po
  from sementrack.kapal_po p
  where p.ton > 0 and p.schedule_code like 'S%' and coalesce(p.status, '') not ilike '%cancel%' and coalesce(p.status, '') not ilike '%reject%'
  group by p.dist_code, p.schedule_code
), vy as (
  select v.*, row_number() over (partition by v.schedule_code order by v.sandar desc nulls last, v.voyage_code desc) as n
  from sementrack.kapal_voyage v where v.schedule_code is not null
), kode as (
  select schedule_code from sementrack.kapal_jadwal union select schedule_code from vy where n = 1 union select schedule_code from po
), layar as (
  select dist_code, avg(tiba - berangkat) as hari from sementrack.kapal_voyage
  where berangkat is not null and tiba is not null and tiba >= berangkat group by dist_code
), x as (
  select k.schedule_code, coalesce(vy.dist_code, j.dist_code, po.dist_code) as dist_code, vy.voyage_code, coalesce(vy.kapal, j.kapal, po.kapal_po) as kapal, vy.muatan,
         coalesce(vy.port_asal, j.port_asal) as port_asal, coalesce(vy.port_tujuan, j.port_tujuan) as port_tujuan,
         j.est_muat, coalesce(j.est_berangkat, po.etd) as est_berangkat, j.est_tiba, j.status as status_jadwal,
         vy.sandar, vy.berangkat, vy.tiba, vy.selesai_bongkar, coalesce(po.ton, vp.ton) as ton, po.ton_grr,
         coalesce(po.ton_os, case when vy.selesai_bongkar is null then vp.ton else 0 end) as ton_os, po.jumlah_po, vp.semen
  from kode k
  left join sementrack.kapal_jadwal j on j.schedule_code = k.schedule_code
  left join vy on vy.schedule_code = k.schedule_code and vy.n = 1
  left join po on po.schedule_code = k.schedule_code
  left join sementrack.kapal_voyage_produk vp on vp.voyage_code = vy.voyage_code
)
select x.dist_code, coalesce(dn.dist_code, x.dist_code) as kode, coalesce(dn.dist_name, x.dist_code) as nama, coalesce(rg.region, 'Tanpa region') as region,
       x.schedule_code, x.voyage_code, x.kapal, x.muatan, x.port_asal, x.port_tujuan,
       x.est_muat, x.est_berangkat, x.est_tiba, x.status_jadwal, x.sandar, x.berangkat, x.tiba, x.selesai_bongkar,
       case when x.tiba is not null then x.tiba
            when x.berangkat is not null then coalesce(case when x.est_tiba >= x.berangkat then x.est_tiba end, x.berangkat + round(coalesce(l.hari, 5))::int)
            else x.est_tiba end as perkiraan_tiba,
       case when x.selesai_bongkar is not null or x.status_jadwal ilike '%selesai%' then 'f_selesai'
            when x.tiba is not null then 'e_bongkar'
            when x.berangkat is not null or x.status_jadwal ilike '%depart%' then 'd_berlayar'
            when x.sandar is not null or x.status_jadwal ilike '%loading%' then 'c_muat'
            else 'b_terjadwal' end as tahap,
       x.ton, x.ton_grr, x.ton_os, coalesce(x.jumlah_po, 0) as jumlah_po
from x
left join layar l on l.dist_code = x.dist_code
left join lateral (select d.dist_code, d.dist_name from public.distributor d where d.kode_erp = x.dist_code order by d.dist_code limit 1) dn on true
left join lateral (select sd.region from sementrack.stock_gudang g join sementrack.stock_daerah sd on sd.daerah = g.daerah
                   where g.dist_code = x.dist_code order by sd.urutan limit 1) rg on true
where x.dist_code is not null
  and (x.semen or (x.semen is null and coalesce(x.jumlah_po, 0) > 0))
  and (coalesce(x.ton_os, 0) > 0 or (x.selesai_bongkar is null and coalesce(x.status_jadwal, '') not ilike '%selesai%'
       and coalesce(x.tiba, x.est_tiba) >= (now() at time zone 'Asia/Jakarta')::date - 45));

-- (create or replace)
create or replace view sementrack.v_kapal_waktu as
select v.dist_code, max(coalesce(dn.dist_code, v.dist_code)) as kode, max(coalesce(rg.region, 'Tanpa region')) as region,
       date_trunc('month', coalesce(v.berangkat, v.sandar))::date as periode, count(*)::int as voyage,
       avg(case when v.berangkat >= v.sandar then v.berangkat - v.sandar end)::numeric as hari_muat,
       avg(case when v.tiba >= v.berangkat then v.tiba - v.berangkat end)::numeric as hari_layar,
       avg(case when v.selesai_bongkar >= v.tiba then v.selesai_bongkar - v.tiba end)::numeric as hari_bongkar,
       max(case when v.berangkat >= v.sandar then v.berangkat - v.sandar end) as maks_muat,
       max(case when v.selesai_bongkar >= v.tiba then v.selesai_bongkar - v.tiba end) as maks_bongkar
from sementrack.kapal_voyage v
left join lateral (select d.dist_code from public.distributor d where d.kode_erp = v.dist_code order by d.dist_code limit 1) dn on true
left join lateral (select sd.region from sementrack.stock_gudang g join sementrack.stock_daerah sd on sd.daerah = g.daerah
                   where g.dist_code = v.dist_code order by sd.urutan limit 1) rg on true
where (v.sandar is not null or v.berangkat is not null)
  and not exists (select 1 from sementrack.kapal_voyage_produk vp where vp.voyage_code = v.voyage_code and vp.semen = false)
group by v.dist_code, date_trunc('month', coalesce(v.berangkat, v.sandar));

-- status data + baris kapal (salinan efektivitas.sql)
create or replace view sementrack.v_data_status as
with
yr_so as (select max(substring(k from 4)::int) y from jsonb_object_keys((select to_jsonb(v) from public.v_cement_targets_ext v limit 1)) k where k ~ '^do_\d{4}$'),
yr_si as (select max(substring(k from 11)::int) y from jsonb_object_keys((select to_jsonb(v) from public.v_delivery_ext v limit 1)) k where k ~ '^realisasi_\d{4}$'),
so as (select (select y from yr_so) y, max(v.month_num) m from public.v_cement_targets_ext v, yr_so
       where coalesce((to_jsonb(v) ->> ('do_' || yr_so.y))::numeric, 0) > 0),
si as (select (select y from yr_si) y, max(v.month_num) m from public.v_delivery_ext v, yr_si
       where coalesce((to_jsonb(v) ->> ('realisasi_' || yr_si.y))::numeric, 0) > 0),
sync as (select (s.tanggal_update + coalesce(s.jam_update, time '00:00')) as ts, s.keterangan from public.status_sync s where s.id = 1),
sellin_up as (select u.created_at, u.created_by from sementrack.sellin_bnn_upload u where u.status = 'selesai' order by u.id desc limit 1),
dofas_up as (select l.created_at, l.created_by, l.date_from from sementrack.kelola_log l where l.dataset = 'dofas' and l.status = 'selesai' order by l.id desc limit 1),
erp_up as (select l.created_at, l.created_by, l.date_from from sementrack.kelola_log l where l.dataset = 'erp' and l.status = 'selesai' order by l.id desc limit 1),
j073_up as (select l.created_at, l.created_by from sementrack.kelola_log l where l.dataset = 'j073' and l.status = 'selesai' order by l.id desc limit 1),
po_up as (select u.created_at, u.created_by, u.posisi from sementrack.sellin_po_upload u where u.status = 'selesai' order by u.id desc limit 1),
stock_up as (select l.created_at, l.created_by from sementrack.kelola_log l where l.dataset = 'stock' and l.status = 'selesai' order by l.id desc limit 1),
harga_up as (select l.created_at, l.created_by from sementrack.kelola_log l where l.dataset = 'harga' and l.status = 'selesai' order by l.id desc limit 1),
logistik_up as (select l.created_at, l.created_by from sementrack.kelola_log l where l.dataset = 'logistik' and l.status = 'selesai' order by l.id desc limit 1),
promo_up as (select l.created_at, l.created_by from sementrack.kelola_log l where l.dataset = 'promo' and l.status = 'selesai' order by l.id desc limit 1),
kapal_up as (select l.created_at, l.created_by from sementrack.kelola_log l where l.dataset = 'kapal' and l.status = 'selesai' order by l.id desc limit 1),
ongkos_up as (select l.created_at, l.created_by from sementrack.kelola_log l where l.dataset = 'ongkos' and l.status = 'selesai' order by l.id desc limit 1)
select 'transaksi'::text as sumber, 'Transaksi distributor'::text as nama, 'harian'::text as frekuensi,
       (select max(do_date) from public.transaksi) as data_sampai,
       (select to_char(ts, 'YYYY-MM-DD"T"HH24:MI') from sync) as diperbarui,
       (select keterangan from sync) as keterangan
union all
select 'sellin', 'Sell In BNN', 'harian',
       (select max(tanggal) from sementrack.sellin_bnn where not sementrack.sellin_is_mortar(tipe_produk)),
       (select to_char(created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI') from sellin_up),
       (select 'Upload oleh ' || created_by from sellin_up)
union all
select 'sellout_bulanan', 'Sell Out bulanan', 'bulanan',
       (select case when m is null then null else (make_date(y, m::int, 1) + interval '1 month - 1 day')::date end from so), null, null
union all
select 'sellin_bulanan', 'Sell In bulanan', 'bulanan',
       (select case when m is null then null else (make_date(y, m::int, 1) + interval '1 month - 1 day')::date end from si), null, null
union all
select 'dofas', 'DO FAS', 'harian',
       (select (created_at at time zone 'Asia/Jakarta')::date from dofas_up),
       (select to_char(created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI') from dofas_up),
       (select 'Tempel data ' || extract(year from date_from) || ' oleh ' || created_by from dofas_up)
union all
select 'erp', 'Sub ERP', 'harian',
       (select (created_at at time zone 'Asia/Jakarta')::date from erp_up),
       (select to_char(created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI') from erp_up),
       (select 'Tempel data ' || extract(year from date_from) || ' oleh ' || created_by from erp_up)
union all
select 'j073', 'J073', 'harian',
       (select max(do_date) from sementrack.sellout_j073),
       (select to_char(created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI') from j073_up),
       (select 'Upload oleh ' || created_by from j073_up)
union all
select 'outstanding', 'Outstanding DO', 'harian',
       (select posisi from po_up),
       (select to_char(created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI') from po_up),
       (select 'Upload oleh ' || created_by from po_up)
union all
select 'stock', 'Stock semen', 'harian',
       (select max(tanggal) from sementrack.stock_semen),
       (select to_char(created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI') from stock_up),
       (select 'Upload oleh ' || created_by from stock_up)
union all
select 'ongkos', 'Ongkos kirim (ORDB019)', 'mingguan',
       (select max(kirim_date) from sementrack.ongkos_kirim),
       (select to_char(created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI') from ongkos_up),
       (select 'Upload oleh ' || created_by from ongkos_up)
union all
select 'harga', 'Harga produk ERP (ORDB050/088)', 'mingguan',
       greatest((select max(diambil) from sementrack.harga_loco), (select max(diambil) from sementrack.harga_kirim)),
       (select to_char(created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI') from harga_up),
       (select 'Upload oleh ' || created_by from harga_up)
union all
select 'logistik', 'Pengiriman & truk (J082 / rekap logistik)', 'mingguan',
       (select max(kirim_date) from sementrack.logistik_kirim),
       (select to_char(created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI') from logistik_up),
       (select 'Upload oleh ' || created_by from logistik_up)
union all
select 'promo', 'Promo DO (J078)', 'mingguan',
       (select max(do_date) from sementrack.promo_do),
       (select to_char(created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI') from promo_up),
       (select 'Upload oleh ' || created_by from promo_up)
union all
select 'kapal', 'Kapal & PO prinsipal (ERP Logistic)', 'harian',
       (select (created_at at time zone 'Asia/Jakarta')::date from kapal_up),
       (select to_char(created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI') from kapal_up),
       (select 'Dibaca dari ERP oleh ' || created_by from kapal_up);

grant select on sementrack.v_kapal, sementrack.v_kapal_waktu, sementrack.v_data_status, sementrack.v_stock_gudang to public;
commit;
