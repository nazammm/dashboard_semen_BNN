-- Kembaran PostgreSQL (preview) untuk docs/mssql/49_ongkos_perjalanan.sql
create or replace view sementrack.v_ongkos_perjalanan as
with b as (
  select o.dist_code, o.periode, o.foad, o.do_no, sum(o.ton) as ton from sementrack.v_ongkos_baris o
  where o.ton > 0 and coalesce(btrim(o.do_no), '') not in ('-', '') group by 1, 2, 3, 4
), z as (
  select s.dist_code, s.do_no, sum(s.order_qty) as zak, sum(sementrack.j073_ton(s.product_code, s.product_name, s.order_qty)) as ton
  from sementrack.sellout_j073 s where sementrack.j073_ton(s.product_code, s.product_name, s.order_qty) > 0 group by 1, 2
), bd as (
  select b.dist_code, b.periode, b.foad, b.do_no, b.ton, d.customer_code,
         case when d.ton_kirim > 0 and d.tagih is not null then d.tagih * b.ton / d.ton_kirim end as tagih,
         case when z.ton > 0 then z.zak * b.ton / z.ton end as zak
  from b left join sementrack.v_ongkos_do d on d.dist_code = b.dist_code and d.periode = b.periode and d.do_no = b.do_no
  left join z on z.dist_code = b.dist_code and z.do_no = b.do_no
)
select t.dist_code, t.periode, t.foad, t.kirim_date, t.transporter, t.truk, t.zona, t.tujuan, t.segmen, t.status_transporter, t.jalur,
       t.truk_max_ton, round(t.ton, 3) as ton, round(m.ton_non_semen, 3) as ton_non_semen, coalesce(m.campur, false) as campur, round(t.biaya, 2) as biaya,
       count(distinct bd.do_no)::int as jumlah_do, count(distinct bd.customer_code)::int as toko,
       round(sum(bd.zak), 2) as zak, round(sum(bd.tagih), 2) as tagih, round(sum(case when bd.tagih is null then bd.ton else 0 end), 3) as ton_tanpa_tagih
from sementrack.v_ongkos_trip t
join bd on bd.dist_code = t.dist_code and bd.periode = t.periode and bd.foad = t.foad
left join sementrack.v_muatan_trip m on m.dist_code = t.dist_code and m.foad = t.foad
where not t.ke_gudang
group by t.dist_code, t.periode, t.foad, t.kirim_date, t.transporter, t.truk, t.zona, t.tujuan, t.segmen, t.status_transporter, t.jalur,
         t.truk_max_ton, t.ton, m.ton_non_semen, m.campur, t.biaya;
