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
create view sementrack.v_promo_j073_efek as
with tm as (
  select j.dist_code, j.customer_code, date_trunc('month', j.do_date)::date as bulan, sum(coalesce(j.product_qty, j.order_qty)) as zak,
         max(case when nullif(btrim(j.promo_id), '') is not null then 1 else 0 end) as ada_promo
  from sementrack.sellout_j073 j where j.product_code ~ '^(CMT|RJW|CWC)[0-9]' group by 1, 2, 3
), pt as (
  select j.dist_code, nullif(btrim(j.promo_id), '') as promo_id, j.customer_code, date_trunc('month', j.do_date)::date as bulan,
         sum(coalesce(j.product_qty, j.order_qty)) as zak, sum(coalesce(j.bonus_qty, 0)) as zak_bonus, count(distinct j.do_no) as do_n,
         sum(coalesce(j.net_amount, 0)) as nilai_bersih, sum(abs(coalesce(j.bonus_amount, 0))) as bonus_amount, sum(abs(coalesce(j.discount_amount, 0))) as discount_amount,
         sum(abs(coalesce(j.cash_back_amount, 0))) as cash_back_amount, sum(abs(coalesce(j.promo_amount, 0))) as promo_amount, sum(greatest(abs(coalesce(j.promo_amount, 0)), abs(coalesce(j.bonus_amount, 0)) + abs(coalesce(j.discount_amount, 0)) + abs(coalesce(j.cash_back_amount, 0)))) as potongan
  from sementrack.sellout_j073 j
  where nullif(btrim(j.promo_id), '') is not null and j.product_code ~ '^(CMT|RJW|CWC)[0-9]' group by 1, 2, 3, 4
), p as (select dist_code, promo_id, min(bulan) as bulan_awal, max(bulan) as bulan_akhir from pt group by 1, 2
), banding as (
  select t.dist_code, t.promo_id, t.customer_code, t.bulan_saat, t.zak_saat, count(*) as bulan_tanpa, sum(tm.zak) as zak_tanpa
  from (select dist_code, promo_id, customer_code, count(*) as bulan_saat, sum(zak) as zak_saat from pt group by 1, 2, 3) t
  join p on p.dist_code = t.dist_code and p.promo_id = t.promo_id
  join tm on tm.dist_code = t.dist_code and tm.customer_code = t.customer_code and tm.ada_promo = 0
         and tm.bulan between (p.bulan_awal - interval '3 month')::date and (p.bulan_akhir + interval '3 month')::date
  group by 1, 2, 3, 4, 5
), b as (
  select dist_code, promo_id, count(*) as toko_banding, sum(bulan_saat) as bulan_saat, sum(zak_saat) as zak_saat, sum(bulan_tanpa) as bulan_tanpa, sum(zak_tanpa) as zak_tanpa
  from banding group by 1, 2
), agg as (
  select p.dist_code, p.promo_id, p.bulan_awal, p.bulan_akhir, count(distinct pt.customer_code) as toko, sum(pt.do_n) as do_n, count(distinct pt.bulan) as bulan_promo,
         sum(pt.zak) as zak, sum(pt.zak_bonus) as zak_bonus, sum(pt.nilai_bersih) as nilai_bersih, sum(pt.bonus_amount) as bonus_amount, sum(pt.discount_amount) as discount_amount,
         sum(pt.cash_back_amount) as cash_back_amount, sum(pt.promo_amount) as promo_amount, sum(pt.potongan) as potongan
  from p join pt on pt.dist_code = p.dist_code and pt.promo_id = p.promo_id group by 1, 2, 3, 4
)
select a.dist_code, a.promo_id, a.bulan_awal, a.bulan_akhir, a.toko::int, a.do_n::int, a.bulan_promo::int, round(a.zak, 3) as zak, round(a.zak_bonus, 3) as zak_bonus,
       round(a.nilai_bersih, 2) as nilai_bersih, round(a.bonus_amount, 2) as bonus_amount, round(a.discount_amount, 2) as discount_amount,
       round(a.cash_back_amount, 2) as cash_back_amount, round(a.promo_amount, 2) as promo_amount, round(a.potongan, 2) as potongan,
       coalesce(b.toko_banding, 0)::int as toko_banding, b.bulan_saat::int, round(b.zak_saat / nullif(b.bulan_saat, 0), 3) as zak_per_bulan_saat,
       b.bulan_tanpa::int, round(b.zak_tanpa / nullif(b.bulan_tanpa, 0), 3) as zak_per_bulan_tanpa
from agg a left join b on b.dist_code = a.dist_code and b.promo_id = a.promo_id;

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
