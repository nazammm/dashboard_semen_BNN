-- Kembaran PostgreSQL (preview) untuk docs/mssql/51_ongkosan_test.sql
drop view if exists sementrack.v_ongkir_selisih_do;
drop view if exists sementrack.v_ongkosan_test;
drop view if exists sementrack.v_ongkosan_do;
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

create view sementrack.v_ongkosan_do as
with s0 as (
  select j.dist_code, j.do_no, j.product_code, j.product_name, j.do_date, upper(btrim(coalesce(j.zona_kirim, ''))) as zona, coalesce(j.warehouse, '') as warehouse,
         j.delivery_type, coalesce(j.product_qty, j.order_qty) as zak, j.order_qty, coalesce(j.cust_group, 'RETAIL') as segmen,
         sementrack.j073_ton(j.product_code, j.product_name, coalesce(j.product_qty, j.order_qty)) as ton,
         (coalesce(j.harga_kirim, 0) <> 0 or coalesce(j.diskon_kirim, 0) <> 0 or coalesce(j.tambah_kirim, 0) <> 0) as rinci,
         coalesce(j.harga_kirim, 0) as dp, coalesce(j.diskon_kirim, 0) as dd, coalesce(j.tambah_kirim, 0) as da, coalesce(j.handling, 0) as hc, j.harga_produk
  from sementrack.sellout_j073 j
  where sementrack.j073_ton(j.product_code, j.product_name, coalesce(j.product_qty, j.order_qty)) > 0 and coalesce(j.product_qty, j.order_qty) > 0
), s as (
  select dist_code, do_no, product_code, max(product_name) as product_name, min(do_date) as do_date, max(zona) as zona, max(warehouse) as warehouse,
         max(delivery_type) as delivery_type, sum(zak) as zak, sum(ton) as ton, max(segmen) as segmen,
         sum(case when rinci then zak else 0 end) as zak_rinci, sum(case when rinci then order_qty else 0 end) as zak_order_rinci,
         sum(case when rinci then dp * order_qty else 0 end) as dp_x, sum(case when rinci then dd * order_qty else 0 end) as dd_x,
         sum(case when rinci then da * order_qty else 0 end) as da_x, sum(case when rinci then hc * order_qty else 0 end) as handling,
         sum(case when not rinci then zak else 0 end) as zak_nr, sum(case when not rinci then order_qty else 0 end) as order_nr,
         sum(case when not rinci and harga_produk is not null then order_qty else 0 end) as order_nr_harga,
         sum(case when not rinci and harga_produk is not null then harga_produk * order_qty else 0 end) as harga_nr_x
  from s0 group by 1, 2, 3
), d0 as (
  select s.*, s.dp_x - s.dd_x + s.da_x as ongkir, tm.delivery_type as tipe_harga, coalesce(tm.delivery_type like 'LOCO%', false) as loco,
         coalesce(tm.delivery_type, upper(split_part(btrim(coalesce(s.delivery_type, '?')), ' ', 1))) as tipe,
         tk.transport as c_transport, tk.subsidi as c_subsidi, tk.handling as c_handling, tk.subsidi2 as c_subsidi2, tk.ongkir as c_ongkir, tk.berlaku_dari as c_dari,
         tp.transport as p_transport, tp.subsidi as p_subsidi, tp.handling as p_handling, tp.subsidi2 as p_subsidi2, tp.ongkir as p_ongkir, tp.berlaku_dari as p_dari,
         t.zak_truk, t.truk, hl.loco as harga_loco, hlp.loco as loco_prev
  from s
  left join sementrack.v_ongkos_truk_do t on t.dist_code = s.dist_code and t.do_no = s.do_no and t.product_code = s.product_code
  left join lateral (select m.delivery_type from sementrack.harga_tipe_map m where m.kode = upper(split_part(btrim(s.delivery_type), ' ', 1)) limit 1) tm on true
  left join lateral (select coalesce(hk.transport, 0) as transport, coalesce(hk.subsidi, 0) as subsidi, coalesce(hk.handling, 0) as handling,
                            coalesce(hk.subsidi2, 0) as subsidi2, hk.ongkir, hk.berlaku_dari
                     from sementrack.harga_kirim hk
                     where coalesce(tm.delivery_type, '') not like 'LOCO%' and hk.dist_code = s.dist_code and hk.product_code = s.product_code
                       and hk.delivery_type = tm.delivery_type and hk.zone = s.zona
                       and s.do_date >= hk.berlaku_dari and (hk.berlaku_sampai is null or s.do_date <= hk.berlaku_sampai)
                     order by case when hk.warehouse = s.warehouse then 0 else 1 end, hk.berlaku_dari desc limit 1) tk on true
  left join lateral (select coalesce(hk.transport, 0) as transport, coalesce(hk.subsidi, 0) as subsidi, coalesce(hk.handling, 0) as handling,
                            coalesce(hk.subsidi2, 0) as subsidi2, hk.ongkir, hk.berlaku_dari
                     from sementrack.harga_kirim hk
                     where coalesce(tm.delivery_type, '') not like 'LOCO%' and hk.dist_code = s.dist_code and hk.product_code = s.product_code
                       and hk.delivery_type = tm.delivery_type and hk.zone = s.zona and hk.berlaku_sampai < s.do_date
                     order by case when hk.warehouse = s.warehouse then 0 else 1 end, hk.berlaku_sampai desc limit 1) tp on true
  left join lateral (select coalesce(h.price, h.net_price) as loco from sementrack.harga_loco h
                     where s.zak_nr > 0 and h.dist_code = s.dist_code and h.product_code = s.product_code
                       and s.do_date >= h.berlaku_dari and (h.berlaku_sampai is null or s.do_date <= h.berlaku_sampai)
                     order by (h.warehouse = s.warehouse) desc, h.berlaku_dari desc limit 1) hl on true
  left join lateral (select coalesce(h.price, h.net_price) as loco from sementrack.harga_loco h
                     where s.zak_nr > 0 and h.dist_code = s.dist_code and h.product_code = s.product_code and h.berlaku_sampai < s.do_date
                     order by (h.warehouse = s.warehouse) desc, h.berlaku_sampai desc limit 1) hlp on true
), dv as (
  select d0.*,
         (not loco and zak_order_rinci > 0 and p_ongkir is not null
          and not coalesce(c_ongkir is not null and abs((ongkir + handling) / zak_order_rinci - c_ongkir) <= 1, false)
          and abs((ongkir + handling) / zak_order_rinci - p_ongkir) <= 1)::int as tarif_lama,
         case when not loco and zak_nr > 0 and order_nr_harga = order_nr then harga_nr_x / order_nr end as hz
  from d0
), d1 as (
  select dv.*,
         case when tarif_lama = 1 then p_transport else c_transport end as transport, case when tarif_lama = 1 then p_subsidi else c_subsidi end as subsidi,
         case when tarif_lama = 1 then p_handling else c_handling end as t_handling, case when tarif_lama = 1 then p_subsidi2 else c_subsidi2 end as subsidi2,
         case when tarif_lama = 1 then p_ongkir else c_ongkir end as t_ongkir, case when tarif_lama = 1 then p_dari else c_dari end as berlaku_dari,
         case when hz is null then null
              when harga_loco is not null and c_ongkir is not null and abs(hz - harga_loco - c_ongkir) <= 1 then c_transport + c_subsidi
              when loco_prev is not null and c_ongkir is not null and abs(hz - loco_prev - c_ongkir) <= 1 then c_transport + c_subsidi
              when harga_loco is not null and p_ongkir is not null and abs(hz - harga_loco - p_ongkir) <= 1 then p_transport + p_subsidi
              when loco_prev is not null and p_ongkir is not null and abs(hz - loco_prev - p_ongkir) <= 1 then p_transport + p_subsidi
              when harga_loco is not null and abs(hz - harga_loco) <= 1 then 0
              when loco_prev is not null and abs(hz - loco_prev) <= 1 then 0 end as ongkir_harga
  from dv
), d as (
  select d1.*, case when ongkir_harga is not null then zak_nr else 0 end as zak_dh, case when ongkir_harga is not null then order_nr else 0 end as order_dh from d1
)
select d.*, case when loco then zak else zak_rinci + zak_dh end as zak_tagih, case when loco then 0 else ongkir + coalesce(ongkir_harga, 0) * order_dh end as tagih,
       case when loco then 0 else handling end as handling_toko,
       case when coalesce(zak_truk, 0) > 0 and (loco or zak_rinci + zak_dh > 0) and tipe not like '%FLOOR%' then least(zak_truk, case when loco then zak else zak_rinci + zak_dh end) else 0 end as zak_both,
       (not loco and segmen = 'RETAIL' and tipe not like '%FLOOR%' and zak_order_rinci > 0 and t_ongkir is not null) as dicek,
       case when not loco and segmen = 'RETAIL' and tipe not like '%FLOOR%' and zak_order_rinci > 0 and t_ongkir is not null then ongkir + handling - t_ongkir * zak_order_rinci end as selisih
from d;

create view sementrack.v_ongkosan_test as
select d.dist_code, date_trunc('month', d.do_date)::date as periode, d.product_code, max(d.product_name) as product_name,
       round(sum(d.ton) * 1000 / nullif(sum(d.zak), 0))::int as kg, d.tipe, d.loco, d.zona, d.warehouse, d.segmen,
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
       round(sum(case when d.zak_both > 0 then d.truk / nullif(d.zak_truk, 0) * d.zak_both else 0 end), 2) as truk_both_x,
       round(sum(case when d.zak_both > 0 then d.handling_toko / nullif(d.zak_tagih, 0) * d.zak_both else 0 end), 2) as handling_both_x,
       round(sum(case when d.dicek then d.zak_rinci else 0 end), 2) as zak_cek,
       round(sum(case when d.dicek and abs(d.selisih) <= d.zak_order_rinci then d.zak_rinci else 0 end), 2) as zak_sesuai,
       round(sum(case when d.dicek and d.tarif_lama = 1 then d.zak_rinci else 0 end), 2) as zak_tarif_lama,
       round(sum(case when d.dicek and d.selisih > d.zak_order_rinci then d.zak_rinci else 0 end), 2) as zak_mahal,
       round(sum(case when d.dicek and d.selisih < -d.zak_order_rinci then d.zak_rinci else 0 end), 2) as zak_murah,
       round(sum(case when d.dicek then d.selisih else 0 end), 2) as selisih_x,
       round(sum(case when d.dicek and d.selisih > d.zak_order_rinci then d.selisih else 0 end), 2) as sel_mahal_x,
       round(sum(case when d.dicek and d.selisih < -d.zak_order_rinci then d.selisih else 0 end), 2) as sel_murah_x,
       round(sum(case when d.dicek then d.dp_x - d.transport * d.zak_order_rinci else 0 end), 2) as sel_transport_x,
       round(sum(case when d.dicek then -d.dd_x - d.subsidi * d.zak_order_rinci else 0 end), 2) as sel_subsidi_x,
       round(sum(case when d.dicek then d.handling - (d.t_handling + d.subsidi2) * d.zak_order_rinci else 0 end), 2) as sel_handling_x,
       round(sum(case when d.dicek then d.da_x else 0 end), 2) as sel_tambah_x,
       round(sum(case when not d.loco and d.segmen = 'RETAIL' and d.tipe not like '%FLOOR%' and d.zak_rinci > 0 and d.t_ongkir is null then d.zak_rinci else 0 end), 2) as zak_tanpa_tarif,
       round(sum(case when not d.loco and d.segmen = 'RETAIL' and d.tipe not like '%FLOOR%' then d.zak - d.zak_rinci - d.zak_dh else 0 end), 2) as zak_tanpa_rinci,
       round(sum(case when not d.loco and d.ongkir_harga > 0 then d.zak_dh else 0 end), 2) as zak_dalam_harga,
       round(sum(case when not d.loco and d.ongkir_harga = 0 then d.zak_dh else 0 end), 2) as zak_tidak_ditagih
from sementrack.v_ongkosan_do d
where d.segmen = 'RETAIL'
group by d.dist_code, date_trunc('month', d.do_date)::date, d.product_code, d.tipe, d.loco, d.zona, d.warehouse, d.segmen;

create view sementrack.v_ongkir_selisih_do as
select d.dist_code, date_trunc('month', d.do_date)::date as periode, d.do_no, d.do_date, d.product_code, d.product_name, d.tipe, d.zona, d.warehouse,
       round(d.zak_rinci, 2) as zak,
       round(d.dp_x / d.zak_order_rinci, 2) as do_transport, round(d.dd_x / d.zak_order_rinci, 2) as do_diskon,
       round(d.da_x / d.zak_order_rinci, 2) as do_tambah, round(d.handling / d.zak_order_rinci, 2) as do_handling,
       round((d.ongkir + d.handling) / d.zak_order_rinci, 2) as do_ongkir,
       d.transport as t_transport, d.subsidi as t_subsidi, d.t_handling, d.subsidi2 as t_subsidi2, d.t_ongkir, d.berlaku_dari as tarif_berlaku_dari,
       round(d.selisih / d.zak_order_rinci, 2) as selisih_per_zak, round(d.selisih, 2) as selisih_x
from sementrack.v_ongkosan_do d
where d.dicek and abs(d.selisih) > d.zak_order_rinci;
