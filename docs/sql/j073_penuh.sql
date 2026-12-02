-- Kembaran PostgreSQL (preview) untuk docs/mssql/38_j073_penuh.sql: transaksi semua daerah dari J073.
do $$ declare c text; begin
  foreach c in array array['product_qty numeric','bonus_qty numeric','salesman_code text','salesman_name text','do_status text','payment text',
    'mss_no_order text','tiro_no_order text','customer_tiro_code text','parent_code text','parent_name text','promo_id text','bonus_amount numeric',
    'discount_amount numeric','cash_back_amount numeric','promo_amount numeric','sales_tim text','pelunasan_hari numeric','destination text','dist_name text'] loop
    execute 'alter table sementrack.sellout_j073 add column if not exists ' || c;
  end loop;
end $$;

create table if not exists sementrack.transaksi_sumber (
  dist_code text primary key,
  sumber text not null check (sumber in ('J028','J073')),
  mulai date not null
);
insert into sementrack.transaksi_sumber (dist_code, sumber, mulai)
select d.dist_code, case when d.dist_code in ('INSA','INSA-E','PKB') then 'J028' else 'J073' end, date '2026-01-01'
from public.distributor d where d.kode_erp is not null
on conflict (dist_code) do nothing;

insert into sementrack.tabel_edit (id, urutan, grup, label, keterangan, objek, pk, kolom, filter, urut)
values ('transaksi_sumber', 80, 'Master', 'Sumber transaksi (J028 / J073)',
  'Per distributor: transaksi dari J028 atau J073 sejak tanggal mulai. J073 = dengan bonus, promo, salesman, status DO. Setelah diubah, upload ulang J073 rentang itu.',
  'sementrack.transaksi_sumber', array['dist_code'],
  '[{"name":"dist_code","label":"Distributor","tipe":"text","wajib":true},{"name":"sumber","label":"Sumber","tipe":"text","wajib":true,"pilihan":["J028","J073"]},{"name":"mulai","label":"Mulai (YYYY-MM-DD)","tipe":"text","wajib":true}]'::jsonb,
  '{}', 'dist_code')
on conflict (id) do update set urutan = excluded.urutan, grup = excluded.grup, label = excluded.label, keterangan = excluded.keterangan,
  objek = excluded.objek, pk = excluded.pk, kolom = excluded.kolom, filter = excluded.filter, urut = excluded.urut;

create or replace function sementrack.transaksi_dari_j073(p_dari date, p_sampai date, p_erp text[] default null)
returns table(ditulis integer, dihapus integer, produk_belum_di_master integer)
language plpgsql security definer set search_path to 'sementrack', 'public', 'pg_temp' as $f$
declare v_hapus integer; v_tulis integer; v_lewat integer;
begin
  lock table public.transaksi in share row exclusive mode;
  drop table if exists _r;
  create temp table _r on commit drop as
  select s.dist_code, d.kode_erp, greatest(date_trunc('month', j.do_date)::date, p_dari, s.mulai) a, max(j.do_date) b
  from sementrack.transaksi_sumber s join public.distributor d on d.dist_code = s.dist_code
  join sementrack.sellout_j073 j on j.dist_code = d.kode_erp and j.do_date between greatest(p_dari, s.mulai) and p_sampai
  where s.sumber = 'J073' and d.kode_erp is not null and (p_erp is null or d.kode_erp = any(p_erp))
  group by s.dist_code, d.kode_erp, date_trunc('month', j.do_date), s.mulai;
  delete from public.transaksi t using _r where t.dist_code = _r.dist_code and t.do_date between _r.a and _r.b;
  get diagnostics v_hapus = row_count;
  insert into public.toko (cust_code, cust_name, dist_code, dist_name, latitude, longitude, zona)
  select j.customer_code, max(j.customer_name), max(r.dist_code), max(dd.dist_name), 0, 0, '0'
  from sementrack.sellout_j073 j join _r r on j.dist_code = r.kode_erp and j.do_date between r.a and r.b
  join public.distributor dd on dd.dist_code = r.dist_code
  where not exists (select 1 from public.toko t where t.cust_code = j.customer_code)
  group by j.customer_code;
  insert into public.transaksi (dist_code, distributor_name, do_date, do_no, mss_no_order, payment, customer_code, customer_name,
    parent_customer_code, parent_customer_name, cust_group, delivery_type, product_code, product_name, destination,
    order_qty, bonus_qty, total_qty, net_amount, salesman_code, sales_tim, pelunasan_hari)
  select r.dist_code, coalesce(j.dist_name, dd.dist_name), j.do_date, j.do_no, j.mss_no_order, j.payment, j.customer_code, j.customer_name,
    j.parent_code, j.parent_name, coalesce(j.cust_group, 'RETAIL'), j.delivery_type, j.product_code, j.product_name, j.destination,
    j.order_qty, coalesce(j.bonus_qty, 0), j.order_qty, j.net_amount, j.salesman_code, j.sales_tim, j.pelunasan_hari
  from sementrack.sellout_j073 j join _r r on j.dist_code = r.kode_erp and j.do_date between r.a and r.b
  join public.distributor dd on dd.dist_code = r.dist_code
  where exists (select 1 from public.produk p where p.kode = j.product_code);
  get diagnostics v_tulis = row_count;
  select count(*) into v_lewat from sementrack.sellout_j073 j join _r r on j.dist_code = r.kode_erp and j.do_date between r.a and r.b
  where not exists (select 1 from public.produk p where p.kode = j.product_code);
  return query select v_tulis, v_hapus, v_lewat;
end $f$;

CREATE OR REPLACE FUNCTION sementrack.sellout_j073_simpan(p_rows json, p_user text, p_file text DEFAULT NULL::text)
 RETURNS TABLE(rows_saved integer, rows_deleted integer, ton numeric, date_from date, date_to date, dist_codes text[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sementrack', 'public', 'pg_temp'
AS $function$
declare v_old integer; v_new integer; v_ton numeric; v_from date; v_to date; v_dists text[];
begin
  if json_typeof(p_rows) <> 'array' or json_array_length(p_rows) = 0 then raise exception 'Tidak ada baris J073' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('sellout_j073'));
  create temp table _j073 on commit drop as
  select r.ord::int as baris, btrim(r.val ->> 0) as dist_code, (r.val ->> 1)::date as do_date, btrim(r.val ->> 2) as do_no,
         btrim(r.val ->> 3) as customer_code, nullif(btrim(r.val ->> 4), '') as customer_name,
         upper(btrim(r.val ->> 5)) as product_code, nullif(btrim(r.val ->> 6), '') as product_name,
         (r.val ->> 7)::numeric as order_qty, coalesce((r.val ->> 8)::numeric, 0) as net_amount,
         nullif(upper(btrim(r.val ->> 9)), '') as warehouse,
         nullif(btrim(r.val ->> 10), '') as delivery_type, nullif(upper(btrim(r.val ->> 11)), '') as zona_kirim,
         nullif(r.val ->> 12, '')::numeric as harga_kirim, nullif(r.val ->> 13, '')::numeric as diskon_kirim,
         nullif(r.val ->> 14, '')::numeric as tambah_kirim, nullif(r.val ->> 15, '')::numeric as handling,
         nullif(r.val ->> 16, '')::numeric as qty_kirim,
         nullif(upper(btrim(r.val ->> 17)), '') as kecamatan, nullif(upper(btrim(r.val ->> 18)), '') as kabupaten, nullif(upper(btrim(r.val ->> 19)), '') as cust_group,
         nullif(r.val ->> 20, '')::numeric as harga_produk, nullif(r.val ->> 21, '')::numeric as qty_sisa,
         nullif(r.val ->> 22, '')::numeric as product_qty, nullif(r.val ->> 23, '')::numeric as bonus_qty,
         nullif(btrim(r.val ->> 24), '') as salesman_code, nullif(btrim(r.val ->> 25), '') as salesman_name,
         nullif(btrim(r.val ->> 26), '') as do_status, nullif(btrim(r.val ->> 27), '') as payment,
         nullif(btrim(r.val ->> 28), '') as mss_no_order, nullif(btrim(r.val ->> 29), '') as tiro_no_order,
         nullif(btrim(r.val ->> 30), '') as customer_tiro_code, nullif(btrim(r.val ->> 31), '') as parent_code,
         nullif(btrim(r.val ->> 32), '') as parent_name, nullif(btrim(r.val ->> 33), '') as promo_id,
         nullif(r.val ->> 34, '')::numeric as bonus_amount, nullif(r.val ->> 35, '')::numeric as discount_amount,
         nullif(r.val ->> 36, '')::numeric as cash_back_amount, nullif(r.val ->> 37, '')::numeric as promo_amount,
         nullif(btrim(r.val ->> 38), '') as sales_tim, nullif(r.val ->> 39, '')::numeric as pelunasan_hari,
         nullif(btrim(r.val ->> 40), '') as destination, nullif(btrim(r.val ->> 41), '') as dist_name
  from json_array_elements(p_rows) with ordinality as r(val, ord);
  if exists (select 1 from _j073 where coalesce(dist_code, '') = '' or do_date is null or coalesce(do_no, '') = ''
                                     or coalesce(customer_code, '') = '' or coalesce(product_code, '') = '' or order_qty is null) then
    raise exception 'Baris J073 tidak lengkap (baris %)', (select min(baris) from _j073 where coalesce(dist_code, '') = '' or do_date is null
      or coalesce(do_no, '') = '' or coalesce(customer_code, '') = '' or coalesce(product_code, '') = '' or order_qty is null) using errcode = '22023';
  end if;
  insert into sementrack.sellout_j073_dist (dist_code, nama, j028_dist)
  select x.dist_code, coalesce((select d.dist_code from public.distributor d where d.kode_erp = x.dist_code limit 1), x.dist_code), null
  from (select distinct dist_code from _j073) x
  where not exists (select 1 from sementrack.sellout_j073_dist d where d.dist_code = x.dist_code);
  with r as (select x.dist_code, min(x.do_date) a, max(x.do_date) b from _j073 x group by 1),
       d as (delete from sementrack.sellout_j073 j using r where j.dist_code = r.dist_code and j.do_date between r.a and r.b returning 1)
  select count(*) into v_old from d;
  insert into sementrack.sellout_j073 (dist_code, do_date, do_no, customer_code, customer_name, product_code, product_name, order_qty, net_amount, warehouse,
                                       delivery_type, zona_kirim, harga_kirim, diskon_kirim, tambah_kirim, handling, qty_kirim, kecamatan, kabupaten, cust_group, harga_produk, qty_sisa, data_per,
                                       product_qty, bonus_qty, salesman_code, salesman_name, do_status, payment, mss_no_order, tiro_no_order, customer_tiro_code,
                                       parent_code, parent_name, promo_id, bonus_amount, discount_amount, cash_back_amount, promo_amount, sales_tim, pelunasan_hari, destination, dist_name)
  select x.dist_code, x.do_date, x.do_no, x.customer_code, x.customer_name, x.product_code, x.product_name, x.order_qty, x.net_amount, x.warehouse,
         x.delivery_type, x.zona_kirim, x.harga_kirim, x.diskon_kirim, x.tambah_kirim, x.handling, x.qty_kirim, x.kecamatan, x.kabupaten,
         nullif(x.cust_group, 'RETAIL'), x.harga_produk, x.qty_sisa, current_date,
         x.product_qty, x.bonus_qty, x.salesman_code, x.salesman_name, x.do_status, x.payment, x.mss_no_order, x.tiro_no_order, x.customer_tiro_code,
         x.parent_code, x.parent_name, x.promo_id, x.bonus_amount, x.discount_amount, x.cash_back_amount, x.promo_amount, x.sales_tim, x.pelunasan_hari, x.destination, x.dist_name
  from _j073 x;
  select count(*), coalesce(sum(sementrack.j073_ton(x.product_code, x.product_name, x.order_qty)), 0), min(x.do_date), max(x.do_date),
         array_agg(distinct x.dist_code order by x.dist_code)
    into v_new, v_ton, v_from, v_to, v_dists from _j073 x;
  perform sementrack.transaksi_dari_j073(v_from, v_to, v_dists);
  insert into sementrack.kelola_log (dataset, aksi, created_by, source, file_name, date_from, date_to, dist_codes, rows_read, rows_saved, rows_deleted, status, finished_at)
  values ('j073', 'upload', p_user, 'file', p_file, v_from, v_to, v_dists, v_new, v_new, v_old, 'selesai', now());
  return query select v_new, v_old, v_ton, v_from, v_to, v_dists;
end $function$;

CREATE OR REPLACE FUNCTION sementrack.transaksi_commit(p_log bigint)
 RETURNS TABLE(rows_saved integer, rows_deleted integer, date_from date, date_to date, dist_codes text[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sementrack', 'public', 'pg_temp'
AS $function$
declare v_from date; v_to date; v_dists text[]; v_user text; v_saved integer; v_deleted integer; v_dup text; v_dup_n integer;
begin
  select l.date_from, l.date_to, l.dist_codes, l.created_by into v_from, v_to, v_dists, v_user
  from sementrack.kelola_log l where l.id = p_log and l.dataset = 'transaksi' and l.aksi = 'upload' and l.status = 'proses' for update;
  if not found then raise exception 'upload % tidak ditemukan atau sudah selesai', p_log using errcode = '22023'; end if;
  if not exists (select 1 from sementrack.transaksi_staging s where s.log_id = p_log) then
    raise exception 'tidak ada baris untuk disimpan' using errcode = '22023';
  end if;

  -- Nomor DO unik per distributor (bukan antar distributor). DO distributor yang sama yang sudah ada
  -- di LUAR rentang tanggal file = kemungkinan data dobel / tanggal salah: tolak.
  select count(*), string_agg(dist_code || ' ' || do_no, ', ') filter (where rn <= 5) into v_dup_n, v_dup
  from (select s.dist_code, s.do_no, row_number() over (order by s.dist_code, s.do_no) rn
        from (select distinct dist_code, do_no from sementrack.transaksi_staging where log_id = p_log) s
        where exists (select 1 from public.transaksi t where t.dist_code = s.dist_code and t.do_no = s.do_no
                      and not (t.do_date between v_from and v_to))) x;
  if v_dup_n > 0 then
    raise exception '% nomor DO di file sudah ada di tanggal lain untuk distributor yang sama, mis. %. Periksa file agar tidak dobel.', v_dup_n, v_dup using errcode = '22023';
  end if;

  -- Kode produk / distributor harus sudah ada di master (foreign key). Beri pesan yang jelas sebelum database menolak.
  if to_regclass('public.produk') is not null then
    select string_agg(x, ', ') into v_dup from (select distinct s.product_code x from sementrack.transaksi_staging s
      where s.log_id = p_log and not exists (select 1 from public.produk p where p.kode = s.product_code) order by 1 limit 10) z;
    if v_dup is not null then raise exception 'Kode produk belum terdaftar di master produk: %. Tambahkan dulu ke tabel produk.', v_dup using errcode = '22023'; end if;
  end if;
  if to_regclass('public.distributor') is not null then
    select string_agg(x, ', ') into v_dup from (select distinct s.dist_code x from sementrack.transaksi_staging s
      where s.log_id = p_log and not exists (select 1 from public.distributor d where d.dist_code = s.dist_code) order by 1 limit 10) z;
    if v_dup is not null then raise exception 'Kode distributor belum terdaftar di master distributor: %.', v_dup using errcode = '22023'; end if;
  end if;

  lock table public.transaksi in share row exclusive mode;
  delete from sementrack.transaksi_staging s where s.log_id = p_log
    and exists (select 1 from sementrack.transaksi_sumber x where x.dist_code = s.dist_code and x.sumber = 'J073' and s.do_date >= x.mulai);
  delete from public.transaksi t where t.do_date between v_from and v_to and t.dist_code = any(v_dists)
    and not exists (select 1 from sementrack.transaksi_sumber x where x.dist_code = t.dist_code and x.sumber = 'J073' and t.do_date >= x.mulai);
  get diagnostics v_deleted = row_count;

  insert into public.transaksi (dist_code, distributor_name, do_date, do_no, mss_no_order, payment, customer_code, customer_name,
    parent_customer_code, parent_customer_name, cust_group, delivery_type, product_code, product_name, destination,
    order_qty, bonus_qty, total_qty, net_amount, salesman_code, sales_tim, pelunasan_hari)
  select dist_code, distributor_name, do_date, do_no, mss_no_order, payment, customer_code, customer_name,
    parent_customer_code, parent_customer_name, cust_group, delivery_type, product_code, product_name, destination,
    order_qty, bonus_qty, total_qty, net_amount, salesman_code, sales_tim, pelunasan_hari
  from sementrack.transaksi_staging s where s.log_id = p_log;
  get diagnostics v_saved = row_count;

  delete from sementrack.transaksi_staging s where s.log_id = p_log;
  update sementrack.kelola_log l set status = 'selesai', finished_at = now(), rows_saved = v_saved, rows_deleted = v_deleted where l.id = p_log;

  -- status sinkronisasi ikut diperbarui (dipakai info "diperbarui" di web)
  update public.status_sync
     set tanggal_update = (now() at time zone 'Asia/Jakarta')::date,
         jam_update = date_trunc('minute', (now() at time zone 'Asia/Jakarta')::time),
         keterangan = 'Upload transaksi lewat web oleh ' || v_user
   where id = 1;

  return query select v_saved, v_deleted, v_from, v_to, v_dists;
end $function$;

select * from sementrack.transaksi_dari_j073(date '2026-01-01', current_date, null);
