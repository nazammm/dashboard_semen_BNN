-- kembaran PG dari docs/mssql/36_ongkos_kemasan.sql (pratinjau)
create or replace view sementrack.v_ongkos_kemasan as
with d as (
  select o.dist_code, o.periode, o.do_no, o.biaya, o.ton_kirim, o.ton_do, o.tagih, upper(btrim(coalesce(o.zona_kirim, ''))) as zona, o.tipe_kirim,
         (o.tagih_sumber = 'floor') as is_floor
  from sementrack.v_ongkos_do o where o.ton_do > 0
), l as (
  select s.dist_code, s.do_no, s.order_qty, x.ton, round(x.ton * 1000 / s.order_qty)::int as kg,
         case when coalesce(s.harga_kirim, 0) <> 0 or coalesce(s.diskon_kirim, 0) <> 0 or coalesce(s.tambah_kirim, 0) <> 0
              then (coalesce(s.harga_kirim, 0) - coalesce(s.diskon_kirim, 0) + coalesce(s.tambah_kirim, 0)) * s.order_qty end as tagih_baris
  from sementrack.sellout_j073 s cross join lateral (select sementrack.j073_ton(s.product_code, s.product_name, s.order_qty) as ton) x
  where s.order_qty > 0 and x.ton > 0
)
select d.dist_code, d.periode, d.zona, d.tipe_kirim, l.kg as kemasan_kg, count(distinct d.do_no) as jumlah_do,
       sum(l.order_qty * d.ton_kirim / d.ton_do) as zak, sum(l.ton * d.ton_kirim / d.ton_do) as ton,
       sum(d.biaya * l.ton / d.ton_do) as biaya,
       sum(coalesce(l.tagih_baris * d.ton_kirim / d.ton_do, d.tagih * l.ton / d.ton_do)) filter (where not d.is_floor) as tagih,
       sum(case when not d.is_floor and (l.tagih_baris is not null or d.tagih is not null) then l.order_qty * d.ton_kirim / d.ton_do end) as zak_tagih,
       sum(case when not d.is_floor and l.tagih_baris is not null then l.order_qty * d.ton_kirim / d.ton_do end) as zak_rincian
from d join l on l.dist_code = d.dist_code and l.do_no = d.do_no
group by d.dist_code, d.periode, d.zona, d.tipe_kirim, l.kg;
grant select on sementrack.v_ongkos_kemasan to public;
