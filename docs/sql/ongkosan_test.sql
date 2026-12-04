-- Kembaran PostgreSQL (preview) untuk docs/mssql/51_ongkosan_test.sql
create or replace view sementrack.v_ongkosan_test as
with s as (
  select j.dist_code, date_trunc('month', j.do_date)::date as periode, j.do_date, j.product_code, j.product_name,
         upper(btrim(coalesce(j.zona_kirim, ''))) as zona, coalesce(j.warehouse, '') as warehouse, j.delivery_type,
         coalesce(j.product_qty, j.order_qty) as zak, sementrack.j073_ton(j.product_code, j.product_name, coalesce(j.product_qty, j.order_qty)) as ton
  from sementrack.sellout_j073 j
  where sementrack.j073_ton(j.product_code, j.product_name, coalesce(j.product_qty, j.order_qty)) > 0 and coalesce(j.product_qty, j.order_qty) > 0
)
select s.dist_code, s.periode, s.product_code, max(s.product_name) as product_name,
       round(sum(s.ton) * 1000 / nullif(sum(s.zak), 0))::int as kg,
       coalesce(tm.delivery_type, upper(split_part(btrim(coalesce(s.delivery_type, '?')), ' ', 1))) as tipe,
       coalesce(tm.delivery_type like 'LOCO%', false) as loco, s.zona, s.warehouse,
       round(sum(s.zak), 2) as zak,
       round(sum(case when tm.delivery_type like 'LOCO%' or tk.ongkir is not null then s.zak else 0 end), 2) as zak_bertarif,
       round(sum(s.zak * case when tm.delivery_type like 'LOCO%' then 0 else tk.transport end), 2) as transport_x,
       round(sum(s.zak * case when tm.delivery_type like 'LOCO%' then 0 else tk.subsidi end), 2) as subsidi_x,
       round(sum(s.zak * case when tm.delivery_type like 'LOCO%' then 0 else tk.handling end), 2) as handling_x,
       round(sum(s.zak * case when tm.delivery_type like 'LOCO%' then 0 else tk.subsidi2 end), 2) as handling_disc_x,
       round(sum(s.zak * case when tm.delivery_type like 'LOCO%' then 0 else tk.ongkir end), 2) as ongkir_x,
       min(tk.berlaku_dari) as tarif_dari, max(tk.berlaku_dari) as tarif_sampai
from s
left join lateral (select m.delivery_type from sementrack.harga_tipe_map m
                   where m.kode = upper(split_part(btrim(s.delivery_type), ' ', 1)) limit 1) tm on true
left join lateral (select coalesce(hk.transport, 0) as transport, coalesce(hk.subsidi, 0) as subsidi, coalesce(hk.handling, 0) as handling,
                          coalesce(hk.subsidi2, 0) as subsidi2, hk.ongkir, hk.berlaku_dari
                   from sementrack.harga_kirim hk
                   where coalesce(tm.delivery_type, '') not like 'LOCO%' and hk.dist_code = s.dist_code and hk.product_code = s.product_code
                     and hk.delivery_type = tm.delivery_type and hk.zone = s.zona
                     and s.do_date >= hk.berlaku_dari and (hk.berlaku_sampai is null or s.do_date <= hk.berlaku_sampai)
                   order by case when hk.warehouse = s.warehouse then 0 else 1 end, hk.berlaku_dari desc limit 1) tk on true
group by s.dist_code, s.periode, s.product_code, coalesce(tm.delivery_type, upper(split_part(btrim(coalesce(s.delivery_type, '?')), ' ', 1))),
         coalesce(tm.delivery_type like 'LOCO%', false), s.zona, s.warehouse;
