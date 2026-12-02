-- Kembaran PostgreSQL (preview) untuk docs/mssql/43_j073_semua.sql
alter table sementrack.transaksi_sumber add column if not exists j073_kode text, add column if not exists pola_salesman text;
update sementrack.transaksi_sumber set sumber = 'J073', mulai = date '2026-01-01' where sumber = 'J028';
insert into sementrack.transaksi_sumber (dist_code, sumber, mulai)
select d.dist_code, 'J073', date '2026-01-01' from public.distributor d where d.kode_erp is not null on conflict (dist_code) do nothing;
update sementrack.transaksi_sumber set j073_kode = '4094', pola_salesman = 'ISAE%' where dist_code = 'INSA-E' and j073_kode is null;
update sementrack.tabel_edit set kolom = '[{"name":"dist_code","label":"Distributor","tipe":"text","wajib":true},{"name":"sumber","label":"Sumber","tipe":"text","wajib":true,"pilihan":["J028","J073"]},{"name":"mulai","label":"Mulai (YYYY-MM-DD)","tipe":"text","wajib":true},{"name":"j073_kode","label":"Ambil dari J073 (kode ERP, kalau J073 sendiri kosong)","tipe":"text","wajib":false},{"name":"pola_salesman","label":"Pola salesman (mis. ISAE%)","tipe":"text","wajib":false}]'::jsonb
where id = 'transaksi_sumber';

create or replace function sementrack.transaksi_dari_j073(p_dari date, p_sampai date, p_erp text[] default null)
returns table(ditulis integer, dihapus integer, produk_belum_di_master integer)
language plpgsql security definer set search_path to 'sementrack', 'public', 'pg_temp' as $f$
declare v_hapus integer; v_tulis integer; v_lewat integer;
begin
  lock table public.transaksi in share row exclusive mode;
  drop table if exists _j; drop table if exists _r;
  create temp table _j on commit drop as
  select j.*, coalesce(sp.dist_code, b.dist_code) as tujuan
  from sementrack.sellout_j073 j
  join public.distributor b on b.kode_erp = j.dist_code
  left join lateral (select s2.dist_code from sementrack.transaksi_sumber s2
                     where s2.j073_kode = j.dist_code and s2.sumber = 'J073'
                       and ((s2.pola_salesman is not null and j.salesman_code like s2.pola_salesman)
                            or exists (select 1 from public.toko t where t.cust_code = j.customer_code and t.dist_code = s2.dist_code))
                     order by s2.dist_code limit 1) sp on true
  where j.do_date between p_dari and p_sampai and j.cust_group is null and (p_erp is null or j.dist_code = any(p_erp));
  create temp table _r on commit drop as
  select s.dist_code, k.kode, greatest(k.a0, p_dari, s.mulai) a, k.b
  from (select dist_code kode, date_trunc('month', do_date)::date a0, max(do_date) b from _j group by 1, 2) k
  join sementrack.transaksi_sumber s on s.sumber = 'J073'
   and (s.j073_kode = k.kode or (s.j073_kode is null and exists (select 1 from public.distributor d where d.dist_code = s.dist_code and d.kode_erp = k.kode)));
  delete from _r where a > b;
  delete from public.transaksi t using _r r where t.dist_code = r.dist_code and t.do_date between r.a and r.b;
  get diagnostics v_hapus = row_count;
  insert into public.toko (cust_code, cust_name, dist_code, dist_name, latitude, longitude, zona)
  select j.customer_code, max(j.customer_name), max(j.tujuan), max(dd.dist_name), 0, 0, '0'
  from _j j join _r r on r.dist_code = j.tujuan and r.kode = j.dist_code and j.do_date between r.a and r.b
  join public.distributor dd on dd.dist_code = j.tujuan
  where not exists (select 1 from public.toko t where t.cust_code = j.customer_code)
  group by j.customer_code;
  insert into public.transaksi (dist_code, distributor_name, do_date, do_no, mss_no_order, payment, customer_code, customer_name,
    parent_customer_code, parent_customer_name, cust_group, delivery_type, product_code, product_name, destination,
    order_qty, bonus_qty, total_qty, net_amount, salesman_code, sales_tim, pelunasan_hari)
  select j.tujuan, dd.dist_name, j.do_date, j.do_no, j.mss_no_order, j.payment, j.customer_code, j.customer_name,
    j.parent_code, j.parent_name, coalesce(j.cust_group, 'RETAIL'), j.delivery_type, j.product_code, j.product_name, j.destination,
    j.order_qty, coalesce(j.bonus_qty, 0), j.order_qty, j.net_amount, j.salesman_code, j.sales_tim, j.pelunasan_hari
  from _j j join _r r on r.dist_code = j.tujuan and r.kode = j.dist_code and j.do_date between r.a and r.b
  join public.distributor dd on dd.dist_code = j.tujuan
  where exists (select 1 from public.produk p where p.kode = j.product_code);
  get diagnostics v_tulis = row_count;
  select count(*) into v_lewat from _j j join _r r on r.dist_code = j.tujuan and r.kode = j.dist_code and j.do_date between r.a and r.b
  where not exists (select 1 from public.produk p where p.kode = j.product_code);
  return query select v_tulis, v_hapus, v_lewat;
end $f$;
