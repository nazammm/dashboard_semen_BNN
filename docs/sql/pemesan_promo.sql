-- Kembaran PostgreSQL (preview) untuk docs/mssql/48_pemesan_promo.sql
create or replace view sementrack.v_os_do_pemesan as
with rk as (
  select r.no_order, max(r.wilayah) as wilayah
  from sementrack.rekap_do r join sementrack.rekap_do_tiro x on x.tahun = r.tahun and x.jenis = r.jenis and x.baris = r.baris
  where x.tiro_kode = '4401' and r.wilayah is not null group by r.no_order
), o as (
  select o.*, split_part(o.distributor, ' - ', 1) as kode, split_part(o.order_no, ' - ', 1) as order_dasar from sementrack.v_outstanding_do o
)
select o.region, o.distributor, o.dist_nama, o.kode,
       case when o.kode = '4401' then coalesce(rk.wilayah, 'Bangunsukses (subdist belum tercatat)') else o.dist_nama end as pemesan,
       o.kode <> '4401' as akun_tiro_sendiri, o.status, o.semen, o.jalur,
       count(*)::int as orders, round(sum(o.sisa_ton), 3) as ton,
       round(sum(case when o.lewat_hari > 0 then o.sisa_ton else 0 end), 3) as ton_lewat,
       min(o.tanggal_order) as order_tertua, max(o.tanggal_order) as order_terbaru
from o left join rk on rk.no_order = o.order_dasar and o.kode = '4401'
group by 1, 2, 3, 4, 5, 6, 7, 8, 9;

drop view if exists sementrack.v_promo_j073_bulanan;
create view sementrack.v_promo_j073_bulanan as
select date_trunc('month', j.do_date)::date as periode, j.dist_code, j.product_code, max(j.product_name) as product_name,
       case when j.product_code like 'RJW%' then 'RJW' when j.product_code like 'CWC%' then 'CWC' else 'STR' end as semen,
       case when max(j.product_name) ~* '40\s*KG' then 40 else 50 end as kg,
       case when j.cust_group is null then 'RETAIL' else 'PROYEK' end as segmen,
       nullif(btrim(j.promo_id), '') as promo_id,
       count(distinct j.do_no)::int as do_n, count(distinct j.customer_code)::int as toko,
       round(sum(coalesce(j.product_qty, j.order_qty)), 3) as zak, round(sum(coalesce(j.bonus_qty, 0)), 3) as zak_bonus,
       round(sum(coalesce(j.net_amount, 0)), 2) as nilai_bersih, round(sum(abs(coalesce(j.bonus_amount, 0))), 2) as bonus_amount,
       round(sum(abs(coalesce(j.discount_amount, 0))), 2) as discount_amount, round(sum(abs(coalesce(j.cash_back_amount, 0))), 2) as cash_back_amount,
       round(sum(abs(coalesce(j.promo_amount, 0))), 2) as promo_amount, round(sum(greatest(abs(coalesce(j.promo_amount, 0)), abs(coalesce(j.bonus_amount, 0)) + abs(coalesce(j.discount_amount, 0)) + abs(coalesce(j.cash_back_amount, 0)))), 2) as potongan
from sementrack.sellout_j073 j
where j.product_code ~ '^(CMT|RJW|CWC)[0-9]'
group by 1, 2, 3, 5, 7, 8;

drop view if exists sementrack.v_promo_j073_efek;
drop view if exists sementrack.v_promo_produk;
create view sementrack.v_promo_produk as
select p.dist_code, date_trunc('month', p.do_date)::date as periode, coalesce(p.segmen, 'RETAIL') as segmen, p.jenis,
       case when p.jenis = 'produk' then '' when p.jenis = 'pakai_voucher' then 'Pemakaian voucher' else coalesce(p.promo, '(tanpa nama)') end as promo,
       max(p.promo_type) as promo_type, coalesce(p.product_code, '') as product_code, max(p.product_name) as product_name,
       case when p.product_name ilike '%40%KG%' then 40 when p.product_name ilike '%50%KG%' then 50 end as kg,
       count(distinct p.do_no)::int as do_n, count(distinct p.cust_code)::int as toko,
       round(sum(coalesce(p.qty, 0)), 3) as zak, round(sum(p.ton), 3) as ton, round(sum(coalesce(p.nilai, 0)), 2) as biaya, round(sum(coalesce(p.net_amount, 0)), 2) as net,
       count(distinct case when a.ada then p.do_no end)::int as do_promo, round(sum(case when a.ada then coalesce(p.qty, 0) else 0 end), 3) as zak_promo
from sementrack.promo_do p
cross join lateral (select p.jenis = 'produk' and exists (select 1 from sementrack.promo_do q where q.dist_code = p.dist_code and q.do_no = p.do_no
                      and q.jenis in ('potongan', 'voucher') and coalesce(q.product_code, '') = coalesce(p.product_code, '')) as ada) a
where p.ton > 0
group by 1, 2, 3, 4, 5, 7, 9;

create or replace view sementrack.v_wilayah_titik as
with c as (
  select j.dist_code, j.customer_code, max(nullif(btrim(j.kabupaten), '')) as kabupaten, max(nullif(btrim(j.kecamatan), '')) as kecamatan,
         max(nullif(upper(btrim(j.zona_kirim)), '')) as zona
  from sementrack.sellout_j073 j where j.do_date >= (current_date - interval '12 month')::date group by 1, 2
)
select c.dist_code, c.kabupaten, c.kecamatan, c.zona, round(avg(t.latitude::float)::numeric, 6) as lat, round(avg(t.longitude::float)::numeric, 6) as lng, count(*)::int as toko
from c join toko t on t.cust_code = c.customer_code
where t.latitude is not null and t.longitude is not null and t.latitude <> 0 and t.longitude <> 0
  and t.latitude between -11 and 6 and t.longitude between 95 and 141
group by 1, 2, 3, 4;
