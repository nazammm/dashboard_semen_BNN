-- Kembaran PostgreSQL (preview) untuk docs/mssql/44_muatan.sql
create or replace view sementrack.v_berat_produk as
with trip as (
  select dist_code, foad, sum(ton) ton_semen, sum(berat_ton) berat,
         count(distinct case when coalesce(ton, 0) = 0 then product_name end) n_non,
         sum(case when coalesce(ton, 0) = 0 then qty else 0 end) qty_non, max(case when coalesce(ton, 0) = 0 then product_name end) produk
  from sementrack.logistik_kirim where foad is not null group by 1, 2
)
select produk as product_name, round(avg((berat - ton_semen) * 1000 / qty_non), 3) as kg_per_unit, count(*)::int as trip_contoh
from trip where n_non = 1 and qty_non > 0 and berat > ton_semen + 0.01
group by produk;

create or replace view sementrack.v_muatan_trip as
with baris as (
  select k.dist_code, k.foad, k.periode, k.product_name, k.qty, coalesce(k.ton, 0) ton, k.berat_ton,
         case when coalesce(k.ton, 0) > 0 then null
              when b.kg_per_unit > 0 then k.qty * b.kg_per_unit / 1000
              when k.product_name ~* '@ *[0-9]+ *KG' then k.qty * substring(k.product_name from '(?i)@ *([0-9]+) *KG')::numeric / 1000 end as ton_non_est,
         coalesce(k.ton, 0) = 0 and coalesce(b.kg_per_unit, 0) <= 0 and not (k.product_name ~* '@ *[0-9]+ *KG') as non_tanpa_berat
  from sementrack.logistik_kirim k left join sementrack.v_berat_produk b on b.product_name = k.product_name
  where k.foad is not null
), t as (
  select dist_code, foad, max(periode) periode, sum(ton) ton_semen, sum(berat_ton) berat,
         sum(ton_non_est) ton_non_est, bool_or(non_tanpa_berat) ada_tanpa_berat, count(*) filter (where ton = 0) baris_non,
         string_agg(distinct case when ton = 0 then product_name end, ', ') produk_non
  from baris group by 1, 2
)
select t.dist_code, t.periode, t.foad, o.transporter, o.tipe_truk, o.truk_max_ton, o.jalur,
       t.ton_semen,
       case when t.berat > t.ton_semen + 0.01 then t.berat - t.ton_semen when t.berat is not null then 0 else coalesce(t.ton_non_est, 0) end as ton_non_semen,
       case when t.berat is not null then 'J082' when t.baris_non = 0 then 'semen saja' when t.ada_tanpa_berat then 'perkiraan (sebagian tanpa berat)' else 'perkiraan' end as sumber_berat,
       t.baris_non > 0 as campur, t.produk_non,
       o.biaya,
       case when o.biaya > 0 then o.biaya * t.ton_semen / nullif(t.ton_semen + case when t.berat > t.ton_semen + 0.01 then t.berat - t.ton_semen when t.berat is not null then 0 else coalesce(t.ton_non_est, 0) end, 0) end as biaya_semen
from t join sementrack.v_ongkos_trip o on o.dist_code = t.dist_code and o.foad = t.foad;

create or replace view sementrack.v_muatan_bulanan as
select dist_code, periode, coalesce(jalur, '') jalur, coalesce(transporter, '(tanpa nama)') transporter,
       count(*)::int trip, sum(campur::int)::int trip_campur, sum(ton_semen) ton_semen, sum(ton_non_semen) ton_non_semen,
       sum(case when sumber_berat like 'perkiraan%' then ton_non_semen else 0 end) ton_non_perkiraan,
       sum(case when biaya > 0 then biaya else 0 end) biaya, sum(case when biaya > 0 then biaya_semen else 0 end) biaya_semen,
       sum(case when biaya > 0 then ton_semen else 0 end) ton_semen_berbiaya,
       sum(case when truk_max_ton > 0 then ton_semen + ton_non_semen else 0 end) muatan_isi, sum(case when truk_max_ton > 0 then truk_max_ton else 0 end) kapasitas
from sementrack.v_muatan_trip group by 1, 2, 3, 4;

create table if not exists sementrack.sellout_j073_non (
  dist_code text not null, do_date date not null, do_no text not null, customer_code text, customer_name text, product_code text not null,
  product_name text, category text, order_qty numeric, qty_sisa numeric, warehouse text, zona_kirim text, delivery_type text, cust_group text,
  data_per date not null default current_date
);
create index if not exists sellout_j073_non_idx on sementrack.sellout_j073_non (dist_code, do_date);
create or replace function sementrack.j073_non_simpan(p_rows json, p_user text)
returns table(rows_saved int, rows_deleted int) language plpgsql security definer set search_path to 'sementrack', 'public', 'pg_temp' as $f$
declare v_old int; v_new int;
begin
  create temp table _n on commit drop as
  select x->>0 dist_code, (x->>1)::date do_date, x->>2 do_no, x->>3 customer_code, x->>4 customer_name, x->>5 product_code, x->>6 product_name,
         x->>7 category, (x->>8)::numeric order_qty, (x->>9)::numeric qty_sisa, x->>10 warehouse, x->>11 zona_kirim, x->>12 delivery_type, nullif(x->>13, 'RETAIL') cust_group
  from json_array_elements(p_rows) x;
  delete from _n where dist_code is null or do_date is null or do_no is null or product_code is null;
  delete from sementrack.sellout_j073_non j using (select dist_code, min(do_date) a, max(do_date) b from _n group by 1) r
  where r.dist_code = j.dist_code and j.do_date between r.a and r.b;
  get diagnostics v_old = row_count;
  insert into sementrack.sellout_j073_non (dist_code, do_date, do_no, customer_code, customer_name, product_code, product_name, category, order_qty, qty_sisa,
    warehouse, zona_kirim, delivery_type, cust_group) select * from _n;
  get diagnostics v_new = row_count;
  return query select v_new, v_old;
end $f$;
create or replace view sementrack.v_os_do_toko_non as
select n.dist_code, n.do_date, n.do_no, n.customer_code, n.customer_name, n.product_code, n.product_name, n.category, n.qty_sisa,
       n.warehouse, n.zona_kirim, n.delivery_type, n.data_per, n.data_per - n.do_date as umur_hari,
       case when n.product_name ~* '[0-9] *KG' then n.qty_sisa * replace(substring(n.product_name from '(?i)([0-9]+(?:[.,][0-9]+)?) *KG'), ',', '.')::numeric / 1000
            when b.kg_per_unit > 0 then n.qty_sisa * b.kg_per_unit / 1000 end as ton_sisa
from sementrack.sellout_j073_non n left join sementrack.v_berat_produk b on b.product_name = n.product_name
where n.qty_sisa > 0 and n.data_per = (select max(x.data_per) from sementrack.sellout_j073_non x where x.dist_code = n.dist_code);
