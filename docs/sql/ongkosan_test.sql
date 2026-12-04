-- Kembaran PostgreSQL (preview) untuk docs/mssql/51_ongkosan_test.sql
drop view if exists sementrack.v_ongkosan_test;
create view sementrack.v_ongkosan_test as
with s as (
  select j.dist_code, date_trunc('month', j.do_date)::date as periode, j.do_date, j.product_code, j.product_name,
         upper(btrim(coalesce(j.zona_kirim, ''))) as zona, coalesce(j.warehouse, '') as warehouse, j.delivery_type,
         coalesce(j.product_qty, j.order_qty) as zak, sementrack.j073_ton(j.product_code, j.product_name, coalesce(j.product_qty, j.order_qty)) as ton,
         case when coalesce(j.harga_kirim, 0) <> 0 or coalesce(j.diskon_kirim, 0) <> 0 or coalesce(j.tambah_kirim, 0) <> 0
              then (coalesce(j.harga_kirim, 0) - coalesce(j.diskon_kirim, 0) + coalesce(j.tambah_kirim, 0) + coalesce(j.handling, 0)) * j.order_qty end as tagih_baris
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
       min(tk.berlaku_dari) as tarif_dari, max(tk.berlaku_dari) as tarif_sampai,
       round(sum(case when tm.delivery_type like 'LOCO%' or s.tagih_baris is not null then s.zak else 0 end), 2) as zak_tagih,
       round(sum(case when tm.delivery_type like 'LOCO%' then 0 else s.tagih_baris end), 2) as tagih_x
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

create or replace view sementrack.v_ongkosan_truk as
with r as (
  select k.dist_code, k.periode, k.foad, k.do_no, k.product_code, k.qty, k.total, k.ton from sementrack.ongkos_kirim k
  where k.ton > 0 and k.qty > 0 and coalesce(btrim(k.do_no), '') not in ('-', '')
  union all
  select l.dist_code, l.periode, l.foad, l.do_no, l.product_code, l.qty, coalesce(l.jml_harga, 0), l.ton from sementrack.logistik_kirim l
  where l.ton > 0 and l.qty > 0 and coalesce(btrim(l.do_no), '') not in ('-', '') and coalesce(l.jalur, '') not in ('gudang_gudang', 'pabrik_gudang')
    and not exists (select 1 from sementrack.ongkos_kirim k where k.dist_code = l.dist_code and k.foad = l.foad)
), tb as (select b.dist_code, b.foad, sum(b.total) as total_baris from sementrack.v_ongkos_baris b group by 1, 2
), ts as (select dist_code, foad, sum(ton) as ton_semen from r group by 1, 2
), x as (
  select r.dist_code, r.periode, r.do_no, r.product_code, r.qty,
         case when tb.total_baris > 0 then r.total when t.biaya > 0 then t.biaya * r.ton / nullif(ts.ton_semen + coalesce(m.ton_non_semen, 0), 0) end as biaya,
         case when tb.total_baris > 0 then 'per_baris' when t.biaya > 0 then 'bagi_berat' end as sumber
  from r join sementrack.v_ongkos_trip t on t.dist_code = r.dist_code and t.periode = r.periode and t.foad = r.foad
  join ts on ts.dist_code = r.dist_code and ts.foad = r.foad
  left join tb on tb.dist_code = r.dist_code and tb.foad = r.foad
  left join sementrack.v_muatan_trip m on m.dist_code = r.dist_code and m.foad = r.foad
  where not t.ke_gudang and t.status_transporter <> 'truk_toko'
), j as (
  select s.dist_code, s.do_no, s.product_code, min(s.do_date) as do_date, max(s.delivery_type) as delivery_type,
         max(upper(btrim(coalesce(s.zona_kirim, '')))) as zona, max(coalesce(s.warehouse, '')) as warehouse
  from sementrack.sellout_j073 s group by 1, 2, 3
)
select x.dist_code, coalesce(date_trunc('month', j.do_date)::date, x.periode) as periode, x.product_code,
       coalesce(tm.delivery_type, upper(split_part(btrim(coalesce(j.delivery_type, '?')), ' ', 1))) as tipe,
       coalesce(j.zona, '') as zona, coalesce(j.warehouse, '') as warehouse,
       round(sum(x.qty), 2) as zak_kirim, round(sum(case when x.sumber is not null then x.qty else 0 end), 2) as zak_truk,
       round(sum(case when x.sumber = 'per_baris' then x.qty else 0 end), 2) as zak_per_baris, round(sum(coalesce(x.biaya, 0)), 2) as truk_x
from x left join j on j.dist_code = x.dist_code and j.do_no = x.do_no and j.product_code = x.product_code
left join lateral (select m.delivery_type from sementrack.harga_tipe_map m where m.kode = upper(split_part(btrim(j.delivery_type), ' ', 1)) limit 1) tm on true
group by 1, 2, 3, 4, 5, 6;
