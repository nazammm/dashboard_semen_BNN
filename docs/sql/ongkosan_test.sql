-- Kembaran PostgreSQL (preview) untuk docs/mssql/51_ongkosan_test.sql
drop view if exists sementrack.v_ongkosan_test;
drop view if exists sementrack.v_ongkosan_truk;
create or replace view sementrack.v_ongkos_truk_do as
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
         case when tb.total_baris > 0 then case when r.total > 0 then r.total end
              when t.biaya > 0 then t.biaya * r.ton / nullif(ts.ton_semen + coalesce(m.ton_non_semen, 0), 0) end as biaya,
         case when tb.total_baris > 0 then case when r.total > 0 then 'per_baris' end when t.biaya > 0 then 'bagi_berat' end as sumber
  from r join sementrack.v_ongkos_trip t on t.dist_code = r.dist_code and t.periode = r.periode and t.foad = r.foad
  join ts on ts.dist_code = r.dist_code and ts.foad = r.foad
  left join tb on tb.dist_code = r.dist_code and tb.foad = r.foad
  left join sementrack.v_muatan_trip m on m.dist_code = r.dist_code and m.foad = r.foad
  where not t.ke_gudang and t.status_transporter <> 'truk_toko'
)
select dist_code, do_no, coalesce(product_code, '') as product_code, min(periode) as periode_kirim, sum(qty) as zak_kirim,
       sum(case when sumber is not null then qty else 0 end) as zak_truk, sum(case when sumber = 'per_baris' then qty else 0 end) as zak_per_baris,
       sum(coalesce(biaya, 0)) as truk
from x group by 1, 2, 3;

create view sementrack.v_ongkosan_test as
with s0 as (
  select j.dist_code, j.do_no, j.product_code, j.product_name, j.do_date, upper(btrim(coalesce(j.zona_kirim, ''))) as zona, coalesce(j.warehouse, '') as warehouse,
         j.delivery_type, coalesce(j.product_qty, j.order_qty) as zak, sementrack.j073_ton(j.product_code, j.product_name, coalesce(j.product_qty, j.order_qty)) as ton,
         (coalesce(j.harga_kirim, 0) <> 0 or coalesce(j.diskon_kirim, 0) <> 0 or coalesce(j.tambah_kirim, 0) <> 0) as rinci,
         (coalesce(j.harga_kirim, 0) - coalesce(j.diskon_kirim, 0) + coalesce(j.tambah_kirim, 0)) * j.order_qty as ongkir_baris,
         coalesce(j.handling, 0) * j.order_qty as handling_baris
  from sementrack.sellout_j073 j
  where sementrack.j073_ton(j.product_code, j.product_name, coalesce(j.product_qty, j.order_qty)) > 0 and coalesce(j.product_qty, j.order_qty) > 0
), s as (
  select dist_code, do_no, product_code, max(product_name) as product_name, min(do_date) as do_date, max(zona) as zona, max(warehouse) as warehouse,
         max(delivery_type) as delivery_type, sum(zak) as zak, sum(ton) as ton,
         sum(case when rinci then zak else 0 end) as zak_rinci, sum(case when rinci then ongkir_baris else 0 end) as ongkir,
         sum(case when rinci then handling_baris else 0 end) as handling
  from s0 group by 1, 2, 3
), d0 as (
  select s.*, tm.delivery_type as tipe_harga, coalesce(tm.delivery_type like 'LOCO%', false) as loco,
         tk.transport, tk.subsidi, tk.handling as t_handling, tk.subsidi2, tk.ongkir as t_ongkir, t.zak_truk, t.truk
  from s
  left join sementrack.v_ongkos_truk_do t on t.dist_code = s.dist_code and t.do_no = s.do_no and t.product_code = s.product_code
  left join lateral (select m.delivery_type from sementrack.harga_tipe_map m where m.kode = upper(split_part(btrim(s.delivery_type), ' ', 1)) limit 1) tm on true
  left join lateral (select coalesce(hk.transport, 0) as transport, coalesce(hk.subsidi, 0) as subsidi, coalesce(hk.handling, 0) as handling,
                            coalesce(hk.subsidi2, 0) as subsidi2, hk.ongkir
                     from sementrack.harga_kirim hk
                     where coalesce(tm.delivery_type, '') not like 'LOCO%' and hk.dist_code = s.dist_code and hk.product_code = s.product_code
                       and hk.delivery_type = tm.delivery_type and hk.zone = s.zona
                       and s.do_date >= hk.berlaku_dari and (hk.berlaku_sampai is null or s.do_date <= hk.berlaku_sampai)
                     order by case when hk.warehouse = s.warehouse then 0 else 1 end, hk.berlaku_dari desc limit 1) tk on true
), d as (
  select d0.*, case when loco then zak else zak_rinci end as zak_tagih, case when loco then 0 else ongkir end as tagih,
         case when loco then 0 else handling end as handling_toko,
         case when coalesce(zak_truk, 0) > 0 and (loco or zak_rinci > 0) then least(zak_truk, case when loco then zak else zak_rinci end) else 0 end as zak_both
  from d0
)
select d.dist_code, date_trunc('month', d.do_date)::date as periode, d.product_code, max(d.product_name) as product_name,
       round(sum(d.ton) * 1000 / nullif(sum(d.zak), 0))::int as kg,
       coalesce(d.tipe_harga, upper(split_part(btrim(coalesce(d.delivery_type, '?')), ' ', 1))) as tipe, d.loco, d.zona, d.warehouse,
       round(sum(d.zak), 2) as zak,
       round(sum(case when d.loco or d.t_ongkir is not null then d.zak else 0 end), 2) as zak_bertarif,
       round(sum(d.zak * case when d.loco then 0 else d.transport end), 2) as transport_x,
       round(sum(d.zak * case when d.loco then 0 else d.subsidi end), 2) as subsidi_x,
       round(sum(d.zak * case when d.loco then 0 else d.t_handling end), 2) as handling_x,
       round(sum(d.zak * case when d.loco then 0 else d.subsidi2 end), 2) as handling_disc_x,
       round(sum(d.zak * case when d.loco then 0 else d.t_ongkir end), 2) as ongkir_x,
       round(sum(d.zak_tagih), 2) as zak_tagih, round(sum(d.tagih), 2) as tagih_x, round(sum(d.handling_toko), 2) as handling_toko_x,
       round(sum(coalesce(d.zak_truk, 0)), 2) as zak_truk, round(sum(coalesce(d.truk, 0)), 2) as truk_x, round(sum(d.zak_both), 2) as zak_both,
       round(sum(case when d.zak_both > 0 then d.tagih / nullif(d.zak_tagih, 0) * d.zak_both else 0 end), 2) as tagih_both_x,
       round(sum(case when d.zak_both > 0 then d.truk / nullif(d.zak_truk, 0) * d.zak_both else 0 end), 2) as truk_both_x
from d
group by d.dist_code, date_trunc('month', d.do_date)::date, d.product_code, coalesce(d.tipe_harga, upper(split_part(btrim(coalesce(d.delivery_type, '?')), ' ', 1))),
         d.loco, d.zona, d.warehouse;
